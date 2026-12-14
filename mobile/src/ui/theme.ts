// Colours follow the desktop app (frontend/src/styles.css). Dark is the desktop look; light is new for mobile.
import { useColorScheme } from "react-native";
import { createContext, useContext } from "react";

export interface Theme {
  dark: boolean;
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  text: string;
  text2: string;
  text3: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  teal: string;
  tealSoft: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  radius: number;
}

export const dark: Theme = {
  dark: true,
  bg: "#0c0d10",
  surface: "#16181e",
  surface2: "#1d2028",
  border: "#262a33",
  text: "#ecedf1",
  text2: "#a4a9b6",
  text3: "#6f7583",
  accent: "#f2a65a",
  accentInk: "#1a1208",
  accentSoft: "rgba(242,166,90,0.14)",
  teal: "#5fd3c4",
  tealSoft: "rgba(95,211,196,0.14)",
  danger: "#ff7a7a",
  dangerSoft: "rgba(255,122,122,0.14)",
  warning: "#f5cf6b",
  radius: 14,
};

// Light colours keep at least 4.5:1 contrast for body text on the surfaces they're used on.
export const light: Theme = {
  dark: false,
  bg: "#f6f5f2",
  surface: "#ffffff",
  surface2: "#efede8",
  border: "#e1ddd5",
  text: "#16181e",
  text2: "#4f5563",
  text3: "#6b7180",
  accent: "#b8601a",
  accentInk: "#ffffff",
  accentSoft: "rgba(184,96,26,0.12)",
  teal: "#0f7a6e",
  tealSoft: "rgba(15,122,110,0.12)",
  danger: "#c0392b",
  dangerSoft: "rgba(192,57,43,0.10)",
  warning: "#8a6400",
  radius: 14,
};

export type ThemeChoice = "system" | "dark" | "light";

export function pickTheme(choice: ThemeChoice, system: "light" | "dark" | null | undefined): Theme {
  if (choice === "dark") return dark;
  if (choice === "light") return light;
  return system === "light" ? light : dark;
}

export const ThemeContext = createContext<Theme>(dark);
export const useTheme = () => useContext(ThemeContext);
export const useSystemScheme = useColorScheme;
