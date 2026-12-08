import type { NavigatorScreenParams } from '@react-navigation/native'

export type RootStackParamList = {
  Login: undefined
  PasswordSetup: { token?: string } | undefined
  Main: NavigatorScreenParams<MainTabParamList> | undefined
  PlatformAdmin: undefined
  PlatformOrganization: { organizationId: string }
  MessageSearch: undefined
  Channel: { channelId: string }
  Thread: { channelId: string; rootMessageId: string }
  TaskDetail: { taskId: string }
  DirectMessage: { userId: string }
  Group: { groupId: string }
  GroupMembers: { groupId?: string }
  Account: undefined
  Status: undefined
  NotificationPreferences: undefined
  OrganizationSettings: undefined
  WorkspaceMembers: undefined
}

export type MainTabParamList = {
  Chats: undefined
  Activity: undefined
  Meetings: { meetingId?: string } | undefined
  Files: undefined
  Tasks: undefined
  Settings: undefined
}
