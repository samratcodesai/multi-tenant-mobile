/**
 * @format
 */

import { AppRegistry } from 'react-native'
import { registerGlobals } from '@livekit/react-native'
import App from './App'
import { name as appName } from './app.json'
import { setupBackgroundPush } from './src/lib/push'

registerGlobals()
setupBackgroundPush()

AppRegistry.registerComponent(appName, () => App)
