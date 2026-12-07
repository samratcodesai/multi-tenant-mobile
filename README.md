# multi-tenant-mobile

React Native (bare CLI, RN 0.88) app for the multi-tenant Teams-style chat. It talks to the same NestJS backend as the web app (`multi-tenant`), so accounts, workspaces and messages are shared.

## Features

- Sign in with an invited account (session kept in AsyncStorage under `auth-storage`)
- Workspace home: channels, direct messages (your own account pinned first as notes to self) and groups, with search and pull to refresh
- Live messaging over socket.io: channels, DMs and groups, with optimistic sends, older history on scroll and typing indicators
- Long-press message actions: edit/delete your messages, delete DMs for yourself, and add or toggle reactions
- Quote replies in DMs, channel threads with paged replies, and teammate mentions in channel messages
- Attach up to five files (10 MB each) to channels, DMs, and groups; image previews load from the authenticated attachment endpoint
- Unread badges (per conversation and on the Chats tab) that clear once the newest message is on screen
- Presence dots, status messages and "last seen"
- Create channels
- Light and dark themes that follow the device
- Settings: profile summary and sign out (signing out clears every store and closes the socket)

Coming in later parts: profile editing, activity, search, meetings and calls.

Non-image attachments currently display filenames only; opening or downloading them in the app is not implemented yet.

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

## Install on your iPhone (Mac required)

An APK is Android-only. iPhone installation requires an iOS build signed with
your Apple developer team. The iOS project is included, but no signed iPhone
build has been generated or tested on Windows.

1. Transfer the latest mobile changes to your Mac, or commit/push them before
   cloning/pulling the mobile repository there. Uncommitted Windows changes
   will not appear when you clone the repository.
2. Install Node 22.11 or newer, Ruby/Bundler, and an Xcode version that supports
   your iPhone's iOS version. Open Xcode once to finish installing its components.
3. In the mobile repository root, run these commands in **macOS Terminal**:

   ```sh
   npm ci
   bundle install
   cd ios
   bundle exec pod install
   open MultiTenantMobile.xcworkspace
   ```

   CocoaPods creates the workspace and links the native dependencies, including
   the document picker. Open the generated workspace, not just the Xcode project.
4. Sign into your Apple developer account in Xcode's Settings > Accounts.
   Select the **MultiTenantMobile** target > **Signing & Capabilities**, enable
   **Automatically manage signing**, and select your developer team for both
   Debug and Release. The current bundle identifier is `com.multitenant.mobile`;
   if it is unavailable to your team, choose a unique identifier for both
   configurations. Keep signing keys and account credentials out of Git.
5. Connect and unlock your iPhone, trust the Mac, enable **Developer Mode** on
   the phone if prompted, and select the iPhone as the Xcode run destination.
6. To keep using the app without Metro or your Mac running, open
   **Product > Scheme > Edit Scheme > Run > Info** and select **Release** as
   the build configuration, then choose **Product > Run**. The Release build
   includes the JavaScript bundle; it still needs internet to reach Railway.

After installation, test sign-in, messaging, and file selection on the phone.
This direct-device workflow does not require TestFlight or manually exporting
an IPA. TestFlight distribution is a separate step requiring an App Store
Connect app record, a signed archive, and Apple's upload validation.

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
  screens/           Login, Chats, Channel, Thread, DirectMessage, Group, Settings
  components/        Avatar, Badge, PresenceDot, MessageList, MessageAttachment, Composer, ConversationShell
  hooks/             useRealtime, useAttachmentDraft
```
