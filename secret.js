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
export const load = () => box("readonly", keys => keys.get("phone"));
export const save = value => box("readwrite", keys => keys.put(value, "phone"));

// The alert that was tapped, until the page has shown it.
export const keepAlert = value => box("readwrite", keys => keys.put(value, "alert"));
export async function takeAlert() {
  const alert = await box("readonly", keys => keys.get("alert"));
  if (alert) await box("readwrite", keys => keys.delete("alert"));
  return alert;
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
