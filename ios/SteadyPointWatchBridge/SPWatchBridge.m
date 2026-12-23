// SIXTY-SEVENTH follow-up — Watch Connectivity bridge (iPhone side).
//
// Native module "SPWatch" (old architecture, like the rest of the app).
// Receives the Apple Watch app's accelerometer batches and status messages and
// passes them to JS as events; sends START / STOP to the watch.
//
// Built as a local CocoaPod (ios/SteadyPointWatchBridge, listed in the
// Podfile), so no change to the Xcode project file is needed for the iPhone
// side. iOS only — Android never sees it.
//
// Events:
//   SPWatchBatch  { b64, rxMs }   one binary batch (decoded in JS,
//                                 src/utils/watchPacket.js), and when the
//                                 phone received it (ms since 1970)
//   SPWatchStatus { ...dict, rxMs } the watch's 5-second status message
//   SPWatchState  { supported, activated, paired, installed, reachable }

#import "SPWatchBridge.h"

@implementation SPWatchBridge {
  BOOL _hasListeners;
}

RCT_EXPORT_MODULE(SPWatch);

+ (BOOL)requiresMainQueueSetup
{
  return YES;
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[ @"SPWatchBatch", @"SPWatchStatus", @"SPWatchState" ];
}

- (void)startObserving
{
  _hasListeners = YES;
}

- (void)stopObserving
{
  _hasListeners = NO;
}

static double nowMs(void)
{
  return [[NSDate date] timeIntervalSince1970] * 1000.0;
}

- (NSDictionary *)stateDict
{
  if (![WCSession isSupported]) {
    return @{ @"supported" : @NO, @"activated" : @NO, @"paired" : @NO, @"installed" : @NO, @"reachable" : @NO };
  }
  WCSession *s = [WCSession defaultSession];
  BOOL activated = s.activationState == WCSessionActivationStateActivated;
  // isPaired / isWatchAppInstalled are only meaningful once activated.
  return @{
    @"supported" : @YES,
    @"activated" : @(activated),
    @"paired" : @((BOOL)(activated && s.isPaired)),
    @"installed" : @((BOOL)(activated && s.isWatchAppInstalled)),
    @"reachable" : @((BOOL)(activated && s.isReachable)),
  };
}

- (void)emitState
{
  if (_hasListeners) {
    [self sendEventWithName:@"SPWatchState" body:[self stateDict]];
  }
}

RCT_EXPORT_METHOD(activate)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    if (![WCSession isSupported]) {
      [self emitState];
      return;
    }
    WCSession *s = [WCSession defaultSession];
    s.delegate = self;
    if (s.activationState == WCSessionActivationStateActivated) {
      [self emitState];
    } else {
      [s activateSession];
    }
  });
}

RCT_EXPORT_METHOD(getState : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
{
  resolve([self stateDict]);
}

RCT_EXPORT_METHOD(sendCommand : (NSString *)cmd resolver : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
{
  if (![WCSession isSupported]) {
    reject(@"unsupported", @"Watch Connectivity isn't available on this iPhone.", nil);
    return;
  }
  WCSession *s = [WCSession defaultSession];
  if (s.activationState != WCSessionActivationStateActivated || !s.isReachable) {
    reject(@"unreachable", @"Open SteadyPoint on the Apple Watch first.", nil);
    return;
  }
  [s sendMessage:@{ @"cmd" : cmd }
      replyHandler:^(NSDictionary<NSString *, id> *reply) {
        resolve(reply ?: @{});
      }
      errorHandler:^(NSError *error) {
        reject(@"send_failed", error.localizedDescription, error);
      }];
}

// MARK: - WCSessionDelegate

- (void)session:(WCSession *)session
    activationDidCompleteWithState:(WCSessionActivationState)activationState
                             error:(NSError *)error
{
  [self emitState];
}

- (void)sessionDidBecomeInactive:(WCSession *)session
{
  [self emitState];
}

- (void)sessionDidDeactivate:(WCSession *)session
{
  // The user switched to another watch: activate again for the new one.
  [session activateSession];
}

- (void)sessionReachabilityDidChange:(WCSession *)session
{
  [self emitState];
}

- (void)sessionWatchStateDidChange:(WCSession *)session
{
  [self emitState];
}

- (void)session:(WCSession *)session didReceiveMessageData:(NSData *)messageData
{
  if (!_hasListeners) return;
  [self sendEventWithName:@"SPWatchBatch"
                     body:@{ @"b64" : [messageData base64EncodedStringWithOptions:0], @"rxMs" : @(nowMs()) }];
}

- (void)session:(WCSession *)session
    didReceiveMessageData:(NSData *)messageData
             replyHandler:(void (^)(NSData *))replyHandler
{
  [self session:session didReceiveMessageData:messageData];
  replyHandler([NSData data]);
}

- (void)forwardMessage:(NSDictionary<NSString *, id> *)message
{
  if (!_hasListeners) return;
  if (![message[@"type"] isEqual:@"status"]) return;
  NSMutableDictionary *body = [message mutableCopy];
  body[@"rxMs"] = @(nowMs());
  [self sendEventWithName:@"SPWatchStatus" body:body];
}

- (void)session:(WCSession *)session didReceiveMessage:(NSDictionary<NSString *, id> *)message
{
  [self forwardMessage:message];
}

- (void)session:(WCSession *)session
    didReceiveMessage:(NSDictionary<NSString *, id> *)message
         replyHandler:(void (^)(NSDictionary<NSString *, id> *))replyHandler
{
  [self forwardMessage:message];
  replyHandler(@{});
}

@end
