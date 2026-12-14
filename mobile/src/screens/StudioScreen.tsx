import { useFocusEffect, useRoute, type RouteProp } from "@react-navigation/native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { clipTitle } from "../../../shared/src/format";
import { LANGUAGE_NAMES, LIMITS } from "../../../shared/src/languages";
import type { EngineInfo, SettingSpec } from "../../../shared/src/types";
import * as repo from "../db/repo";
import { cachedEngines, fetchEngines } from "../link/queue";
import type { TabParams } from "../nav";
import { newId, useApp, useData } from "../state/app";
import { Body, Button, Card, Chips, Empty, Field, Notice, Screen, SectionLabel, Stepper } from "../ui/components";
import { useTheme } from "../ui/theme";
import { ClipRow, ago, errorText, useRootNav } from "./common";

function defaults(engine?: EngineInfo) {
  return Object.fromEntries((engine?.settings ?? []).map((s) => [s.key, s.default])) as Record<string, number | string>;
}

function SettingControl({ spec, value, onChange }: { spec: SettingSpec; value: number | string; onChange: (v: number | string) => void }) {
  if (spec.kind === "choice") {
    return (
      <View style={{ gap: 6 }}>
        <Body>{spec.label}</Body>
        <Chips label={spec.label} options={spec.choices.map((c) => ({ value: c, label: c }))} value={String(value)} onChange={onChange} />
      </View>
    );
  }
  if (spec.key === "seed") {
    return <Field label={spec.label} keyboardType="number-pad" value={Number(value) < 0 ? "" : String(value)} placeholder="Random"
      onChangeText={(s) => onChange(s.trim() === "" ? -1 : Math.max(0, Math.min(spec.maximum ?? 2 ** 31, Number(s.replace(/\D/g, "")) || 0)))} help={spec.help} />;
  }
  return <Stepper label={spec.label} value={Number(value)} min={spec.minimum ?? 0} max={spec.maximum ?? 1} step={spec.step ?? 0.05} onChange={onChange} help={spec.help} />;
}

export default function StudioScreen() {
  const t = useTheme();
  const nav = useRootNav();
  const route = useRoute<RouteProp<TabParams, "Studio">>();
  const { db, client, computer, connection, prefs, changed, runQueue } = useApp();
  const voices = useData(() => repo.listVoices(db));
  const engineCache = useData(() => cachedEngines(db));
  const recent = useData(() => repo.listClips(db, { limit: 3 }));
  const [voiceId, setVoiceId] = useState(route.params?.voiceId ?? "");
  const [language, setLanguage] = useState(prefs.default_language);
  const [engineId, setEngineId] = useState("");
  const [text, setText] = useState("");
  const [format, setFormat] = useState<"wav" | "mp3">(prefs.default_format);
  const [settings, setSettings] = useState<Record<string, number | string>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);

  useEffect(() => {
    if (route.params?.voiceId) setVoiceId(route.params.voiceId);
  }, [route.params?.voiceId]);

  // Keep what's typed, so closing the app or losing the computer never loses the text.
  const draftLoaded = useRef(false);
  useEffect(() => {
    repo.getSetting(db, "studio_draft").then((saved) => {
      if (saved) setText((current) => current || saved);
    }, () => undefined).finally(() => {
      draftLoaded.current = true;
    });
  }, [db]);
  useEffect(() => {
    if (!draftLoaded.current) return;
    const timer = setTimeout(() => repo.setSetting(db, "studio_draft", text).catch(() => undefined), 400);
    return () => clearTimeout(timer);
  }, [db, text]);

  // Refresh the computer's engine list whenever Studio opens and the computer can be reached.
  useFocusEffect(useCallback(() => {
    if (client) fetchEngines({ db, client }).then(() => engineCache.reload(), () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, db]));

  const usable = useMemo(() => (voices.data ?? []).filter((v) => v.sample_file), [voices.data]);
  const voice = usable.find((v) => v.id === voiceId);
  const engines = engineCache.data?.engines ?? [];
  const forLanguage = engines.filter((e) => e.languages.includes(language));
  const engine = forLanguage.find((e) => e.id === engineId);

  useEffect(() => {
    if (!voiceId && usable.length) setVoiceId(usable[0].id);
  }, [usable, voiceId]);
  useEffect(() => {
    if (voice) setLanguage(voice.language);
  }, [voice?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (engine) return;
    const best = forLanguage.find((e) => e.ready && !e.is_test_engine) ?? forLanguage.find((e) => e.ready) ?? forLanguage[0];
    setEngineId(best?.id ?? "");
  }, [language, engines.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setSettings(defaults(engine));
  }, [engine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function make() {
    if (!voice || !engine) return;
    setBusy(true);
    setMessage(null);
    try {
      await repo.queueClip(db, newId(), { voice_id: voice.id, text, language, engine_id: engine.id, settings, format }, clipTitle(text));
      setText(""); // the text is safe in the queued clip now
      await repo.setSetting(db, "studio_draft", "");
      changed();
      const r = await runQueue();
      setMessage(r && r.reachable
        ? { kind: "ok", text: "Sent to your computer. It'll appear in Clips when it's ready." }
        : { kind: "warn", text: "Saved. It'll be made as soon as the phone can reach your computer, next time the app is open." });
    } catch (e) {
      setMessage({ kind: "error", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  if (voices.data && usable.length === 0) {
    return (
      <Screen>
        <Empty icon="people-outline" title="Add a voice first" action={<Button kind="primary" label="Add a voice" onPress={() => nav.navigate("AddVoice")} />}>
          Studio speaks your text in one of your voices.
        </Empty>
      </Screen>
    );
  }

  const tooLong = text.length > LIMITS.maxTextChars;
  return (
    <Screen>
      {!computer ? (
        <Notice kind="info" action={<Button compact kind="primary" label="Link a computer" onPress={() => nav.navigate("Link")} />}>
          Clips are made by Voice Studio on your computer. Link it to start making clips.
        </Notice>
      ) : connection.state === "offline" || connection.state === "refused" ? (
        <Notice kind="warn">{connection.state === "refused" ? connection.message
          : `${computer.name} can't be reached right now (last reached ${ago(computer.last_ok_at)}). You can still write clips; they'll be made when it's back on the same Wi-Fi with Voice Studio open.`}</Notice>
      ) : (
        <Body small muted>{connection.state === "online" ? `Connected to ${computer.name}.` : `Checking ${computer.name}…`}</Body>
      )}

      <SectionLabel>Voice</SectionLabel>
      <Chips label="Voice" options={usable.map((v) => ({ value: v.id, label: v.name }))} value={voiceId} onChange={setVoiceId} />

      <SectionLabel>Language</SectionLabel>
      <Chips label="Language" options={Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value, label }))} value={language} onChange={setLanguage} />

      <SectionLabel>Engine</SectionLabel>
      {engines.length === 0 ? (
        <Body muted>{computer ? "Connect to your computer once to see its speech engines." : "The engines are on your computer."}</Body>
      ) : forLanguage.length === 0 ? (
        <Notice kind="error">None of your computer's engines speak {LANGUAGE_NAMES[language]}.</Notice>
      ) : (
        <View style={{ gap: 8 }}>
          <Chips label="Engine" options={forLanguage.map((e) => ({ value: e.id, label: e.is_test_engine ? `${e.name} (test)` : e.experimental ? `${e.name} (experimental)` : e.name }))}
            value={engineId} onChange={setEngineId} />
          {engine && !engine.ready ? <Notice kind="warn">{engine.unavailable_reason || "This engine isn't set up on your computer yet. Open Voice Studio there to download it."}</Notice> : null}
          {engine?.is_test_engine ? <Body small muted>The test engine makes a tone, not speech.</Body> : null}
          {engine && !engine.clones_voice ? <Body small muted>This engine has one fixed voice; it doesn't copy the chosen voice.</Body> : null}
          {engineCache.data ? <Body small muted>Engine list from your computer, {ago(engineCache.data.at)}.</Body> : null}
        </View>
      )}

      <Field label="Text to speak" value={text} onChangeText={setText} multiline style={{ minHeight: 140 }}
        placeholder={`Type what ${voice?.name ?? "the voice"} should say`} error={tooLong ? `That's ${text.length} characters. The limit is ${LIMITS.maxTextChars}.` : null}
        help={`${text.length} / ${LIMITS.maxTextChars}`} />

      <View style={{ gap: 6 }}>
        <SectionLabel>File type</SectionLabel>
        <Chips label="File type" options={[{ value: "wav", label: "WAV (best quality)" }, { value: "mp3", label: "MP3 (smaller)" }]} value={format} onChange={setFormat} />
      </View>

      {engine && engine.settings.length ? (
        <Card>
          <Button compact kind="ghost" icon={showSettings ? "chevron-up" : "chevron-down"} label={showSettings ? "Hide settings" : "More settings"} onPress={() => setShowSettings(!showSettings)} />
          {showSettings ? engine.settings.map((s) => (
            <SettingControl key={s.key} spec={s} value={settings[s.key] ?? s.default} onChange={(v) => setSettings({ ...settings, [s.key]: v })} />
          )) : null}
          {showSettings ? <Button compact kind="ghost" label="Reset to defaults" onPress={() => setSettings(defaults(engine))} /> : null}
        </Card>
      ) : null}

      {message ? <Notice kind={message.kind}>{message.text}</Notice> : null}
      <Button kind="primary" icon="sparkles-outline" label="Make clip" busy={busy}
        disabled={!voice || !engine || !engine.ready || !text.trim() || tooLong || !computer} onPress={make} />

      {recent.data && recent.data.length ? (
        <>
          <SectionLabel>Latest</SectionLabel>
          <Card>{recent.data.map((c) => <ClipRow key={c.id} clip={c} />)}</Card>
        </>
      ) : null}
      <Text style={{ color: t.text3, fontSize: 12 }}>Make clips only with voices you're allowed to use, and don't use them to mislead people.</Text>
    </Screen>
  );
}
