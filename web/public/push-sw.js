// Loaded into the app's service worker (vite.config.ts → workbox.importScripts).
// The nightly push from the worker has no data: this file holds the text.
self.addEventListener('push', (event) => {
  const fr = (self.navigator.language || '').toLowerCase().startsWith('fr');
  event.waitUntil(self.registration.showNotification(fr ? 'Caisse du jour' : 'Daily caisse', {
    body: fr ? "Ajoutez la caisse d'aujourd'hui dans l'application" : "Add today's caisse into the app",
    icon: 'icons/icon-192.png',
    tag: 'caisse-reminder', // a new reminder replaces an unread one
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL('./#/cashup', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins[0];
    if (win) { await win.navigate(url).catch(() => {}); return win.focus(); }
    return self.clients.openWindow(url);
  })());
});
