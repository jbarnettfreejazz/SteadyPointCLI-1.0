import React from 'react';
const host = (name) => { const C = (props) => React.createElement(name, props, props.children); C.displayName = name; return C; };
export const View = host('View'), Text = host('Text'), Pressable = host('Pressable'), ScrollView = host('ScrollView'), TextInput = host('TextInput');
export const StyleSheet = { create: (s) => s, absoluteFillObject: {} };
export const Alert = { alert: (...a) => { (globalThis.__alerts = globalThis.__alerts || []).push(a); } };
export const Platform = { get OS() { return globalThis.__os || 'ios'; } };
export const BackHandler = { addEventListener: (ev, fn) => { const l = (globalThis.__back = globalThis.__back || []); const h = { ev, fn }; l.push(h); return { remove: () => { const i = l.indexOf(h); if (i >= 0) l.splice(i, 1); } }; } };
export const useFocusEffect = (cb) => { React.useEffect(() => cb(), [cb]); };
export const useColorScheme = () => globalThis.__scheme || 'light';
export const SafeAreaView = host('SafeAreaView');
export const useSafeAreaInsets = () => globalThis.__insets || { top: 0, bottom: 0, left: 0, right: 0 };
export const useNavigation = () => globalThis.__nav;
export const useStore = () => globalThis.__store;
export const startSimilarSession = (args) => { globalThis.__started = args.session; };
export const Svg = host('Svg'); export default Svg;
export const Line = host('Line'), Circle = host('Circle'), Path = host('Path'), Rect = host('Rect'), G = host('G'), Polyline = host('Polyline'), Defs = host('Defs'), LinearGradient = host('LinearGradient'), Stop = host('Stop');
export const SvgText = host('SvgText');
export const useBLE = () => ({ connect() {}, disconnect() {}, scan() {} });
export const startSession = () => {}, startCustomSession = () => {}, resetSetupConfig = () => {}, loadPinnedForEdit = () => {}, deletePinnedSession = () => {};
export const Animated = { View: host('AnimatedView'), Value: class { constructor(v) { this.v = v; } setValue() {} interpolate() { return 0; } }, timing: () => ({ start() {} }), loop: () => ({ start() {}, stop() {} }), sequence: () => ({}) };
export const ActivityIndicator = host('ActivityIndicator');
export const persistSave = async () => {};
export const saveSetupAsCustomSession = () => {};
export const KeyboardAvoidingView = host('KeyboardAvoidingView'), Keyboard = { dismiss() {} }, Switch = host('Switch'), Modal = host('Modal'), Image = host('Image'), TouchableOpacity = host('TouchableOpacity');
export const SafeAreaProvider = host('SafeAreaProvider');
export const Dimensions = { get: () => ({ width: 390, height: 844 }) };
export const endSession = (args) => { globalThis.__ended = args; };
export const applyCalibrationDuringSession = (p) => { (globalThis.__applied = globalThis.__applied || []).push(p); return true; };
export const noteFeedbackType = (f) => { (globalThis.__fb = globalThis.__fb || []).push(f); };
export const getResumableSession = async () => globalThis.__offer || null;
export const resumeSession = (args) => { globalThis.__resumed = args; };
export const declineResume = () => { globalThis.__declined = true; };
export const pitchRangeFor = (s) => (s?.bandFilterEnabled && s.tremorBandMaxHz > s.tremorBandMinHz ? { minHz: s.tremorBandMinHz, maxHz: s.tremorBandMaxHz } : { minHz: 3, maxHz: 14 });
// SIXTY-SEVENTH follow-up: native modules for the Apple Watch link. Tests set
// globalThis.__nativeModules (e.g. { SPWatch: fake }); events go through
// globalThis.__emit(name, body).
export const NativeModules = new Proxy({}, { get: (_, k) => (globalThis.__nativeModules || {})[k] });
export class NativeEventEmitter {
  constructor(m) { this.m = m; }
  addListener(name, fn) {
    const l = (globalThis.__emitListeners = globalThis.__emitListeners || []);
    const h = { name, fn }; l.push(h);
    globalThis.__emit = (n, body) => (globalThis.__emitListeners || []).filter((x) => x.name === n).forEach((x) => x.fn(body));
    return { remove: () => { const i = l.indexOf(h); if (i >= 0) l.splice(i, 1); } };
  }
}
