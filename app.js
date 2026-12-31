import { b64, raw, mine, publicKey, takeAlert } from "./secret.js?v=2";

// The public half of the PC's key. It lets the iPhone accept alerts from that PC only. It cannot send or read anything.
// make-phone-app.ps1 fills it in.
const PC_KEY = "BNNArB--c07S91BArhDR9bf8-SZ1UYgD9NE9JZVVnYvlgeT-3bIlAToNxezOmzDUnoMmT99Y2FKBfrNq0gPvfT8";

const el = id => document.getElementById(id);
const note = text => { el("note").textContent = text; };
const show = id => { for (const s of ["alert", "install", "allow", "link"]) el(s).hidden = s !== id; };

async function code(subscription) {
  const bytes = text => new TextEncoder().encode(text), kept = await mine();
  const page = location.origin + location.pathname.replace(/[^/]*$/, "");
  return ["vro2", b64(bytes(subscription.endpoint)), b64(subscription.getKey("p256dh")), b64(subscription.getKey("auth")), b64(bytes(page)), b64(kept.mix), b64(publicKey(kept))].join(".");
}

async function subscribe() {
  const worker = await navigator.serviceWorker.ready;
  let subscription = await worker.pushManager.getSubscription();
  // Made for another key, after Vro was set up anew: this PC could not use it.
  if (subscription && subscription.options.applicationServerKey && b64(subscription.options.applicationServerKey) !== PC_KEY) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription = subscription || await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw(PC_KEY) });
  el("code").value = await code(subscription);
  if (!shown) show("link");
}

let shown = false;
async function showAlert() {
  const alert = await takeAlert();
  if (!alert || !alert.text) return;
  const id = /^session_[A-Za-z0-9]{10,60}$/.test(alert.open || "") ? alert.open : "";
  el("alertText").textContent = alert.text;
  el("toClaude").hidden = !id;
  el("toPC").hidden = !!id;
  if (id) {
    el("answer").href = "https://claude.ai/code/" + id;
    el("answerApp").href = "claude://claude.ai/code/" + id;
  }
  note("");
  shown = true;
  show("alert");
}

async function start() {
  const installed = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  if (!installed) return show("install");
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return note("This iPhone is too old for alerts. It needs iOS 16.4 or later. Look in Settings, General, Software Update.");
  }
  await navigator.serviceWorker.register("sw.js", { type: "module", updateViaCache: "none" });
  if (Notification.permission === "granted") return subscribe();
  if (!shown) show("allow");
  if (Notification.permission === "denied") note("Alerts are turned off. Turn them on in the iPhone's Settings, Notifications, Vro. Then open this again.");
}

const failed = error => note("That did not work (" + error.name + "). Close Vro, open it again and retry.");

el("allowButton").addEventListener("click", () => {
  // The question has to come directly from the tap, or iPhone does not show it.
  Notification.requestPermission().then(answer => {
    if (answer === "granted") { note(""); return subscribe(); }
    note("Without permission there are no alerts. You can change it in the iPhone's Settings, Notifications, Vro.");
  }).catch(failed);
});
el("shareButton").addEventListener("click", () => {
  if (!navigator.share) return note("Use Copy instead.");
  navigator.share({ text: el("code").value }).catch(error => { if (error.name !== "AbortError") failed(error); });
});
el("copyButton").addEventListener("click", () => {
  navigator.clipboard.writeText(el("code").value).then(() => note("Copied."), () => { el("code").select(); note("Hold your finger on the code to copy it."); });
});

// The page may be opened by the tap, or be open already.
navigator.serviceWorker && navigator.serviceWorker.addEventListener && navigator.serviceWorker.addEventListener("message", () => showAlert().catch(failed));
document.addEventListener("visibilitychange", () => { if (!document.hidden) showAlert().catch(failed); });
showAlert().catch(() => {}).then(start).catch(failed);
