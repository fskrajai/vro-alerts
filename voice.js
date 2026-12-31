// Records one voice clip. It stays in memory on this iPhone until it is sent, locked, or thrown away. The PC turns it into text.
export const MOST = 524288;  // Bytes. phone_answers.py takes no longer one.
const LONGEST = 120, KINDS = ["audio/mp4", "audio/webm;codecs=opus"];

export const canRecord = () => !!(self.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && KINDS.some(k => MediaRecorder.isTypeSupported(k)));

// tick(seconds) while it records. Returns stop(), which gives the clip as a Blob, and done, which resolves when it ends by itself.
export async function record(tick) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  try { return follow(stream, tick); } catch (error) { stream.getTracks().forEach(track => track.stop()); throw error; } // Never leaves the microphone on.
}
function follow(stream, tick) {
  const recorder = new MediaRecorder(stream, { mimeType: KINDS.find(k => MediaRecorder.isTypeSupported(k)), audioBitsPerSecond: 32000 });
  const parts = [], began = Date.now();
  let size = 0;
  const ended = new Promise(done => { recorder.onstop = recorder.onerror = () => { clearInterval(clock); stream.getTracks().forEach(track => track.stop()); done(new Blob(parts, { type: recorder.mimeType })); }; });
  const stop = () => { if (recorder.state !== "inactive") recorder.stop(); return ended; };
  recorder.ondataavailable = event => { if (event.data.size) { parts.push(event.data); size += event.data.size; } if (size > MOST - 48000) stop(); };
  recorder.start(1000);
  const clock = setInterval(() => { const seconds = Math.floor((Date.now() - began) / 1000); tick(seconds); if (seconds >= LONGEST) stop(); }, 250);
  tick(0);
  return { stop, ended };
}
