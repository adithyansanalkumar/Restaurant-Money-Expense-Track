import { db } from '../db/db';
import { parseAmount } from '../domain/money';
import type { ISODate, Supplier } from '../domain/types';
import { matchSupplier, type ParsedReceipt } from './parseReceipt';

/** The one place the Google model name lives. */
export const GEMINI_MODEL = 'gemini-flash-latest';
const TIMEOUT_MS = 30000;

/** The API key lives on this phone only (meta table is never synced). Never logged. */
export async function getGeminiKey(): Promise<string | null> {
  const v = (await db.meta.get('geminiKey'))?.value;
  return typeof v === 'string' && v ? v : null;
}
export async function setGeminiKey(key: string): Promise<void> {
  const k = key.trim();
  if (k) await db.meta.put({ key: 'geminiKey', value: k });
  else await db.meta.delete('geminiKey');
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsDataURL(blob);
  });
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Why Google AI could not read a bill, so the owner can tell a wrong key from a slow network. */
export type GeminiReason = 'key' | 'limit' | 'slow' | 'offline' | 'other';
export class GeminiError extends Error {
  /** `detail`: Google's own words (or what went wrong with its answer), shown to the owner for 'other'. */
  constructor(readonly reason: GeminiReason, message: string, readonly detail = '') { super(message); this.name = 'GeminiError'; }
}

/**
 * Used when the main model is busy (503) or unknown (404). An alias, like the main one: pinned versions
 * get retired for new keys (gemini-2.5-flash already answers 404 to them).
 */
export const FALLBACK_MODEL = 'gemini-flash-lite-latest';

/** "503 · The model is overloaded." from an error reply; the bare status when the body is not Google's JSON. */
function googleMessage(status: number, body: string): string {
  let msg = '';
  try { msg = String((JSON.parse(body) as { error?: { message?: unknown } }).error?.message ?? ''); } catch { /* not JSON */ }
  return `${status}${msg ? ` · ${msg.slice(0, 120)}` : ''}`;
}

function reasonFor(status: number, text: string): GeminiReason {
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(text))) return 'key';
  if (status === 429) return 'limit';
  return 'other';
}

/** Read a bill photo with Google AI. Throws a GeminiError on any failure so the caller can fall back to the device. */
export async function readBillWithGemini(blob: Blob, apiKey: string, suppliers: Supplier[] = []): Promise<ParsedReceipt> {
  const data = await toBase64(blob);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const generationConfig = {
    responseMimeType: 'application/json',
    responseSchema: { type: 'OBJECT', properties: {
      shop: { type: 'STRING' }, date: { type: 'STRING' }, incl: { type: 'STRING' }, excl: { type: 'STRING' }, tax: { type: 'STRING' },
    } },
  };
  const ask = (thinking: boolean, model = GEMINI_MODEL) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal: ctl.signal,
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [
        { text: 'Read this shop bill. Return the shop name, the date as YYYY-MM-DD, the total including tax (incl), the total excluding tax (excl) and the tax amount (tax). Amounts as plain numbers with a decimal comma or point. Leave out anything you cannot read.' },
        { inline_data: { mime_type: 'image/jpeg', data } },
      ] }],
      // Reading a total needs little reasoning; low thinking keeps the answer to a few seconds.
      generationConfig: thinking ? { ...generationConfig, thinkingConfig: { thinkingLevel: 'low' } } : generationConfig,
    }),
  });
  type Reply = { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  let json: Reply;
  try {
    let res = await ask(true);
    let detail = res.ok ? '' : await res.text().catch(() => '');
    const retry = async (thinking: boolean, model?: string) => { res = await ask(thinking, model); detail = res.ok ? '' : await res.text().catch(() => ''); };
    // A model behind the alias that does not take thinking levels answers 400: ask again plainly.
    if (res.status === 400 && reasonFor(400, detail) !== 'key') await retry(false);
    // Main model busy or unknown: the lighter model, which is rarely overloaded and answers in about a second.
    if (res.status === 404 || res.status >= 500) await retry(true, FALLBACK_MODEL);
    if (res.status === 400 && reasonFor(400, detail) !== 'key') await retry(false, FALLBACK_MODEL);
    if (!res.ok) throw new GeminiError(reasonFor(res.status, detail), `gemini ${res.status}`, googleMessage(res.status, detail));
    json = await res.json();
  } catch (e) {
    if (e instanceof GeminiError) throw e;
    if (ctl.signal.aborted) throw new GeminiError('slow', 'gemini: timed out');
    throw new GeminiError('offline', `gemini: ${e instanceof Error ? e.message : 'network'}`);
  } finally { clearTimeout(timer); }

  // Newer models can put a thought part or a signature-only part first: use every plain text part.
  const cand = json.candidates?.[0];
  const text = (cand?.content?.parts ?? []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim()
    .replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!text) throw new GeminiError('other', 'gemini: empty', `no answer${cand?.finishReason ? ` (${cand.finishReason})` : ''}`);
  let o: Record<string, unknown>;
  try { o = JSON.parse(text) as Record<string, unknown>; } catch { throw new GeminiError('other', 'gemini: bad json', 'unreadable answer'); }
  if (!o || typeof o !== 'object') throw new GeminiError('other', 'gemini: bad json', 'unreadable answer');

  const out: ParsedReceipt = {};
  const shop = str(o.shop);
  if (shop) {
    out.shop = shop;
    const s = matchSupplier(shop, suppliers);
    if (s) out.supplierId = s.id;
  }
  const date = str(o.date);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]) out.date = date as ISODate;
  }
  for (const k of ['incl', 'excl', 'tax'] as const) {
    const s = str(o[k]);
    const c = s ? parseAmount(s) : null;
    if (c !== null) out[k] = c;
  }
  return out;
}
