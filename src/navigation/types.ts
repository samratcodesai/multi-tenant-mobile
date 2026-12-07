export type RootStackParamList = {
  Login: undefined
  Main: undefined
  Channel: { channelId: string }
  DirectMessage: { userId: string }
  Group: { groupId: string }
}

export type MainTabParamList = {
  Chats: undefined
  Settings: undefined
}
