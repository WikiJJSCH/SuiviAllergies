self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('Mon suivi allergies', {
    body: 'Vérifiez votre suivi de traitement.',
    icon: './icon.png',
    tag: 'traitement-a-verifier',
    data: { url: self.registration.scope },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data?.url || self.registration.scope));
});
