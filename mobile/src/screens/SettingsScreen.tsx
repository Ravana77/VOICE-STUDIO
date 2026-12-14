import Constants from "expo-constants";
import { useState } from "react";
import { Alert } from "react-native";
import { formatBytes } from "../../../shared/src/format";
import * as repo from "../db/repo";
import { removeFiles } from "../state/actions";
import { useApp, useData } from "../state/app";
import { Body, Button, Card, Chips, Notice, Row, Screen, SectionLabel } from "../ui/components";
import { usePlayer } from "../ui/player";
import { LANGUAGE_OPTIONS } from "./VoiceForm";
import { ComputerCard, errorText } from "./common";

export default function SettingsScreen() {
  const { db, files, prefs, setPrefs, changed } = useApp();
  const player = usePlayer();
  const [error, setError] = useState<string | null>(null);
  const usage = useData(async () => {
    const voices = await repo.listVoices(db);
    const clips = await repo.listClips(db, { status: ["done"], limit: 100000 });
    return {
      voices: voices.reduce((n, v) => n + (v.sample_file ? files.size(v.sample_file) : 0), 0),
      clips: clips.reduce((n, c) => n + (c.file ? files.size(c.file) : 0), 0),
      clipCount: clips.length,
      free: files.freeBytes(),
    };
  });

  function deleteAllClips() {
    Alert.alert("Delete all finished clips?", "They're removed from this phone. Clips still being made, and copies on your computer, are kept.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete all", style: "destructive", onPress: async () => {
        try {
          player.stop();
          const clips = await repo.listClips(db, { status: ["done", "failed", "cancelled"], limit: 100000 });
          for (const c of clips) await removeFiles(files, [await repo.deleteClip(db, c.id)]);
          changed();
        } catch (e) {
          setError(errorText(e));
        }
      } },
    ]);
  }

  return (
    <Screen>
      <SectionLabel>Your computer</SectionLabel>
      <ComputerCard />

      <SectionLabel>Appearance</SectionLabel>
      <Chips label="Theme" value={prefs.theme} onChange={(theme) => setPrefs({ theme })}
        options={[{ value: "system", label: "Match phone" }, { value: "dark", label: "Dark" }, { value: "light", label: "Light" }]} />

      <SectionLabel>New clips</SectionLabel>
      <Body small muted>Language for new voices</Body>
      <Chips label="Default language" value={prefs.default_language} onChange={(default_language) => setPrefs({ default_language })} options={LANGUAGE_OPTIONS} />
      <Body small muted>File type</Body>
      <Chips label="Default file type" value={prefs.default_format} onChange={(default_format) => setPrefs({ default_format })}
        options={[{ value: "wav", label: "WAV" }, { value: "mp3", label: "MP3" }]} />

      <SectionLabel>Storage on this phone</SectionLabel>
      <Card>
        <Row label="Voice samples" value={usage.data ? formatBytes(usage.data.voices) : "…"} />
        <Row label={`Clips (${usage.data?.clipCount ?? 0})`} value={usage.data ? formatBytes(usage.data.clips) : "…"} />
        <Row label="Free space" value={usage.data?.free ? formatBytes(usage.data.free) : "Unknown"} />
        <Button compact kind="danger" icon="trash-outline" label="Delete all finished clips" onPress={deleteAllClips} />
        {error ? <Notice kind="error">{error}</Notice> : null}
      </Card>

      <SectionLabel>Privacy</SectionLabel>
      <Card>
        <Body muted>
          Your voices and clips are kept in this app's private storage on the phone and aren't uploaded anywhere. A voice
          sample and your text go only to your own linked computer, encrypted, when you make a clip. There are no accounts,
          ads, analytics or paid services. Android backups of the app are turned off, so recordings aren't copied to a cloud backup.
        </Body>
      </Card>

      <SectionLabel>About</SectionLabel>
      <Card>
        <Row label="Voice Studio for phones" value={Constants.expoConfig?.version ?? ""} />
        <Body small muted>Only use voices you're allowed to: your own, someone who gave permission, licensed samples or original characters.</Body>
      </Card>
    </Screen>
  );
}
