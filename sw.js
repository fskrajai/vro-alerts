// Runs when an alert arrives, also while the app is closed. Nothing is sent on. A question waits inside its notification, with the key for its answer, until it is tapped.
import { read, keepAlert, answerable } from "./secret.js?v=3";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

// The only thing an alert may point to: a chat at claude.ai. The page makes the link.
const chat = id => /^session_[A-Za-z0-9]{10,60}$/.test(id || "") ? id : "";

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    // Something has to be shown for every push, or iPhone stops them. What cannot be opened is never shown itself.
    let alert = { title: "Vro", body: "An alert came that this iPhone cannot read. Open Vro here and link your PC again." };
    try { alert = await read(event.data.arrayBuffer()); } catch (error) { /* Keeps the words above. */ }
    await self.registration.showNotification(String(alert.title), { body: String(alert.body), icon: "icon-192.png", data: { text: String(alert.body), open: chat(alert.open), at: Date.now(), ...answerable(alert) } });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  // The page shows the alert with a link to the chat. iPhone hands a link to another app only when a person taps it.
  const kept = keepAlert(event.notification.data || {});
  event.waitUntil(Promise.all([kept, self.clients.matchAll({ type: "window" }).then(open => open.length ? open[0].focus() : self.clients.openWindow("./"))])
    .then(() => self.clients.matchAll({ type: "window" })).then(open => open.forEach(page => page.postMessage("alert"))));
});
