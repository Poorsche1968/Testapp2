self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) =>
  event.waitUntil(self.clients.claim()),
);
// Company records, authentication and photos always come from the server.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="de"><meta name="viewport" content="width=device-width"><title>Zeiterfassung · Offline</title><main style="font:18px system-ui;padding:24px"><h1>Keine Serververbindung</h1><p>Verbinde dich mit dem Firmennetz oder Firmen-VPN und lade die Seite erneut.</p><a href="">Erneut laden</a></main>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        ),
    ),
  );
});
