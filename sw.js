// Runs when an alert arrives, also while the app is closed. Nothing is sent on. A question waits inside its notification, with the key for its answer, until it is tapped.
import { read, keepAlert, answerable } from "./secret.js?v=7";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

// The page asks which version receives the alerts. An old one stays until Vro is opened on the iPhone.
self.addEventListener("message", event => { if (event.data === "version" && event.ports[0]) event.ports[0].postMessage(7); });

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    // Something has to be shown for every push, or iPhone stops them. What cannot be opened is never shown itself.
    let alert = { title: "Vro", body: "An alert came that this iPhone cannot read. Open Vro here and link your PC again." };
    try { alert = await read(event.data.arrayBuffer()); } catch (error) { /* Keeps the words above. */ }
    const data = { text: String(alert.body), at: Date.now(), ...answerable(alert) };
    await self.registration.showNotification(String(alert.title), { body: data.text, icon: "icon-192.png", data });
    // While Vro is open on the iPhone, the conversation goes on there by itself.
    if (data.reply) (await self.clients.matchAll({ type: "window" })).filter(page => page.visibilityState === "visible").forEach(page => page.postMessage({ arrived: data }));
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  // The page shows the alert, or the question to answer.
  const kept = keepAlert(event.notification.data || {});
  event.waitUntil(Promise.all([kept, self.clients.matchAll({ type: "window" }).then(open => open.length ? open[0].focus() : self.clients.openWindow("./"))])
    .then(() => self.clients.matchAll({ type: "window" })).then(open => open.forEach(page => page.postMessage("alert"))));
});
