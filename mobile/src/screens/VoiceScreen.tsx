import { useNavigation, type RouteProp, useRoute } from "@react-navigation/native";
import * as DocumentPicker from "expo-document-picker";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { formatBytes, formatDuration } from "../../../shared/src/format";
import { LANGUAGE_NAMES } from "../../../shared/src/languages";
import * as repo from "../db/repo";
import type { RootParams } from "../nav";
import { exportVoice, removeFiles, replaceSample } from "../state/actions";
import { useApp, useData } from "../state/app";
import { Badge, Body, Button, Card, Loading, Notice, Row, Screen, SectionLabel, Title } from "../ui/components";
import { PlayButton } from "../ui/player";
import { ClipRow, errorText, useRootNav } from "./common";

export default function VoiceScreen() {
  const { params } = useRoute<RouteProp<RootParams, "Voice">>();
  const nav = useRootNav();
  const tabs = useNavigation<{ navigate: (n: string, p?: object) => void }>();
  const { db, files, changed } = useApp();
  const data = useData(async () => ({ voice: await repo.getVoice(db, params.id), clips: await repo.listClips(db, { voiceId: params.id, limit: 20 }),
    collections: await repo.listCollections(db) }), [params.id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data.data) nav.setOptions({ title: data.data.voice.name });
  }, [data.data, nav]);

  if (!data.data) return <Screen>{data.error ? <Notice kind="error">{data.error}</Notice> : <Loading />}</Screen>;
  const { voice: v, clips, collections } = data.data;

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  function confirmDelete() {
    const go = (withClips: boolean) => run("delete", async () => {
      const gone = await repo.deleteVoice(db, v.id, withClips);
      await removeFiles(files, gone);
      changed();
      nav.goBack();
    });
    const buttons: { text: string; style?: "cancel" | "destructive"; onPress?: () => void }[] = [{ text: "Cancel", style: "cancel" }];
    if (v.clip_count > 0) buttons.push({ text: `Delete voice and ${v.clip_count} clip${v.clip_count === 1 ? "" : "s"}`, style: "destructive", onPress: () => go(true) });
    buttons.push({ text: v.clip_count > 0 ? "Delete voice, keep clips" : "Delete", style: "destructive", onPress: () => go(false) });
    Alert.alert(`Delete ${v.name}?`, "The voice and its recording are removed from this phone. This can't be undone. Copies on your computer aren't touched.", buttons);
  }

  async function pickNewSample() {
    const pick = await DocumentPicker.getDocumentAsync({ type: "audio/*", copyToCacheDirectory: true });
    if (pick.canceled) return;
    const a = pick.assets[0];
    await run("sample", async () => {
      await replaceSample(db, files, v.id, { uri: a.uri, name: a.name, mimeType: a.mimeType, size: a.size });
      changed();
    });
  }

  return (
    <Screen>
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <PlayButton size={56} trackKey={`voice:${v.id}`} uri={v.sample_file ? files.uri(v.sample_file) : null} title={v.name} subtitle="Voice sample" />
          <View style={{ flex: 1, gap: 4 }}>
            <Title>{v.name}</Title>
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              <Badge text={LANGUAGE_NAMES[v.language] ?? v.language} tone="accent" />
              {v.accent ? <Badge text={v.accent} /> : null}
              {v.gender_label ? <Badge text={v.gender_label} /> : null}
            </View>
          </View>
        </View>
        {v.description ? <Body muted>{v.description}</Body> : null}
        <Row label="Sample" value={[v.sample_seconds ? formatDuration(v.sample_seconds) : null, v.sample_bytes ? formatBytes(v.sample_bytes) : null].filter(Boolean).join(", ") || "—"} />
        {v.ref_text ? <Row label="Words in the sample" value={v.ref_text} /> : null}
        {v.collection_ids.length ? <Row label="Collections" value={collections.filter((c) => v.collection_ids.includes(c.id)).map((c) => c.name).join(", ")} /> : null}
        <Row label="Permission confirmed" value={new Date(v.consent_confirmed_at).toLocaleDateString()} />
        <Button kind="primary" icon="mic-outline" label="Use in Studio" onPress={() => tabs.navigate("Tabs", { screen: "Studio", params: { voiceId: v.id } })} />
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Button compact icon="create-outline" label="Edit" onPress={() => nav.navigate("EditVoice", { id: v.id })} />
          <Button compact icon="share-outline" label="Export" busy={busy === "export"} onPress={() => run("export", () => exportVoice(db, files, v.id))}
            accessibilityHint="Saves a voice file you can open in Voice Studio on your computer or another phone" />
          <Button compact icon="swap-horizontal" label="New sample" busy={busy === "sample"} onPress={pickNewSample} />
          <Button compact kind="danger" icon="trash-outline" label="Delete" busy={busy === "delete"} onPress={confirmDelete} />
        </View>
        {error ? <Notice kind="error">{error}</Notice> : null}
      </Card>
      <SectionLabel>Clips with this voice</SectionLabel>
      <Card>
        {clips.length ? clips.map((c) => <ClipRow key={c.id} clip={c} />) : <Body muted>None yet.</Body>}
      </Card>
    </Screen>
  );
}
