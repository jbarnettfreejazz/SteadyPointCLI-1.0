// SIXTY-SEVENTH follow-up — Apple Watch link, round 1: batch format, link
// statistics, 50 Hz playout, and the native-module wrapper (iOS and Android).
import { build } from 'esbuild';
const plugin = { name: 'm19', setup(b) {
  b.onResolve({ filter: /^react-native$/ }, () => ({ path: new URL('./mock19rn.js', import.meta.url).pathname }));
} };
await build({ entryPoints: ['entry19.js'], bundle: true, format: 'esm', platform: 'node', outfile: 'out19.mjs', plugins: [plugin], logLevel: 'error' });
const W = await import('./out19.mjs');
const RN = await import('./mock19rn.js');
let ok = 0, fail = 0;
const check = (n, c, x = '') => { if (c) ok++; else { fail++; process.stdout.write(`FAIL: ${n} ${x}\n`); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// A batch as the watch builds it: 10 samples at 50 Hz starting at t0 (s).
function mkBatch(seq, t0, { n = 10, sentAt = 1.7e9 + t0, f = (t) => Math.sin(2 * Math.PI * 5 * t) * 0.05 } = {}) {
  const x = [], y = [], z = [];
  for (let i = 0; i < n; i++) { const t = t0 + i / 50; x.push(f(t)); y.push(0.01 * i); z.push(-1 + f(t) / 2); }
  return { seq, count: n, firstT: t0, lastT: t0 + (n - 1) / 50, sentAt, x, y, z };
}

// ── Format ──────────────────────────────────────────────
{
  const src = mkBatch(7, 1234.5);
  const bytes = W.encodeWatchBatch(src);
  check('size 36 + 12/sample', bytes.length === 36 + 120, bytes.length);
  check('magic SP v1 type1', bytes[0] === 0x53 && bytes[1] === 0x50 && bytes[2] === 1 && bytes[3] === 1);
  const d = W.decodeWatchBatch(bytes);
  check('decode seq/count', d.seq === 7 && d.count === 10);
  check('decode times', d.firstT === 1234.5 && near(d.lastT, 1234.5 + 9 / 50, 1e-9) && d.sentAt === src.sentAt);
  check('decode float32 values', d.x.every((v, i) => near(v, src.x[i], 1e-6)) && d.z.every((v, i) => near(v, src.z[i], 1e-6)));
  // byte-exact header (as the Swift encoder writes it): seq 7 LE, count 10 LE
  check('seq little-endian', bytes[4] === 7 && bytes[5] === 0 && bytes[6] === 0 && bytes[7] === 0);
  check('count little-endian', bytes[8] === 10 && bytes[9] === 0);
  // known float32 bit pattern: -1.0 = 0xBF800000 LE -> 00 00 80 BF
  const one = W.encodeWatchBatch({ seq: 0, firstT: 0, lastT: 0, sentAt: 0, x: [-1], y: [0], z: [1] });
  check('float32 -1 LE bytes', one[36] === 0 && one[37] === 0 && one[38] === 0x80 && one[39] === 0xbf);
  // base64 round trip against Node's Buffer
  const b64 = Buffer.from(bytes).toString('base64');
  check('bytesToBase64 = Buffer', W.bytesToBase64(bytes) === b64);
  const back = W.base64ToBytes(b64);
  check('base64ToBytes = original', back.length === bytes.length && back.every((v, i) => v === bytes[i]));
  for (const len of [1, 2, 3, 4, 5, 37]) {
    const r = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) & 255);
    const b = W.base64ToBytes(Buffer.from(r).toString('base64'));
    check(`base64 length ${len}`, b.length === len && b.every((v, i) => v === r[i]));
  }
  check('rejects short', W.decodeWatchBatch(bytes.subarray(0, 20)) === null);
  check('rejects truncated samples', W.decodeWatchBatch(bytes.subarray(0, 100)) === null);
  const bad = bytes.slice(); bad[0] = 0x41;
  check('rejects wrong magic', W.decodeWatchBatch(bad) === null);
  const v2 = bytes.slice(); v2[2] = 2;
  check('rejects other version', W.decodeWatchBatch(v2) === null);
  check('rejects null/empty', W.decodeWatchBatch(null) === null && W.decodeWatchBatch(new Uint8Array(0)) === null);
  // decode from a subarray with an offset (DataView must use byteOffset)
  const padded = new Uint8Array(bytes.length + 5); padded.set(bytes, 5);
  const ds = W.decodeWatchBatch(padded.subarray(5));
  check('decode from offset view', ds && ds.seq === 7 && near(ds.x[3], src.x[3], 1e-6));
}

// ── Link statistics ─────────────────────────────────────
{
  const st = W.createWatchLinkStats();
  let rx = 1_000_000;
  for (let s = 0; s < 50; s++) { // 10 s, batches every 200 ms, seq 10..19 lost
    if (s >= 10 && s < 20) { rx += 200; continue; }
    const b = mkBatch(s, 100 + s * 0.2, { sentAt: (rx - 80) / 1000 });
    st.onBatch(b, rx); rx += 200;
  }
  let sum = st.summary(rx);
  check('received batches/samples', sum.batches === 40 && sum.samples === 400, JSON.stringify(sum));
  check('lost 10 of 50', sum.expectedBatches === 50 && sum.missingBatches === 10 && near(sum.lossPct, 20), JSON.stringify(sum));
  check('longest gap 2.2 s', sum.maxGapMs === 2200, sum.maxGapMs);
  check('one gap over 1 s', sum.gapsOver1s === 1);
  check('delay median 80 ms', near(sum.latencyMedianMs, 80, 1e-6), sum.latencyMedianMs);
  check('rate 50 Hz from watch timestamps', near(sum.rateHz, 50, 1e-6), sum.rateHz);
  check('since last', sum.sinceLastMs === 200);
  // duplicate ignored
  st.onBatch(mkBatch(49, 109.8), rx);
  sum = st.summary(rx);
  check('duplicate not counted', sum.batches === 40 && sum.duplicates === 1);
  // watch restarted its count: new run, totals carry on, no false loss
  for (let s = 0; s < 5; s++) { rx += 200; st.onBatch(mkBatch(s, 500 + s * 0.2), rx); }
  sum = st.summary(rx);
  check('restart: new run', sum.runs === 2, sum.runs);
  check('restart: expected 55, lost still 10', sum.expectedBatches === 55 && sum.missingBatches === 10, JSON.stringify(sum));
  // status
  st.onStatus({ runtime: 'running', batchesNotSent: 3, sendErrors: 1, battery: 0.82 }, rx);
  sum = st.summary(rx + 1000);
  check('status kept', sum.watch.runtime === 'running' && sum.watchStatusAgeMs === 1000);
  const line = W.formatWatchLinkLine(sum);
  check('log line', line.includes('lost 10/55 batches (18.18%)') && line.includes('rate 50.0 Hz') && line.includes('battery 82%') && line.includes('session running'), line);
  st.reset();
  sum = st.summary(rx);
  check('reset', sum.batches === 0 && sum.expectedBatches === 0 && sum.lossPct === 0 && sum.watch === null && sum.rateHz === null);
  check('empty line safe', W.formatWatchLinkLine(sum).includes('lost 0/0'));
}

// ── Playout: bursts in, steady 50 Hz out ────────────────
{
  const p = W.createWatchPlayout({ delayMs: 500 });
  // phone clock: batch k arrives 200 ms apart + 0..150 ms jitter (deterministic)
  const T0 = 5_000_000, W0 = 100; // phone ms, watch s
  const jitter = (k) => ((k * 7919) % 151);
  const arrivals = [];
  for (let k = 0; k < 100; k++) {
    const b = mkBatch(k, W0 + k * 0.2);
    const rx = T0 + (k * 200 + 180) + jitter(k); // last sample at +180 ms
    arrivals.push([rx, b]);
  }
  const out = [];
  let ai = 0;
  for (let now = T0; now <= T0 + 21000; now += 20) { // 20 ms ticks, like the screen
    while (ai < arrivals.length && arrivals[ai][0] <= now) { p.push(arrivals[ai][1], arrivals[ai][0]); ai++; }
    for (const s of p.drain(now)) out.push({ now, s });
  }
  check('all 1000 samples played', out.length === 1000, out.length);
  check('in order', out.every((o, i) => i === 0 || o.s.tMs > out[i - 1].s.tMs));
  // after warm-up (first 2 s), each 100 ms window releases ~5 samples (steady, not bursts)
  const counts = new Map();
  for (const o of out) { if (o.now < T0 + 3000 || o.now >= T0 + 19000) continue; const w = Math.floor((o.now - T0) / 100); counts.set(w, (counts.get(w) || 0) + 1); }
  const vals = [...counts.values()];
  check('steady release (4–6 per 100 ms)', vals.length > 100 && vals.every((v) => v >= 4 && v <= 6), `n=${vals.length} min=${Math.min(...vals)} max=${Math.max(...vals)}`);
  const maxTick = Math.max(...[...out.reduce((m, o) => m.set(o.now, (m.get(o.now) || 0) + 1), new Map()).values()]);
  check('never a burst of 10 in one tick', maxTick <= 3, maxTick);
  check('no late samples with 150 ms jitter', p.stats().late === 0, JSON.stringify(p.stats()));
  check('values carried through', near(out[3].s.x, mkBatch(0, W0).x[3], 1e-12));
  check('queue empty at end', p.queued() === 0);
}
{
  // a big watch-time jump (watch app restarted / long dropout) resyncs
  const p = W.createWatchPlayout({ delayMs: 500 });
  p.push(mkBatch(0, 100), 1000);
  p.push(mkBatch(1, 100.2), 1200);
  p.push(mkBatch(0, 3), 1400); // timestamps went backwards
  check('resync on backwards time', p.stats().resyncs === 1 && p.queued() === 10, JSON.stringify(p.stats()) + ' q=' + p.queued());
  p.push(mkBatch(1, 10), 1600); // forward jump > 2 s
  check('resync on forward gap', p.stats().resyncs === 2 && p.queued() === 10);
  // overlapping batch: only new samples queued
  p.push(mkBatch(2, 10 + 0.1), 1700);
  check('overlap skipped', p.queued() === 15, p.queued());
  check('nothing before delay', p.drain(1600).length === 0);
  check('drain after delay', p.drain(1600 + 600).length > 0);
  p.reset();
  check('reset', p.queued() === 0 && p.stats().resyncs === 0 && p.drain(1e12).length === 0);
}
{
  // late batch (arrives after its play time) is counted, still played
  const p = W.createWatchPlayout({ delayMs: 300 });
  p.push(mkBatch(0, 50), 10_000);
  p.push(mkBatch(1, 50.2), 10_200 + 900);
  check('late counted', p.stats().late > 0, JSON.stringify(p.stats()));
  check('late still played', p.drain(20_000).length === 20);
}

// ── 68a: flow control batches (10–100 samples), stale skipping ─────────
{
  // a 100-sample (2 s) batch survives the format
  const big = mkBatch(9, 300, { n: 100 });
  const d = W.decodeWatchBatch(W.encodeWatchBatch(big));
  check('68a: 100-sample batch round trip', d && d.count === 100 && near(d.lastT, 300 + 99 / 50, 1e-9) && near(d.x[99], big.x[99], 1e-6));
}
{
  // fresh 2 s batch on a slow link: nothing skipped (oldest sample ~2 s old)
  const p = W.createWatchPlayout();
  p.push(mkBatch(0, 100), 1_000_180);                 // sets the "fresh" reference
  p.push(mkBatch(1, 100.2, { n: 100 }), 1_002_180 + 200); // 2 s batch, arrives as it ends
  check('68a: 2 s batch not skipped', p.stats().skipped === 0 && p.queued() === 110, JSON.stringify(p.stats()) + ' q=' + p.queued());
}
{
  // backlog: a batch that is 6 s old on arrival is skipped, then live resumes
  const p = W.createWatchPlayout();
  const T0 = 2_000_000;
  for (let k = 0; k < 10; k++) p.push(mkBatch(k, 50 + k * 0.2), T0 + k * 200 + 180);
  p.drain(T0 + 3000);
  p.push(mkBatch(10, 52), T0 + 8180); // watch time 52 s, arrives ~6 s late
  const st = p.stats();
  check('68a: stale batch skipped', st.skipped === 10 && p.queued() === 0, JSON.stringify(st) + ' q=' + p.queued());
  check('68a: stale samples never played', p.drain(T0 + 20000).length === 0);
  p.push(mkBatch(11, 58), T0 + 8180 + 50); // fresh again
  check('68a: fresh data queued after backlog', p.queued() === 10 && p.stats().skipped === 10);
  check('68a: and played', p.drain(T0 + 9000).length === 10);
}
{
  // Simulate round 67's failure mode with flow control: during a 6 s stall the
  // watch keeps 3 s (150 samples) and sends 100 + 50 when the link returns.
  // The phone must not fall behind: max delay after the stall stays small.
  const p = W.createWatchPlayout();
  const T0 = 3_000_000, W0 = 200;
  const events = [];
  let t = 0, seqN = 0;
  for (; t < 10; t += 0.2) events.push([T0 + (t + 0.18) * 1000 + 60, mkBatch(seqN++, W0 + t)]); // 10 s normal
  const stallEnd = 16; // 6 s stall: samples from 10..13 s dropped on the watch (stale), 13..16 kept
  events.push([T0 + stallEnd * 1000 + 60, mkBatch(seqN++, W0 + 13, { n: 100 })]);
  events.push([T0 + stallEnd * 1000 + 160, mkBatch(seqN++, W0 + 15, { n: 50 })]);
  for (t = stallEnd; t < 26; t += 0.2) events.push([T0 + (t + 0.18) * 1000 + 60, mkBatch(seqN++, W0 + t)]);
  events.sort((a, b) => a[0] - b[0]);
  let ei = 0; const playedAt = [];
  for (let now = T0; now <= T0 + 28000; now += 20) {
    while (ei < events.length && events[ei][0] <= now) { p.push(events[ei][1], events[ei][0]); ei++; }
    for (const smp of p.drain(now)) playedAt.push([now, smp.tMs]);
  }
  // lag = phone play time vs the watch time it represents (relative to the first sample)
  const base0 = playedAt[0][0] - playedAt[0][1];
  const lagAfter = playedAt.filter(([n]) => n > T0 + 19000).map(([n, tm]) => n - tm - base0);
  check('68a: back to live after a stall (lag < 100 ms)', lagAfter.length > 300 && Math.max(...lagAfter) < 100, Math.max(...lagAfter));
  const st = p.stats();
  // the 3 s jump in watch time (dropped on the watch) triggers a resync; at
  // most the 150 kept samples are played late, nothing older
  check('68a: stall handled by resync, backlog bounded', st.resyncs === 1 && st.late <= 150, JSON.stringify(st));
}
{
  // watch diagnostics in the log line
  const st = W.createWatchLinkStats();
  st.onBatch(mkBatch(0, 1), 1000); st.onBatch(mkBatch(1, 1.2, { n: 30 }), 1200);
  st.onStatus({ runtime: 'running', appState: 'inactive', debugger: false, ackMedianMs: 41.6, ackMaxMs: 310, batchAvg: 12.5, batchMax: 30, staleDropped: 0, ackTimeouts: 1, batchesNotSent: 0, sendErrors: 0, battery: 0.5 }, 1200);
  const line = W.formatWatchLinkLine(st.summary(1300));
  check('68a: line has avg batch', line.includes('40 samples in 2 batches (avg 20.0)'), line);
  check('68a: line has diagnostics', line.includes('app inactive, debugger no, ack 42/310 ms, batch 12.5/30, stale 0, timeouts 1'), line);
  st.onStatus({ runtime: 'running', appState: 'active', debugger: true, ackMedianMs: -1, ackMaxMs: -1, batchAvg: -1, batchMax: -1 }, 1300);
  const l2 = W.formatWatchLinkLine(st.summary(1400));
  check('68a: -1 shown as dash, debugger yes', l2.includes('debugger yes, ack –/– ms, batch –/–, stale –'), l2);
  const dz = W.watchDiagnostics(undefined);
  check('68a: diagnostics safe without status', dz.appState === null && dz.debugger === null && dz.ackMedianMs === null);
}

// ── Native-module wrapper, both platforms ───────────────
const L = W.watchLink;
for (const os of ['ios', 'android']) {
  globalThis.__os = os;
  globalThis.__emitListeners = [];
  const calls = [];
  globalThis.__nativeModules = { SPWatch: {
    activate: () => calls.push('activate'),
    getState: async () => ({ supported: true, activated: true, paired: true, installed: true, reachable: true }),
    sendCommand: async (c) => { calls.push(c); return { ok: true }; },
  } };
  const avail = L.watchLinkAvailable();
  check(`${os}: available only on iOS`, avail === (os === 'ios'));
  L.activateWatchLink();
  check(`${os}: activate`, (calls[0] === 'activate') === (os === 'ios'));
  const st = await L.getWatchState();
  check(`${os}: state`, st.reachable === (os === 'ios') && st.supported === (os === 'ios'));
  const got = [], stats = [], states = [];
  const unsub = L.subscribeWatch({ onBatch: (b, rx) => got.push([b, rx]), onStatus: (s) => stats.push(s), onState: (s) => states.push(s) });
  const bytes = W.encodeWatchBatch(mkBatch(3, 77));
  RN.emit('SPWatchBatch', { b64: Buffer.from(bytes).toString('base64'), rxMs: 42 });
  RN.emit('SPWatchBatch', { b64: 'bm90IGEgYmF0Y2g=', rxMs: 43 }); // "not a batch" — ignored
  RN.emit('SPWatchStatus', { type: 'status', runtime: 'running', rxMs: 44 });
  RN.emit('SPWatchState', { reachable: false, supported: true });
  if (os === 'ios') {
    check('ios: batch decoded', got.length === 1 && got[0][0].seq === 3 && got[0][0].count === 10 && got[0][1] === 42);
    check('ios: status passed', stats.length === 1 && stats[0].runtime === 'running');
    check('ios: state filled', states.length === 1 && states[0].reachable === false && states[0].paired === false);
    unsub();
    RN.emit('SPWatchBatch', { b64: Buffer.from(bytes).toString('base64'), rxMs: 50 });
    check('ios: unsubscribed', got.length === 1 && globalThis.__emitListeners.length === 0);
    const r = await L.sendWatchCommand('START');
    check('ios: command sent', r.ok && calls.includes('START'));
  } else {
    check('android: nothing subscribed', got.length === 0 && globalThis.__emitListeners.length === 0);
    let rejected = false; try { await L.sendWatchCommand('START'); } catch (e) { rejected = /only available on iPhone/.test(e.message); }
    check('android: command rejected, not sent', rejected && !calls.includes('START'));
    unsub();
  }
}
// iPhone build without the pod (module missing): harmless
globalThis.__os = 'ios'; globalThis.__nativeModules = {};
check('ios without module: unavailable', !L.watchLinkAvailable());
check('ios without module: state', (await L.getWatchState()).supported === false);
check('ios without module: subscribe no-op', typeof L.subscribeWatch({ onBatch() {} }) === 'function');

console.log(`${ok} passed, ${fail} failed`);
