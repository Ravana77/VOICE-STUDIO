// Building blocks shared by every screen. Touch targets are at least 48 points; every control has
// an accessibility label and role so TalkBack and VoiceOver can read the app.
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps, ReactNode } from "react";
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme, type Theme } from "./theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];
export const Icon = Ionicons;

export function Screen({ children, scroll = true, padded = true }: { children: ReactNode; scroll?: boolean; padded?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const style = { padding: padded ? 16 : 0, paddingBottom: 32 + (scroll ? 0 : insets.bottom), gap: 14 };
  return scroll ? (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={style} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1, backgroundColor: t.bg }, style]}>{children}</View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ backgroundColor: t.surface, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: t.radius, padding: 16, gap: 10 }, style]}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text accessibilityRole="header" style={{ color: t.text, fontSize: 17, fontWeight: "700" }}>{children}</Text>;
}

export function Body({ children, muted, small, style, lines }: { children: ReactNode; muted?: boolean; small?: boolean; style?: StyleProp<ViewStyle>; lines?: number }) {
  const t = useTheme();
  return <Text numberOfLines={lines} style={[{ color: muted ? t.text2 : t.text, fontSize: small ? 13 : 15, lineHeight: small ? 18 : 21 }, style as object]}>{children}</Text>;
}

type ButtonKind = "primary" | "secondary" | "ghost" | "danger";

export function Button({ label, onPress, kind = "secondary", icon, disabled, busy, compact, accessibilityHint, style }: {
  label: string; onPress: () => void; kind?: ButtonKind; icon?: IconName; disabled?: boolean; busy?: boolean; compact?: boolean;
  accessibilityHint?: string; style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const colors: Record<ButtonKind, { bg: string; fg: string; border: string }> = {
    primary: { bg: t.accent, fg: t.accentInk, border: t.accent },
    secondary: { bg: t.surface2, fg: t.text, border: t.border },
    ghost: { bg: "transparent", fg: t.text, border: "transparent" },
    danger: { bg: t.dangerSoft, fg: t.danger, border: "transparent" },
  };
  const c = colors[kind];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={onPress}
      disabled={off}
      hitSlop={compact ? 6 : 0}
      style={({ pressed }) => [{
        minHeight: compact ? 40 : 48, paddingHorizontal: compact ? 12 : 18, borderRadius: 12, backgroundColor: c.bg, borderColor: c.border,
        borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
        opacity: off ? 0.5 : pressed ? 0.8 : 1,
      }, style]}
    >
      {busy ? <ActivityIndicator color={c.fg} /> : icon ? <Icon name={icon} size={compact ? 18 : 20} color={c.fg} /> : null}
      <Text style={{ color: c.fg, fontWeight: "600", fontSize: compact ? 14 : 16 }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color, disabled }: { icon: IconName; label: string; onPress: () => void; color?: string; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} hitSlop={4}
      style={({ pressed }) => ({ width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={22} color={color ?? t.text} />
    </Pressable>
  );
}

export function Field({ label, help, error, ...input }: TextInputProps & { label: string; help?: string; error?: string | null }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: t.text2, fontSize: 13, fontWeight: "600" }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.text3}
        {...input}
        style={[{
          minHeight: 48, color: t.text, backgroundColor: t.surface2, borderColor: error ? t.danger : t.border, borderWidth: 1, borderRadius: 12,
          paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, textAlignVertical: input.multiline ? "top" : "center",
        }, input.style as object]}
      />
      {error ? <Text style={{ color: t.danger, fontSize: 13 }}>{error}</Text> : help ? <Text style={{ color: t.text3, fontSize: 13 }}>{help}</Text> : null}
    </View>
  );
}

export function Chips<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: "center", backgroundColor: on ? t.accentSoft : t.surface2,
              borderColor: on ? t.accent : t.border, borderWidth: 1 }}>
            <Text style={{ color: on ? t.accent : t.text, fontWeight: on ? "700" : "500" }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Check({ checked, onChange, title, detail }: { checked: boolean; onChange: (v: boolean) => void; title: string; detail?: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={title} onPress={() => onChange(!checked)}
      style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", paddingVertical: 6, minHeight: 48 }}>
      <Icon name={checked ? "checkbox" : "square-outline"} size={26} color={checked ? t.accent : t.text2} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.text, fontWeight: "600", fontSize: 15 }}>{title}</Text>
        {detail ? <Text style={{ color: t.text2, fontSize: 13, lineHeight: 18 }}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

export function Notice({ kind = "info", children, action }: { kind?: "info" | "error" | "ok" | "warn"; children: ReactNode; action?: ReactNode }) {
  const t = useTheme();
  const map = { info: [t.surface2, t.text2, "information-circle"], error: [t.dangerSoft, t.danger, "alert-circle"], ok: [t.tealSoft, t.teal, "checkmark-circle"], warn: [t.accentSoft, t.accent, "time"] } as const;
  const [bg, fg, icon] = map[kind];
  return (
    <View accessibilityRole={kind === "error" ? "alert" : undefined} style={{ backgroundColor: bg, borderRadius: 12, padding: 12, flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
      <Icon name={icon} size={20} color={fg} />
      <View style={{ flex: 1, gap: 8 }}>
        <Text style={{ color: kind === "info" ? t.text : fg, fontSize: 14, lineHeight: 20 }}>{children}</Text>
        {action}
      </View>
    </View>
  );
}

export function Empty({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 20, gap: 10 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={30} color={t.accent} />
      </View>
      <Text accessibilityRole="header" style={{ color: t.text, fontSize: 17, fontWeight: "700", textAlign: "center" }}>{title}</Text>
      {children ? <Text style={{ color: t.text2, textAlign: "center", lineHeight: 21 }}>{children}</Text> : null}
      {action}
    </View>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  const t = useTheme();
  return (
    <View accessibilityLabel={label} style={{ paddingVertical: 40, alignItems: "center", gap: 10 }}>
      <ActivityIndicator color={t.accent} size="large" />
      <Text style={{ color: t.text2 }}>{label}…</Text>
    </View>
  );
}

export function Badge({ text, tone = "neutral" }: { text: string; tone?: "neutral" | "accent" | "ok" | "danger" }) {
  const t = useTheme();
  const map = { neutral: [t.surface2, t.text2], accent: [t.accentSoft, t.accent], ok: [t.tealSoft, t.teal], danger: [t.dangerSoft, t.danger] };
  const [bg, fg] = map[tone];
  return <View style={{ backgroundColor: bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}><Text style={{ color: fg, fontSize: 12, fontWeight: "600" }}>{text}</Text></View>;
}

export function Row({ label, value, onPress, icon }: { label: string; value?: string; onPress?: () => void; icon?: IconName }) {
  const t = useTheme();
  const inner = (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48, gap: 12 }}>
      {icon ? <Icon name={icon} size={20} color={t.text2} /> : null}
      <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>{label}</Text>
      {value ? <Text style={{ color: t.text2, fontSize: 14, maxWidth: "55%", textAlign: "right" }} numberOfLines={2}>{value}</Text> : null}
      {onPress ? <Icon name="chevron-forward" size={18} color={t.text3} /> : null}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>{inner}</Pressable> : inner;
}

export function Progress({ value }: { value: number }) {
  const t = useTheme();
  const pct = Math.max(0.03, Math.min(1, value));
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      style={{ height: 6, borderRadius: 3, backgroundColor: t.surface2, overflow: "hidden" }}>
      <View style={{ width: `${pct * 100}%`, height: 6, backgroundColor: t.accent }} />
    </View>
  );
}

export function Stepper({ label, value, min, max, step, onChange, help }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; help?: string }) {
  const t = useTheme();
  const digits = step < 1 ? (step < 0.1 ? 2 : 1) : 0;
  const clamp = (v: number) => Math.min(max, Math.max(min, Number(v.toFixed(4))));
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ color: t.text, flex: 1, fontSize: 15 }}>{label}</Text>
        <IconButton icon="remove-circle-outline" label={`Lower ${label}`} onPress={() => onChange(clamp(value - step))} disabled={value <= min} />
        <Text accessibilityLabel={`${label} ${value.toFixed(digits)}`} style={{ color: t.text, minWidth: 48, textAlign: "center", fontVariant: ["tabular-nums"], fontWeight: "600" }}>{value.toFixed(digits)}</Text>
        <IconButton icon="add-circle-outline" label={`Raise ${label}`} onPress={() => onChange(clamp(value + step))} disabled={value >= max} />
      </View>
      {help ? <Text style={{ color: t.text3, fontSize: 13 }}>{help}</Text> : null}
    </View>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={{ color: t.text2, fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6, marginTop: 6 }}>{children}</Text>;
}

export const themed = (t: Theme) => ({ text: { color: t.text }, muted: { color: t.text2 } });

export function ToggleChip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={onPress}
      style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: "center", flexDirection: "row", alignItems: "center", gap: 6,
        backgroundColor: on ? t.accentSoft : t.surface2, borderColor: on ? t.accent : t.border, borderWidth: 1 }}>
      {on ? <Icon name="checkmark" size={16} color={t.accent} /> : null}
      <Text style={{ color: on ? t.accent : t.text, fontWeight: on ? "700" : "500" }}>{label}</Text>
    </Pressable>
  );
}
