// Added to the service worker: shows the rest-over, morning and evening notifications and opens the app when tapped.
self.addEventListener('push', (event) => {
  let d = { title: 'Rest over', body: 'Time for your next set', tag: 'rest' };
  try { d = { ...d, ...event.data.json() }; } catch (e) { /* plain push */ }
  event.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, tag: d.tag, renotify: true, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
    data: { url: d.tag === 'rest' ? '/#train' : d.tag === 'ride' ? '/#cardio' : '/#today' },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/#today';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => 'focus' in c);
    if (open) { if ('navigate' in open) open.navigate(url).catch(() => {}); return open.focus(); }
    return self.clients.openWindow(url);
  }));
});
