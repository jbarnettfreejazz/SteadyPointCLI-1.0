// SIXTY-SEVENTH follow-up — Apple Watch link test: what arrived, what was lost.
//
// Fed every decoded batch (watchPacket.js) with the phone's receive time.
//  - Lost batches come from the watch's sequence numbers (the watch advances
//    them for batches it couldn't send too). A seq that jumps backwards means
//    the watch app restarted its count: a new run starts, totals carry on.
//  - Gaps: time between batch arrivals on the phone (normal is ~200 ms).
//  - Delay: phone receive time minus the watch's send time. The two clocks
//    are only roughly in step, so treat it as a rough figure.
//  - Rate: from the watch's own sample timestamps inside each batch.
//  - 68a: the watch's status also carries diagnostics (app state, debugger,
//    ack round trip, batch sizes, stale samples, ack timeouts) — see
//    watchDiagnostics(); batches now vary in size (10–100 samples).

export const GAP_REPORT_MS = 1000;
const LATENCY_KEEP = 500;

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[i];
}

export function createWatchLinkStats() {
  let s;
  const reset = () => {
    s = {
      batches: 0,
      samples: 0,
      expectedDone: 0, // expected batches from finished runs
      receivedDone: 0,
      runFirstSeq: null,
      runLastSeq: null,
      runReceived: 0,
      runs: 0,
      duplicates: 0,
      firstRxMs: null,
      lastRxMs: null,
      maxGapMs: 0,
      gapsOver1s: 0,
      latencies: [],
      rateSum: 0,
      rateN: 0,
      status: null,
      statusRxMs: null,
    };
  };
  reset();

  function onBatch(b, rxMs) {
    if (!b) return;
    if (s.runLastSeq !== null && b.seq === s.runLastSeq) {
      s.duplicates += 1;
      return;
    }
    if (s.runLastSeq === null || b.seq < s.runLastSeq) {
      // first batch, or the watch started counting again
      if (s.runLastSeq !== null) {
        s.expectedDone += s.runLastSeq - s.runFirstSeq + 1;
        s.receivedDone += s.runReceived;
      }
      s.runs += 1;
      s.runFirstSeq = b.seq;
      s.runReceived = 0;
    }
    s.runLastSeq = b.seq;
    s.runReceived += 1;
    s.batches += 1;
    s.samples += b.count;

    if (s.lastRxMs !== null) {
      const gap = rxMs - s.lastRxMs;
      if (gap > s.maxGapMs) s.maxGapMs = gap;
      if (gap > GAP_REPORT_MS) s.gapsOver1s += 1;
    } else {
      s.firstRxMs = rxMs;
    }
    s.lastRxMs = rxMs;

    if (Number.isFinite(b.sentAt) && b.sentAt > 0) {
      s.latencies.push(rxMs - b.sentAt * 1000);
      if (s.latencies.length > LATENCY_KEEP) s.latencies.shift();
    }
    if (b.count > 1 && b.lastT > b.firstT) {
      s.rateSum += (b.count - 1) / (b.lastT - b.firstT);
      s.rateN += 1;
    }
  }

  function onStatus(status, rxMs) {
    s.status = status;
    s.statusRxMs = rxMs;
  }

  function summary(nowMs) {
    const expected = s.expectedDone + (s.runLastSeq === null ? 0 : s.runLastSeq - s.runFirstSeq + 1);
    const received = s.receivedDone + s.runReceived;
    const missing = Math.max(0, expected - received);
    const lat = [...s.latencies].sort((a, b) => a - b);
    return {
      batches: s.batches,
      samples: s.samples,
      expectedBatches: expected,
      missingBatches: missing,
      lossPct: expected ? (100 * missing) / expected : 0,
      runs: s.runs,
      duplicates: s.duplicates,
      maxGapMs: s.maxGapMs,
      gapsOver1s: s.gapsOver1s,
      latencyMedianMs: percentile(lat, 50),
      latencyP95Ms: percentile(lat, 95),
      rateHz: s.rateN ? s.rateSum / s.rateN : null,
      receivingForSec: s.firstRxMs === null ? 0 : (s.lastRxMs - s.firstRxMs) / 1000,
      sinceLastMs: s.lastRxMs === null || nowMs === undefined ? null : nowMs - s.lastRxMs,
      watch: s.status,
      watchStatusAgeMs: s.statusRxMs === null || nowMs === undefined ? null : nowMs - s.statusRxMs,
    };
  }

  return { onBatch, onStatus, summary, reset };
}

const n0 = (v) => (v === null || v === undefined ? '–' : String(Math.round(v)));

// Watch diagnostics from its 5-second status (68a). Values of -1 mean "none
// in that interval" (e.g. no ack yet).
export function watchDiagnostics(w) {
  const num = (v) => (typeof v === 'number' && v >= 0 ? v : null);
  return {
    appState: w?.appState ?? null,
    debugger: typeof w?.debugger === 'boolean' ? w.debugger : null,
    ackMedianMs: num(w?.ackMedianMs),
    ackMaxMs: num(w?.ackMaxMs),
    batchAvg: num(w?.batchAvg),
    batchMax: num(w?.batchMax),
    staleDropped: num(w?.staleDropped),
    ackTimeouts: num(w?.ackTimeouts),
  };
}

// One line for the shareable log.
export function formatWatchLinkLine(sum) {
  const w = sum.watch || {};
  const d = watchDiagnostics(w);
  const battery = typeof w.battery === 'number' && w.battery >= 0 ? `${Math.round(w.battery * 100)}%` : '–';
  const avgBatch = sum.batches ? (sum.samples / sum.batches).toFixed(1) : '–';
  return (
    `watch link: ${sum.samples} samples in ${sum.batches} batches (avg ${avgBatch}) over ${Math.round(sum.receivingForSec)} s; ` +
    `lost ${sum.missingBatches}/${sum.expectedBatches} batches (${sum.lossPct.toFixed(2)}%); ` +
    `max gap ${n0(sum.maxGapMs)} ms, gaps >1 s ${sum.gapsOver1s}; ` +
    `delay median ${n0(sum.latencyMedianMs)} ms, p95 ${n0(sum.latencyP95Ms)} ms; ` +
    `rate ${sum.rateHz ? sum.rateHz.toFixed(1) : '–'} Hz; ` +
    `watch: session ${w.runtime ?? '–'}, app ${d.appState ?? '–'}, debugger ${d.debugger === null ? '–' : d.debugger ? 'yes' : 'no'}, ` +
    `ack ${n0(d.ackMedianMs)}/${n0(d.ackMaxMs)} ms, batch ${d.batchAvg === null ? '–' : d.batchAvg.toFixed(1)}/${n0(d.batchMax)}, ` +
    `stale ${d.staleDropped ?? '–'}, timeouts ${d.ackTimeouts ?? '–'}, ` +
    `not sent ${w.batchesNotSent ?? '–'}, errors ${w.sendErrors ?? '–'}, battery ${battery}`
  );
}
