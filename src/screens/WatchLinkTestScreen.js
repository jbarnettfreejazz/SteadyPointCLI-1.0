// SIXTY-SEVENTH follow-up — Settings › Apple Watch link test (iPhone only).
//
// Round 1 of the Apple Watch sensor: measures whether the watch's 50 Hz
// accelerometer stream reaches the phone reliably enough to use it like the
// M5Stick. It does NOT feed sessions yet (that's the next round): the rest of
// the app is untouched. Shows link state, Start/Stop (sent to the watch), the
// numbers from watchLinkStats.js, and a waveform drawn through the 50 Hz
// playout buffer (watchPlayout.js) so smoothness can be judged by eye. Writes
// a summary line to the shareable log every 30 s while new data has arrived.
// SIXTY-EIGHTH (68a): shows the watch's flow-control diagnostics and the
// playout's skipped (stale) samples.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTheme, radii } from '../utils/theme';
import Sparkline from '../components/Sparkline';
import {
  activateWatchLink,
  getWatchState,
  sendWatchCommand,
  subscribeWatch,
  watchLinkAvailable,
} from '../services/watchLink';
import { createWatchLinkStats, formatWatchLinkLine, watchDiagnostics } from '../utils/watchLinkStats';
import { createWatchPlayout } from '../utils/watchPlayout';
import { logCalibration, shareCalibrationLog } from '../services/calibrationLogger';

export const DISPLAY_SAMPLES = 100; // 2 s of waveform
export const LOG_EVERY_MS = 30000;
const PLAYOUT_TICK_MS = 20;
const UI_TICK_MS = 100;

export function watchStateText(st) {
  if (!st || !st.supported) return 'Watch Connectivity isn’t available on this iPhone.';
  if (!st.activated) return 'Connecting to the watch…';
  if (!st.paired) return 'No Apple Watch is paired with this iPhone.';
  if (!st.installed) return 'SteadyPoint isn’t installed on the Apple Watch yet.';
  if (!st.reachable) return 'Open SteadyPoint on the Apple Watch.';
  return 'Apple Watch connected.';
}

const ms = (v) => (v === null || v === undefined ? '–' : `${Math.round(v)} ms`);

// Mean-removed copy, so gravity doesn't flatten the waveform.
function centred(a) {
  if (!a.length) return a;
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  return a.map((v) => v - m);
}

export default function WatchLinkTestScreen() {
  const c = useTheme();
  const navigation = useNavigation();
  const [linkState, setLinkState] = useState(null);
  const [sum, setSum] = useState(() => createWatchLinkStats().summary(Date.now()));
  const [wave, setWave] = useState({ x: [], y: [], z: [] });
  const [message, setMessage] = useState('');

  const statsRef = useRef(null);
  const playoutRef = useRef(null);
  const waveRef = useRef({ x: [], y: [], z: [] });
  const playoutInfoRef = useRef({ queued: 0, late: 0, skipped: 0, resyncs: 0 });
  if (!statsRef.current) statsRef.current = createWatchLinkStats();
  if (!playoutRef.current) playoutRef.current = createWatchPlayout();

  useEffect(() => {
    if (!watchLinkAvailable()) return undefined;
    const unsubscribe = subscribeWatch({
      onBatch: (b, rxMs) => {
        statsRef.current.onBatch(b, rxMs);
        playoutRef.current.push(b, rxMs);
      },
      onStatus: (st, rxMs) => statsRef.current.onStatus(st, rxMs),
      onState: setLinkState,
    });
    activateWatchLink();
    getWatchState().then(setLinkState);

    const playoutTimer = setInterval(() => {
      const out = playoutRef.current.drain(Date.now());
      if (!out.length) return;
      const w = waveRef.current;
      for (const p of out) {
        w.x.push(p.x); w.y.push(p.y); w.z.push(p.z);
      }
      if (w.x.length > DISPLAY_SAMPLES) {
        const cut = w.x.length - DISPLAY_SAMPLES;
        w.x.splice(0, cut); w.y.splice(0, cut); w.z.splice(0, cut);
      }
    }, PLAYOUT_TICK_MS);

    const uiTimer = setInterval(() => {
      const w = waveRef.current;
      setWave({ x: centred(w.x), y: centred(w.y), z: centred(w.z) });
    }, UI_TICK_MS);

    let lastLogged = 0;
    let lastLoggedBatches = 0;
    const statsTimer = setInterval(() => {
      const now = Date.now();
      const s = statsRef.current.summary(now);
      const p = playoutRef.current.stats();
      playoutInfoRef.current = { queued: playoutRef.current.queued(), late: p.late, skipped: p.skipped, resyncs: p.resyncs };
      setSum(s);
      // Every 30 s, but only when new batches arrived since the last line (so
      // one final line covers the end of the data, then the log goes quiet).
      if (s.batches !== lastLoggedBatches && now - lastLogged >= LOG_EVERY_MS) {
        lastLogged = now;
        lastLoggedBatches = s.batches;
        logCalibration(`${formatWatchLinkLine(s)}; playout late ${p.late}, skipped ${p.skipped}, resyncs ${p.resyncs}`);
      }
    }, 1000);

    return () => {
      unsubscribe();
      clearInterval(playoutTimer);
      clearInterval(uiTimer);
      clearInterval(statsTimer);
    };
  }, []);

  const command = useCallback(async (cmd) => {
    setMessage('');
    try {
      await sendWatchCommand(cmd);
      setMessage(cmd === 'START' ? 'Sensor started on the watch.' : 'Sensor stopped on the watch.');
      if (cmd === 'START') logCalibration('watch link: START sent');
    } catch (e) {
      setMessage(e?.message || String(e));
    }
  }, []);

  const resetCounters = useCallback(() => {
    statsRef.current.reset();
    playoutRef.current.reset();
    waveRef.current = { x: [], y: [], z: [] };
    setSum(statsRef.current.summary(Date.now()));
    setWave({ x: [], y: [], z: [] });
    logCalibration('watch link: counters reset');
  }, []);

  const w = sum.watch || {};
  const d = watchDiagnostics(w);
  const dash = (v, unit = '') => (v === null ? '–' : `${Math.round(v)}${unit}`);
  const battery = typeof w.battery === 'number' && w.battery >= 0 ? `${Math.round(w.battery * 100)}%` : '–';
  const pInfo = playoutInfoRef.current;
  const rows = [
    ['Samples received', `${sum.samples}`],
    ['Batches lost', `${sum.missingBatches} of ${sum.expectedBatches} (${sum.lossPct.toFixed(2)}%)`],
    ['Longest gap', ms(sum.maxGapMs)],
    ['Gaps over 1 s', `${sum.gapsOver1s}`],
    ['Delay (median / 95%)', `${ms(sum.latencyMedianMs)} / ${ms(sum.latencyP95Ms)}`],
    ['Sample rate', sum.rateHz ? `${sum.rateHz.toFixed(1)} Hz` : '–'],
    ['Last data', sum.sinceLastMs === null ? '–' : `${(sum.sinceLastMs / 1000).toFixed(1)} s ago`],
    ['Playout queue / late / skipped', `${pInfo.queued} / ${pInfo.late} / ${pInfo.skipped}`],
    ['Watch session', w.runtime ?? '–'],
    ['Watch app / debugger', `${d.appState ?? '–'} / ${d.debugger === null ? '–' : d.debugger ? 'attached' : 'no'}`],
    ['Watch ack (median / max)', `${dash(d.ackMedianMs, ' ms')} / ${dash(d.ackMaxMs, ' ms')}`],
    ['Watch batch (avg / max)', `${d.batchAvg === null ? '–' : d.batchAvg.toFixed(1)} / ${dash(d.batchMax)}`],
    ['Watch: stale / timeouts', `${d.staleDropped ?? '–'} / ${d.ackTimeouts ?? '–'}`],
    ['Watch: not sent / errors', `${w.batchesNotSent ?? '–'} / ${w.sendErrors ?? '–'}`],
    ['Watch battery', battery],
  ];

  const available = watchLinkAvailable();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.bg1 }]}>
      <ScrollView contentContainerStyle={styles.scroll} contentInsetAdjustmentBehavior="automatic">
        <Pressable onPress={() => navigation.goBack()} style={styles.backRow} hitSlop={8} accessibilityRole="button">
          <Text style={{ color: c.tx2, fontSize: 18, marginRight: 6 }}>←</Text>
          <Text style={{ color: c.tx2, fontSize: 14 }}>Settings</Text>
        </Pressable>
        <Text style={[styles.h1, { color: c.tx1 }]}>Apple Watch link test</Text>
        <Text style={{ fontSize: 13, color: c.tx3, marginBottom: 16 }}>
          Checks that the watch’s motion data reaches the phone steadily. Sessions still use the M5Stick for now.
        </Text>

        <View style={[styles.card, { backgroundColor: c.bg2, borderColor: c.bd3 }]}>
          <Text style={{ fontSize: 15, color: c.tx1 }}>
            {available ? watchStateText(linkState) : 'Needs the iPhone app built with this round’s pod install.'}
          </Text>
          <View style={styles.buttons}>
            <Pressable
              onPress={() => command('START')}
              disabled={!available}
              style={[styles.button, { backgroundColor: available ? c.info : c.bg3 }]}
              accessibilityRole="button">
              <Text style={styles.buttonText}>Start</Text>
            </Pressable>
            <Pressable
              onPress={() => command('STOP')}
              disabled={!available}
              style={[styles.button, { backgroundColor: available ? c.danger : c.bg3 }]}
              accessibilityRole="button">
              <Text style={styles.buttonText}>Stop</Text>
            </Pressable>
          </View>
          {!!message && <Text style={{ fontSize: 13, color: c.tx2, marginTop: 10 }}>{message}</Text>}
        </View>

        <View style={[styles.card, { backgroundColor: c.bg2, borderColor: c.bd3, marginTop: 16 }]}>
          <Text style={{ fontSize: 13, color: c.tx3, marginBottom: 8 }}>Waveform (x, y, z through the 50 Hz playout)</Text>
          <Sparkline dataX={wave.x} dataY={wave.y} dataZ={wave.z} width={300} height={60} colors={c} />
        </View>

        <View style={[styles.card, { backgroundColor: c.bg2, borderColor: c.bd3, marginTop: 16 }]}>
          {rows.map(([label, value], i) => (
            <View key={label} style={[styles.statRow, i > 0 && { borderTopWidth: 1, borderColor: c.bd3 }]}>
              <Text style={{ flex: 1, fontSize: 13, color: c.tx2 }}>{label}</Text>
              <Text style={{ fontSize: 13, color: c.tx1 }}>{value}</Text>
            </View>
          ))}
        </View>

        <View style={styles.buttons}>
          <Pressable onPress={resetCounters} style={[styles.button, { backgroundColor: c.bg3 }]} accessibilityRole="button">
            <Text style={[styles.buttonText, { color: c.tx1 }]}>Reset counters</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              logCalibration(formatWatchLinkLine(statsRef.current.summary(Date.now())));
              shareCalibrationLog();
            }}
            style={[styles.button, { backgroundColor: c.bg3 }]}
            accessibilityRole="button">
            <Text style={[styles.buttonText, { color: c.tx1 }]}>Share log</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 18, paddingBottom: 40 },
  backRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  h1: { fontSize: 22, fontWeight: '500', marginBottom: 8 },
  card: { borderRadius: radii.lg, borderWidth: 1, padding: 16 },
  buttons: { flexDirection: 'row', gap: 12, marginTop: 14 },
  button: { flex: 1, borderRadius: radii.md, paddingVertical: 12, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  statRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: 12 },
});
