import { useNavigation } from "@react-navigation/native";
import { Text, View } from "react-native";
import * as repo from "../db/repo";
import { useApp, useData } from "../state/app";
import { Body, Button, Card, Empty, Loading, Notice, Screen, SectionLabel, Title } from "../ui/components";
import { useTheme } from "../ui/theme";
import { ClipRow, ComputerCard, useRootNav } from "./common";

export default function HomeScreen() {
  const nav = useRootNav();
  const tabs = useNavigation<{ navigate: (name: string, params?: object) => void }>();
  const { db } = useApp();
  const data = useData(async () => ({ stats: await repo.stats(db), recent: await repo.listClips(db, { limit: 4 }) }));

  if (!data.data) return <Screen>{data.error ? <Notice kind="error">{data.error}</Notice> : <Loading />}</Screen>;
  const { stats, recent } = data.data;
  return (
    <Screen>
      <Card>
        <Title>Your studio</Title>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Stat n={stats.voices} label={stats.voices === 1 ? "voice" : "voices"} />
          <Stat n={stats.clips} label={stats.clips === 1 ? "clip" : "clips"} />
          <Stat n={stats.waiting} label="in progress" />
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button style={{ flex: 1 }} icon="person-add-outline" label="Add voice" onPress={() => nav.navigate("AddVoice")} />
          <Button style={{ flex: 1 }} kind="primary" icon="mic-outline" label="Make a clip" onPress={() => tabs.navigate("Studio")} />
        </View>
      </Card>
      <ComputerCard />
      <SectionLabel>Recent clips</SectionLabel>
      {recent.length === 0 ? (
        <Card><Empty icon="musical-notes-outline" title="No clips yet">{stats.voices > 0 ? "Type what your voice should say in Studio." : "Add a voice, then type what it should say in Studio."}</Empty></Card>
      ) : (
        <Card>
          {recent.map((c) => <ClipRow key={c.id} clip={c} />)}
          <Button compact kind="ghost" label="See all clips" onPress={() => tabs.navigate("Clips")} />
        </Card>
      )}
      <Body small muted>Only use voices you're allowed to: your own, someone who gave you permission, licensed samples or original characters.</Body>
    </Screen>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${n} ${label}`} style={{ flex: 1, backgroundColor: t.surface2, borderRadius: 12, padding: 12 }}>
      <Text style={{ color: t.text, fontSize: 24, fontWeight: "700" }}>{n}</Text>
      <Text style={{ color: t.text2, fontSize: 13 }}>{label}</Text>
    </View>
  );
}
