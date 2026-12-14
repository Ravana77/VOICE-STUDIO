// Records a voice sample with a live level meter and timer. Stops by itself at 30 seconds, and if a
// call or another app takes the microphone, or the app is closed, it keeps what was recorded so far.
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, Pressable, Text, View } from "react-native";
import { formatDuration } from "../../../shared/src/format";
import { Button, Icon, Notice } from "./components";
import { PlayButton } from "./player";
import { useTheme } from "./theme";

const MAX_SECONDS = 30;

export interface Recording { uri: string; seconds: number }

export function Recorder({ onChange }: { onChange: (r: Recording | null) => void }) {
  const t = useTheme();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const state = useAudioRecorderState(recorder, 100);
  const [result, setResult] = useState<Recording | null>(null);
  const [problem, setProblem] = useState<{ text: string; settings?: boolean } | null>(null);
  const recordingRef = useRef(false);
  recordingRef.current = state.isRecording;

  async function start() {
    setProblem(null);
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setProblem({ text: "Voice Studio needs the microphone to record a sample. You can allow it in Settings, or choose a sound file instead.", settings: !perm.canAskAgain });
      return;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setResult(null);
      onChange(null);
    } catch (e) {
      setProblem({ text: `The microphone couldn't start: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  async function stop(reason?: string) {
    if (!recordingRef.current) return;
    const seconds = recorder.currentTime || state.durationMillis / 1000;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    const uri = recorder.uri;
    if (!uri) {
      setProblem({ text: "The recording couldn't be saved. Try again." });
      return;
    }
    const r = { uri, seconds };
    setResult(r);
    onChange(r);
    if (reason) setProblem({ text: reason });
  }

  // Stop cleanly if the app goes to the background (a call, the home button) or time runs out.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active" && recordingRef.current) stop("Recording stopped when the app was closed. Your sample so far is kept.");
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (state.isRecording && state.durationMillis >= MAX_SECONDS * 1000) stop(`Stopped at ${MAX_SECONDS} seconds. Only the first 12 seconds are used.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.durationMillis]);

  const seconds = state.isRecording ? state.durationMillis / 1000 : result?.seconds ?? 0;
  const level = state.isRecording && state.metering != null ? Math.max(0, Math.min(1, (state.metering + 60) / 60)) : 0;
  const hint = seconds < 3 ? "Keep going: at least 3 seconds" : seconds <= 12 ? "Good length" : "Long: about the first 12 s are used";

  return (
    <View style={{ gap: 12, alignItems: "center" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={state.isRecording ? "Stop recording" : result ? "Record again" : "Start recording"}
        onPress={() => (state.isRecording ? stop() : start())}
        style={({ pressed }) => ({ width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center",
          backgroundColor: state.isRecording ? t.dangerSoft : t.accentSoft, borderWidth: 3, borderColor: state.isRecording ? t.danger : t.accent,
          opacity: pressed ? 0.8 : 1, transform: [{ scale: 1 + level * 0.12 }] })}
      >
        <Icon name={state.isRecording ? "stop" : "mic"} size={40} color={state.isRecording ? t.danger : t.accent} />
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={{ color: t.text, fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{formatDuration(seconds)}</Text>
      {(state.isRecording || result) ? <Text style={{ color: seconds < 3 ? t.warning : t.teal }}>{hint}</Text> : (
        <Text style={{ color: t.text2, textAlign: "center" }}>Tap to record 5 to 12 seconds in a quiet room.</Text>
      )}
      {result && !state.isRecording ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <PlayButton trackKey={`rec:${result.uri}`} uri={result.uri} title="Your recording" subtitle="Voice sample" />
          <Text style={{ color: t.text2 }}>Listen back</Text>
        </View>
      ) : null}
      {problem ? (
        <Notice kind={problem.settings ? "error" : "info"} action={problem.settings ? <Button compact label="Open Settings" onPress={() => Linking.openSettings()} /> : undefined}>
          {problem.text}
        </Notice>
      ) : null}
    </View>
  );
}
