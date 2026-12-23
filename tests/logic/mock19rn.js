// SIXTY-SEVENTH follow-up: react-native for the watch link service test.
export const Platform = { get OS() { return globalThis.__os || 'ios'; } };
export const NativeModules = new Proxy({}, { get: (_, k) => (globalThis.__nativeModules || {})[k] });
export class NativeEventEmitter {
  constructor(m) { this.m = m; }
  addListener(name, fn) {
    const l = (globalThis.__emitListeners = globalThis.__emitListeners || []);
    const h = { name, fn }; l.push(h);
    return { remove: () => { const i = l.indexOf(h); if (i >= 0) l.splice(i, 1); } };
  }
}
export const emit = (n, body) => (globalThis.__emitListeners || []).filter((x) => x.name === n).forEach((x) => x.fn(body));
