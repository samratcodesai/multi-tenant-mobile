export type RootStackParamList = {
  Login: undefined
  Main: undefined
  Channel: { channelId: string }
  Thread: { channelId: string; rootMessageId: string }
  DirectMessage: { userId: string }
  Group: { groupId: string }
}

export type MainTabParamList = {
  Chats: undefined
  Settings: undefined
}
