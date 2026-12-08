/**
 * "Update the app" button: asks the server for a newer service worker. The build uses
 * skipWaiting + clientsClaim, so a new version takes control by itself; we then reload
 * so the screen runs the new code. Without a service worker (dev, old browser) a reload is the update.
 */
export async function updateApp(reload: () => void = () => location.reload()): Promise<'updated' | 'latest'> {
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  if (!reg) { reload(); return 'updated'; }
  await reg.update();
  if (!reg.installing && !reg.waiting) return 'latest';
  await new Promise<void>((done) => {
    navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true });
    setTimeout(done, 15000); // the reload still picks up the new files if the switch-over event never comes
  });
  reload();
  return 'updated';
}
