import { useState } from "react";
import { Alert, FlatList, View } from "react-native";
import * as repo from "../db/repo";
import { cancelClip } from "../link/queue";
import { removeFiles, shareClip } from "../state/actions";
import { newId, useApp, useData } from "../state/app";
import { Button, Chips, Empty, Field, Loading, Notice } from "../ui/components";
import { usePlayer } from "../ui/player";
import { useTheme } from "../ui/theme";
import { ClipRow, errorText, useRootNav } from "./common";

type Filter = "all" | "open" | "done" | "failed";
const FILTERS: Record<Filter, repo.ClipStatus[] | undefined> = {
  all: undefined, open: repo.OPEN_STATUSES, done: ["done"], failed: ["failed", "cancelled"],
};

export default function ClipsScreen() {
  const t = useTheme();
  const nav = useRootNav();
  const player = usePlayer();
  const { db, files, client, computer, changed, runQueue } = useApp();
  const [filter, setFilter] = useState<Filter>("all");
  const clips = useData(() => repo.listClips(db, { status: FILTERS[filter] }), [filter]);
  const [open, setOpen] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      changed();
    } catch (e) {
      setError(errorText(e));
    }
  }

  function remove(c: repo.Clip) {
    Alert.alert("Delete this clip?", "It's removed from this phone. A copy on your computer isn't touched.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => run(async () => {
        if (player.isCurrent(`clip:${c.id}`)) player.stop();
        await removeFiles(files, [await repo.deleteClip(db, c.id)]);
        setOpen(null);
      }) },
    ]);
  }

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}
      data={clips.data ?? []}
      keyExtractor={(c) => c.id}
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await runQueue();
        setRefreshing(false);
      }}
      ListHeaderComponent={
        <View style={{ gap: 10 }}>
          <Chips label="Show" value={filter} onChange={(f) => { setFilter(f); setOpen(null); }}
            options={[{ value: "all", label: "All" }, { value: "open", label: "In progress" }, { value: "done", label: "Ready" }, { value: "failed", label: "Didn't work" }]} />
          {computer ? <Button compact kind="ghost" icon="laptop-outline" label="Clips on your computer" onPress={() => nav.navigate("Computer")} /> : null}
          {error ? <Notice kind="error">{error}</Notice> : null}
        </View>
      }
      ListEmptyComponent={clips.loading && !clips.data ? <Loading /> : (
        <Empty icon="musical-notes-outline" title={filter === "all" ? "No clips yet" : "Nothing here"}>
          {filter === "all" ? "Make one in Studio. Finished clips are saved on this phone, so they play without your computer." : undefined}
        </Empty>
      )}
      renderItem={({ item: c }) => (
        <View style={{ backgroundColor: t.surface, borderRadius: t.radius, borderColor: t.border, borderWidth: 1, padding: 12, gap: 10 }}>
          <ClipRow clip={c} onPress={() => { setOpen(open === c.id ? null : c.id); setRename(c.title); }} />
          {open === c.id ? (
            <View style={{ gap: 10 }}>
              <Field label="Text" value={c.text} editable={false} multiline />
              {c.status === "done" ? (
                <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
                  <View style={{ flex: 1 }}><Field label="Title" value={rename} onChangeText={setRename} maxLength={120} /></View>
                  <Button compact label="Rename" disabled={!rename.trim() || rename === c.title} onPress={() => run(() => repo.updateClip(db, c.id, { title: rename.trim() }))} />
                </View>
              ) : null}
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                {c.status === "done" ? <Button compact icon="share-outline" label="Share or save" onPress={() => run(() => shareClip(files, c))} /> : null}
                {repo.OPEN_STATUSES.includes(c.status) ? <Button compact icon="stop-circle-outline" label="Stop" onPress={() => run(() => cancelClip({ db, client }, c.id))} /> : null}
                {!repo.OPEN_STATUSES.includes(c.status) && c.voice_id ? (
                  <Button compact icon="refresh" label="Make again" onPress={() => run(async () => { await repo.requeueClip(db, c.id, newId()); await runQueue(); })} />
                ) : null}
                {!repo.OPEN_STATUSES.includes(c.status) ? <Button compact kind="danger" icon="trash-outline" label="Delete" onPress={() => remove(c)} /> : null}
              </View>
            </View>
          ) : null}
        </View>
      )}
    />
  );
}
