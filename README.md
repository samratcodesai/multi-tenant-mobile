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
- Share channel and DM links that open the corresponding conversation in the mobile app
- Search server-side message history, preview surrounding messages, and open the matching conversation or thread
- Presence dots, status messages and "last seen"
- Create channels and private groups; use **Groups > +** to select at least two other members. In a group, **Manage group members** lets you add/remove people or leave. Membership changes use the same live workspace as the web app.
- Light and dark themes that follow the device
- Settings: change your profile photo or password, rename yourself as a workspace owner, or confirm permanent account deletion. Organization-managed emails and member names are read-only.
- Workspace owners can update the organization name and upload or remove its logo from Settings.
- Workspace owners and admins can invite, edit, and remove organization members; owners can grant or revoke admin access. Invite setup links are shown for sharing and expire after 24 hours.
- Activate workspace invitations in the app with a password and confirmation; setup links can open the native screen directly, and activation signs into the new account.
- Choose your presence (including **Appear offline**) or reset to automatic. Set a status message with an expiry, keep its existing expiry, or clear it.
- Tap a non-image attachment to download it privately and save it with the Android/iOS system file picker. Open the saved file from the selected location using a compatible app.
- Activity tab: live unread badge, All/Unread and type filters, newer/older pages, pull to refresh, and mark one/all read. DM and mention notifications open their conversation; task notifications open the corresponding task, and meeting notifications open the meeting in the Meetings tab. Mark all read covers all types only up to the latest inbox refresh; reading activity alone does not mark chat messages read.
- Files tab: search and filter the channel attachment library, browse cursor pages, preview images, and save files with the system picker. Personal DM attachments remain private and never appear in the library.
- Tasks tab: view private tasks as creator or assignee, filter by ownership/status, create and edit task details, update status, and open task updates from Activity.
- Notification preferences: enable or pause in-app alerts and configured push notifications, review/unmute muted conversations, and mute/unmute channels or DMs from the conversation header. Do not disturb also pauses alerts; unread badges and Activity continue updating.
- Meetings tab: list (Upcoming/Past/Cancelled) and weekly calendar views, schedule/edit/cancel as the organizer, respond Accept/Tentative/Decline, and join the LiveKit meeting call with microphone and camera controls. While you are in a meeting, teammates see you as "In a call".
- Chat calls: start an audio or video call from a DM or group header (not in notes to self). Incoming calls ring (vibration) with Accept/Decline while the app is open; the active call can be minimized to a floating bar, and Android back minimizes it. Only one call at a time: a meeting and a chat call cannot run together.
- Push notifications (needs Firebase setup, below): the app registers this device after sign-in and unregisters it on sign-out. Tapping a notification opens the DM, mentioned channel, task, meeting, or Activity tab.
- Platform admin accounts get a separate admin app: list, create, and rename organizations, and edit, deactivate, or reactivate their members with replacement setup links to share. They have no workspace chat.
- Sign out clears user caches, leaves any active call, and closes the socket.

Not yet included or verified:

- Incoming chat calls only ring while the app is open; there is no push for them, and group messages do not create Activity entries, so they are not pushed either.
- Push also reaches the phone while the same user is active on the web.
- Opening a search result opens the conversation but does not scroll to the matching message.
- Calls are meant for the foreground: background call audio (iOS **Background Modes > Audio**, an Android microphone foreground service) is not configured, so the microphone may stop when the app is backgrounded.
- Calls and push have not been tested on a physical device here, and no iOS build has been made yet.

The mobile app uses production data by default; try mutations only in a designated test workspace.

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
   the document picker and native file downloader. Open the generated workspace, not just the Xcode project.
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

Meetings and chat calls use the LiveKit server configured on the backend. Chat-call media must use `wss://` (plain `ws://` is accepted only for a LiveKit server on the same machine).

## Push notifications (Firebase)

Push is off until Firebase is configured; without the files below the app builds and runs normally, and simply does not register for push.

1. Create a Firebase project and add an Android app with package `com.multitenant.mobile` and an iOS app with bundle ID `com.multitenant.mobile` (or your own identifier).
2. Android: download `google-services.json` into `android/app/`. The Google Services Gradle plugin is applied only when that file exists.
3. iOS (Mac): add `GoogleService-Info.plist` to `ios/MultiTenantMobile/` and to the Xcode target, upload an APNs authentication key in Firebase **Project settings > Cloud Messaging**, enable the **Push Notifications** and **Background Modes > Remote notifications** capabilities in Xcode, then run `bundle exec pod install` again. The Podfile switches to static frameworks and links React Native Firebase only when the plist exists.
4. Server: set `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` from a Firebase service account and run the backend migrations (see the server README). Keep these files and keys out of Git.

Android 13+ and iOS ask for notification permission after sign-in. Notifications are shown by the system while the app is in the background; in the foreground the app relies on live updates and badges instead.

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
  lib/               http (timeouts, errors), socket singleton, schemas, presence, send helpers, push, call presence
  stores/            zustand stores: auth, org, channels, messages, dms, groups, unread, typing, status, activity, notifications, messageSearch, sharedFiles, tasks, workspaceMembers, meetings, chatCalls, platformAdmin
  navigation/        native stack + bottom tabs, invitation/conversation deep links, push-tap navigation
  screens/           Login, PasswordSetup, Chats, MessageSearch, Activity, Meetings, Files, Tasks, TaskDetail, Channel, Thread, DirectMessage, Group, GroupMembers, Settings, Account, Status, NotificationPreferences, OrganizationSettings, WorkspaceMembers, PlatformAdmin, PlatformOrganization
  components/        Avatar, Badge, PresenceDot, MessageList, MessageAttachment, Composer, ConversationShell, ConversationMuteButton, CallRoom, MeetingCallView, ChatCallOverlay, ChatCallButtons
  hooks/             useRealtime (every global socket listener, once per signed-in token), useAttachmentDraft, usePushNotifications
```
