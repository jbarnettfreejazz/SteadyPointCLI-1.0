// SIXTY-SEVENTH follow-up — Apple Watch link test: the Settings row (iPhone
// only, and only with the native module in the build) and the link test
// screen (state text, Start/Stop to the watch, stats from batches, playout
// waveform, periodic log line). Runs as iOS and Android.
import { build } from 'esbuild'; import plugin from './plugin.mjs';
await build({ entryPoints: ['entryWatch.js'], bundle: true, format: 'esm', platform: 'node', outfile: 'outWatch.mjs', plugins: [plugin], loader: { '.js': 'jsx' }, jsx: 'transform', logLevel: 'error', external: ['react', 'react-test-renderer'] });
const React = (await import('react')).default; const TR = (await import('react-test-renderer')).default; const { act } = TR;
const M = await import('./outWatch.mjs');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
console.error = () => {};
let ok = 0, fail = 0; const check = (n, c, x = '') => { if (c) ok++; else { fail++; console.log('FAIL:', n, x); } };
const texts = (root) => root.findAll((n) => n.type === 'Text').map((n) => [].concat(n.props.children).filter(x => typeof x === 'string' || typeof x === 'number').join('')).join(' | ');
const base = { fullScaleG: 0.35, tremorBandMinHz: 3, tremorBandMaxHz: 14, noiseFloorG: 0.006, sonificationVoice: 'cello', hasCalibrated: true };
const navs = []; globalThis.__nav = { navigate: (...a) => navs.push(a), goBack() {} };
globalThis.__store = { state: { appMode: 'real', settings: base, isConnected: false }, actions: new Proxy({}, { get: () => () => {} }) };

function fakeWatch({ reachable = true } = {}) {
  const calls = [];
  return { calls, mod: {
    activate: () => calls.push('activate'),
    getState: async () => ({ supported: true, activated: true, paired: true, installed: true, reachable }),
    sendCommand: async (c) => { calls.push(c); if (!reachable) throw new Error('Open SteadyPoint on the Apple Watch first.'); return { ok: true }; },
  } };
}

// ── Settings row ───────────────────────────────────────
for (const os of ['ios', 'android']) {
  globalThis.__os = os;
  globalThis.__nativeModules = { SPWatch: fakeWatch().mod };
  let r; act(() => { r = TR.create(React.createElement(M.SettingsScreen)); });
  const t = texts(r.root);
  check(`${os}: Settings row only on iPhone`, t.includes('Apple Watch link test') === (os === 'ios'), t);
  check(`${os}: other rows unchanged`, t.includes('Calibration') && t.includes('Sonification'));
  if (os === 'ios') {
    const row = r.root.findAll((n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Apple Watch link test')[0];
    act(() => row.props.onPress());
    check('ios: row opens the test screen', navs.at(-1)[0] === 'watchLinkTest', JSON.stringify(navs.at(-1)));
  }
  act(() => r.unmount());
}
globalThis.__os = 'ios'; globalThis.__nativeModules = {};
{ let r; act(() => { r = TR.create(React.createElement(M.SettingsScreen)); });
  check('ios without the pod: no row', !texts(r.root).includes('Apple Watch link test')); act(() => r.unmount()); }

// ── State text ─────────────────────────────────────────
check('state: unsupported', /isn’t available/.test(M.watchStateText(null)));
check('state: not paired', /No Apple Watch is paired/.test(M.watchStateText({ supported: true, activated: true })));
check('state: not installed', /isn’t installed/.test(M.watchStateText({ supported: true, activated: true, paired: true })));
check('state: open app', /Open SteadyPoint/.test(M.watchStateText({ supported: true, activated: true, paired: true, installed: true })));
check('state: connected', M.watchStateText({ supported: true, activated: true, paired: true, installed: true, reachable: true }) === 'Apple Watch connected.');

// ── Link test screen with fake timers ──────────────────
const realSetInterval = globalThis.setInterval, realClear = globalThis.clearInterval, realNow = Date.now;
let timers = [], now = 1_700_000_000_000;
globalThis.setInterval = (fn, ms) => { const t = { fn, ms, next: now + ms, on: true }; timers.push(t); return t; };
globalThis.clearInterval = (t) => { if (t) t.on = false; };
Date.now = () => now;
const advance = (ms) => { const end = now + ms; while (true) { const due = timers.filter((t) => t.on && t.next <= end).sort((a, b) => a.next - b.next)[0]; if (!due) break; now = due.next; due.next += due.ms; due.fn(); } now = end; };

const w = fakeWatch();
globalThis.__nativeModules = { SPWatch: w.mod };
globalThis.__emitListeners = []; globalThis.__logLines = [];
let r; await act(async () => { r = TR.create(React.createElement(M.WatchLinkTestScreen)); });
check('screen: activated and subscribed', w.calls.includes('activate') && globalThis.__emitListeners.length === 3, JSON.stringify(w.calls));
check('screen: shows connected', texts(r.root).includes('Apple Watch connected.'), texts(r.root));
const btn = (label) => r.root.findAll((n) => n.type === 'Pressable' && texts(n) === label)[0];
await act(async () => { await btn('Start').props.onPress(); });
check('screen: Start sent', w.calls.includes('START') && texts(r.root).includes('Sensor started on the watch.'));

// 12 s of batches every 200 ms; seq 20–24 lost on the way
for (let k = 0; k < 60; k++) {
  await act(async () => {
    advance(200);
    if (k >= 20 && k < 25) return;
    const x = [], y = [], z = [];
    for (let i = 0; i < 10; i++) { const t = k * 0.2 + i / 50; x.push(0.05 * Math.sin(2 * Math.PI * 5 * t)); y.push(0); z.push(-1); }
    const bytes = M.encodeWatchBatch({ seq: k, firstT: 300 + k * 0.2, lastT: 300 + k * 0.2 + 0.18, sentAt: (now - 90) / 1000, x, y, z });
    globalThis.__emit('SPWatchBatch', { b64: M.bytesToBase64(bytes), rxMs: now });
  });
}
await act(async () => { globalThis.__emit('SPWatchStatus', { type: 'status', runtime: 'running', batchesNotSent: 5, sendErrors: 0, battery: 0.9, appState: 'background', debugger: false, ackMedianMs: 48, ackMaxMs: 220, batchAvg: 10.4, batchMax: 25, staleDropped: 3, ackTimeouts: 1, rxMs: now }); advance(1000); });
let t = texts(r.root);
check('screen: samples', t.includes('Samples received | 550'), t);
check('screen: lost batches', t.includes('5 of 60 (8.33%)'), t);
check('screen: longest gap', t.includes('Longest gap | 1200 ms'), t);
check('screen: delay', t.includes('90 ms / 90 ms'), t);
check('screen: rate', t.includes('Sample rate | 50.0 Hz'), t);
check('screen: watch status', t.includes('Watch session | running') && t.includes('5 / 0') && t.includes('Watch battery | 90%'), t);
check('68a: app / debugger row', t.includes('Watch app / debugger | background / no'), t);
check('68a: ack row', t.includes('Watch ack (median / max) | 48 ms / 220 ms'), t);
check('68a: batch row', t.includes('Watch batch (avg / max) | 10.4 / 25'), t);
check('68a: stale / timeouts row', t.includes('Watch: stale / timeouts | 3 / 1'), t);
check('68a: playout skipped shown', /Playout queue \/ late \/ skipped \| \d+ \/ \d+ \/ 0/.test(t), t);
const spark = r.root.findAll((n) => n.type === 'Polyline');
check('screen: waveform drawn from playout', spark.length === 3 && spark[0].props.points.split(' ').length >= 50, spark[0] && spark[0].props.points.length);
check('screen: log line written', globalThis.__logLines.some((l) => l.startsWith('watch link: 5') || /watch link: \d+ samples/.test(l)), JSON.stringify(globalThis.__logLines));
await act(async () => { advance(30000); });
const logged = globalThis.__logLines.length;
check('screen: final line covers all data', /watch link: 550 samples/.test(globalThis.__logLines.at(-1)), globalThis.__logLines.at(-1));
check('68a: log line carries diagnostics and skipped', /app background, debugger no, ack 48\/220 ms, batch 10\.4\/25, stale 3, timeouts 1/.test(globalThis.__logLines.at(-1)) && /playout late \d+, skipped 0, resyncs \d+/.test(globalThis.__logLines.at(-1)), globalThis.__logLines.at(-1));
await act(async () => { advance(60000); });
check('screen: quiet once data stops', globalThis.__logLines.length === logged, globalThis.__logLines.length - logged);

await act(async () => { btn('Reset counters').props.onPress(); advance(1000); });
t = texts(r.root);
check('screen: reset', t.includes('Samples received | 0') && t.includes('0 of 0'), t);
await act(async () => { await btn('Stop').props.onPress(); });
check('screen: Stop sent', w.calls.includes('STOP') && texts(r.root).includes('Sensor stopped on the watch.'));
await act(async () => { r.unmount(); });
check('screen: unsubscribed and timers stopped on leave', globalThis.__emitListeners.length === 0 && timers.every((x) => !x.on));

// watch not reachable: Start shows the reason
const w2 = fakeWatch({ reachable: false });
globalThis.__nativeModules = { SPWatch: w2.mod };
await act(async () => { r = TR.create(React.createElement(M.WatchLinkTestScreen)); });
check('unreachable: open-app text', texts(r.root).includes('Open SteadyPoint on the Apple Watch.'));
await act(async () => { await btn('Start').props.onPress(); });
check('unreachable: reason shown', texts(r.root).includes('Open SteadyPoint on the Apple Watch first.'));
await act(async () => { r.unmount(); });

// Android (or iPhone without the pod): screen is harmless, buttons disabled
for (const [os, mods] of [['android', { SPWatch: fakeWatch().mod }], ['ios', {}]]) {
  globalThis.__os = os; globalThis.__nativeModules = mods; globalThis.__emitListeners = [];
  await act(async () => { r = TR.create(React.createElement(M.WatchLinkTestScreen)); });
  check(`${os}${mods.SPWatch ? '' : ' (no pod)'}: not available text, nothing subscribed`, texts(r.root).includes('Needs the iPhone app') && globalThis.__emitListeners.length === 0);
  check(`${os}: buttons disabled`, btn('Start').props.disabled === true && btn('Stop').props.disabled === true);
  await act(async () => { r.unmount(); });
}

globalThis.setInterval = realSetInterval; globalThis.clearInterval = realClear; Date.now = realNow;
console.log(`${ok} passed, ${fail} failed`);
