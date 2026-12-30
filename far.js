// Her Egyptian voice in a call on the phone, made by the graphics card of the PC. The other end is elena_far_voice.py, which knows this
// phone as "the laptop": both meet in a room of the owner's own Supabase project, and all that is said there is locked with keys for this
// one room. While the PC is off, plays or is too slow, she goes on in her usual voice, as on the computers.
const RATE = 24000, PIECE = 30_000; // larger messages were stuck in the room

// ---------- locking: as in elena_far_voice.py ----------

const STEPS = [0x1, 0, 0x8082, 0, 0x808a, 0x80000000, 0x80008000, 0x80000000, 0x808b, 0, 0x80000001, 0, 0x80008081, 0x80000000, 0x8009, 0x80000000, 0x8a, 0, 0x88, 0, 0x80008009, 0, 0x8000000a, 0,
  0x8000808b, 0, 0x8b, 0x80000000, 0x8089, 0x80000000, 0x8003, 0x80000000, 0x8002, 0x80000000, 0x80, 0x80000000, 0x800a, 0, 0x8000000a, 0x80000000, 0x80008081, 0x80000000, 0x8080, 0x80000000, 0x80000001, 0, 0x80008008, 0x80000000];
const TURN = [1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44];
const LANE = [10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1];
const C = new Uint32Array(10);
function stir(s) { // Keccak-f[1600]; each lane is two halves, the low one first
  for (let round = 0; round < 24; round++) {
    for (let i = 0; i < 10; i++) C[i] = s[i] ^ s[i + 10] ^ s[i + 20] ^ s[i + 30] ^ s[i + 40];
    for (let x = 0; x < 10; x += 2) {
      const a = (x + 8) % 10, b = (x + 2) % 10, lo = C[a] ^ (C[b] << 1 | C[b + 1] >>> 31), hi = C[a + 1] ^ (C[b + 1] << 1 | C[b] >>> 31);
      for (let y = x; y < 50; y += 10) { s[y] ^= lo; s[y + 1] ^= hi; }
    }
    let lo = s[2], hi = s[3];
    for (let i = 0; i < 24; i++) {
      const to = LANE[i] * 2, n = TURN[i], a = n < 32 ? lo : hi, b = n < 32 ? hi : lo, k = n % 32, keptLo = s[to], keptHi = s[to + 1];
      s[to] = k ? a << k | b >>> 32 - k : a;
      s[to + 1] = k ? b << k | a >>> 32 - k : b;
      lo = keptLo; hi = keptHi;
    }
    for (let y = 0; y < 50; y += 10) {
      for (let i = 0; i < 10; i++) C[i] = s[y + i];
      for (let i = 0; i < 10; i++) s[y + i] = C[i] ^ ~C[(i + 2) % 10] & C[(i + 4) % 10];
    }
    s[0] ^= STEPS[round * 2]; s[1] ^= STEPS[round * 2 + 1];
  }
}
export function shake256(data, size) {
  const s = new Uint32Array(50), out = new Uint8Array(size), put = (i, b) => { s[i >> 2] ^= b << (i % 4) * 8; };
  let at = 0;
  for (const b of data) { put(at++, b); if (at === 136) { stir(s); at = 0; } }
  put(at, 0x1f); put(135, 0x80);
  stir(s);
  for (let i = 0, k = 0; i < size; i++, k++) {
    if (k === 136) { stir(s); k = 0; }
    out[i] = s[k >> 2] >>> (k % 4) * 8;
  }
  return out;
}
const joinedBytes = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const toB64 = (bytes) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8190) text += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190)));
  return text;
};
const fromB64 = (text) => { const raw = atob(text), out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; };
const words = new TextEncoder();
const mixed = (data, key, salt) => shake256(joinedBytes(words.encode("elena"), key, salt), data.length).map((b, i) => b ^ data[i]);
async function lock(what, { key, mark }, side) {
  const salt = crypto.getRandomValues(new Uint8Array(24)), body = mixed(words.encode(JSON.stringify(what)), key, salt);
  return toB64(joinedBytes(salt, new Uint8Array(await crypto.subtle.sign("HMAC", mark, joinedBytes(words.encode(side), salt, body))), body));
}
async function unlock(text, { key, mark }, side) {
  const raw = fromB64(text), salt = raw.subarray(0, 24), body = raw.subarray(56);
  if (raw.length < 58 || !await crypto.subtle.verify("HMAC", mark, raw.subarray(24, 56), joinedBytes(words.encode(side), salt, body))) throw new Error("not from the other device");
  return JSON.parse(new TextDecoder().decode(mixed(body, key, salt)));
}

// ---------- the sound on its way ----------

function wav(x) {
  const out = new DataView(new ArrayBuffer(44 + x.length * 2)), put = (at, s) => { for (let i = 0; i < 4; i++) out.setUint8(at + i, s.charCodeAt(i)); };
  put(0, "RIFF"); out.setUint32(4, 36 + x.length * 2, true); put(8, "WAVE"); put(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); put(36, "data"); out.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Uint8Array(out.buffer);
}
const decoded = async (bytes) => (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))).getChannelData(0);

// ---------- the line to the PC ----------

export class FarVoice {
  constructor(ask, open = decoded) {
    this.open = open;
    this.cloud = ask; // ask("line") => { room, key, mark, door }, ask("come", room) => { ok, why }
    this.up = false;
    this.got = new Map();
    this.took = [];
    this.piece = PIECE;
  }

  load() { return this.loading ??= this.meet().finally(() => { this.loading = null; }); }
  // Brings the PC into a new room and waits until the voice is ready there.
  async meet() {
    this.close();
    this.over = false;
    const { room, key, mark, door } = await this.cloud("line");
    this.keys = { key: fromB64(key), mark: await crypto.subtle.importKey("raw", fromB64(mark), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]) };
    if (this.over) return;
    this.topic = `realtime:elena-${room}`;
    this.last = this.count = 0;
    this.seen = new Set();
    this.sending = Promise.resolve();
    const ws = this.ws = new WebSocket(door), came = new Promise((done) => { this.came = done; });
    const joined = new Promise((done, fail) => {
      ws.onopen = () => this.put(this.topic, "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, private: false } });
      ws.onclose = (e) => { this.trace?.push(`closed ${e.code} ${e.reason}`); if (this.ws === ws) this.gone("the line was cut"); fail(new Error("the line was cut")); };
      ws.onmessage = (e) => {
        const said = JSON.parse(e.data);
        this.trace?.push(`${said.event} ${e.data.length}${said.event === "broadcast" ? "" : ` ${JSON.stringify(said.payload).slice(0, 160)}`}`);
        if (said.topic !== this.topic) return;
        if (said.event === "phx_reply") said.payload?.status === "ok" ? done() : fail(new Error(`the room did not open: ${JSON.stringify(said.payload?.response).slice(0, 120)}`));
        else if (said.event === "phx_close" || said.event === "phx_error") ws.close();
        else if (said.event === "broadcast") this.heard(said.payload?.payload?.x);
      };
    });
    await within(joined, 10_000, "no room");
    this.beat = setInterval(() => { this.put("phoenix", "heartbeat", {}); this.say({ do: "here" }).catch(() => {}); }, 20_000);
    const told = await this.cloud("come", room);
    if (!told.ok) throw new Error(told.why || "the PC could not be reached");
    await within(came, 25_000, "the PC did not come");
    if (!(await this.ask({ do: "load" }, 60_000)).turns) throw new Error("the voice there reads words and does not turn her sound");
    this.up = !this.over;
  }

  put(topic, event, payload) {
    if (this.ws?.readyState !== 1) throw new Error("no line to the PC");
    this.ws.send(JSON.stringify({ topic, event, payload, ref: String(++this.count), join_ref: "1" }));
  }
  // Into the room, locked and numbered, and in the order in which it was said.
  say(what, first) {
    const n = ++this.last, ws = this.ws;
    first?.(n);
    const said = this.sending.then(async () => {
      const x = await lock({ ...what, n }, this.keys, "laptop");
      if (ws === this.ws) this.put(this.topic, "broadcast", { type: "broadcast", event: "line", payload: { n, x } });
    });
    this.sending = said.catch(() => {});
    return said;
  }
  async heard(x) {
    let what;
    try { what = await unlock(String(x), this.keys, "pc"); } catch { return; }
    if (this.seen.has(what.n)) return; // said before: somebody plays it again
    this.seen.add(what.n);
    if (what.do === "came") return this.came();
    const one = this.got.get(what.to);
    if (!one) return;
    if (what.error) return one.fail(new Error(String(what.error).slice(0, 160)));
    if (!("part" in what)) return one.done(what);
    one.parts[what.part] = fromB64(what.sound);
    if (Object.keys(one.parts).length === what.of) one.done({ took: what.took, sound: joinedBytes(...Array.from({ length: what.of }, (_, i) => one.parts[i])) });
  }
  ask(what, ms) {
    let n;
    const answer = new Promise((done, fail) => { this.say(what, (number) => { n = number; this.got.set(n, { done, fail, parts: {} }); }).catch(fail); });
    return within(answer, ms, "too slow").finally(() => this.got.delete(n));
  }
  // A piece of her usual sound, heard in her Egyptian voice.
  async turn(x, ms) {
    const began = Date.now(), id = this.last + 0.5, all = wav(x);
    let at = 0;
    for (; all.length - at > this.piece; at += this.piece) this.say({ do: "part", id, sound: toB64(all.subarray(at, at + this.piece)) }).catch(() => {});
    const one = await this.ask({ do: "turn", id, sound: toB64(all.subarray(at)), wait: Math.round(ms / 10) / 100 }, ms), made = await this.open(one.sound);
    this.took.push([(Date.now() - began) / 1000, one.took ?? 0]);
    return made;
  }
  gone(why) {
    this.up = false;
    this.over = true;
    clearInterval(this.beat);
    for (const one of this.got.values()) one.fail(new Error(why));
    this.got.clear();
  }
  close() {
    const ws = this.ws;
    this.over = true;
    this.up = false;
    if (!ws) return;
    if (ws.readyState === 1) this.say({ do: "bye" }).catch(() => {}).finally(() => ws.close()); else ws.close();
    this.gone("closed");
    this.sending.finally(() => { if (this.ws === ws) this.ws = null; });
  }
}
function within(work, ms, why) {
  let clock;
  return Promise.race([work, new Promise((_, fail) => { clock = setTimeout(() => fail(new Error(why)), ms); })]).finally(() => clearTimeout(clock));
}

// ---------- her sound in pieces: as Pieces in elena_timbre.py ----------

const FIRST = 0.6, NEXT = 1.2, MOST = 3.1, BEFORE = 0.8, AHEAD = 0.12, JOIN = 0.03;
export class Pieces {
  constructor() { this.x = new Float32Array(0); this.at = this.cuts = 0; this.end = false; this.tail = null; }
  feed(more) {
    const x = new Float32Array(this.x.length + more.length);
    x.set(this.x); x.set(more, this.x.length);
    this.x = x;
  }
  get left() { return this.x.length > this.at; }
  cut() {
    const n = this.x.length - this.at, look = AHEAD * RATE, size = RATE / 100;
    if (n <= 0) return 0;
    const least = (this.cuts ? NEXT : FIRST) * RATE;
    if (n >= least + look) {
      const x = this.x.subarray(this.at, this.at + (MOST + 1) * RATE), sums = new Float64Array(x.length + 1), loud = [];
      for (let i = 0; i < x.length; i++) sums[i + 1] = sums[i] + x[i] * x[i];
      for (let i = 0; i < x.length; i += size) loud.push(Math.sqrt((sums[Math.min(x.length, i + 600)] - sums[Math.max(0, i - 600)]) / 1200));
      const calm = Math.max(0.004, 0.06 * loud.slice().sort((a, b) => a - b)[Math.floor(loud.length * 0.9)]);
      for (let i = Math.floor(least / size), to = Math.min(loud.length - Math.floor(look / size), MOST * 100) - 6; i < to; i++)
        if (loud.slice(i, i + 6).every((l) => l < calm)) return this.at + (i + 3) * size;
      if (n >= MOST * RATE + look) { // no rest for so long: at the quietest place
        let best = Math.floor(MOST * 60);
        for (let i = best; i < Math.floor(MOST * 100); i++) if (loud[i] < loud[best]) best = i;
        return this.at + best * size;
      }
    }
    return this.end && n <= MOST * RATE ? this.x.length : 0;
  }
  next() {
    const to = this.cut();
    if (!to) return null;
    const before = Math.max(0, this.at - BEFORE * RATE), piece = { x: this.x.slice(before, Math.min(this.x.length, to + AHEAD * RATE)), begins: this.at - before, ends: to - before, from: this.at };
    this.at = to;
    this.cuts++;
    return piece;
  }
  joined(made, { begins, ends }) {
    const out = made.slice(begins, ends), size = JOIN * RATE;
    if (this.tail) for (let i = 0, n = Math.min(size, out.length, this.tail.length); i < n; i++) out[i] = out[i] * Math.sqrt(i / (n - 1 || 1)) + this.tail[i] * Math.sqrt(1 - i / (n - 1 || 1));
    this.tail = made.slice(ends, ends + size);
    return out;
  }
}

// ---------- her answers, one after the other: as CallVoice in elena_call_voice.py ----------

export class CallVoice {
  constructor(far, usual, own, told) {
    Object.assign(this, { far, usual, own, told }); // usual(sound as it came) and own(samples, first) play; told(why) for the log
    this.line = [];
    this.delays = [];
  }
  // Loaded beside the talk, and tried again a minute after it failed.
  async begin() {
    if (this.over || this.loading || this.far.up) return;
    this.loading = true;
    try { await this.far.load(); } catch (e) { this.missed = e.message; this.far.close(); this.told(`not now: ${e.message}`); }
    this.loading = false;
    if (!this.far.up) this.later();
  }
  later() {
    clearTimeout(this.again);
    if (!this.over && (this.tries = (this.tries ?? 0) + 1) < 5) this.again = setTimeout(() => this.begin(), 60_000);
  }
  end() { this.over = true; clearTimeout(this.again); this.drop(); this.far.close(); }
  get coming() { return this.line.some((it) => it.parts && (it.jobs.length || it.parts.left)); }

  // plain: in her usual voice whatever happens (they sing).
  sound(raw, x, plain) {
    let it = this.line.at(-1);
    if (!it || it.complete) this.line.push(it = { began: Date.now(), jobs: [], parts: this.far.up && !plain ? new Pieces() : null, kept: [], first: true });
    if (it.parts) it.parts.feed(x()); else it.kept.push(raw);
    this.run();
  }
  complete() {
    const it = this.line.at(-1);
    if (!it) return;
    it.complete = true;
    if (it.parts) it.parts.end = true;
    this.run();
  }
  drop() { this.line = []; }

  // Two pieces are under way at once, so that the way to the PC and back is not heard between them.
  order(it) {
    while (it.jobs.length < 2) {
      const piece = it.parts.next();
      if (!piece) return;
      const ms = it.first && !it.jobs.length ? Math.max(500, 4000 - (Date.now() - it.began)) : 8000, made = this.far.turn(piece.x, ms);
      made.catch(() => {});
      it.jobs.push({ piece, made });
    }
  }
  async run() {
    if (this.line[0]?.parts) this.order(this.line[0]);
    if (this.running) return;
    this.running = true;
    for (let it; (it = this.line[0]);) {
      if (!it.parts) {
        for (const raw of it.kept.splice(0)) this.usual(raw);
        if (!it.complete) break;
        this.line.shift();
        continue;
      }
      this.order(it);
      const job = it.jobs[0];
      if (!job) {
        if (!it.complete || it.parts.left) break;
        this.line.shift();
        continue;
      }
      let made = null, why = "";
      try { made = await job.made; } catch (e) { why = e.message; }
      if (this.line[0] !== it) continue; // they cut in meanwhile
      if (!made || made.length < job.piece.ends - 240) {
        this.giveUp(it, job.piece, why || "a piece came back too short");
        continue;
      }
      it.jobs.shift();
      const dry = this.own(it.parts.joined(made, job.piece), it.first);
      if (it.first) this.delays.push((Date.now() - it.began) / 1000);
      this.dry = it.first ? this.dry ?? 0 : dry ? (this.dry ?? 0) + 1 : Math.max(0, (this.dry ?? 0) - 0.25);
      it.first = false;
      if (this.dry >= 3 && it.parts.left) { this.dry = 0; it.jobs[0] ? this.giveUp(it, it.jobs[0].piece, "too slow: she stumbled") : this.giveUp(it, { from: it.parts.at }, "too slow: she stumbled"); }
    }
    this.running = false;
  }
  // Her usual sound goes on from the place where she was, and with it the rest of this talk until the PC can do it again.
  giveUp(it, piece, why) {
    this.missed = why;
    this.told(`her usual voice goes on: ${why}`);
    const rest = it.parts.x.subarray(piece.from);
    it.kept = [Int16Array.from(rest, (v) => Math.max(-1, Math.min(1, v)) * 32767)];
    it.parts = null;
    it.jobs = [];
    this.far.close();
    this.later();
  }
}
