import { useLayoutEffect, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { formatDuration } from "../../../shared/src/format";
import { LANGUAGE_NAMES } from "../../../shared/src/languages";
import * as repo from "../db/repo";
import { useApp, useData } from "../state/app";
import { Button, Chips, Empty, Field, IconButton, Loading, Notice } from "../ui/components";
import { PlayButton } from "../ui/player";
import { useTheme } from "../ui/theme";
import { LANGUAGE_OPTIONS } from "./VoiceForm";
import { useRootNav } from "./common";

export default function VoicesScreen() {
  const t = useTheme();
  const nav = useRootNav();
  const tabNav = useNavigation();
  const { db, files } = useApp();
  const [q, setQ] = useState("");
  const [language, setLanguage] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const voices = useData(() => repo.listVoices(db, { q, language, collectionId }), [q, language, collectionId]);
  const collections = useData(() => repo.listCollections(db));

  useLayoutEffect(() => {
    tabNav.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: "row" }}>
          <IconButton icon="folder-outline" label="Collections" onPress={() => nav.navigate("Collections")} />
          <IconButton icon="add" label="Add voice" onPress={() => nav.navigate("AddVoice")} />
        </View>
      ),
    });
  }, [tabNav, nav]);

  const filtering = !!(q || language || collectionId);
  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}
      data={voices.data ?? []}
      keyExtractor={(v) => v.id}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={{ gap: 10, marginBottom: 4 }}>
          <Field label="Search" value={q} onChangeText={setQ} placeholder="Name, accent or notes" returnKeyType="search" clearButtonMode="while-editing" />
          <Chips label="Language" options={[{ value: "", label: "All languages" }, ...LANGUAGE_OPTIONS]} value={language} onChange={setLanguage} />
          {collections.data && collections.data.length > 0 ? (
            <Chips label="Collection" options={[{ value: "", label: "All collections" }, ...collections.data.map((c) => ({ value: c.id, label: `${c.name} (${c.voice_count})` }))]}
              value={collectionId} onChange={setCollectionId} />
          ) : null}
          {voices.error ? <Notice kind="error">{voices.error}</Notice> : null}
        </View>
      }
      ListEmptyComponent={
        voices.loading && !voices.data ? <Loading /> : filtering ? (
          <Empty icon="search" title="No voices match">Try another search or filter.</Empty>
        ) : (
          <Empty icon="people-outline" title="No voices yet" action={<Button kind="primary" icon="mic-outline" label="Add your first voice" onPress={() => nav.navigate("AddVoice")} />}>
            Record a short sample of a voice you're allowed to use, choose a sound file, or open a voice file from your computer.
          </Empty>
        )
      }
      renderItem={({ item: v }) => (
        <Pressable accessibilityRole="button" accessibilityLabel={`${v.name}, ${LANGUAGE_NAMES[v.language] ?? v.language}`}
          onPress={() => nav.navigate("Voice", { id: v.id })}
          style={({ pressed }) => ({ backgroundColor: t.surface, borderRadius: t.radius, borderColor: t.border, borderWidth: 1, padding: 12, flexDirection: "row", alignItems: "center", gap: 10, opacity: pressed ? 0.85 : 1 })}>
          <PlayButton trackKey={`voice:${v.id}`} uri={v.sample_file ? files.uri(v.sample_file) : null} title={v.name} subtitle="Voice sample" />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "700" }} numberOfLines={1}>{v.name}</Text>
            <Text style={{ color: t.text2, fontSize: 13 }} numberOfLines={1}>
              {[LANGUAGE_NAMES[v.language] ?? v.language, v.accent, v.gender_label, v.sample_seconds ? formatDuration(v.sample_seconds) : null,
                `${v.clip_count} clip${v.clip_count === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <Text style={{ color: t.text3, fontSize: 22 }}>›</Text>
        </Pressable>
      )}
    />
  );
}
