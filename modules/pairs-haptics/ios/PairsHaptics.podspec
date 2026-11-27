Pod::Spec.new do |s|
  s.name           = 'PairsHaptics'
  s.version        = '1.0.0'
  s.summary        = 'Core Haptics patterns for FaceUp Pairs'
  s.description    = 'Plays short haptic patterns (taps and rumbles) with Core Haptics.'
  s.author         = 'Cousins Beaudoin'
  s.homepage       = 'https://faceup.site'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreHaptics'

  s.source_files = '**/*.{h,m,swift}'
end
