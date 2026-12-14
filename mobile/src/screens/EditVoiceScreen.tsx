import { useRoute, type RouteProp } from "@react-navigation/native";
import { useEffect, useState } from "react";
import * as repo from "../db/repo";
import type { RootParams } from "../nav";
import { useApp, useData } from "../state/app";
import { Button, Loading, Notice, Screen } from "../ui/components";
import { VoiceForm } from "./VoiceForm";
import { errorText, useRootNav } from "./common";

export default function EditVoiceScreen() {
  const { params } = useRoute<RouteProp<RootParams, "EditVoice">>();
  const nav = useRootNav();
  const { db, changed } = useApp();
  const data = useData(async () => ({ voice: await repo.getVoice(db, params.id), collections: await repo.listCollections(db) }), [params.id]);
  const [draft, setDraft] = useState<repo.VoiceInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data.data && !draft) {
      const v = data.data.voice;
      setDraft({ name: v.name, language: v.language, accent: v.accent, gender_label: v.gender_label, description: v.description, ref_text: v.ref_text, collection_ids: v.collection_ids });
    }
  }, [data.data, draft]);

  if (!data.data || !draft) return <Screen>{data.error ? <Notice kind="error">{data.error}</Notice> : <Loading />}</Screen>;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await repo.updateVoice(db, params.id, draft!);
      changed();
      nav.goBack();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <VoiceForm value={draft} onChange={setDraft} collections={data.data.collections} />
      {error ? <Notice kind="error">{error}</Notice> : null}
      <Button kind="primary" label="Save" busy={busy} disabled={!draft.name.trim()} onPress={save} />
    </Screen>
  );
}
