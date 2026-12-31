// Sends the owner's answer back to the PC. phone_answers.py is the other side.
// The answer is locked with AES-256-GCM under a key that came inside the quantum-safe alert and belongs to this one question.
// It is left in the owner's private GitHub repository, which cannot read it. The GitHub key on this iPhone reaches only that repository.
const API = "https://api.github.com";
const PLAIN = 3072; // Every answer is filled up to this length, so its size says nothing.
const ROOMS = [131072, 262144, 524288]; // A voice clip is filled up to one of these.

export const isGitHubKey = text => /^github_pat_[A-Za-z0-9_]{40,220}$/.test(text);

const bytes = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/").replace(/\s/g, "")), c => c.charCodeAt(0));
const keyOf = (reply, use) => crypto.subtle.importKey("raw", bytes(reply.key), "AES-GCM", false, [use]);
const about = (what, reply, more = "") => new TextEncoder().encode(`Vro ${what}|${reply.id}${more}`);
const text64 = data => { let out = ""; for (let i = 0; i < data.length; i += 30000) out += btoa(String.fromCharCode(...data.subarray(i, i + 30000))); return out; }; // 30000 can be divided by three, so the parts fit together.
async function open(content, kind, reply, what, more) {
  const data = bytes(new TextDecoder().decode(bytes(content)));
  if (data[0] !== kind) throw new Error("something else");
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(1, 13), additionalData: about(what, reply, more) }, await keyOf(reply, "decrypt"), data.slice(13))));
}

// read: whether the owner had the whole reply of Claude in front of them. clip: a voice clip as bytes.
export async function lock(answers, reply, read = false, clip = null) {
  const text = new TextEncoder().encode(JSON.stringify({ a: answers, r: read, v: clip ? clip.length : 0 })), room = clip ? ROOMS.find(r => clip.length <= r) : 0;
  if (text.length > PLAIN || room === undefined) throw new RangeError("too long");
  const plain = new Uint8Array(PLAIN + room);
  plain.fill(32, 0, PLAIN); // JSON may end in spaces.
  plain.set(text);
  if (clip) plain.set(clip, PLAIN);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: about("answer 1", reply) }, await keyOf(reply, "encrypt"), plain));
  const whole = new Uint8Array(13 + sealed.length);
  whole[0] = 1; whole.set(iv, 1); whole.set(sealed, 13);
  return btoa(text64(whole)); // Text inside: GitHub changes small files of bytes. The outer one is how GitHub takes any file.
}

function call(method, reply, githubKey, body, id = reply.id) {
  return fetch(`${API}/repos/${reply.repo}/contents/${id}`, {
    method, body: body && JSON.stringify(body), cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    headers: { Authorization: "Bearer " + githubKey, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }
  });
}
const rest = ms => new Promise(done => setTimeout(done, ms));

// Returns "sent", "signedout" (the key is not valid any more), "key" (it may not do this), "again" (already answered), "unsure" (something else took its place) or "failed".
// sha: the version to replace, when the PC heard nothing in the clip before.
export async function send(content, reply, githubKey, sha) {
  const who = { name: "Vro", email: "vro@localhost.invalid" };
  for (let round = 0; round < 4; round++) {
    const said = await call("PUT", reply, githubKey, { message: "answer", content, committer: who, author: who, ...(sha ? { sha } : {}) }), status = said.status;
    if (status === 201 || status === 200) return "sent";
    if (status === 401) return "signedout";
    if (status === 403 || status === 404) return "key";
    if (status === 422) return /sha/.test((await said.json().catch(() => ({}))).message) ? "again" : "failed"; // There is a file with this name already.
    if (status !== 409) return "failed"; // 409: the PC changed something at the same moment.
    await rest(700 * (round + 1));
  }
  return "unsure";
}

// The PC puts a receipt in the place of the answer. It is locked with the key of the question, so only that PC can have made it,
// and tied to this very answer. Returns null without one, otherwise { ok, heard, sha }. ok is false when the PC heard no words in a clip.
export const mark = async content => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(content)))].map(b => b.toString(16).padStart(2, "0")).join("");
export async function taken(print, reply, githubKey, seconds = 40) {
  for (let waited = 0; waited < seconds; waited += 2) {
    if (seconds > 2) await rest(2000);
    try {
      const file = await (await call("GET", reply, githubKey)).json(), said = await open(file.content, 2, reply, "taken 2", "|" + print);
      return { ok: said.ok === true, heard: String(said.heard || ""), sha: String(file.sha) };
    } catch (error) { /* Not there yet, or not from the PC. */ }
  }
  return null;
}

// The version of what is in the place of the answer now, or "" when nothing is.
export async function version(reply, githubKey) {
  const said = await call("GET", reply, githubKey);
  if (said.status === 404) return "";
  if (said.status !== 200) throw new Error("no reply");
  return String((await said.json()).sha);
}

// What Claude wrote, whole or as much of its end as fits. The PC left it in the letter box under the key of this question.
export async function letter(reply, githubKey) {
  const said = await call("GET", reply, githubKey, undefined, reply.read);
  if (said.status !== 200) throw new Error("no letter");
  const { t, cut } = await open((await said.json()).content, 3, reply, "letter 1", "|" + reply.read);
  return { text: String(t), whole: cut === false };
}
