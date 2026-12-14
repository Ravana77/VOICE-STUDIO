// Name, language and the other details of a voice: used when adding and when editing.
import { View } from "react-native";
import { LANGUAGE_NAMES } from "../../../shared/src/languages";
import type { LocalCollection, VoiceInput } from "../db/repo";
import { Body, Chips, Field, SectionLabel, ToggleChip } from "../ui/components";

export const LANGUAGE_OPTIONS = Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value, label }));

export function VoiceForm({ value, onChange, collections, transcriptHelp }: {
  value: VoiceInput; onChange: (v: VoiceInput) => void; collections: LocalCollection[]; transcriptHelp?: string;
}) {
  const set = (patch: Partial<VoiceInput>) => onChange({ ...value, ...patch });
  const ids = value.collection_ids ?? [];
  return (
    <View style={{ gap: 14 }}>
      <Field label="Name" value={value.name} onChangeText={(name) => set({ name })} maxLength={80} placeholder="For example, My voice" autoCapitalize="words" />
      <View style={{ gap: 6 }}>
        <SectionLabel>Language</SectionLabel>
        <Chips label="Language" options={LANGUAGE_OPTIONS} value={value.language ?? "en"} onChange={(language) => set({ language })} />
      </View>
      <Field label="What's said in the sample (optional)" value={value.ref_text ?? ""} onChangeText={(ref_text) => set({ ref_text })} multiline
        maxLength={1000} help={transcriptHelp ?? "Typing exactly what's said makes cloning more accurate. Leave it empty and your computer will work it out."} />
      <Field label="Accent (optional)" value={value.accent ?? ""} onChangeText={(accent) => set({ accent })} maxLength={60} />
      <Field label="Label (optional)" value={value.gender_label ?? ""} onChangeText={(gender_label) => set({ gender_label })} maxLength={40}
        help="Any short label that helps you find this voice." />
      <Field label="Notes (optional)" value={value.description ?? ""} onChangeText={(description) => set({ description })} multiline maxLength={500} />
      {collections.length > 0 ? (
        <View style={{ gap: 6 }}>
          <SectionLabel>Collections</SectionLabel>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {collections.map((c) => (
              <ToggleChip key={c.id} label={c.name} on={ids.includes(c.id)}
                onPress={() => set({ collection_ids: ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id] })} />
            ))}
          </View>
          <Body small muted>Tap to add or remove.</Body>
        </View>
      ) : null}
    </View>
  );
}
