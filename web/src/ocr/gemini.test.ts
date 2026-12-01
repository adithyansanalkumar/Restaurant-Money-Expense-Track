import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db/db';
import { FALLBACK_MODEL, GEMINI_MODEL, GeminiError, getGeminiKey, readBillWithGemini, setGeminiKey } from './gemini';

const blob = new Blob(['img'], { type: 'image/jpeg' });
const reply = (obj: unknown, ok = true, status = 200) =>
  vi.fn().mockResolvedValue({ ok, status, json: async () => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] }) });

beforeEach(async () => { await db.meta.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

test("'184,50' becomes 18450; key goes in a header, never the URL", async () => {
  const f = reply({ incl: '184,50' });
  vi.stubGlobal('fetch', f);
  const r = await readBillWithGemini(blob, 'SECRET');
  expect(r.incl).toBe(18450);
  const [url, init] = f.mock.calls[0];
  expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`);
  expect(url).not.toContain('SECRET');
  expect(init.headers['x-goog-api-key']).toBe('SECRET');
  const body = JSON.parse(init.body);
  expect(body.generationConfig.responseMimeType).toBe('application/json');
  expect(body.contents[0].parts.some((p: { inline_data?: { mime_type: string } }) => p.inline_data?.mime_type === 'image/jpeg')).toBe(true);
});

test('full reply: shop matched to a supplier, date, amounts', async () => {
  vi.stubGlobal('fetch', reply({ shop: 'Metro Cash & Carry', date: '2026-11-25', incl: '184,50', excl: '153,80', tax: '30,70' }));
  const r = await readBillWithGemini(blob, 'k', [{ id: 's1', name: 'METRO cash carry' } as never]);
  expect(r).toMatchObject({ shop: 'Metro Cash & Carry', supplierId: 's1', date: '2026-11-25', incl: 18450, excl: 15380, tax: 3070 });
});

test('bad values are dropped, not crashed', async () => {
  vi.stubGlobal('fetch', reply({ shop: '', date: '25/11', incl: 'abc', excl: '12,00', tax: 5 }));
  expect(await readBillWithGemini(blob, 'k')).toEqual({ excl: 1200 });
});

test('HTTP error, bad JSON and network failure all throw', async () => {
  vi.stubGlobal('fetch', reply({}, false, 500));
  await expect(readBillWithGemini(blob, 'k')).rejects.toThrow();
  vi.stubGlobal('fetch', reply('not json'));
  await expect(readBillWithGemini(blob, 'k')).rejects.toThrow();
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
  await expect(readBillWithGemini(blob, 'k')).rejects.toThrow();
});

const fail = (status: number, text = '') => ({ ok: false, status, text: async () => text, json: async () => ({}) });
const reason = (p: Promise<unknown>) => p.then(() => 'none', (e: unknown) => (e instanceof GeminiError ? e.reason : 'plain'));

test('each failure says why: wrong key, daily limit, no internet', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fail(400, 'API key not valid. Please pass a valid API key.')));
  expect(await reason(readBillWithGemini(blob, 'k'))).toBe('key');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fail(403, 'PERMISSION_DENIED')));
  expect(await reason(readBillWithGemini(blob, 'k'))).toBe('key');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fail(429)));
  expect(await reason(readBillWithGemini(blob, 'k'))).toBe('limit');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  expect(await reason(readBillWithGemini(blob, 'k'))).toBe('offline');
});

test('asks for low thinking, and asks again without it if the model refuses that setting', async () => {
  const f = vi.fn()
    .mockResolvedValueOnce(fail(400, 'Unknown name "thinkingLevel"'))
    .mockImplementationOnce(reply({ incl: '12,00' }));
  vi.stubGlobal('fetch', f);
  expect((await readBillWithGemini(blob, 'k')).incl).toBe(1200);
  expect(JSON.parse(f.mock.calls[0][1].body).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  expect(JSON.parse(f.mock.calls[1][1].body).generationConfig.thinkingConfig).toBeUndefined();
});

test('key is stored in device meta', async () => {
  expect(await getGeminiKey()).toBeNull();
  await setGeminiKey(' abc ');
  expect(await getGeminiKey()).toBe('abc');
  expect((await db.meta.get('geminiKey'))?.value).toBe('abc');
  await setGeminiKey('');
  expect(await getGeminiKey()).toBeNull();
});

test('an answer whose first part is a thought or a bare signature is still read', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [
    { thought: true, text: 'looking at the total' }, { thoughtSignature: 'abc' }, { text: '```json\n{"incl":"9,90"}\n```' },
  ] } }] }) }));
  expect((await readBillWithGemini(blob, 'k')).incl).toBe(990);
});

test('main model busy: goes straight to the light model; if that fails too, Google\'s own words are kept', async () => {
  const busy = fail(503, JSON.stringify({ error: { message: 'The model is overloaded. Please try again later.' } }));
  const f = vi.fn().mockResolvedValueOnce(busy).mockImplementationOnce(reply({ incl: '5,00' }));
  vi.stubGlobal('fetch', f);
  expect((await readBillWithGemini(blob, 'k')).incl).toBe(500);
  expect(f).toHaveBeenCalledTimes(2);
  expect(f.mock.calls[1][0]).toContain(`/models/${FALLBACK_MODEL}:generateContent`);
  expect(FALLBACK_MODEL).toBe('gemini-flash-lite-latest');

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(busy));
  const err = await readBillWithGemini(blob, 'k').catch((e: GeminiError) => e);
  expect(err).toBeInstanceOf(GeminiError);
  expect((err as GeminiError).reason).toBe('other');
  expect((err as GeminiError).detail).toBe('503 · The model is overloaded. Please try again later.');
});

test('an empty answer says why instead of a bare failure', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }) }));
  const err = (await readBillWithGemini(blob, 'k').catch((e: GeminiError) => e)) as GeminiError;
  expect(err.detail).toBe('no answer (SAFETY)');
});
