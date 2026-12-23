// SIXTY-SEVENTH follow-up — Apple Watch accelerometer batches.
//
// The watch app (ios/SteadyPointWatch Watch App/SensorController.swift) sends
// raw x, y, z in g, gravity included — the same values the M5Stick sends — in
// binary batches of ~10 samples. Little-endian, version 1:
//   0  'S' 'P'  magic          8  u16 count       20 f64 lastT  (s, watch boot clock)
//   2  u8  version = 1         10 u16 reserved    28 f64 sentAt (s since 1970)
//   3  u8  type = 1            12 f64 firstT      36 count × (f32 x, f32 y, f32 z)
//   4  u32 seq
// Keep in step with SensorController.encodeBatch.

export const WATCH_BATCH_HEADER_BYTES = 36;
export const WATCH_BATCH_VERSION = 1;
export const WATCH_BATCH_TYPE_SAMPLES = 1;

// Uint8Array (or Buffer) -> { seq, count, firstT, lastT, sentAt, x, y, z } or
// null when it isn't a valid version-1 sample batch.
export function decodeWatchBatch(bytes) {
  if (!bytes || bytes.length < WATCH_BATCH_HEADER_BYTES) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint8(0) !== 0x53 || dv.getUint8(1) !== 0x50) return null;
  if (dv.getUint8(2) !== WATCH_BATCH_VERSION || dv.getUint8(3) !== WATCH_BATCH_TYPE_SAMPLES) return null;
  const seq = dv.getUint32(4, true);
  const count = dv.getUint16(8, true);
  if (bytes.length < WATCH_BATCH_HEADER_BYTES + count * 12) return null;
  const firstT = dv.getFloat64(12, true);
  const lastT = dv.getFloat64(20, true);
  const sentAt = dv.getFloat64(28, true);
  const x = new Array(count), y = new Array(count), z = new Array(count);
  for (let i = 0; i < count; i++) {
    const o = WATCH_BATCH_HEADER_BYTES + i * 12;
    x[i] = dv.getFloat32(o, true);
    y[i] = dv.getFloat32(o + 4, true);
    z[i] = dv.getFloat32(o + 8, true);
  }
  return { seq, count, firstT, lastT, sentAt, x, y, z };
}

// The watch's encoder, in JS — used by the tests (and documents the format).
export function encodeWatchBatch({ seq, firstT, lastT, sentAt, x, y, z }) {
  const count = x.length;
  const bytes = new Uint8Array(WATCH_BATCH_HEADER_BYTES + count * 12);
  const dv = new DataView(bytes.buffer);
  dv.setUint8(0, 0x53); dv.setUint8(1, 0x50);
  dv.setUint8(2, WATCH_BATCH_VERSION); dv.setUint8(3, WATCH_BATCH_TYPE_SAMPLES);
  dv.setUint32(4, seq >>> 0, true);
  dv.setUint16(8, count, true);
  dv.setUint16(10, 0, true);
  dv.setFloat64(12, firstT, true);
  dv.setFloat64(20, lastT, true);
  dv.setFloat64(28, sentAt, true);
  for (let i = 0; i < count; i++) {
    const o = WATCH_BATCH_HEADER_BYTES + i * 12;
    dv.setFloat32(o, x[i], true);
    dv.setFloat32(o + 4, y[i], true);
    dv.setFloat32(o + 8, z[i], true);
  }
  return bytes;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = (() => {
  const t = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

// Plain base64 decoder (no dependency): the native bridge passes each batch
// as a base64 string.
export function base64ToBytes(b64) {
  const s = String(b64 || '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let o = 0, buf = 0, bits = 0;
  for (let i = 0; i < s.length; i++) {
    buf = (buf << 6) | B64_LOOKUP[s.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 0xff;
    }
  }
  return o === out.length ? out : out.subarray(0, o);
}

export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    s += b === undefined ? '=' : B64[(n >> 6) & 63];
    s += c === undefined ? '=' : B64[n & 63];
  }
  return s;
}
