import { createContext, useContext } from "react";

export type Appearance = "auto" | "light" | "dark";
export const APPEARANCE_KEY = "convoy.appearance.v1";

export function getTimeTheme(date = new Date()): "light" | "dark" {
  return date.getHours() >= 18 || date.getHours() < 6 ? "dark" : "light";
}

export function readAppearance(): Appearance {
  try {
    const value = localStorage.getItem(APPEARANCE_KEY);
    return value === "light" || value === "dark" ? value : "auto";
  } catch {
    return "auto";
  }
}

export const AppearanceContext = createContext<{
  appearance: Appearance;
  setAppearance: (value: Appearance) => void;
}>({ appearance: "auto", setAppearance: () => {} });

export const useAppearance = () => useContext(AppearanceContext);
