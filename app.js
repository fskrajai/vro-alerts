import { b64, raw, mine, publicKey, takeAlert, answerable, question, keepQuestion, dropQuestion, githubKey, keepGitHubKey } from "./secret.js?v=6";
import { lock, send, taken, isGitHubKey } from "./answer.js?v=6";

// The public half of the PC's key. It lets the iPhone accept alerts from that PC only. It cannot send or read anything.
// make-phone-app.ps1 fills it in.
const PC_KEY = "BNNArB--c07S91BArhDR9bf8-SZ1UYgD9NE9JZVVnYvlgeT-3bIlAToNxezOmzDUnoMmT99Y2FKBfrNq0gPvfT8";

const PAGE = 6; // The same number as in sw.js.
const el = id => document.getElementById(id);
const note = text => { el("note").textContent = text; };
const show = id => { for (const s of ["question", "alert", "install", "allow", "link"]) el(s).hidden = s !== id; };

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

// Says at the bottom whether this iPhone is ready for questions.
async function showVersion(registration) {
  const worker = async () => {
    const active = (await navigator.serviceWorker.ready).active, line = new MessageChannel();
    return new Promise(done => { line.port1.onmessage = event => done(event.data); setTimeout(done, 1500, 0); active.postMessage("version", [line.port2]); });
  };
  const key = await githubKey() ? "GitHub key saved" : "no GitHub key yet";
  for (let round = 0; round < 5; round++) {
    if (await worker() === PAGE) { el("version").textContent = `Version ${PAGE}, ready for questions, ${key}.`; return; }
    el("version").textContent = "Updating\u2026 Keep Vro open for a moment.";
    await registration.update().catch(() => {});
    await new Promise(done => setTimeout(done, 1500));
  }
  el("version").textContent = "Vro could not update. Close it, open it again and wait a moment.";
}

let shown = false;
async function showAlert() {
  const alert = await takeAlert();
  const asked = answerable(alert);
  if (asked) await keepQuestion({ ...asked, at: alert.at });
  if (asked) return showQuestion();
  if (!alert || !alert.text) { if (el("alert").hidden) await showQuestion(); return; } // A tap reports twice. The second time must not replace what it opened.
  el("waiting").hidden = !await question();
  el("alertText").textContent = alert.text;
  note("");
  shown = true;
  show("alert");
}

// The question that was tapped last, whole and with its choices. Nothing in it is ever read as HTML.
let current = null, busy = false;
const make = (kind, words, ...classes) => { const e = document.createElement(kind); e.textContent = words; e.classList.add(...classes); return e; };
async function showQuestion() {
  const kept = await question();
  if (!kept || !answerable(kept)) return;
  if (current && current.reply.id === kept.reply.id) { shown = true; return show("question"); } // Keeps what was chosen or typed already.
  current = kept; busy = false;
  el("who").replaceChildren("Claude asks", ...(kept.chat ? [", in the chat ", make("bdi", kept.chat)] : []), ":");
  el("asks").replaceChildren(...kept.asks.map((ask, i) => {
    const box = document.createElement("fieldset"), own = document.createElement("textarea");
    box.append(make("legend", ask.q));
    if (ask.c) {
      const before = document.createElement("div"); before.className = "before";
      before.append(make("b", ask.c.startsWith("\u2026") ? "Before the question. There is more above this on your PC:" : "With the question:"), make("p", ask.c));
      box.prepend(before);
    }
    ask.o.forEach((words, n) => {
      const line = document.createElement("label"), pick = document.createElement("input"), all = make("span", words);
      pick.type = ask.m ? "checkbox" : "radio"; pick.name = "ask" + i; pick.value = n;
      if (ask.d && ask.d[n]) all.append(make("small", ask.d[n]));
      // One answer to a question: a choice or own words, never both.
      pick.addEventListener("change", () => { if (!ask.m) own.value = ""; });
      line.append(pick, all); box.append(line);
    });
    own.maxLength = 600; own.rows = 2; own.className = "own";
    own.placeholder = !ask.o.length ? "Your answer" : ask.m ? "Anything to add" : "Or write something else"; own.setAttribute("aria-label", own.placeholder);
    own.addEventListener("input", () => { if (!ask.m && own.value.trim()) box.querySelectorAll("input").forEach(pick => { pick.checked = false; }); });
    box.append(own);
    return box;
  }));
  el("sendButton").disabled = false; el("asks").hidden = el("sendButton").hidden = el("who").hidden = false;
  el("githubBox").hidden = !!await githubKey();
  note("");
  shown = true;
  show("question");
}
const answers = () => [...el("asks").children].map(box => ({ p: [...box.querySelectorAll("input:checked")].map(i => Number(i.value)), t: box.querySelector("textarea").value.trim() }));

async function sendAnswer() {
  const given = answers(), asked = current;
  if (!asked || busy) return;
  if (given.some(a => !a.p.length && !a.t)) return note(given.length > 1 ? "Answer every question first." : "Choose or write an answer first.");
  // Nobody who asks for it in a question should get it.
  if (given.some(a => /github_pat_|gh[pousr]_\w|[A-Za-z0-9_]{36}/i.test(a.t))) return note("That looks like a key. Claude never needs it, so it was not sent.");
  busy = true; el("sendButton").disabled = true;
  const mineStill = () => current === asked; // Another question may have been tapped in the meantime.
  const again = words => { if (mineStill()) { busy = false; el("sendButton").disabled = false; note(words); } };
  const typed = el("githubBox").hidden ? "" : el("githubKey").value.trim(), kept = await githubKey();
  if (!kept) el("githubBox").hidden = false;
  if (typed ? !isGitHubKey(typed) : !kept) return again("Paste the GitHub key for your answers first. It starts with github_pat_.");
  const key = typed || kept;
  note("Sending\u2026");
  let result, content;
  try { content = await lock(given, asked.reply); result = await send(content, asked.reply, key); } catch (error) { result = error instanceof RangeError ? "long" : "offline"; }
  if (result === "sent" || result === "again") {
    await keepGitHubKey(key); await dropQuestion(asked.reply.id);
    if (typed) { el("githubKey").value = ""; el("githubBox").hidden = true; }
    if (mineStill()) { el("asks").replaceChildren(); el("asks").hidden = el("sendButton").hidden = el("who").hidden = true; note(result === "again" ? "This question already has an answer. An earlier try may have arrived." : "Sent. Waiting for your PC\u2026"); }
    if (result === "again") return;
    const there = await taken(content, asked.reply, key);
    if (mineStill()) note(there ? "Your PC has your answer." : "Sent, but your PC has not confirmed it. It may be off, or the question is settled already.");
    return;
  }
  if (result === "signedout" && !typed) await keepGitHubKey(null);
  if (result === "signedout" || result === "key") {
    if (mineStill()) el("githubBox").hidden = false;
    return again("GitHub did not accept the key just now. Try again, or paste one that may read and write the contents of " + asked.reply.repo + ".");
  }
  again(result === "long" ? "That is too long. Shorten it a little." : result === "offline" ? "No reply from GitHub. Your answer may have arrived anyway. Try again to find out." : "That did not work. Try again in a moment.");
}

async function start() {
  const installed = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  if (!installed) return show("install");
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return note("This iPhone is too old for alerts. It needs iOS 16.4 or later. Look in Settings, General, Software Update.");
  }
  const registration = await navigator.serviceWorker.register("sw.js", { type: "module", updateViaCache: "none" });
  showVersion(registration).catch(() => {});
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
el("sendButton").addEventListener("click", () => sendAnswer().catch(error => { busy = false; el("sendButton").disabled = false; failed(error); }));
el("pasteButton").addEventListener("click", () => {
  navigator.clipboard.readText().then(text => { el("githubKey").value = text.trim(); note(isGitHubKey(text.trim()) ? "Key pasted." : "What you copied is not the GitHub key. It starts with github_pat_."); },
    () => { el("githubKey").focus(); note("Hold your finger in the box and choose Paste."); });
});
el("waitingButton").addEventListener("click", () => showQuestion().catch(failed));
el("asks").addEventListener("change", () => note(""));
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
