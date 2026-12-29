// The call screen. It holds one key for this phone, given after the code from Telegram. Everything else stays in the cloud.
const CLOUD = "https://uamcausuvpfbydznqauh.supabase.co/functions/v1/phone-call";
const LIVE = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"; // the door for one-time tokens
const HELLO = "[The owner has just called you from their iPhone. Pick up like a close friend would, in a few words, and wait.]";
const VERSION = "20"; // the same as in version.txt and in the links of index.html
const NEARER = { 2: [1.045, 1], 3: [1.065, 1.7] }; // how much faster, how much of the colour below: the same numbers as in telegram-webhook
const SHAPE_AT = [110, 190, 270, 460, 650, 950, 1140, 1640, 2350, 2820, 3380, 4040, 4840, 5800, 7000, 9000, 12000];
const SHAPE_BY = [1.1, 0.3, -1.0, 0.6, 0.0, 1.6, 2.3, 2.6, 3.3, 2.7, 1.6, 0.1, -1.6, -3.0, -3.0, -1.5, 0.0];
const onHome = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const $ = (id) => document.getElementById(id);

const store = {
  get: () => { try { return JSON.parse(localStorage.getItem("elena") || "null"); } catch { return null; } },
  set: (v) => { try { v ? localStorage.setItem("elena", JSON.stringify(v)) : localStorage.removeItem("elena"); } catch { /* private mode */ } },
};
let keys = store.get();
let call = null;
let connecting = false;

async function cloud(body, ms = 110_000) {
  const r = await fetch(CLOUD, { method: "POST", headers: { "Content-Type": "application/json", ...(keys ? { Authorization: `Bearer ${keys.call}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const data = await r.json().catch(() => ({}));
  if (r.ok) return data;
  if (data.error === "not_connected") { keys = null; store.set(null); }
  throw Object.assign(new Error(data.error || "failed"), { code: data.error || "failed" });
}

function say(status) { $("status").textContent = status; }
function show(name) { for (const id of ["install", "connect", "home", "incoming", "talk"]) $(id).hidden = id !== name; }
function rest(message) {
  document.body.dataset.state = "idle";
  delete document.body.dataset.mood;
  $("light").style.setProperty("--level", 0);
  $("caption").textContent = "";
  show(keys ? "home" : "connect");
  say(message ?? (keys ? "مستنياك" : "نتوصل مرة واحدة بس، بكود على تليجرام"));
}

const toB64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const spoken = (said) => said.replace(/<[^>]*>?|\{[^}]*\}?/g, ""); // "<no speech>{pause}" is a silence written down
const levelOf = (pcm) => { let sum = 0; for (const x of pcm) sum += x * x; return Math.sqrt(sum / (pcm.length || 1)) / 32768; };

// She may hang up only on words like these. "وقفيها الأسبوع ده", about a reminder, once ended the talk.
const OVER = /شكر|ثانك|ميرسي|متشكر|باي|سلام|خلاص|كفاي(?![ةه]?\s+(?:ال)?(?:لعب|[أا]غان|مزيكا|غنا|هزار|نكش|تنمر|مذاكر|[أا]سئل|فوازير|شغل))|كفا(?!ء|ي)|تصبح|نوم|[أاه]نام|بعدين|نكمل بكر|(?:[إاأ]?قفل|سكر|سيب)[يى]|هقفل|هسيب|همشي|ماشي(?:ة)? دلوقتي|روحي (?!قلبي)|[إا]نهي|وقفي(?!ها|ه(?=\s|$)|هم|\s+(?!كلام|بق[ىا]|خلاص|كده|شوي))|اسكتي|أشوفك|اشوفك|نتكلم تاني|في رعاي|thank|thx|bye|night|enough|that'?s all|that is all|later|done|stop|go to sleep|see you|talk to you|gotta go|have to go|close|end|hang up|gracias|adi[oó]s|hasta|chao|chau/i;

// While she speaks only a voice reaches her. A knock, a cough or the rest of her own voice from the speaker made Gemini stop her
// in the middle of a sentence, and she went on from another place (a call of 29 Dec). The same way as Over in elena_live.py, in pieces of 40 ms.
class Over {
  constructor() {
    this.floor = 0.004;
    this.least = 0.012; // quieter than this is no one speaking to her
    this.echo = 0.05; // how much of her own voice comes back through the microphone
    this.ring = [];
    this.loud = [];
    this.open = 0;
    this.voiceAt = 0;
    this.met = 0; // the first moments of her voice only show how much of it comes back in this room
  }
  // her: how loud she has just been. null when she is silent. Gives the pieces to send; an empty list means silence.
  feed(pcm, level, her) {
    const over = her !== null;
    const mark = over ? Math.min(0.12, Math.max(this.least, this.floor * 3, this.echo * her * 2.2)) : Math.max(0.0045, this.floor * 3);
    const voiced = level > mark;
    if (level < this.floor) this.floor += (level - this.floor) * 0.2;
    else if (!voiced) this.floor += (level - this.floor) * 0.004;
    if (!over) {
      if (voiced) this.voiceAt = Date.now();
      this.ring = [];
      this.loud = [];
      this.open = voiced ? 6 : 0; // she may begin in the middle of their word
      return [pcm];
    }
    if (!this.open && her > 0.02) {
      const back = Math.min(0.6, level / her), first = this.met < 20;
      this.echo += (back - this.echo) * (back > this.echo ? (first ? 0.4 : 0.05) : 0.01);
      if (first) { this.met++; this.ring = []; return []; }
    }
    this.loud = [...this.loud, voiced].slice(-6);
    if (voiced && (this.open || this.loud.filter(Boolean).length >= 4)) {
      if (!this.open) this.opened = Date.now();
      this.open = 7;
    }
    if (this.open) {
      if (voiced) this.voiceAt = Date.now();
      this.open--;
      const whole = [...this.ring, pcm];
      this.ring = [];
      return whole;
    }
    this.ring = [...this.ring, pcm].slice(-10); // what came before it was surely a voice goes along, so no word loses its beginning
    return [];
  }
  // It let something through and no words were in it: from now on it wants more.
  nothing() {
    this.least = Math.min(0.03, this.least * 1.4);
    this.echo = Math.min(0.6, this.echo * 1.5);
  }
}
const SILENCE = new ArrayBuffer(1280);

// How much of a recording is really sung: the share of the voiced time on notes of a third of a second and longer (held in elena_voices.py). Talking has none.
function held(pcm) {
  const rate = 12000, x = new Float32Array(pcm.length >> 1);
  for (let i = 0; i < x.length; i++) x[i] = (pcm[2 * i] + pcm[2 * i + 1]) / 2;
  const size = 960, hop = 240, low = 24, high = 80, same = new Float32Array(high + 2), frame = new Float32Array(size), pitch = [];
  const hann = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1)));
  const at = (lag) => { let sum = 0; for (let i = lag; i < size; i++) sum += frame[i] * frame[i - lag]; return sum; };
  for (let from = 0; from + size < x.length; from += hop) {
    for (let i = 0; i < size; i++) frame[i] = x[from + i] * hann[i];
    const power = at(0);
    if (Math.sqrt(power / size) < 250) { pitch.push(null); continue; }
    let best = low;
    for (let lag = low - 1; lag <= high + 1; lag++) { same[lag] = at(lag); if (lag >= low && lag <= high && same[lag] > same[best]) best = lag; }
    if (same[best] <= 0.35 * power) { pitch.push(null); continue; }
    const [a, b, c] = [same[best - 1], same[best], same[best + 1]], bend = a - 2 * b + c;
    pitch.push(12 * Math.log2(rate / (best + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0)) / 55));
  }
  const voiced = pitch.filter((p) => p !== null).length;
  let notes = 0, note = [];
  for (const p of [...pitch, null]) {
    if (p === null || (note.length && Math.abs(p - [...note].sort((a, b) => a - b)[note.length >> 1]) > 0.8)) {
      if (note.length >= 15) notes += note.length;
      note = p === null ? [] : [p];
    } else note.push(p);
  }
  return voiced > 25 ? notes / voiced : 0;
}
// Her song with each held note moved to its place in the song's own key: in_tune in elena_voices.py. A third of them lay beside it.
// Only played a trace faster or slower there, never more than a semitone, so the voice stays the same.
function inTune(pcm) {
  const RATE = 12000, HOP = 120, SIZE = 960, x = new Float32Array(pcm.length >> 1);
  for (let i = 0; i < x.length; i++) x[i] = (pcm[2 * i] + pcm[2 * i + 1]) / 2;
  const low = 17, high = 86, hann = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (SIZE - 1)));
  const like = (f, lag) => { let sum = 0; for (let i = lag; i < SIZE; i++) sum += f[i] * f[i - lag]; return sum; };
  const fade = Float32Array.from({ length: high + 4 }, (_, lag) => like(hann, lag) / like(hann, 0));
  const frame = new Float32Array(SIZE), same = new Float32Array(high + 4), pitch = [];
  for (let from = 0; from + SIZE < x.length; from += HOP) {
    for (let i = 0; i < SIZE; i++) frame[i] = x[from + i] * hann[i];
    const power = like(frame, 0);
    if (Math.sqrt(power / SIZE) < 250) { pitch.push(null); continue; }
    for (let lag = low - 2; lag < high + 3; lag++) same[lag] = like(frame, lag) / fade[lag];
    const top = (a, b) => { let best = a; for (let i = a; i <= b; i++) if (same[i] > same[best]) best = i; return best; };
    let lag = top(low, high);
    for (const part of [4, 3, 2]) { // an octave or more too low: the shorter wave fits nearly as well
      const near = Math.round(lag / part);
      if (near > low + 1 && same[top(near - 1, near + 1)] > 0.88 * same[lag]) { lag = top(near - 1, near + 1); break; }
    }
    if (same[lag] <= 0.45 * power) { pitch.push(null); continue; }
    const a = same[lag - 1], b = same[lag], c = same[lag + 1], bend = a - 2 * b + c;
    pitch.push(12 * Math.log2(RATE / (lag + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - c) / (2 * bend))) : 0)) / 55));
  }
  const middle = (list) => { const l = [...list].sort((a, b) => a - b); return l.length % 2 ? l[l.length >> 1] : (l[l.length / 2 - 1] + l[l.length / 2]) / 2; };
  const sung = [];
  let note = [];
  [...pitch, null].forEach((p, i) => {
    if (p === null || (note.length && Math.abs(p - middle(note.slice(-25))) > 0.8)) {
      if (note.length >= 10) sung.push({ from: i - note.length, long: note.length, high: middle(note) });
      note = p === null ? [] : [p];
    } else note.push(p);
  });
  if (sung.length < 4) return pcm;
  let best = { off: 9 };
  for (const scale of [[0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 11]]) for (let home = 0; home < 12; home += 0.1) {
    let off = 0, all = 0;
    const away = sung.map((n) => {
      let least = 9;
      for (const step of scale) { const d = (((n.high - home - step + 6) % 12) + 12) % 12 - 6; if (Math.abs(d) < Math.abs(least)) least = d; }
      const long = Math.min(n.long, 60);
      off += Math.abs(least) * long; all += long;
      return least;
    });
    if (off / all < best.off - 1e-9) best = { off: off / all, away };
  }
  const at = [], to = [];
  sung.forEach((n, i) => { const move = -Math.max(-1, Math.min(1, best.away[i])); at.push(n.from + 3, n.from + n.long - 3); to.push(move, move); });
  const curve = pitch.map((_, i) => {
    let k = 0;
    while (k < at.length && at[k] <= i) k++;
    return k === 0 ? to[0] : k === at.length ? to[k - 1] : to[k - 1] + (to[k] - to[k - 1]) * (i - at[k - 1]) / (at[k] - at[k - 1]);
  });
  const smooth = curve.map((_, i) => { let sum = 0; for (let k = -4; k <= 4; k++) sum += curve[Math.max(0, Math.min(curve.length - 1, i + k))]; return sum / 9; });
  const out = new Int16Array(Math.ceil(pcm.length * 1.07));
  let n = 0;
  for (let where = 1; where < pcm.length - 3 && n < out.length; n++) {
    const i = Math.floor(where), t = where - i, a = pcm[i - 1], b = pcm[i], c = pcm[i + 1], d = pcm[i + 2];
    out[n] = Math.max(-32768, Math.min(32767, b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))));
    const f = Math.max(0, Math.min(smooth.length - 1, (where - 960) / 240)), g = Math.floor(f);
    where += 2 ** ((smooth[g] + ((smooth[g + 1] ?? smooth[g]) - smooth[g]) * (f - g)) / 12);
  }
  return out.subarray(0, n);
}
const letters = (t) => t.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\p{L}\p{N}]/gu, "");

// One take of her song. heard gets what has come so far, piece after piece.
function songTake(token, setup, lines, heard) {
  return new Promise((done) => {
    const parts = [], ws = new WebSocket(`${LIVE}?access_token=${encodeURIComponent(token)}`);
    let said = "", quiet;
    const whole = () => {
      const pcm = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { pcm.set(p, at); at += p.length; }
      return { pcm, said };
    };
    const finish = () => {
      clearTimeout(limit); clearTimeout(quiet);
      ws.onclose = ws.onmessage = null; ws.close();
      done(whole());
    };
    const limit = setTimeout(finish, 30_000);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(JSON.stringify({ setup }));
    ws.onclose = finish;
    ws.onmessage = (e) => {
      const m = JSON.parse(typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data)), s = m.serverContent;
      if (m.setupComplete) ws.send(JSON.stringify({ realtimeInput: { text: `Sing only these lines, once:\n${lines}` } }));
      for (const p of s?.modelTurn?.parts ?? []) if (p.inlineData?.data) parts.push(new Int16Array(fromB64(p.inlineData.data).buffer));
      said += s?.outputTranscription?.text ?? "";
      if (s?.modelTurn && heard(whole, parts) === false) return finish();
      if (s?.generationComplete) quiet = setTimeout(finish, 1000);
      if (s?.turnComplete) finish();
    };
  });
}

class Call {
  constructor(ring) {
    this.ring = ring; // she called, and this is the answer
    this.sources = new Set();
    this.playAt = 0;
    this.heard = this.said = "";
    this.fails = 0;
    this.herTurn = false;
    this.over_her = new Over();
    this.lead = 0.08;
    this.told = { began: Date.now(), waits: [], cuts: 0, noise: 0, gaps: 0, lost: 0 }; // numbers only, for the log
    // Inside the tap, or iOS keeps the sound off.
    if (navigator.audioSession) navigator.audioSession.type = "play-and-record";
    this.audio = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
    this.audio.resume().catch(() => {});
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    if (this.over) return this.release();
    await this.sound();
    if (this.over) return this.release();
    this.stream.getAudioTracks()[0].onended = () => this.end("المايك وقف. كلمني تاني.");
    await this.audio.audioWorklet.addModule("worklet.js");
    if (this.over) return this.release();
    this.mic = new AudioWorkletNode(this.audio, "mic", { numberOfOutputs: 1 });
    this.mic.port.onmessage = (e) => this.onMic(e.data);
    this.audio.createMediaStreamSource(this.stream).connect(this.mic);
    this.mic.connect(this.audio.destination); // silent, but Safari runs only what is connected
    this.stayAwake();
    this.ticker = setInterval(() => this.tick(), 100);
    await this.connect();
  }

  // Opened by the side button or Siri there was no tap. Safari allows sound once the microphone is on; if not, one tap does it.
  async sound() {
    const audio = this.audio;
    const wake = () => audio.resume().catch(() => {});
    wake();
    if (audio.state === "running") return;
    const hint = setTimeout(() => say("دوس على الشاشة عشان تسمعها"), 800);
    document.addEventListener("pointerdown", wake);
    await new Promise((done) => {
      audio.onstatechange = () => { if (audio.state === "running" || audio.state === "closed") done(); };
      audio.onstatechange();
    });
    audio.onstatechange = null;
    document.removeEventListener("pointerdown", wake);
    clearTimeout(hint);
    if (!this.over) say("بتصل بيها...");
  }

  async stayAwake() {
    try { this.lock = await navigator.wakeLock?.request("screen"); } catch { /* the screen may lock */ }
    if (this.over) this.lock?.release().catch(() => {});
  }

  async connect() {
    this.ready = false;
    this.moving = false;
    const { token, setup, hello, beside, near } = await cloud({ op: "start", handle: this.handle, ring: this.ring }, 25_000);
    this.beside = beside;
    this.shape(NEARER[near]);
    this.ring = undefined;
    this.hello ??= hello;
    if (this.over) return;
    const ws = this.ws = new WebSocket(`${LIVE}?access_token=${encodeURIComponent(token)}`);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(JSON.stringify({ setup }));
    ws.onmessage = (e) => { if (ws === this.ws) this.onMessage(JSON.parse(typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data))); };
    ws.onclose = (e) => { if (ws === this.ws && !this.over) { this.report(`closed ${e.code} ${e.reason}`); this.again(); } };
    clearTimeout(this.slow);
    this.slow = setTimeout(() => { if (ws === this.ws && !this.ready && !this.over) { this.report("no answer to setup"); this.again(); } }, 12_000);
  }

  // There is no console on a phone: what went wrong goes to the function's log, without any words from the talk.
  report(what) { cloud({ op: "trouble", what: `${what}; ready ${this.ready}, try ${this.fails}, sound ${this.audio.state} ${this.audio.sampleRate}` }).catch(() => {}); }

  // Google closes the line every ten minutes or so, and the phone changes networks. The talk goes on where it was.
  async again() {
    const old = this.ws;
    this.ws = null;
    this.ready = false;
    this.herTurn = false;
    clearTimeout(this.slow);
    old?.close();
    if (++this.fails > 4) return this.end("الخط فصل. جرّب تكلمني تاني.");
    if (this.fails > 2) this.handle = undefined; // the saved place may be what is failing
    say("ثانية، برجعلك...");
    await new Promise((done) => setTimeout(done, (this.fails - 1) * 1000));
    if (this.over) return;
    try { await this.connect(); } catch (e) { if (!this.over) keys ? this.again() : this.end(); }
  }

  send(message) { if (this.ready && this.ws?.readyState === 1) this.ws.send(JSON.stringify(message)); }

  onMic({ pcm, level }) {
    this.micLevel = level;
    if (this.muted || (this.duet && (this.playing || this.herTurn))) return;
    const out = this.over_her.feed(pcm, level, this.playing ? this.herLevel() : null);
    for (const piece of out.length ? out : [SILENCE]) this.send({ realtimeInput: { audio: { data: toB64(piece), mimeType: "audio/pcm;rate=16000" } } });
    const opened = this.over_her.opened;
    if (opened && Date.now() - opened > 2500) {
      this.over_her.opened = 0;
      if (!this.heardAt || this.heardAt < opened) { this.told.noise++; this.over_her.nothing(); }
    }
  }

  // How loud she was in the last moments: what comes back from a room comes a little later.
  herLevel() {
    const now = this.audio.currentTime;
    this.lately = [...(this.lately ?? []), [...this.sources].find((p) => p.from <= now && now < p.from + p.long)?.level ?? 0].slice(-8);
    return Math.max(...this.lately);
  }

  onMessage(m) {
    if (m.setupComplete) {
      this.ready = true;
      clearTimeout(this.slow);
      say("");
      if (!this.greeted) { this.greeted = true; this.send({ realtimeInput: { text: this.hello ?? HELLO } }); }
      return;
    }
    if (m.sessionResumptionUpdate?.resumable) this.handle = m.sessionResumptionUpdate.newHandle;
    if (m.goAway) this.moving = true;
    const ear = m.voiceActivity ? JSON.stringify(m.voiceActivity) : "";
    // They speak over her: the note waits for the break a moment later. Without it she was without the hour and half herself after each break.
    if (ear.includes("START")) this.herTurn ? this.owed = true : this.note();
    else if (ear.includes("END")) this.owed = false;
    for (const c of m.toolCall?.functionCalls ?? []) { this.looking = true; this.tool(c); }
    const s = m.serverContent;
    if (!s) return;
    this.fails = 0;
    if (s.interrupted) {
      if (this.playing) this.told.cuts++;
      this.hush();
    }
    if (s.inputTranscription?.text && this.song && !this.duet) { this.song = false; this.hush(); } // a word from them ends the song
    if (s.inputTranscription?.text) { this.heard += s.inputTranscription.text; this.heardAt = Date.now(); }
    if (s.outputTranscription?.text) {
      this.said += s.outputTranscription.text;
      $("caption").textContent = spoken(this.said).slice(-170);
    }
    for (const p of s.modelTurn?.parts ?? []) if (p.inlineData?.data) {
      const wait = Date.now() - this.over_her.voiceAt;
      if (!this.herTurn && !this.playing && this.heardAt && wait < 20_000) this.told.waits.push(Math.round(wait / 100) / 10);
      this.song = false;
      this.play(p.inlineData.data);
      this.herTurn = true;
    }
    if (s.turnComplete || s.interrupted) {
      this.herTurn = this.noted = false;
      if (this.owed) {
        this.owed = false;
        if (Date.now() - this.over_her.voiceAt < 700) this.note(); // beside a noise alone she answered the note itself: how long since the exam, twice
      }
      const [user, reply] = [this.heard.trim(), spoken(this.said).trim()];
      this.heardLast = user || this.heardLast;
      this.heard = this.said = "";
      if (user && reply) cloud({ op: "save_turn", user, reply }).catch(() => {});
    }
  }

  // In a long call she copies her own last answers, each a little politer, and ends as an assistant. A word to herself beside theirs keeps her who she is.
  // Only when Gemini hears a voice begin: at any other moment it counts as words of theirs, and she answers it.
  note() {
    const b = this.beside;
    if (!b || this.noted || this.herTurn || this.playing || this.busy || this.ending || this.duet || this.reserved) return;
    this.noted = true;
    const one = (list) => list[Math.floor(Math.random() * list.length)];
    // The hour where he is: Gemini gives her a clock on UTC, three hours behind his.
    const clock = b.clock ? `\n${b.clock.say.replace("NOW", new Date(Date.now() + b.clock.ahead * 60_000).toISOString().slice(0, 16).replace("T", " "))}` : "";
    this.send({ realtimeInput: { text: b.base.replace("WAY", one(b.ways)).replace("LOW", one(b.low)) + clock } });
  }

  // The voice they chose: played a little faster and with other colours, as on the computers.
  shape(how) {
    this.faster = how?.[0] ?? 1;
    this.way?.disconnect();
    this.way = null;
    if (!how) return;
    const HALF = 64, RATE = 24000, rate = this.audio.sampleRate;
    const gain = (f) => {
      if (f <= SHAPE_AT[0]) return SHAPE_BY[0];
      const i = SHAPE_AT.findIndex((a) => a >= f);
      if (i < 0) return 0;
      const t = Math.log(f / SHAPE_AT[i - 1]) / Math.log(SHAPE_AT[i] / SHAPE_AT[i - 1]);
      return SHAPE_BY[i - 1] + (SHAPE_BY[i] - SHAPE_BY[i - 1]) * t;
    };
    const loud = Array.from({ length: 513 }, (_, k) => 10 ** (gain(k * RATE / 1024) * how[1] / 20));
    // The same filter as there, read off at this phone's own rate.
    const wide = Math.ceil(HALF * rate / RATE), buffer = this.audio.createBuffer(1, 2 * wide + 1, rate), taps = buffer.getChannelData(0);
    for (let n = -wide; n <= wide; n++) {
      const k = n * RATE / rate;
      if (Math.abs(k) >= HALF) continue;
      let sum = loud[0] + loud[512] * Math.cos(Math.PI * k);
      for (let j = 1; j < 512; j++) sum += 2 * loud[j] * Math.cos(2 * Math.PI * j * k / 1024);
      taps[n + wide] = sum / 1024 * (0.5 + 0.5 * Math.cos(Math.PI * k / HALF)) * RATE / rate;
    }
    this.way = this.audio.createConvolver();
    this.way.normalize = false;
    this.way.buffer = buffer;
    this.way.connect(this.audio.destination);
  }

  get playing() { return this.sources.size > 0; }

  play(sound) {
    const pcm = typeof sound === "string" ? new Int16Array(fromB64(sound).buffer) : sound;
    if (!pcm.length || this.over) return;
    const buffer = this.audio.createBuffer(1, pcm.length, 24000);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
    const node = this.audio.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = this.faster;
    node.connect(this.way ?? this.audio.destination);
    const now = this.audio.currentTime;
    if (this.playAt < now + 0.02) {
      if (this.herTurn && this.playAt && !this.looking) { // the net was late in the middle of her answer: from now on she keeps more in hand
        this.told.gaps++;
        this.told.lost += now - this.playAt;
        this.lead = Math.min(0.35, this.lead + 0.09);
      }
      this.looking = false;
      this.playAt = now + this.lead; // a little ahead, so a slow moment is not heard
    }
    node.start(this.playAt);
    const long = buffer.duration / this.faster;
    const piece = { node, from: this.playAt, long, level: levelOf(pcm) };
    this.playAt += long;
    this.sources.add(piece);
    node.onended = () => this.sources.delete(piece);
  }

  // The take that is really sung is the one they hear; two more when both came out spoken.
  async sing({ lines, feeling, with_them }) {
    lines = String(lines ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 8).join("\n").slice(0, 600);
    if (!lines) return "error: lines are the words to sing, one line under the other";
    if (this.making || (this.song && this.playing)) return "sung: a song of yours is on already. Say nothing until it ends";
    this.making = true;
    const asked = this.heard.trim() || this.heardLast, count = lines.split("\n").length, words = lines.split(/\s+/).map(letters).filter((w) => w.length > 2);
    const right = (said) => !letters(said) || words.some((w) => letters(said).includes(w)); // not a refusal, not other words
    const begin = () => {
      if (with_them) this.duet = true;
      this.song = true;
      this.looking = true;
      $("caption").textContent = lines;
      if (asked) cloud({ op: "save_turn", user: asked, reply: `♪ ${lines}` }).catch(() => {});
    };
    let best = { sung: 0 }, on = false;
    try {
      for (let round = 0; round < 2 && best.sung < 0.3 && !on && !this.over; round++) {
        const { tokens, setup } = await cloud({ op: "sing", feeling }, 20_000);
        const took = ({ pcm, said }) => {
          const seconds = pcm.length / 24000, sung = held(pcm);
          return on || !right(said) || seconds < 1.2 * count || seconds > 9 * count + 5 ? 0 : sung;
        };
        const takes = tokens.map((t) => songTake(t, setup, lines, () => !(this.over || on)).then((take) => {
          const sung = took(take);
          if (sung > best.sung) best = { sung, pcm: take.pcm };
          if (sung >= 0.35 && letters(take.said)) on = true; // the first whole one that is surely sung; the others stop
        }));
        await Promise.all(takes);
      }
    } finally { this.making = false; }
    if (best.sung < 0.12) return "not sung: the tune did not come out this time. Say so lightly in a few words, and try once more with shorter lines";
    for (let i = 0; this.playing && i < 60; i++) await new Promise((done) => setTimeout(done, 100)); // her own words before it end first
    if (this.over) return "sung";
    let song = best.pcm;
    try { song = inTune(song); } catch (e) { this.report(`tuning ${e.message}`); }
    begin();
    for (let at = 0; at < song.length; at += 4800) this.play(song.slice(at, at + 4800));
    return "sung: they hear it right now. Say nothing at all until they do";
  }

  hush() {
    for (const { node } of this.sources) { node.onended = null; node.stop(); }
    this.sources.clear();
    this.playAt = 0;
  }

  async tool({ id, name, args = {} }) {
    let result = "ok";
    let quiet = name === "set_mood" || name === "end_conversation";
    if (name === "set_mood") document.body.dataset.mood = args.mood;
    else if (name === "end_conversation") {
      for (let i = 0; i < 8 && !this.heard.trim(); i++) await new Promise((done) => setTimeout(done, 100)); // their words may come a moment after her decision
      if (OVER.test(this.heard || this.heardLast || "")) this.ending = Date.now();
      else result = "not ended: they did not thank you, stop or say goodbye. The talk stays open. Say nothing about this";
    }
    else if (name === "sing_together") {
      this.duet = Boolean(args.on);
      if (this.duet) result = "ok: now call sing with your line or two and with_them, no introduction and no question. If they were singing, come in right where they stopped; otherwise a first line or two.";
    } else if (name === "sing") {
      this.busy = (this.busy ?? 0) + 1;
      try { result = await this.sing(args); } catch { result = "not sung: the tune did not come out this time. Say so lightly in a few words"; }
      this.busy--;
      quiet = result.startsWith("sung");
      if (quiet) this.herTurn = false; // or, singing together, the microphone would stay closed after her line
    } else {
      this.busy = (this.busy ?? 0) + 1;
      try {
        if (/shutdown|restart|power/.test(args.action ?? "")) for (let i = 0; i < 8 && !this.heard.trim(); i++) await new Promise((done) => setTimeout(done, 100)); // their own words are the yes
        result = (await cloud({ op: "tool", name, args, said: this.heard || this.heardLast || "" })).text;
        if (name === "mode") this.reserved = args.name !== "off"; // a mode has a manner of its own
        if (name === "company") this.reserved = args.here !== false; // and so has she with others in the room
        if (name === "wake_me" && args.action === "set" && result.startsWith("saved")) alarmWaiting(true);
      } catch (e) { result = "error: the cloud did not answer"; }
      this.busy--;
    }
    this.send({ toolResponse: { functionResponses: [{ id, name, response: { result }, ...(quiet ? { scheduling: "SILENT" } : {}) }] } });
  }

  tick() {
    const now = this.audio.currentTime;
    const speaking = [...this.sources].find((p) => p.from <= now && now < p.from + p.long);
    const level = speaking ? speaking.level * 4 : this.muted ? 0 : (this.micLevel ?? 0) * 3;
    $("light").style.setProperty("--level", Math.min(1, level).toFixed(2));
    document.body.dataset.state = !this.ready || this.busy ? "wait" : "talk";
    const settled = !this.playing && !this.herTurn;
    if (this.ending && ((settled && Date.now() - this.ending > 800) || Date.now() - this.ending > 12_000)) return this.end();
    if (this.moving && settled && !this.busy) { this.moving = false; this.again(); }
  }

  back() {
    if (this.audio.state !== "running") this.audio.resume().catch(() => {});
    this.stayAwake();
    if (this.ready && this.ws?.readyState !== 1) this.again();
  }

  release() {
    this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.audio.close().catch(() => {});
    this.lock?.release().catch(() => {});
  }

  end(message) {
    if (this.over) return;
    this.over = true;
    if (this.greeted) {
      const t = this.told, o = this.over_her;
      this.report(`talk of ${Math.round((Date.now() - t.began) / 1000)} s: answers after ${t.waits.slice(-30).join(" ")} s; stopped ${t.cuts}, noise ${t.noise}, gaps ${t.gaps} of ${t.lost.toFixed(1)} s; room ${o.floor.toFixed(4)}, back ${o.echo.toFixed(3)}, least ${o.least.toFixed(3)}`);
    }
    clearInterval(this.ticker);
    clearTimeout(this.slow);
    this.ws?.close();
    this.hush();
    this.release();
    call = null;
    rest(message);
  }
}

function alarmWaiting(on) {
  try { on ? localStorage.setItem("elena-alarm", Date.now()) : localStorage.removeItem("elena-alarm"); } catch { /* no storage */ }
  $("alarm").hidden = !on;
}

const WHY = {
  NotAllowedError: "محتاجة إذن المايك. لو رفضته، اقفلني وافتحني تاني ودوس Allow.",
  NotFoundError: "مش لاقية مايك.",
  not_connected: "التليفون ده مش متوصل. ابعت كود جديد.",
};

async function talk(ring) {
  if (call) return;
  const mine = call = new Call(ring);
  show("talk");
  $("mute").setAttribute("aria-pressed", false);
  document.body.dataset.state = "wait";
  say("بتصل بيها...");
  try { await mine.start(); } catch (e) {
    mine.report(`start ${e.name}: ${e.message}`);
    mine.end(WHY[e.name] ?? WHY[e.code] ?? "مش عارفة أوصل دلوقتي. جرّب كمان شوية.");
  }
}
$("call").onclick = () => talk();
$("end").onclick = () => call?.end();
$("mute").onclick = () => {
  if (!call) return;
  call.muted = !call.muted;
  if (call.muted) call.send({ realtimeInput: { audioStreamEnd: true } });
  $("mute").setAttribute("aria-pressed", call.muted);
  say(call.muted ? "المايك مقفول" : "");
};

// Going to Telegram for the code can make iOS restart the page. The box for the code must still be there on the way back.
const CODE_LIVES = 10 * 60_000;
function codeSent(at) {
  try { at ? localStorage.setItem("elena-code", at) : localStorage.removeItem("elena-code"); } catch { /* no storage */ }
  $("form").hidden = !at;
  $("ask").textContent = at ? "ابعتي كود جديد" : "ابعتي الكود على تليجرام";
  $("ask").classList.toggle("quiet", Boolean(at));
}

$("ask").onclick = async () => {
  $("ask").disabled = true;
  try {
    await cloud({ op: "ask_code" }, 20_000);
    say("الكود وصلك على تليجرام");
    codeSent(Date.now());
    $("code").focus();
  } catch (e) {
    say(e.code === "wait" ? "لسه باعتة كود. استنى دقيقة." : e.code === "too_many" ? "كفاية أكواد النهارده. جرّب بكرة." : "الكود ما اتبعتش. جرّب تاني.");
    if (e.code === "wait") codeSent(Date.now());
  }
  setTimeout(() => { $("ask").disabled = false; }, 5000);
};
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const code = $("code").value.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).trim();
  if (connecting || keys) return; // the keyboard can send the form twice, and a code works once
  connecting = true;
  try {
    keys = await cloud({ op: "use_code", code }, 20_000);
    store.set(keys);
    codeSent(0);
    if (!store.get()) cloud({ op: "trouble", what: `the key was not kept; standalone ${onHome}` }).catch(() => {});
    navigator.storage?.persist?.().catch(() => {});
    $("code").value = "";
    rest("اتوصلنا. دوس الأخضر وكلمني.");
    offerCalls();
  } catch (err) { say(err.code === "wrong" ? "الكود غلط أو وقته عدى" : "النت بيقطع. جرّب تاني."); }
  connecting = false;
};

// ---------- she calls ----------

let calling = null;

// iOS keeps an open page for days. Each time it comes to the front it asks whether there is a newer one.
async function renew() {
  try {
    const latest = (await (await fetch(`version.txt?${Date.now()}`, { cache: "no-store" })).text()).trim();
    if (!/^\d+$/.test(latest) || Number(latest) <= Number(VERSION) || call || connecting || document.querySelector("dialog[open]")) return;
    if (new URLSearchParams(location.search).get("v") !== latest) location.replace(`./?v=${latest}`); // once, so a slow cache cannot make a loop
  } catch { /* no network: the next time */ }
}
async function lookForRing() {
  if (!keys || call) return;
  const { ring, missed } = await cloud({ op: "ringing", page: `v${VERSION}, home ${onHome}, push ${Boolean(pushing())}, ${window.Notification?.permission}` }, 10_000).catch(() => ({}));
  if (!ring || call || calling === ring) return;
  calling = ring;
  for (const d of document.querySelectorAll("dialog[open]")) d.close();
  show("incoming");
  document.body.dataset.state = "ring";
  say(missed ? "رنيت عليك ومردتش. نتكلم دلوقتي؟" : "بتتصل بيك");
}
$("answer").onclick = () => talk(calling);
$("decline").onclick = () => { cloud({ op: "decline", ring: calling }).catch(() => {}); rest(); };

const pushing = () => window.pushManager ?? null; // Safari 18.4 and later: no service worker needed
async function subscribe() {
  const { key } = await cloud({ op: "push_key" }, 15_000);
  const applicationServerKey = fromB64(key.replace(/-/g, "+").replace(/_/g, "/"));
  const s = await pushing().getSubscription() ?? await pushing().subscribe({ userVisibleOnly: true, applicationServerKey });
  await cloud({ op: "subscribe", subscription: s.toJSON() }, 15_000);
}
function offerCalls() {
  $("push").hidden = !(keys && onHome && pushing() && "Notification" in window && Notification.permission !== "granted");
}
$("push").onclick = async () => {
  if (await Notification.requestPermission() !== "granted") return say("افتح Settings، وبعدها Notifications، واسمح لإيلينا.");
  say("ثانية...");
  try {
    await subscribe();
    await cloud({ op: "try_ring" }, 15_000);
    offerCalls();
    say("هرن عليك دلوقتي تجربة. اقفل الشاشة واستنى.");
  } catch (e) {
    say("ما ظبطتش. جرّب تاني.");
    cloud({ op: "trouble", what: `notifications ${e.name}: ${e.message}` }).catch(() => {});
  }
};

const link = (extra) => `${CLOUD}?alarm=${keys.alarm}${extra}`;
async function copy(button, value) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(value); button.textContent = "اتنسخ"; } catch { button.textContent = "ما اتنسخش"; }
  setTimeout(() => { button.textContent = label; }, 1800);
}
for (const b of document.querySelectorAll(".alarms")) b.onclick = () => $("sheet").showModal();
for (const b of document.querySelectorAll("[data-send]")) b.onclick = async () => {
  const label = b.textContent;
  b.disabled = true;
  b.textContent = "ثانية...";
  try {
    await cloud({ op: "send_links", alarm: keys.alarm, what: b.dataset.send, place: $("place").value }, 20_000);
    b.textContent = "وصلك على تليجرام";
  } catch { b.textContent = "ما اتبعتش. جرّب تاني."; }
  setTimeout(() => { b.disabled = false; b.textContent = label; }, 4000);
};
$("close").onclick = () => $("sheet").close();
$("copy-get").onclick = (e) => copy(e.currentTarget, link(""));
$("copy-done").onclick = (e) => copy(e.currentTarget, link("&done=1"));
$("alarm").onclick = () => setTimeout(() => alarmWaiting(false), 1500);
$("skip").onclick = () => rest();

// ---------- the control page ----------

const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const DEVICE = { laptop: "اللابتوب", pc: "البيسي" };
const PLACE = { home: "البيت", uni: "الجامعة", work: "الشغل", gym: "الجيم" };
const KIND = { wake: "صحيان", call: "مكالمة", letter: "رسالة مقفولة لنفسك في المستقبل", remind: "" };
const REPEAT = { none: "مرة واحدة", daily: "كل يوم", weekly: "كل أسبوع", monthly: "كل شهر", yearly: "كل سنة", "every 2 days": "كل يومين" };
const DAY = { sat: "السبت", sun: "الأحد", mon: "الاتنين", tue: "التلات", wed: "الأربع", thu: "الخميس", fri: "الجمعة" };
// "every 3 days" and "sun,tue" are set by talking with her.
const often = (r) => {
  if (REPEAT[r]) return REPEAT[r];
  if (r.startsWith("every")) { const n = parseInt(r.slice(6)); return `كل ${n.toLocaleString("ar-EG")} ${n < 11 ? "أيام" : "يوم"}`; }
  const days = r.split(","), not = Object.keys(DAY).filter((d) => !days.includes(d));
  return not.length === 1 ? `كل يوم ما عدا ${DAY[not[0]]}` : days.map((d) => DAY[d] ?? d).join(" و");
};
const PROBLEM = { past: "الوقت ده عدى.", gone: "دي مش موجودة خلاص. اقفل الصفحة وافتحها.", not_connected: WHY.not_connected };
// The time is already on the owner's clock, so it is shown as it is, whatever the phone's zone.
const when = (at) => new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long", ...(at.startsWith(String(new Date().getFullYear())) ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(new Date(`${at}Z`));

function item(text, detail, edit) {
  const row = el("li");
  const open = el("button", { type: "button", className: "line" }, el("span", { textContent: text, dir: "auto" }), ...(detail ? [el("small", { textContent: detail })] : []));
  open.onclick = () => { open.hidden = true; row.append(edit(row, open)); };
  row.append(open);
  return row;
}

// One editor for both lists. save and remove return a promise. Without save it can only be removed.
function editor({ row, open, text, extra = [], save, remove, removed }) {
  const box = el("textarea", { value: text, dir: "auto", rows: Math.min(6, 2 + Math.floor(text.length / 40)), maxLength: 500 });
  box.setAttribute("aria-label", "الكلام");
  const note = el("p", { className: "note" });
  note.setAttribute("role", "status");
  const close = () => { form.remove(); open.hidden = false; open.focus(); };
  const run = async (button, work, after) => {
    for (const b of buttons) b.disabled = true;
    note.textContent = "ثانية...";
    try { await work(); after(); } catch (e) { note.textContent = PROBLEM[e.code] ?? "ما اتحفظش. جرّب تاني."; }
    for (const b of buttons) b.disabled = false;
  };
  const keep = el("button", { type: "submit", textContent: "حفظ" });
  const cancel = el("button", { type: "button", className: "quiet", textContent: "رجوع", onclick: close });
  const drop = el("button", { type: "button", className: "quiet danger", textContent: "امسح" });
  let sure = false;
  drop.onclick = () => {
    if (!sure && !removed) { sure = true; drop.textContent = "متأكد؟ امسح"; return; }
    run(drop, remove, () => removed ? removed(row) : row.remove());
  };
  const buttons = save ? [keep, cancel, drop] : [cancel, drop];
  const form = el("form", { className: "edit" }, ...(save ? [box, ...extra] : []), el("div", { className: "row" }, ...buttons), note);
  form.onsubmit = (e) => { e.preventDefault(); run(keep, () => save(box.value.trim()), loadControl); };
  return form;
}

function factItem(f) {
  return item(f.fact, "", (row, open) => editor({
    row, open, text: f.fact,
    save: (fact) => cloud({ op: "set_fact", id: f.id, fact }, 20_000),
    remove: () => cloud({ op: "set_fact", id: f.id, removed: true }, 20_000),
    removed: () => {
      const back = el("button", { type: "button", className: "line", textContent: "نسيتها. دوس هنا لو عايز ترجّعها." });
      back.onclick = async () => {
        back.disabled = true;
        try { await cloud({ op: "set_fact", id: f.id, removed: false }, 20_000); row.replaceWith(factItem(f)); } catch { back.disabled = false; }
      };
      row.replaceChildren(back);
    },
  }));
}

function reminderItem(r) {
  const [way, place] = (r.place ?? "").split(":");
  const time = r.place ? `${way === "leave" ? "لما تخرج من" : "لما توصل"} ${PLACE[place]}` : when(r.at) + (r.repeat === "none" ? "" : `، ${often(r.repeat)}`);
  const title = [KIND[r.kind], r.text].filter(Boolean).join(": ");
  return item(title, time, (row, open) => {
    const at = el("input", { type: "datetime-local", value: r.at ?? "", required: true });
    at.setAttribute("aria-label", "الوقت");
    const repeat = el("select", {}, ...[...new Set([...Object.keys(REPEAT), r.repeat])].map((value) => el("option", { value, textContent: often(value) })));
    repeat.value = r.repeat;
    repeat.setAttribute("aria-label", "التكرار");
    return editor({
      row, open, text: r.text, extra: r.place ? [] : [at, repeat],
      save: r.kind === "letter" ? null : (text) => cloud({ op: "set_reminder", id: r.id, change: { text, ...(r.place ? {} : { at: at.value, repeat: repeat.value }) } }, 45_000),
      remove: () => cloud({ op: "set_reminder", id: r.id }, 45_000),
    });
  });
}

let facts = [];
function showFacts() {
  const words = $("find").value.trim().toLowerCase();
  const found = facts.filter((f) => f.fact.toLowerCase().includes(words));
  $("facts").replaceChildren(...(found.length ? found.map(factItem) : [el("li", { className: "none", textContent: words ? "مفيش حاجة بالكلمة دي." : "لسه مش فاكرة حاجة." })]));
}
$("find").oninput = showFacts;

async function loadControl() {
  $("control-status").textContent = "ثانية...";
  try {
    const c = await cloud({ op: "control" }, 20_000);
    facts = c.facts;
    $("devices").replaceChildren(...c.devices.map((d) => el("li", { className: d.online ? "on" : "" }, el("span", { textContent: DEVICE[d.name] }), el("small", { textContent: d.online ? "شغال" : d.seen ? `مقفول من ${when(d.seen)}` : "مقفول" }))));
    $("reminders").replaceChildren(...(c.reminders.length ? c.reminders.map(reminderItem) : [el("li", { className: "none", textContent: "مفيش تذكيرات." })]));
    showFacts();
    $("control-status").textContent = "دوس على أي حاجة تعدلها أو تمسحها.";
  } catch (e) { $("control-status").textContent = PROBLEM[e.code] ?? "مش عارفة أجيبها دلوقتي. اقفل وافتح تاني."; }
}
$("manage").onclick = () => { $("control").showModal(); loadControl(); };
$("control-close").onclick = () => { $("control").close(); if (!keys) rest(); };

document.addEventListener("visibilitychange", () => { if (!document.hidden) call ? call.back() : (lookForRing(), renew()); });
window.addEventListener("online", () => call?.back());

let waiting = 0;
try { waiting = Number(localStorage.getItem("elena-alarm")) || 0; } catch { /* no storage */ }
$("alarm").hidden = Date.now() - waiting > 12 * 3600_000;
rest();
let sent = 0;
try { sent = Number(localStorage.getItem("elena-code")) || 0; } catch { /* no storage */ }
const waitingForCode = !keys && Date.now() - sent < CODE_LIVES;
if (waitingForCode) { codeSent(sent); say("اكتب الكود اللي وصلك على تليجرام"); }
// A page in Safari and the same page on the Home Screen keep separate keys, so connect in the one that stays.
const phone = /iPhone|iPad/.test(navigator.userAgent);
// The side button and Siri open "?call" in Safari: straight into the call. The mark is taken off, so a reload does not call again.
const direct = new URLSearchParams(location.search).has("call");
if (direct) history.replaceState(null, "", "./");
if (direct && keys) talk();
if (phone && !keys && !onHome && !waitingForCode && !direct) { show("install"); say(""); }
offerCalls();
// Quietly again at each opening: iOS sometimes changes the address it sends notifications to.
if (keys && onHome && pushing() && window.Notification?.permission === "granted") {
  subscribe().catch((e) => { $("push").hidden = false; cloud({ op: "trouble", what: `subscribe ${e.name}: ${e.message}` }).catch(() => {}); });
}
lookForRing();
renew();
