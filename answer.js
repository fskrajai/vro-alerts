// Sends the owner's answer back to the PC. phone_answers.py is the other side.
// The answer is locked with AES-256-GCM under a key that came inside the quantum-safe alert and belongs to this one question.
// It is left in the owner's private GitHub repository, which cannot read it. The GitHub key on this iPhone reaches only that repository.
const API = "https://api.github.com";
const PLAIN = 3072; // Every answer is filled up to this length, so its size says nothing.

export const isGitHubKey = text => /^github_pat_[A-Za-z0-9_]{40,220}$/.test(text);

const bytes = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/").replace(/\s/g, "")), c => c.charCodeAt(0));
const keyOf = (reply, use) => crypto.subtle.importKey("raw", bytes(reply.key), "AES-GCM", false, [use]);
const about = (what, reply, more = "") => new TextEncoder().encode(`Vro ${what} 1|${reply.id}${more}`);

export async function lock(answers, reply) {
  const text = new TextEncoder().encode(JSON.stringify({ a: answers }));
  if (text.length > PLAIN) throw new RangeError("too long");
  const plain = new Uint8Array(PLAIN).fill(32); // JSON may end in spaces.
  plain.set(text);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: about("answer", reply) }, await keyOf(reply, "encrypt"), plain));
  const whole = new Uint8Array(13 + sealed.length);
  whole[0] = 1; whole.set(iv, 1); whole.set(sealed, 13);
  return btoa(btoa(String.fromCharCode(...whole))); // Text inside: GitHub changes small files of bytes. The outer one is how GitHub takes any file.
}

function call(method, reply, githubKey, body) {
  return fetch(`${API}/repos/${reply.repo}/contents/${reply.id}`, {
    method, body: body && JSON.stringify(body), cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    headers: { Authorization: "Bearer " + githubKey, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }
  });
}
const rest = ms => new Promise(done => setTimeout(done, ms));

// Returns "sent", "signedout" (the key is not valid any more), "key" (it may not do this), "again" (already answered) or "failed".
export async function send(content, reply, githubKey) {
  const who = { name: "Vro", email: "vro@localhost.invalid" };
  for (let round = 0; round < 4; round++) {
    const said = await call("PUT", reply, githubKey, { message: "answer", content, committer: who, author: who }), status = said.status;
    if (status === 201) return "sent";
    if (status === 401) return "signedout";
    if (status === 403 || status === 404) return "key";
    if (status === 422) return /sha/.test((await said.json().catch(() => ({}))).message) ? "again" : "failed"; // There is a file with this name already.
    if (status !== 409) return "failed"; // 409: the PC changed something at the same moment.
    await rest(700 * (round + 1));
  }
  return "failed";
}

// The PC puts a receipt in the place of the answer. It is locked with the key of the question, so only that PC can have made it,
// and tied to this very answer.
export async function taken(content, reply, githubKey, seconds = 40) {
  const print = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(content)))].map(b => b.toString(16).padStart(2, "0")).join("");
  for (let waited = 0; waited < seconds; waited += 2) {
    await rest(2000);
    try {
      const data = bytes(new TextDecoder().decode(bytes((await (await call("GET", reply, githubKey)).json()).content)));
      if (data[0] !== 2) continue;
      const said = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(1, 13), additionalData: about("taken", reply, "|" + print) }, await keyOf(reply, "decrypt"), data.slice(13));
      if (new TextDecoder().decode(said) === "taken") return true;
    } catch (error) { /* Not there yet, or not from the PC. */ }
  }
  return false;
}
