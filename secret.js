// The quantum-safe lock around each alert, inside the ordinary encryption of web push (which is not quantum-safe).
// ML-KEM-1024 (FIPS 203) agrees on a key for one alert, AES-256-GCM encrypts it. phone_push.py is the other side.
// The secret half is made on this iPhone and never leaves it. The link code holds only the public half and "mix",
// a random value that goes into every key, so an alert can come only from a PC that has the code.
import { ml_kem1024 } from "./noble-ml-kem.js";

export const b64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const raw = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

function box(mode, work) {
  return new Promise((done, failed) => {
    const open = indexedDB.open("vro", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => failed(open.error);
    open.onsuccess = () => {
      const task = open.result.transaction("keys", mode);
      const request = work(task.objectStore("keys"));
      task.oncomplete = () => { open.result.close(); done(request.result); };
      task.onerror = task.onabort = () => { open.result.close(); failed(task.error); };
    };
  });
}
// Reads and replaces in one step, so nothing that is stored in between gets lost. Returns what was there.
function change(name, turn) {
  let before;
  return box("readwrite", keys => {
    const request = keys.get(name);
    request.onsuccess = () => { before = request.result; keys.put(turn(before), name); };
    return request;
  }).then(() => before);
}
export const load = () => box("readonly", keys => keys.get("phone"));
export const save = value => box("readwrite", keys => keys.put(value, "phone"));

// The alert that was tapped, until the page has shown it.
export const keepAlert = value => box("readwrite", keys => keys.put(value, "alert"));
export const takeAlert = () => change("alert", () => null);

// A question stays until it is answered or twelve hours old. After that its key opens nothing on the PC any more.
const LASTS = 12 * 3600 * 1000;
const open = list => (list || []).filter(q => Date.now() - q.at < LASTS);
// first: the one to show now. Otherwise it waits behind the one that is on the screen.
export async function keepQuestion(value, first = true) {
  if ((await box("readonly", keys => keys.get("answered")) || []).includes(value.reply.id)) return false; // Its alert was tapped once more.
  await change("questions", list => { const old = open(list).find(q => q.reply.id === value.reply.id), rest = open(list).filter(q => q !== old); value = { ...old, ...value }; return (first ? [value, ...rest] : [...rest.slice(0, 1), value, ...rest.slice(1)]).slice(0, 5); });
  return true;
}
// What happened to it: sent, the mark of the clip that is on its way, and sha, the version that a new answer has to replace.
export const noteQuestion = (id, more) => change("questions", list => open(list).map(q => q.reply.id === id ? { ...q, ...more } : q));
export async function dropQuestion(id) {
  await change("answered", list => [id, ...(list || [])].slice(0, 30));
  await change("questions", list => open(list).filter(q => q.reply.id !== id));
}
export const questions = async () => open(await box("readonly", keys => keys.get("questions")));
export const waiting = async () => (await questions()).length;
// The one that was tapped last.
export const question = async () => open(await change("questions", open))[0] || null;

// The GitHub key for the letter box. It never leaves this iPhone except to GitHub.
export const githubKey = () => box("readonly", keys => keys.get("github"));
export const keepGitHubKey = value => box("readwrite", keys => value ? keys.put(value, "github") : keys.delete("github"));

// What an alert may hold for an answer. Anything odd counts as no question.
export function answerable(alert) {
  const { reply, asks } = alert || {};
  const good = reply && /^[A-Za-z0-9_-]{22}$/.test(reply.id) && /^[A-Za-z0-9_-]{43}$/.test(reply.key) && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_-]{1,80}$/.test(reply.repo) && (reply.read == null || /^[A-Za-z0-9_-]{22}$/.test(reply.read))
    && Array.isArray(asks) && asks.length >= 1 && asks.length <= 4
    && asks.every(a => a && typeof a.q === "string" && Array.isArray(a.o) && a.o.length <= 6 && a.o.every(o => typeof o === "string")
      && (a.d == null || Array.isArray(a.d) && a.d.length === a.o.length && a.d.every(d => typeof d === "string")));
  return good ? { reply: { id: reply.id, key: reply.key, repo: reply.repo, read: reply.read || null }, chat: String(alert.chat || ""), tag: /^[\w-]{1,12}$/.test(alert.tag || "") ? alert.tag : "", asks: asks.map(a => ({ q: a.q, c: String(a.c || ""), o: a.o, d: a.d || null, m: a.m === true, n: a.n === true })) } : null;
}

export async function mine() {
  let kept = await load();
  if (!kept) {
    kept = { seed: crypto.getRandomValues(new Uint8Array(64)), mix: crypto.getRandomValues(new Uint8Array(32)) };
    await save(kept);
  }
  return kept;
}
export const publicKey = kept => ml_kem1024.keygen(kept.seed).publicKey;

const LOCK = 1568; // Bytes of an ML-KEM-1024 ciphertext.
export async function read(buffer) {
  const data = new Uint8Array(buffer), kept = await load();
  if (!kept || data[0] !== 2 || data.length < 1 + LOCK + 16) throw new Error("not for this phone");
  const lock = data.slice(1, 1 + LOCK);
  const shared = ml_kem1024.decapsulate(lock, ml_kem1024.keygen(kept.seed).secretKey);
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: kept.mix, info: new TextEncoder().encode("Vro alert 2") },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  // Each key is used once, so the counter may start at zero every time.
  const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(12), additionalData: lock }, key, data.slice(1 + LOCK));
  return JSON.parse(new TextDecoder().decode(text));
}
