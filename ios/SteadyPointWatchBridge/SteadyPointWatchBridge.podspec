# SIXTY-SEVENTH follow-up — local pod for the iPhone side of the Apple Watch
# link (Watch Connectivity). Listed in ios/Podfile with :path, so `pod install`
# adds it to the app without editing the Xcode project file. iOS only.
Pod::Spec.new do |s|
  s.name         = 'SteadyPointWatchBridge'
  s.version      = '0.1.0'
  s.summary      = 'Watch Connectivity bridge for SteadyPoint (Apple Watch motion sensor).'
  s.homepage     = 'https://example.com/steadypoint' # placeholder; local pod, never published
  s.license      = { :type => 'Proprietary', :text => 'Part of SteadyPoint.' }
  s.authors      = 'James Barnett'
  s.platforms    = { :ios => '15.1' }
  s.source       = { :path => '.' }
  s.source_files = '*.{h,m}'
  s.frameworks   = 'WatchConnectivity'
  s.dependency 'React-Core'
end
