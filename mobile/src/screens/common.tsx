// Pieces several screens share: the computer status card and a clip row.
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Text, View } from "react-native";
import { formatDuration } from "../../../shared/src/format";
import { LANGUAGE_NAMES } from "../../../shared/src/languages";
import type { Clip } from "../db/repo";
import type { RootParams } from "../nav";
import { useApp } from "../state/app";
import { Badge, Body, Button, Card, Icon, Progress, Title } from "../ui/components";
import { PlayButton } from "../ui/player";
import { useTheme } from "../ui/theme";

export type RootNav = NativeStackNavigationProp<RootParams>;
export const useRootNav = () => useNavigation<RootNav>();

export function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

export function ago(iso: string | null | number) {
  if (!iso) return "never";
  const ms = Date.now() - (typeof iso === "number" ? iso : Date.parse(iso));
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min ago`;
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)} h ago`;
  return new Date(typeof iso === "number" ? iso : iso).toLocaleDateString();
}

/** details: show the Details button (left out on the computer's own screen, where it would reopen itself). */
export function ComputerCard({ details = true }: { details?: boolean } = {}) {
  const t = useTheme();
  const nav = useRootNav();
  const { computer, connection, runQueue } = useApp();
  if (!computer) {
    return (
      <Card>
        <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
          <Icon name="laptop-outline" size={22} color={t.accent} />
          <Title>Link your computer</Title>
        </View>
        <Body muted>
          Clips are made by Voice Studio on your computer. Link it once over your home Wi-Fi, and the phone can send it
          text and bring back the audio. Your voices and clips also work on the phone without it.
        </Body>
        <Button kind="primary" icon="qr-code-outline" label="Link a computer" onPress={() => nav.navigate("Link")} />
      </Card>
    );
  }
  const tone = connection.state === "online" ? t.teal : connection.state === "refused" ? t.danger : t.text3;
  const label = {
    none: "Not linked",
    checking: "Checking…",
    online: "Connected",
    offline: "Can't reach it right now",
    refused: "Needs attention",
  }[connection.state];
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tone }} />
        <View style={{ flex: 1 }}>
          <Title>{computer.name}</Title>
          <Body small muted>{label}{computer.last_ok_at ? ` · last connected ${ago(computer.last_ok_at)}` : ""}</Body>
        </View>
      </View>
      {connection.state === "offline" || connection.state === "refused" ? (
        <Body small muted>{connection.message}</Body>
      ) : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button compact icon="refresh" label="Check now" onPress={() => runQueue()} />
        {details ? <Button compact kind="ghost" label="Details" onPress={() => nav.navigate("Computer")} /> : null}
      </View>
    </Card>
  );
}

const STATUS: Record<Clip["status"], { label: string; tone: "neutral" | "accent" | "ok" | "danger" }> = {
  waiting: { label: "Waiting for computer", tone: "neutral" },
  sending: { label: "Sending", tone: "accent" },
  making: { label: "Making", tone: "accent" },
  done: { label: "Ready", tone: "ok" },
  failed: { label: "Didn't work", tone: "danger" },
  cancelled: { label: "Stopped", tone: "neutral" },
};

export function ClipRow({ clip, onPress }: { clip: Clip; onPress?: () => void }) {
  const t = useTheme();
  const { files } = useApp();
  const uri = clip.status === "done" && clip.file && files.exists(clip.file) ? files.uri(clip.file) : null;
  const s = STATUS[clip.status];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <PlayButton trackKey={`clip:${clip.id}`} uri={uri} title={clip.title || clip.text} subtitle={clip.voice_name || "Voice Studio"} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text onPress={onPress} accessibilityRole={onPress ? "button" : undefined} numberOfLines={2} style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>
          {clip.title || clip.text}
        </Text>
        <View style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <Badge text={s.label} tone={s.tone} />
          <Text style={{ color: t.text2, fontSize: 12 }}>
            {[clip.voice_name, LANGUAGE_NAMES[clip.language], clip.duration_s ? formatDuration(clip.duration_s) : null, clip.format.toUpperCase(),
              clip.origin === "computer" ? "from computer" : null].filter(Boolean).join(" · ")}
          </Text>
        </View>
        {clip.status === "making" || clip.status === "sending" ? <Progress value={clip.progress} /> : null}
        {clip.note && clip.status !== "done" ? <Text style={{ color: t.text3, fontSize: 12 }}>{clip.note}</Text> : null}
        {clip.status === "failed" && clip.error ? <Text style={{ color: t.danger, fontSize: 12 }}>{clip.error}</Text> : null}
      </View>
    </View>
  );
}
