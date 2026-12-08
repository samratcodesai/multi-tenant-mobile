const fs = require('fs')
const path = require('path')

// React Native Firebase needs a Firebase iOS app and static frameworks. Until
// ios/MultiTenantMobile/GoogleService-Info.plist exists it is left out of the iOS
// build so the app keeps building and simply runs without push notifications.
const iosFirebaseConfigured = fs.existsSync(
  path.join(__dirname, 'ios', 'MultiTenantMobile', 'GoogleService-Info.plist'),
)

module.exports = {
  dependencies: iosFirebaseConfigured
    ? {}
    : {
        '@react-native-firebase/app': { platforms: { ios: null } },
        '@react-native-firebase/messaging': { platforms: { ios: null } },
      },
}
