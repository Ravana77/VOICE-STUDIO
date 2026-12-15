// The linked computer: connection, its engines, and its own voices and clips, which can be copied to the phone.
import { useState } from "react";
import { Alert, View } from "react-native";
import { formatDuration } from "../../../shared/src/format";
import { LANGUAGE_NAMES } from "../../../shared/src/languages";
import type { EngineInfo, Generation, Voice } from "../../../shared/src/types";
import * as repo from "../db/repo";
import { fetchEngines, saveComputerClip, saveComputerVoice } from "../link/queue";
import { deleteLinkKey, newId, useApp } from "../state/app";
import { Badge, Body, Button, Card, Chips, Empty, Loading, Notice, Row, Screen, SectionLabel } from "../ui/components";
import { ComputerCard, errorText, useRootNav } from "./common";

type Tab = "engines" | "voices" | "clips";

export default function ComputerScreen() {
  const nav = useRootNav();
  const { db, files, client, computer, changed, reloadComputer } = useApp();
  const [tab, setTab] = useState<Tab>("clips");
  const [data, setData] = useState<{ engines?: EngineInfo[]; voices?: Voice[]; clips?: Generation[] }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function load(which: Tab) {
    if (!client) return;
    setTab(which);
    setLoading(true);
    setError(null);
    try {
      if (which === "engines") setData((d) => ({ ...d, engines: undefined }));
      const result = which === "engines" ? { engines: await fetchEngines({ db, client }) }
        : which === "voices" ? { voices: await client.json<Voice[]>("GET", "/api/voices") }
        : { clips: await client.json<Generation[]>("GET", "/api/generations?status=done&limit=100") };
      setData((d) => ({ ...d, ...result }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  async function save(key: string, fn: () => Promise<unknown>) {
    if (!client || !computer) return;
    setBusy(key);
    setError(null);
    try {
      await fn();
      setSaved((s) => ({ ...s, [key]: true }));
      changed();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  function unlink() {
    if (!computer) return;
    Alert.alert(`Unlink ${computer.name}?`, "The phone stops sending clips to it. Your voices and clips stay on the phone. To link again you'll need a new code from the computer.", [
      { text: "Cancel", style: "cancel" },
      { text: "Unlink", style: "destructive", onPress: async () => {
        await deleteLinkKey(computer.id);
        await repo.forgetComputer(db);
        await reloadComputer();
        changed();
        nav.goBack();
      } },
    ]);
  }

  if (!computer) {
    return <Screen><Empty icon="laptop-outline" title="No computer linked" action={<Button kind="primary" label="Link a computer" onPress={() => nav.navigate("Link")} />} /></Screen>;
  }
  const ctx = client ? { db, files, client, computerId: computer.id, newId } : null;
  const list = tab === "engines" ? data.engines : tab === "voices" ? data.voices : data.clips;

  return (
    <Screen>
      <ComputerCard details={false} />
      <Card>
        <Row label="Addresses" value={computer.hosts.join(", ")} />
        <Row label="Port" value={String(computer.port)} />
        <Row label="Linked" value={new Date(computer.paired_at).toLocaleDateString()} />
        <Button compact kind="danger" icon="unlink-outline" label="Unlink this computer" onPress={unlink} />
      </Card>
      <SectionLabel>On your computer</SectionLabel>
      <Chips label="Show" value={tab} onChange={load}
        options={[{ value: "clips", label: "Clips" }, { value: "voices", label: "Voices" }, { value: "engines", label: "Engines" }]} />
      {list === undefined && !loading ? <Button label={`Load ${tab} from your computer`} icon="cloud-download-outline" onPress={() => load(tab)} disabled={!client} /> : null}
      {loading ? <Loading label="Asking your computer" /> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}

      {tab === "engines" && data.engines ? data.engines.map((e) => (
        <Card key={e.id}>
          <View style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <Body>{e.name}</Body>
            <Badge text={e.ready ? "Ready" : "Not set up"} tone={e.ready ? "ok" : "neutral"} />
            {e.experimental ? <Badge text="Experimental" tone="accent" /> : null}
            {e.is_test_engine ? <Badge text="Test" /> : null}
          </View>
          <Body small muted>{e.description}</Body>
          <Body small muted>{e.languages.map((l) => LANGUAGE_NAMES[l] ?? l).join(", ")} · {e.licence}{e.device ? ` · running on ${e.device}` : ""}</Body>
          {!e.ready && e.unavailable_reason ? <Body small muted>{e.unavailable_reason}</Body> : null}
        </Card>
      )) : null}

      {tab === "voices" && data.voices ? (data.voices.length === 0 ? <Body muted>No voices on the computer yet.</Body> : data.voices.map((v) => (
        <Card key={v.id}>
          <Body>{v.name}</Body>
          <Body small muted>{[LANGUAGE_NAMES[v.language], v.accent, v.recording ? formatDuration(v.recording.duration_s) : null].filter(Boolean).join(" · ")}</Body>
          <Button compact icon={saved[v.id] ? "checkmark" : "download-outline"} label={saved[v.id] ? "Saved to phone" : "Save to phone"} disabled={saved[v.id] || !v.recording}
            busy={busy === v.id} onPress={() => ctx && save(v.id, () => saveComputerVoice(ctx, v))} />
        </Card>
      ))) : null}

      {tab === "clips" && data.clips ? (data.clips.length === 0 ? <Body muted>No finished clips on the computer yet.</Body> : data.clips.map((g) => (
        <Card key={g.id}>
          <Body lines={2}>{g.title || g.text}</Body>
          <Body small muted>{[g.voice_name, LANGUAGE_NAMES[g.language], g.duration_s ? formatDuration(g.duration_s) : null, new Date(g.created_at).toLocaleDateString()].filter(Boolean).join(" · ")}</Body>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button compact icon={saved[g.id] ? "checkmark" : "download-outline"} label={saved[g.id] ? "Saved" : "Save WAV"} disabled={saved[g.id]}
              busy={busy === g.id} onPress={() => ctx && save(g.id, () => saveComputerClip(ctx, g, "wav"))} />
            <Button compact kind="ghost" label="Save MP3" disabled={saved[g.id]} busy={busy === `${g.id}mp3`}
              onPress={() => ctx && save(g.id, () => saveComputerClip(ctx, g, "mp3"))} />
          </View>
        </Card>
      ))) : null}
    </Screen>
  );
}
