import { b64, raw, mine, publicKey, takeAlert, answerable, question, questions, waiting, keepQuestion, noteQuestion, dropQuestion, githubKey, keepGitHubKey } from "./secret.js?v=7";
import { lock, send, taken, mark, version, letter, isGitHubKey } from "./answer.js?v=7";
import { canRecord, record, MOST } from "./voice.js?v=7";

// The public half of the PC's key. It lets the iPhone accept alerts from that PC only. It cannot send or read anything.
// make-phone-app.ps1 fills it in.
const PC_KEY = "BNNArB--c07S91BArhDR9bf8-SZ1UYgD9NE9JZVVnYvlgeT-3bIlAToNxezOmzDUnoMmT99Y2FKBfrNq0gPvfT8";

const PAGE = 7; // The same number as in sw.js.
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
  if (asked) {
    if (await keepQuestion({ ...asked, at: alert.at })) return showQuestion();
    if (!current) { shown = true; show("question"); el("who").hidden = el("asks").hidden = el("sendButton").hidden = el("voice").hidden = el("githubBox").hidden = true; note("You answered this one already."); }
    return;
  }
  if (!alert || !alert.text) { if (el("alert").hidden) await showQuestion(); return; } // A tap reports twice. The second time must not replace what it opened.
  if (recording) await recording.stop(); // The clip waits with its question.
  el("waiting").hidden = !await question();
  el("alertText").textContent = alert.text;
  note("");
  shown = true;
  show("alert");
}

// The question that was tapped last, whole and with its choices. Nothing in it is ever read as HTML.
let current = null, busy = false, settled = true, whole = false, before = "";
const make = (kind, words, ...classes) => { const e = document.createElement(kind); e.textContent = words; e.classList.add(...classes); return e; };

// The conversation above the box: only while Vro is open, and only about the chat on the screen. Nothing of it is stored.
let logOf = null;
function say(who, words) {
  const line = make("p", words, who); line.prepend(make("b", who === "you" ? "You" : "Claude")); // Outside the text, so no text can imitate it.
  el("log").append(line);
  while (el("log").children.length > 30) el("log").firstChild.remove();
}

async function showQuestion() {
  const kept = await question();
  if (!kept || !answerable(kept)) return;
  if (current && current.reply.id === kept.reply.id) { shown = true; return show("question"); } // Keeps what was chosen or typed already.
  if (recording) { await recording.stop(); await new Promise(done => setTimeout(done)); } // What was said so far waits with its question.
  keepDraft();
  await dropClip();
  current = kept; busy = settled = whole = false;
  const chat = kept.tag || kept.chat, twin = names.has(kept.chat) && names.get(kept.chat) !== chat || (await questions()).some(q => q.chat === kept.chat && q.tag !== kept.tag);
  if (!names.has(kept.chat)) names.set(kept.chat, chat);
  if (logOf !== chat) { el("log").replaceChildren(); logOf = chat; }
  const free = kept.asks.length === 1 && !kept.asks[0].q; // Nothing to choose. The owner can write back.
  el("who").replaceChildren("Claude", ...(kept.chat ? [", in the chat ", make("bdi", kept.chat), ...(twin ? [` (there is another with this name; this is ${kept.tag})`] : [])] : []), ":");
  el("asks").replaceChildren(...kept.asks.map((ask, i) => {
    const box = document.createElement("fieldset"), own = document.createElement("textarea");
    if (ask.c) {
      const around = document.createElement("div"); around.className = "before";
      around.append(make("b", ask.c.startsWith("\u2026") ? "The end of what Claude wrote. There is more above this on your PC:" : free ? "Claude wrote:" : "With the question:"), make("p", ask.c));
      box.append(around);
    }
    if (ask.q) box.append(make("legend", ask.q));
    if (ask.n) box.append(make("p", "Claude also asked something with choices that only your PC can show. What you write here is not an answer to that.", "missed"));
    ask.o.forEach((words, n) => {
      const line = document.createElement("label"), pick = document.createElement("input"), all = make("span", words);
      pick.type = ask.m ? "checkbox" : "radio"; pick.name = "ask" + i; pick.value = n;
      if (ask.d && ask.d[n]) all.append(make("small", ask.d[n]));
      // One answer to a question: a choice, own words or a clip, never two of them.
      pick.addEventListener("change", () => { if (!ask.m) own.value = ""; dropClip(); });
      line.append(pick, all); box.append(line);
    });
    own.maxLength = 2000; own.rows = free ? 3 : 2; own.className = "own";
    own.placeholder = free ? "Write back to Claude" : !ask.o.length ? "Your answer" : ask.m ? "Anything to add" : "Or write something else"; own.setAttribute("aria-label", own.placeholder);
    own.addEventListener("input", () => { if (own.value.trim()) { if (!ask.m) box.querySelectorAll("input").forEach(pick => { pick.checked = false; }); dropClip(); } });
    box.append(own);
    return box;
  }));
  before = kept.asks[0].c || kept.asks[0].q;
  bringDraft();
  el("sendButton").disabled = false; el("asks").hidden = el("sendButton").hidden = el("who").hidden = false;
  el("voice").hidden = kept.asks.length !== 1 || !canRecord();
  el("githubBox").hidden = !!await githubKey();
  note("");
  shown = true;
  show("question");
  showMore().catch(() => {});
  showLetter(kept).catch(() => {}); // The end of the reply stays on the screen then.
  if (kept.sent) lookUp(kept).catch(() => {});
  else if (kept.sha) note(UNHEARD);
}
const UNHEARD = "Your PC heard no words in the clip. Record it again, or write.";

// What became of the answer that was sent for this question before: "done", "refused" (a clip without words), "pending", or "free" when none is there.
async function lastAnswer(asked, key) {
  if (!asked.sent) return "free";
  const there = await taken(asked.sent, asked.reply, key, 2);
  if (there && there.ok) { asked.heard = there.heard; return "done"; }
  if (!there) {
    const now = await version(asked.reply, key);
    if (now && now !== asked.sha) return "pending";
    if (!now) asked.sha = "";
  } else asked.sha = there.sha;
  asked.sent = "";
  await noteQuestion(asked.reply.id, { sha: asked.sha || "", sent: "" });
  return there ? "refused" : "free";
}
async function finish(asked) {
  await dropQuestion(asked.reply.id); drafts.delete(asked.reply.id);
  if (current !== asked) return;
  settled = true; busy = false;
  await dropClip();
  el("asks").replaceChildren(); el("asks").hidden = el("sendButton").hidden = el("voice").hidden = true;
  note("Claude has your answer already" + (asked.heard ? ": \u201c" + asked.heard + "\u201d" : "."));
  showMore().catch(() => {});
}
// An answer was on its way when Vro was closed or another chat was opened.
async function lookUp(asked) {
  const became = await lastAnswer(asked, await githubKey());
  if (became === "done") return finish(asked);
  if (current === asked && !busy && !settled) note(became === "refused" ? UNHEARD : became === "pending" ? "Your PC does not have your last answer yet." : "");
}

// What was typed or chosen for a question, while Vro is open and another one is on the screen.
const drafts = new Map(), names = new Map();
function keepDraft() {
  if (current && !settled) drafts.set(current.reply.id, { given: answers(), clip });
  while (drafts.size > 10) drafts.delete(drafts.keys().next().value);
}
function bringDraft() {
  const kept = drafts.get(current.reply.id);
  if (!kept) return;
  if (kept.clip) showClip(kept.clip);
  kept.given.forEach((draft, i) => {
    const box = el("asks").children[i]; if (!box) return;
    box.querySelector("textarea").value = draft.t; draft.p.forEach(n => { box.querySelectorAll("input")[n].checked = true; });
  });
}

// The whole reply, in place of its end.
async function showLetter(asked) {
  const key = await githubKey(), place = el("asks").querySelector(".before");
  if (!asked.reply.read || !key || !place) return;
  const got = await letter(asked.reply, key);
  if (current !== asked || settled || busy) return;
  whole = got.whole && !clip && !recording && !answers().some(a => a.p.length || a.t); before = got.text; // Not for an answer that was there before the text.
  place.replaceChildren(make("b", got.whole ? "Claude wrote:" : "The end of what Claude wrote. There is more above this on your PC:"), make("p", got.text));
}
async function showMore() {
  const more = await waiting() - (settled ? 0 : 1);
  el("more").hidden = more < 1; el("moreButton").textContent = more === 1 ? "Another chat is waiting" : more + " other chats are waiting";
}

// The one on the screen goes behind the others.
async function nextQuestion() {
  if (busy) return note("Wait until this one is sent.");
  const list = await questions(), next = list.find(q => !current || q.reply.id !== current.reply.id);
  if (next && await keepQuestion(next)) await showQuestion();
}

// An alert came while Vro is open. It comes to the front only when nothing is being answered.
async function arrived(data) {
  const asked = answerable(data);
  if (!asked) return;
  const free = !el("question").hidden && settled && !busy;
  await keepQuestion({ ...asked, at: data.at }, free);
  if (free) return showQuestion();
  if (!el("alert").hidden) el("waiting").hidden = false;
  await showMore();
}

// The voice clip: recorded, listened to, thrown away.
let clip = null, recording = null, starting = false;
async function dropClip() {
  const running = recording; recording = null;
  if (running) await running.stop();
  if (clip) URL.revokeObjectURL(el("clip").src);
  clip = null; el("clip").removeAttribute("src"); el("clip").hidden = el("dropButton").hidden = true; el("recordButton").textContent = "Record a voice clip"; el("recordButton").hidden = false; el("recordButton").classList.remove("on");
}
function showClip(blob) {
  clip = blob; el("clip").src = URL.createObjectURL(blob); el("clip").hidden = el("dropButton").hidden = false; el("recordButton").hidden = true; el("recordButton").classList.remove("on");
}
async function recordOrStop() {
  if (recording) return void recording.stop();
  if (starting || busy || !current) return;
  starting = true;
  const asked = current;
  try {
    await dropClip();
    const mine = await record(seconds => { el("recordButton").textContent = `Stop   ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; });
    recording = mine;
    if (document.hidden || current !== asked || busy || settled || el("question").hidden) { await dropClip(); return; }
    note(""); el("recordButton").classList.add("on");
    mine.ended.then(async blob => {
      if (recording !== mine) return; // Thrown away.
      recording = null;
      if (!blob.size || blob.size > MOST) { await dropClip(); return note("That clip did not work. Try a shorter one."); }
      el("asks").querySelectorAll("textarea").forEach(own => { own.value = ""; });
      el("asks").querySelectorAll("input").forEach(pick => { pick.checked = false; });
      showClip(blob);
    }).catch(failed);
  } catch (error) {
    await dropClip();
    note(error.name === "NotAllowedError" ? "Vro may not use the microphone. Allow it when iPhone asks, or in Settings, Apps, Safari, Microphone." : "The microphone did not start (" + error.name + ").");
  } finally { starting = false; }
}

const answers = () => [...el("asks").children].map(box => ({ p: [...box.querySelectorAll("input:checked")].map(i => Number(i.value)), t: box.querySelector("textarea").value.trim() }));

async function sendAnswer() {
  if (recording || starting) return note("Stop the recording first.");
  const given = answers(), asked = current, spoken = clip, read = whole, wrote = before;
  if (!asked || busy || settled) return;
  if (!spoken && given.some(a => !a.p.length && !a.t)) return note(given.length > 1 ? "Answer every question first." : "Choose, write or record an answer first.");
  // Nobody who asks for it in a question should get it.
  if (given.some(a => /github_pat_|gh[pousr]_\w|[A-Za-z0-9_]{36}/i.test(a.t.replace(/\b[0-9a-f]{40}\b/g, "")))) return note("That looks like a key. Claude never needs it, so it was not sent.");
  busy = true; el("sendButton").disabled = true;
  const mineStill = () => current === asked; // Another question may have been tapped in the meantime.
  const again = words => { if (mineStill()) { busy = false; el("sendButton").disabled = false; note(words); } };
  const typed = el("githubBox").hidden ? "" : el("githubKey").value.trim(), kept = await githubKey();
  if (!kept) el("githubBox").hidden = false;
  if (typed ? !isGitHubKey(typed) : !kept) return again("Paste the GitHub key for your answers first. It starts with github_pat_.");
  const key = typed || kept;
  note("Sending\u2026");
  if (asked.sent) { // One went before. Nothing may take its place until it is clear what became of it.
    const became = await lastAnswer(asked, key).catch(() => "pending");
    if (became === "done") return finish(asked);
    if (became === "pending") return again("Your PC still has to take the answer you sent before. Wait a moment.");
  }
  let result, content, print = "";
  try {
    content = await lock(given, asked.reply, read, spoken ? new Uint8Array(await spoken.arrayBuffer()) : null); print = await mark(content);
    await noteQuestion(asked.reply.id, { sent: print }); asked.sent = print;
    result = await send(content, asked.reply, key, asked.sha);
  } catch (error) { result = error instanceof RangeError ? "long" : "offline"; }
  if (result === "sent" || result === "again") {
    await keepGitHubKey(key);
    if (typed) { el("githubKey").value = ""; el("githubBox").hidden = true; }
    if (!spoken || result === "again") await dropQuestion(asked.reply.id); // A clip in which nothing is heard can be sent once more.
    const close = () => {
      settled = true; busy = false;
      drafts.delete(asked.reply.id);
      const words = spoken ? "\ud83c\udfa4 voice clip" : given.map((a, i) => [...a.p.map(n => asked.asks[i].o[n]), a.t].filter(Boolean).join(", ")).join("\n");
      if (wrote) say("claude", wrote);
      say("you", words);
      dropClip().catch(() => {}); el("asks").replaceChildren(); el("asks").hidden = el("sendButton").hidden = el("voice").hidden = true;
      showMore().catch(() => {});
    };
    if (mineStill() && !spoken) close();
    if (mineStill()) note(result === "again" ? "This question already has an answer. An earlier try may have arrived." : spoken ? "Sent. Your PC is listening to it\u2026" : "Sent. Waiting for your PC\u2026");
    if (result === "again") { if (mineStill() && spoken) close(); return; }
    const there = await taken(print, asked.reply, key, spoken ? 200 : 40);
    if (there && !there.ok) { asked.sha = there.sha; asked.sent = ""; await noteQuestion(asked.reply.id, { sha: there.sha, sent: "" }); return again(UNHEARD); }
    if (spoken) { await dropQuestion(asked.reply.id); if (mineStill()) close(); }
    if (!mineStill()) return;
    if (there && spoken) el("log").lastChild.lastChild.textContent = "\ud83c\udfa4 " + there.heard;
    note(there ? "Claude has it. The reply comes here, or as an alert." : "Sent, but your PC has not confirmed it. It may be off, or the question is settled already.");
    return;
  }
  if (result === "signedout" && !typed) await keepGitHubKey(null);
  if (result === "signedout" || result === "key") {
    if (mineStill()) el("githubBox").hidden = false;
    return again("GitHub did not accept the key just now. Try again, or paste one that may read and write the contents of " + asked.reply.repo + ".");
  }
  again(result === "unsure" ? "That did not get through. An earlier try may have arrived. Try again to find out." : result === "long" ? "That is too long. Shorten it a little." : result === "offline" ? "No reply from GitHub. Your answer may have arrived anyway. Try again to find out." : "That did not work. Try again in a moment.");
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
el("recordButton").addEventListener("click", () => recordOrStop().catch(failed));
el("dropButton").addEventListener("click", () => dropClip().catch(failed));
el("moreButton").addEventListener("click", () => nextQuestion().catch(failed));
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
navigator.serviceWorker && navigator.serviceWorker.addEventListener && navigator.serviceWorker.addEventListener("message", event => (event.data && event.data.arrived ? arrived(event.data.arrived) : showAlert()).catch(failed));
document.addEventListener("visibilitychange", () => { if (!document.hidden) showAlert().catch(failed); else if (recording) recording.stop(); });
showAlert().catch(() => {}).then(start).catch(failed);
