import * as DocumentPicker from "expo-document-picker";
import { useState } from "react";
import { Text, View } from "react-native";
import { formatBytes } from "../../../shared/src/format";
import { READ_ALOUD } from "../../../shared/src/languages";
import * as repo from "../db/repo";
import { addVoice, importVoiceFile, type PickedAudio } from "../state/actions";
import { newId, useApp, useData } from "../state/app";
import { Body, Button, Card, Check, Chips, Notice, Screen, SectionLabel } from "../ui/components";
import { PlayButton } from "../ui/player";
import { Recorder, type Recording } from "../ui/recorder";
import { useTheme } from "../ui/theme";
import { VoiceForm } from "./VoiceForm";
import { errorText, useRootNav } from "./common";

type Mode = "record" | "file" | "package";

const CONSENT_DETAIL = "It's my own voice, I have the speaker's permission, it's licensed for this use, or it's an original character. I won't use it to deceive anyone.";

export default function AddVoiceScreen() {
  const t = useTheme();
  const nav = useRootNav();
  const { db, files, changed, prefs } = useApp();
  const collections = useData(() => repo.listCollections(db));
  const [mode, setMode] = useState<Mode>("record");
  const [draft, setDraft] = useState<repo.VoiceInput>({ name: "", language: prefs.default_language, ref_text: READ_ALOUD[prefs.default_language] ?? "" });
  const [recording, setRecording] = useState<Recording | null>(null);
  const [picked, setPicked] = useState<PickedAudio | null>(null);
  const [pkgUri, setPkgUri] = useState<{ uri: string; name: string } | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep the read-aloud transcript in step with the language while it hasn't been edited.
  function changeDraft(next: repo.VoiceInput) {
    if (mode === "record" && next.language !== draft.language && draft.ref_text === READ_ALOUD[draft.language ?? "en"]) {
      next = { ...next, ref_text: READ_ALOUD[next.language ?? "en"] ?? "" };
    }
    setDraft(next);
  }

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    if (m !== "record" && draft.ref_text === READ_ALOUD[draft.language ?? "en"]) setDraft({ ...draft, ref_text: "" });
    if (m === "record" && !draft.ref_text) setDraft({ ...draft, ref_text: READ_ALOUD[draft.language ?? "en"] ?? "" });
  }

  async function pickAudio() {
    const r = await DocumentPicker.getDocumentAsync({ type: ["audio/*", "video/mp4"], copyToCacheDirectory: true });
    if (r.canceled) return;
    const a = r.assets[0];
    setPicked({ uri: a.uri, name: a.name, mimeType: a.mimeType, size: a.size });
    if (!draft.name) setDraft({ ...draft, name: a.name.replace(/\.[^.]+$/, "").slice(0, 80) });
  }

  async function pickPackage() {
    const r = await DocumentPicker.getDocumentAsync({ type: ["application/zip", "application/octet-stream", "*/*"], copyToCacheDirectory: true });
    if (r.canceled) return;
    const a = r.assets[0];
    if (!/\.vsvoice$/i.test(a.name)) {
      setError("Choose a .vsvoice file, saved with Export in Voice Studio.");
      return;
    }
    setError(null);
    setPkgUri({ uri: a.uri, name: a.name });
  }

  const audio: PickedAudio | null = mode === "record" && recording
    ? { uri: recording.uri, name: recording.uri.split("/").pop() ?? "recording.m4a", seconds: recording.seconds }
    : mode === "file" ? picked : null;
  const canSave = consent && (mode === "package" ? !!pkgUri : !!audio && !!draft.name.trim());

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const id = newId();
      if (mode === "package") await importVoiceFile(db, files, id, pkgUri!.uri, consent);
      else await addVoice(db, files, id, { ...draft, consent }, audio!);
      changed();
      nav.replace("Voice", { id });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Chips label="How to add the voice" value={mode} onChange={switchMode}
        options={[{ value: "record", label: "Record" }, { value: "file", label: "Sound file" }, { value: "package", label: "Voice file" }]} />

      {mode === "record" ? (
        <Card>
          <SectionLabel>Read this aloud</SectionLabel>
          <Text style={{ color: t.text, fontSize: 18, lineHeight: 27 }}>{READ_ALOUD[draft.language ?? "en"]}</Text>
          <Recorder onChange={setRecording} />
        </Card>
      ) : mode === "file" ? (
        <Card>
          <Body muted>Choose a clear recording of one person speaking, 5 to 12 seconds long, with no music. WAV, MP3, M4A, FLAC or OGG.</Body>
          {picked ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <PlayButton trackKey={`pick:${picked.uri}`} uri={picked.uri} title={picked.name} subtitle="Chosen file" />
              <Body lines={2} style={{ flex: 1 }}>{picked.name}{picked.size ? ` (${formatBytes(picked.size)})` : ""}</Body>
            </View>
          ) : null}
          <Button icon="document-outline" label={picked ? "Choose another file" : "Choose a sound file"} onPress={pickAudio} />
        </Card>
      ) : (
        <Card>
          <Body muted>Open a .vsvoice file saved with Export in Voice Studio on your computer or another phone. Its name and details come with it.</Body>
          {pkgUri ? <Body>{pkgUri.name}</Body> : null}
          <Button icon="folder-open-outline" label={pkgUri ? "Choose another voice file" : "Choose a voice file"} onPress={pickPackage} />
        </Card>
      )}

      {mode !== "package" ? (
        <VoiceForm value={draft} onChange={changeDraft} collections={collections.data ?? []}
          transcriptHelp={mode === "record" ? "If you read the sentence above, leave this as it is." : undefined} />
      ) : null}

      <Card>
        <Check checked={consent} onChange={setConsent} title="I'm allowed to use this voice" detail={CONSENT_DETAIL} />
        <Body small muted>The sample stays on this phone. It's copied to your own computer only when you make a clip with it.</Body>
      </Card>
      {error ? <Notice kind="error">{error}</Notice> : null}
      <Button kind="primary" label={mode === "package" ? "Add voice from file" : "Save voice"} busy={busy} disabled={!canSave} onPress={save} />
    </Screen>
  );
}
