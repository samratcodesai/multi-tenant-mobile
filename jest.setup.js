/* eslint-env jest */
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest'))
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: { dirs: { CacheDir: '/cache' }, mkdir: jest.fn(), stat: jest.fn(), unlink: jest.fn() },
    config: jest.fn(),
  },
}))
jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn(),
  saveDocuments: jest.fn(),
  types: { allFiles: 'public.item', images: 'public.image' },
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  isErrorWithCode: (error) => typeof error === 'object' && error !== null && 'code' in error,
}))
jest.mock('@livekit/react-native', () => ({
  registerGlobals: jest.fn(),
  AudioSession: { startAudioSession: jest.fn(() => Promise.resolve()), stopAudioSession: jest.fn(() => Promise.resolve()) },
  LiveKitRoom: ({ children }) => children ?? null,
  VideoTrack: () => null,
  useLocalParticipant: () => ({ localParticipant: null, isMicrophoneEnabled: false, isCameraEnabled: false }),
  useTracks: () => [],
}))
jest.mock('livekit-client', () => ({ Track: { Source: { Camera: 'camera', Microphone: 'microphone' } } }))
// Firebase is "not configured" unless a test returns an app from getApps().
jest.mock('@react-native-firebase/app', () => ({ getApps: jest.fn(() => []) }))
jest.mock('@react-native-firebase/messaging', () => ({
  AuthorizationStatus: { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2, EPHEMERAL: 3 },
  getMessaging: jest.fn(() => ({})),
  getToken: jest.fn(() => Promise.resolve('fcm-token')),
  deleteToken: jest.fn(() => Promise.resolve()),
  requestPermission: jest.fn(() => Promise.resolve(1)),
  onTokenRefresh: jest.fn(() => jest.fn()),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  getInitialNotification: jest.fn(() => Promise.resolve(null)),
  setBackgroundMessageHandler: jest.fn(),
}))
