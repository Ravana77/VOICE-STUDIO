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
  /** Opened from a pairing link (voicestudio://link?...): the code's fields, to confirm before linking. */
  Link: { v?: string; h?: string; p?: string; d?: string; k?: string; n?: string } | undefined;
  Computer: undefined;
};
