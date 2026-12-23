// SIXTY-SEVENTH follow-up — Watch Connectivity bridge (iPhone side).
// See SPWatchBridge.m.

#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import <WatchConnectivity/WatchConnectivity.h>

@interface SPWatchBridge : RCTEventEmitter <RCTBridgeModule, WCSessionDelegate>
@end
