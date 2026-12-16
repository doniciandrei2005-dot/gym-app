// Added to the service worker: shows the rest-over notification and opens the app when it is tapped.
self.addEventListener('push', (event) => {
  let d = { title: 'Rest over', body: 'Time for your next set', tag: 'rest' };
  try { d = { ...d, ...event.data.json() }; } catch (e) { /* plain push */ }
  event.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, tag: d.tag, renotify: true, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => 'focus' in c);
    return open ? open.focus() : self.clients.openWindow('/#train');
  }));
});
