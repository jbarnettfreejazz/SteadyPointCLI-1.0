// SIXTY-SEVENTH follow-up — Apple Watch link (iPhone only).
//
// Thin wrapper around the native "SPWatch" module
// (ios/SteadyPointWatchBridge/SPWatchBridge.m). On Android, or on an iPhone
// build made before `pod install` picked the module up, it is simply not
// available and every call is a harmless no-op.

import { NativeModules, NativeEventEmitter, Platform } from 'react-native';
import { base64ToBytes, decodeWatchBatch } from '../utils/watchPacket';

const NO_WATCH = { supported: false, activated: false, paired: false, installed: false, reachable: false };

function native() {
  if (Platform.OS !== 'ios') return null;
  return NativeModules?.SPWatch || null;
}

export function watchLinkAvailable() {
  return !!native();
}

export function activateWatchLink() {
  native()?.activate();
}

export async function getWatchState() {
  const m = native();
  if (!m) return NO_WATCH;
  try {
    return { ...NO_WATCH, ...(await m.getState()) };
  } catch (e) {
    return NO_WATCH;
  }
}

export function sendWatchCommand(cmd) {
  const m = native();
  if (!m) return Promise.reject(new Error('The Apple Watch link is only available on iPhone.'));
  return m.sendCommand(cmd);
}

let emitter = null;

// handlers: { onBatch(batch, rxMs), onStatus(status, rxMs), onState(state) }
// Returns an unsubscribe function.
export function subscribeWatch({ onBatch, onStatus, onState } = {}) {
  const m = native();
  if (!m) return () => {};
  if (!emitter) emitter = new NativeEventEmitter(m);
  const subs = [];
  if (onBatch) {
    subs.push(
      emitter.addListener('SPWatchBatch', (e) => {
        const b = decodeWatchBatch(base64ToBytes(e?.b64));
        if (b) onBatch(b, e.rxMs ?? Date.now());
      }),
    );
  }
  if (onStatus) subs.push(emitter.addListener('SPWatchStatus', (e) => onStatus(e, e?.rxMs ?? Date.now())));
  if (onState) subs.push(emitter.addListener('SPWatchState', (e) => onState({ ...NO_WATCH, ...e })));
  return () => subs.forEach((s) => s.remove());
}
