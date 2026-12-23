// SIXTY-SEVENTH follow-up — steady 50 Hz playout of the watch's batches.
//
// Watch samples arrive in bursts (10 at a time, ~5 times a second, with
// jitter). The app's live pipeline expects one sample every ~20 ms, like the
// M5Stick: bursts would make the sound jump and upset the rate estimate. So
// samples are queued and released at their own (watch-clock) times, a fixed
// delay behind real time.
//
// Watch time -> phone time: offset = phone receive time − watch time of the
// batch's last sample. The smallest offset among recent batches is the one
// with the least transport jitter; samples play at watchTime + offset + delay.
// A jump in the watch's timestamps (gap > RESYNC_GAP_MS, or backwards — e.g.
// the watch app restarted) clears the queue and starts over.
//
// SIXTY-EIGHTH (68a): catch up instead of falling behind. A sample that is
// already more than STALE_MS old when it arrives (measured against the
// freshest recent batch) is skipped and counted, so a delivery backlog never
// turns into seconds of old data being played. STALE_MS leaves room for the
// watch's largest batch (2 s) plus transport.

export const PLAYOUT_DELAY_MS = 500;
export const RESYNC_GAP_MS = 2000;
export const STALE_MS = 2500;
const OFFSETS_KEEP = 50; // ~10 s of batches
const MAX_QUEUE = 1000; // ~20 s at 50 Hz

export function createWatchPlayout({ delayMs = PLAYOUT_DELAY_MS, staleMs = STALE_MS } = {}) {
  let queue = []; // { tMs, x, y, z } in watch time order
  let offsets = [];
  let base = null;
  let lastQueuedTms = null;
  let stats = { late: 0, skipped: 0, dropped: 0, resyncs: 0, played: 0 };

  function resync() {
    queue = [];
    offsets = [];
    base = null;
    lastQueuedTms = null;
  }

  function push(b, rxMs) {
    if (!b || !b.count) return;
    const firstMs = b.firstT * 1000;
    const lastMs = b.lastT * 1000;
    if (lastQueuedTms !== null && (firstMs - lastQueuedTms > RESYNC_GAP_MS || lastMs < lastQueuedTms - RESYNC_GAP_MS)) {
      resync();
      stats.resyncs += 1;
    }
    offsets.push(rxMs - lastMs);
    if (offsets.length > OFFSETS_KEEP) offsets.shift();
    base = Math.min(...offsets);

    for (let i = 0; i < b.count; i++) {
      const tMs = b.count > 1 ? firstMs + ((lastMs - firstMs) * i) / (b.count - 1) : lastMs;
      if (lastQueuedTms !== null && tMs <= lastQueuedTms) continue; // already have it
      if (rxMs - (tMs + base) > staleMs) {
        // too old to be "live": skip it, but remember we've had it
        stats.skipped += 1;
        lastQueuedTms = tMs;
        continue;
      }
      if (tMs + base + delayMs < rxMs) stats.late += 1;
      queue.push({ tMs, x: b.x[i], y: b.y[i], z: b.z[i] });
      lastQueuedTms = tMs;
    }
    if (queue.length > MAX_QUEUE) {
      stats.dropped += queue.length - MAX_QUEUE;
      queue = queue.slice(queue.length - MAX_QUEUE);
    }
  }

  // Samples due by nowMs (phone clock), oldest first.
  function drain(nowMs) {
    if (base === null || !queue.length) return [];
    let n = 0;
    while (n < queue.length && queue[n].tMs + base + delayMs <= nowMs) n++;
    if (!n) return [];
    const out = queue.slice(0, n);
    queue = queue.slice(n);
    stats.played += n;
    return out;
  }

  return {
    push,
    drain,
    reset: () => {
      resync();
      stats = { late: 0, skipped: 0, dropped: 0, resyncs: 0, played: 0 };
    },
    queued: () => queue.length,
    stats: () => ({ ...stats }),
  };
}
