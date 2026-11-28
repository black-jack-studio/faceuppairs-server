Pod::Spec.new do |s|
  s.name           = 'PairsICloud'
  s.version        = '1.0.0'
  s.summary        = 'iCloud key-value storage for FaceUp Pairs'
  s.description    = 'Keeps the anonymous player account in iCloud, so every device on the same Apple ID finds it.'
  s.author         = 'Cousins Beaudoin'
  s.homepage       = 'https://faceup.site'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
end
