import type { NavigatorScreenParams } from "@react-navigation/native";

export type TabParams = {
  Home: undefined;
  Voices: undefined;
  Studio: { voiceId?: string } | undefined;
  Clips: undefined;
  Settings: undefined;
};

export type RootParams = {
  Tabs: NavigatorScreenParams<TabParams>;
  Voice: { id: string };
  AddVoice: undefined;
  EditVoice: { id: string };
  Collections: undefined;
  Link: undefined;
  Computer: undefined;
};
