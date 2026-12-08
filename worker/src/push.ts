import { b64urlDecode, b64urlEncode } from './crypto';

/**
 * Nightly caisse reminder by Web Push. The push has NO payload: the app's service worker
 * already knows the text, so no message encryption (RFC 8291) is needed, only VAPID (RFC 8292).
 */

/** Push services of Chrome/Android, Firefox, Safari and Edge. Anything else is refused (no requests to arbitrary URLs). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

/** Is it 00:01 in the restaurant's time zone? The cron runs at 22:01 and 23:01 UTC; only one of them is 00:01 in Paris (summer / winter time). */
export function isReminderMinute(now: Date): boolean {
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return hm === '00:01';
}

const json64 = (o: unknown) => b64urlEncode(new TextEncoder().encode(JSON.stringify(o)));

/** VAPID Authorization header for one push endpoint. publicKey = base64url raw P-256 point (65 bytes), privateKey = base64url d (32 bytes). */
export async function vapidAuth(endpoint: string, publicKey: string, privateKey: string, subject: string, now = Date.now()): Promise<string> {
  const pub = b64urlDecode(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC must be a raw P-256 point');
  const key = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', d: privateKey, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33)), ext: true,
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const unsigned = `${json64({ typ: 'JWT', alg: 'ES256' })}.${json64({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  // WebCrypto ECDSA returns r||s (64 bytes), which is exactly the JWS ES256 signature format.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned)));
  return `vapid t=${unsigned}.${b64urlEncode(sig)}, k=${publicKey}`;
}

/** Sends one empty push. Returns 'gone' when the phone unsubscribed (the caller deletes it). */
export async function sendPush(endpoint: string, auth: string): Promise<'ok' | 'gone' | 'error'> {
  try {
    // TTL 6 h: a phone that is off at 00:01 still gets the reminder in the morning.
    const res = await fetch(endpoint, { method: 'POST', headers: { Authorization: auth, TTL: '21600', Urgency: 'high' } });
    if (res.status === 404 || res.status === 410) return 'gone';
    return res.ok ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}
