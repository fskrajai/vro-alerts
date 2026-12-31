// Runs when an alert arrives, also while the app is closed. Nothing is stored or sent on.
import { read } from "./secret.js";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

// A tap may go to one place besides this app: a chat at claude.ai, which the Claude app opens. Never to an address from an alert.
const chat = id => /^session_[A-Za-z0-9]{10,60}$/.test(id || "") ? "https://claude.ai/code/" + id : "";

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    // Something has to be shown for every push, or iPhone stops them. What cannot be opened is never shown itself.
    let alert = { title: "Vro", body: "An alert came that this iPhone cannot read. Open Vro here and link your PC again." };
    try { alert = await read(event.data.arrayBuffer()); } catch (error) { /* Keeps the words above. */ }
    await self.registration.showNotification(String(alert.title), { body: String(alert.body), icon: "icon-192.png", data: { open: chat(alert.open) } });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const home = () => self.clients.matchAll({ type: "window" }).then(open => open.length ? open[0].focus() : self.clients.openWindow("./"));
  const to = (event.notification.data || {}).open;
  event.waitUntil(to ? self.clients.openWindow(to).catch(home) : home());
});
