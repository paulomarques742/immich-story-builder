// Só avisos: não guarda páginas nem fotos, por isso nunca mostra uma versão antiga do site.
addEventListener('install', () => skipWaiting());
addEventListener('push', (e) => {
  const m = e.data?.json() ?? {};
  e.waitUntil(registration.showNotification(m.title || 'Memoire', { body: m.body || 'Há fotos novas', icon: '/icon-180.png', tag: m.tag, renotify: !!m.tag, lang: 'pt', data: { url: m.url || '/' } }));
});
addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, location.origin).href;
  e.waitUntil((async () => {
    // Se a story ou o grupo já estiver aberto, usa essa janela.
    const [open] = await clients.matchAll({ type: 'window' });
    if (open) try { await open.focus(); if (await open.navigate(url)) return; } catch { /* abre outra */ }
    await clients.openWindow(url);
  })());
});
