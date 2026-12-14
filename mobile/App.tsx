import { DarkTheme, DefaultTheme, NavigationContainer } from "@react-navigation/native";
import { createBottomTabNavigator, BottomTabBar } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Db } from "./src/db/db";
import { openDb } from "./src/db/expoDb";
import { getPrefs, type AppPrefs } from "./src/db/repo";
import { clearTempCopies, createExpoStore } from "./src/files/expoStore";
import type { FileStore } from "./src/files/store";
import type { RootParams, TabParams } from "./src/nav";
import { AppProvider, useApp } from "./src/state/app";
import { Icon, type IconName } from "./src/ui/components";
import { MiniPlayer, PlayerProvider } from "./src/ui/player";
import { pickTheme, ThemeContext, useSystemScheme, dark } from "./src/ui/theme";
import HomeScreen from "./src/screens/HomeScreen";
import VoicesScreen from "./src/screens/VoicesScreen";
import VoiceScreen from "./src/screens/VoiceScreen";
import AddVoiceScreen from "./src/screens/AddVoiceScreen";
import EditVoiceScreen from "./src/screens/EditVoiceScreen";
import CollectionsScreen from "./src/screens/CollectionsScreen";
import StudioScreen from "./src/screens/StudioScreen";
import ClipsScreen from "./src/screens/ClipsScreen";
import SettingsScreen from "./src/screens/SettingsScreen";
import LinkScreen from "./src/screens/LinkScreen";
import ComputerScreen from "./src/screens/ComputerScreen";

const Tab = createBottomTabNavigator<TabParams>();

// A pairing code opened from outside the app (for example the phone's own camera scanning the QR
// code) opens the Link screen with the code filled in. Linking still needs a tap there.
const linking = {
  prefixes: ["voicestudio://"],
  config: { screens: { Link: "link" } },
};
const Stack = createNativeStackNavigator<RootParams>();

const TAB_ICONS: Record<keyof TabParams, [IconName, IconName]> = {
  Home: ["home", "home-outline"],
  Voices: ["people", "people-outline"],
  Studio: ["mic", "mic-outline"],
  Clips: ["musical-notes", "musical-notes-outline"],
  Settings: ["settings", "settings-outline"],
};

function Tabs() {
  const { connection } = useApp();
  return (
    <Tab.Navigator
      tabBar={(props) => (
        <View>
          <MiniPlayer />
          <BottomTabBar {...props} />
        </View>
      )}
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => <Icon name={TAB_ICONS[route.name][focused ? 0 : 1]} size={size} color={color} />,
        tabBarLabelStyle: { fontSize: 12 },
        tabBarBadge: route.name === "Settings" && connection.state === "refused" ? "!" : undefined,
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: "Voice Studio", tabBarLabel: "Home" }} />
      <Tab.Screen name="Voices" component={VoicesScreen} />
      <Tab.Screen name="Studio" component={StudioScreen} />
      <Tab.Screen name="Clips" component={ClipsScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

function Themed() {
  const { prefs } = useApp();
  const system = useSystemScheme();
  const theme = pickTheme(prefs.theme, system);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.bg).catch(() => undefined);
  }, [theme.bg]);
  const base = theme.dark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, primary: theme.accent, background: theme.bg, card: theme.surface, text: theme.text, border: theme.border, notification: theme.danger },
  };
  return (
    <ThemeContext.Provider value={theme}>
      <PlayerProvider>
        <NavigationContainer theme={navTheme} linking={linking as never}>
          <StatusBar style={theme.dark ? "light" : "dark"} />
          <Stack.Navigator screenOptions={{ headerTintColor: theme.text, contentStyle: { backgroundColor: theme.bg } }}>
            <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen name="Voice" component={VoiceScreen} options={{ title: "Voice" }} />
            <Stack.Screen name="AddVoice" component={AddVoiceScreen} options={{ title: "Add a voice" }} />
            <Stack.Screen name="EditVoice" component={EditVoiceScreen} options={{ title: "Edit voice" }} />
            <Stack.Screen name="Collections" component={CollectionsScreen} />
            <Stack.Screen name="Link" component={LinkScreen} options={{ title: "Link a computer" }} />
            <Stack.Screen name="Computer" component={ComputerScreen} options={{ title: "Your computer" }} />
          </Stack.Navigator>
        </NavigationContainer>
      </PlayerProvider>
    </ThemeContext.Provider>
  );
}

export default function App() {
  const [ready, setReady] = useState<{ db: Db; files: FileStore; prefs: AppPrefs } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const db = await openDb();
      const files = createExpoStore();
      clearTempCopies();
      setReady({ db, files, prefs: await getPrefs(db) });
    })().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: dark.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ color: error ? dark.danger : dark.text2, textAlign: "center" }}>
          {error ? `Voice Studio couldn't open its library: ${error}` : "Opening your library…"}
        </Text>
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <AppProvider db={ready.db} files={ready.files} initialPrefs={ready.prefs}>
        <Themed />
      </AppProvider>
    </SafeAreaProvider>
  );
}
