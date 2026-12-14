import { useState } from "react";
import { Alert, View } from "react-native";
import * as repo from "../db/repo";
import { newId, useApp, useData } from "../state/app";
import { Body, Button, Card, Empty, Field, IconButton, Loading, Notice, Screen } from "../ui/components";
import { errorText } from "./common";

export default function CollectionsScreen() {
  const { db, changed } = useApp();
  const list = useData(() => repo.listCollections(db));
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      changed();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }

  return (
    <Screen>
      <Body muted>Group voices, for example by project or family. A voice can be in several collections.</Body>
      <Card>
        <Field label="New collection" value={name} onChangeText={setName} maxLength={80} returnKeyType="done"
          onSubmitEditing={() => name.trim() && run(() => repo.createCollection(db, newId(), name)).then((ok) => ok && setName(""))} />
        <Button kind="primary" label="Create" disabled={!name.trim()} onPress={() => run(() => repo.createCollection(db, newId(), name)).then((ok) => ok && setName(""))} />
      </Card>
      {error ? <Notice kind="error">{error}</Notice> : null}
      {!list.data ? <Loading /> : list.data.length === 0 ? <Empty icon="folder-open-outline" title="No collections yet" /> : (
        <Card>
          {list.data.map((c) => editing?.id === c.id ? (
            <View key={c.id} style={{ gap: 8 }}>
              <Field label="Collection name" value={editing.name} onChangeText={(n) => setEditing({ ...editing, name: n })} autoFocus maxLength={80} />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button compact kind="primary" label="Save" onPress={() => run(() => repo.renameCollection(db, c.id, editing.name)).then((ok) => ok && setEditing(null))} />
                <Button compact kind="ghost" label="Cancel" onPress={() => setEditing(null)} />
              </View>
            </View>
          ) : (
            <View key={c.id} style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Body>{c.name}</Body>
                <Body small muted>{c.voice_count} voice{c.voice_count === 1 ? "" : "s"}</Body>
              </View>
              <IconButton icon="create-outline" label={`Rename ${c.name}`} onPress={() => setEditing({ id: c.id, name: c.name })} />
              <IconButton icon="trash-outline" label={`Delete ${c.name}`} onPress={() => Alert.alert(`Delete the collection "${c.name}"?`, "The voices in it are kept.", [
                { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => run(() => repo.deleteCollection(db, c.id)) },
              ])} />
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}
