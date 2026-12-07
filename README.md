# multi-tenant-mobile

React Native (bare CLI, RN 0.88) app for the multi-tenant Teams-style chat. It talks to the same NestJS backend as the web app (`multi-tenant`), so accounts, workspaces and messages are shared.

## Features (part 1)

- Sign in with an invited account (session kept in AsyncStorage under `auth-storage`)
- Workspace home: channels, direct messages (your own account pinned first as notes to self) and groups, with search and pull to refresh
- Live messaging over socket.io: channels, DMs and groups, with optimistic sends, older history on scroll and typing indicators
- Unread badges (per conversation and on the Chats tab) that clear once the newest message is on screen
- Presence dots, status messages and "last seen"
- Create channels
- Light and dark themes that follow the device
- Settings: profile summary and sign out (signing out clears every store and closes the socket)

Coming in later parts: message actions (edit, delete for everyone or for me, reactions, replies, threads, attachments), profile editing, activity, search, meetings and calls.

## Requirements

- Node 22+
- Android Studio with an Android SDK and an emulator or device (`JAVA_HOME` set to Android Studio's JBR)
- For iOS: macOS with Xcode and CocoaPods (`cd ios && bundle install && bundle exec pod install`)

## Run

```sh
npm install
npm start          # Metro bundler
npm run android    # in a second terminal: build and install on the emulator/device
npm run ios        # macOS only
```

## Backend

The API address lives in `src/config.ts` (`API_URL`). It points at the production Railway server by default. To use a local backend, change it to your machine's address, e.g. `http://10.0.2.2:3333` for the Android emulator.

## Checks

```sh
npx tsc --noEmit
npm run lint
npm test
cd android && ./gradlew assembleDebug
```

## Structure

```
src/
  config.ts          API_URL
  theme.ts           light/dark colour tokens (same as the web app)
  lib/               http (timeouts, errors), socket singleton, schemas, presence, send helpers
  stores/            zustand stores: auth, org, channels, messages, dms, groups, unread, typing
  hooks/useRealtime  every global socket listener, registered once per signed-in token
  navigation/        native stack + bottom tabs
  screens/           Login, Chats, Channel, DirectMessage, Group, Settings
  components/        Avatar, Badge, PresenceDot, MessageList, Composer, ConversationShell
```
