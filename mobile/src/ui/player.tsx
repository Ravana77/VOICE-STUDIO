// One player for the whole app, so only one clip plays at a time. It appears in the phone's
// notification shade / lock screen with play and pause (system media controls), keeps playing
// when the screen locks, and pauses for calls and other apps' audio.
import { createAudioPlayer, setAudioModeAsync, useAudioPlayerStatus, type AudioPlayer } from "expo-audio";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { formatDuration } from "../../../shared/src/format";
import { Icon, IconButton } from "./components";
import { useTheme } from "./theme";

interface Track { key: string; uri: string; title: string; subtitle: string }

interface PlayerValue {
  current: Track | null;
  playing: boolean;
  position: number;
  duration: number;
  toggle: (track: Track) => void;
  stop: () => void;
  isCurrent: (key: string) => boolean;
}

const PlayerContext = createContext<PlayerValue | null>(null);

export function usePlayer(): PlayerValue {
  const v = useContext(PlayerContext);
  if (!v) throw new Error("usePlayer outside PlayerProvider");
  return v;
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const playerRef = useRef<AudioPlayer | null>(null);
  if (!playerRef.current) playerRef.current = createAudioPlayer(null, { updateInterval: 250 });
  const player = playerRef.current;
  const status = useAudioPlayerStatus(player);
  const [current, setCurrent] = useState<Track | null>(null);

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix", allowsRecording: false })
      .catch(() => undefined);
    return () => player.remove();
  }, [player]);

  useEffect(() => {
    if (status.didJustFinish) {
      // Pause first: on Android the player still means to play after the end, so seeking back
      // alone would start the clip again, over and over.
      player.pause();
      player.seekTo(0).catch(() => undefined);
    }
  }, [status.didJustFinish, player]);

  const toggle = useCallback((track: Track) => {
    if (current?.key === track.key) {
      if (status.playing) player.pause();
      else player.play();
      return;
    }
    player.replace({ uri: track.uri });
    setCurrent(track);
    player.play();
    try {
      player.setActiveForLockScreen(true, { title: track.title, artist: track.subtitle, albumTitle: "Voice Studio" }, { showSeekForward: false, showSeekBackward: false });
    } catch {
      // Lock screen controls aren't available on this device; playback still works.
    }
  }, [current, player, status.playing]);

  const stop = useCallback(() => {
    player.pause();
    try {
      player.clearLockScreenControls();
    } catch {
      /* not active */
    }
    setCurrent(null);
  }, [player]);

  const value = useMemo<PlayerValue>(() => ({
    current, playing: status.playing, position: status.currentTime, duration: status.duration, toggle, stop,
    isCurrent: (key) => current?.key === key,
  }), [current, status.playing, status.currentTime, status.duration, toggle, stop]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

/** A play/pause button for one clip or sample. */
export function PlayButton({ trackKey, uri, title, subtitle, size = 44 }: { trackKey: string; uri: string | null; title: string; subtitle: string; size?: number }) {
  const t = useTheme();
  const p = usePlayer();
  const on = p.isCurrent(trackKey) && p.playing;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={on ? `Pause ${title}` : `Play ${title}`} disabled={!uri}
      onPress={() => uri && p.toggle({ key: trackKey, uri, title, subtitle })}
      style={({ pressed }) => ({ width: Math.max(48, size), height: Math.max(48, size), alignItems: "center", justifyContent: "center", opacity: !uri ? 0.4 : pressed ? 0.7 : 1 })}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: on ? t.accent : t.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name={on ? "pause" : "play"} size={size * 0.45} color={on ? t.accentInk : t.accent} style={on ? undefined : { marginLeft: 2 }} />
      </View>
    </Pressable>
  );
}

/** Shows what's playing above the tab bar, with pause and close. */
export function MiniPlayer() {
  const t = useTheme();
  const p = usePlayer();
  if (!p.current) return null;
  const pct = p.duration ? Math.min(1, p.position / p.duration) : 0;
  return (
    <View style={{ backgroundColor: t.surface, borderTopColor: t.border, borderTopWidth: 1 }}>
      <View style={{ height: 2, backgroundColor: t.surface2 }}><View style={{ height: 2, width: `${pct * 100}%`, backgroundColor: t.accent }} /></View>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, gap: 4 }}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: t.text, fontWeight: "600" }}>{p.current.title}</Text>
          <Text numberOfLines={1} style={{ color: t.text2, fontSize: 12 }}>
            {p.current.subtitle} · {formatDuration(p.position)}{p.duration ? ` / ${formatDuration(p.duration)}` : ""}
          </Text>
        </View>
        <IconButton icon={p.playing ? "pause" : "play"} label={p.playing ? "Pause" : "Play"} onPress={() => p.current && p.toggle(p.current)} />
        <IconButton icon="close" label="Stop playing" onPress={p.stop} />
      </View>
    </View>
  );
}
