import { post } from './auth';

/** Nightly caisse reminder (00:01 Paris): this phone's push subscription, registered with the worker. */

export const reminderSupported = () =>
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;

export class NotificationsBlocked extends Error {
  constructor() { super('Notifications are blocked'); this.name = 'NotificationsBlocked'; }
}

const subscription = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;

export async function reminderOn(): Promise<boolean> {
  if (!reminderSupported() || Notification.permission !== 'granted') return false;
  return (await subscription()) !== null;
}

const keyBytes = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function setReminder(on: boolean): Promise<void> {
  if (!on) {
    const sub = await subscription();
    if (!sub) return;
    await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); // best effort: unsubscribing below already stops delivery
    await sub.unsubscribe();
    return;
  }
  if ((await Notification.requestPermission()) !== 'granted') throw new NotificationsBlocked();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const res = await post('/push/key', {});
    const { key } = (await res.json()) as { key?: string };
    if (!res.ok || !key) throw new Error('No push key');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  }
  const res = await post('/push/subscribe', { endpoint: sub.endpoint });
  if (!res.ok) { await sub.unsubscribe(); throw new Error('Subscribe failed'); }
}
