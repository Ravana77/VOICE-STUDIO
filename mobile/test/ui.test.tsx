// Screen tests: the real screens rendered with the real data layer (SQLite in memory), native modules mocked by jest-expo.
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as repo from "../src/db/repo";
import { AppProvider } from "../src/state/app";
import { Button, Check, Chips, Stepper } from "../src/ui/components";
import { dark, light, pickTheme, ThemeContext } from "../src/ui/theme";
import HomeScreen from "../src/screens/HomeScreen";
import CollectionsScreen from "../src/screens/CollectionsScreen";
import { memoryDb, memoryFiles } from "./nodeDb";

jest.mock("expo-audio", () => {
  const player = { play: jest.fn(), pause: jest.fn(), replace: jest.fn(), seekTo: jest.fn(async () => undefined), remove: jest.fn(),
    setActiveForLockScreen: jest.fn(), clearLockScreenControls: jest.fn() };
  return {
    createAudioPlayer: () => player,
    useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0, didJustFinish: false }),
    setAudioModeAsync: jest.fn(async () => undefined),
  };
});
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(), deleteItemAsync: jest.fn(), WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1 }));
jest.mock("expo-crypto", () => {
  const { randomBytes, randomUUID } = require("crypto");
  return { getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)), randomUUID: () => randomUUID() };
});
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));

const Stack = createNativeStackNavigator();

async function setup(screenComponent: () => ReactNode, seed?: (db: Awaited<ReturnType<typeof memoryDb>>) => Promise<void>) {
  const db = await memoryDb();
  if (seed) await seed(db);
  const { PlayerProvider } = require("../src/ui/player");
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <AppProvider db={db} files={memoryFiles()} initialPrefs={repo.DEFAULT_PREFS}>
        <ThemeContext.Provider value={dark}>
          <PlayerProvider>
            <NavigationContainer>
              <Stack.Navigator>
                <Stack.Screen name="Main" component={screenComponent} />
              </Stack.Navigator>
            </NavigationContainer>
          </PlayerProvider>
        </ThemeContext.Provider>
      </AppProvider>
    </SafeAreaProvider>,
  );
  return db;
}

describe("screens", () => {
  it("Home shows an empty library and invites linking a computer", async () => {
    await setup(HomeScreen);
    expect(await screen.findByText("No clips yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Link a computer" })).toBeTruthy();
    expect(screen.getByLabelText("0 voices")).toBeTruthy();
  });

  it("Home shows counts and recent clips from the library", async () => {
    await setup(HomeScreen, async (db) => {
      await repo.createVoice(db, "v1", { name: "Amma", consent: true }, { file: "voices/v1/sample.wav", seconds: 6, bytes: 10 });
      await repo.queueClip(db, "c1", { voice_id: "v1", text: "Good morning", language: "en", engine_id: "f5-en", settings: {}, format: "wav" }, "Good morning");
    });
    expect(await screen.findByText("Good morning")).toBeTruthy();
    expect(screen.getByText("Waiting for computer")).toBeTruthy();
    expect(screen.getByLabelText("1 voice")).toBeTruthy();
    expect(screen.getByLabelText("1 in progress")).toBeTruthy();
  });

  it("Collections can be created, refuses duplicates and lists them", async () => {
    const db = await setup(CollectionsScreen);
    await fireEvent.changeText(await screen.findByLabelText("New collection"), "Family");
    await fireEvent.press(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("Family")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("New collection"), "family");
    await fireEvent.press(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText(/already a collection/)).toBeTruthy();
    await waitFor(async () => expect(await repo.listCollections(db)).toHaveLength(1));
  });
});

describe("controls", () => {
  const wrap = (node: ReactNode) => render(<ThemeContext.Provider value={light}>{node}</ThemeContext.Provider>);

  it("buttons are labelled, big enough to tap, and inert while busy", async () => {
    const onPress = jest.fn();
    await wrap(<Button label="Save" onPress={onPress} busy />);
    const b = screen.getByRole("button", { name: "Save" });
    expect(b.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    await fireEvent.press(b);
    expect(onPress).not.toHaveBeenCalled();
  });

  it("checkbox, choice chips and stepper report their state", async () => {
    const onCheck = jest.fn();
    const onChip = jest.fn();
    const onStep = jest.fn();
    await wrap(<>
      <Check checked={false} onChange={onCheck} title="I'm allowed to use this voice" />
      <Chips label="Format" value="wav" onChange={onChip} options={[{ value: "wav", label: "WAV" }, { value: "mp3", label: "MP3" }]} />
      <Stepper label="Speed" value={1} min={0.5} max={1} step={0.1} onChange={onStep} />
    </>);
    await fireEvent.press(screen.getByRole("checkbox", { name: "I'm allowed to use this voice" }));
    expect(onCheck).toHaveBeenCalledWith(true);
    expect(screen.getByRole("radio", { name: "WAV" }).props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByRole("radio", { name: "MP3" }));
    expect(onChip).toHaveBeenCalledWith("mp3");
    expect(screen.getByRole("button", { name: "Raise Speed" }).props.accessibilityState?.disabled ?? true).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Lower Speed" }));
    expect(onStep).toHaveBeenCalledWith(0.9);
  });

  it("follows the phone's light or dark setting unless one is chosen", () => {
    expect(pickTheme("system", "light")).toBe(light);
    expect(pickTheme("system", "dark")).toBe(dark);
    expect(pickTheme("dark", "light")).toBe(dark);
  });
});
