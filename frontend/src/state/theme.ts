import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

// index.html reads the same key before the first paint.
export const THEME_KEY = "nikon-tracker-theme";

const deviceLight = window.matchMedia("(prefers-color-scheme: light)");

function deviceTheme(): Theme {
  return deviceLight.matches ? "light" : "dark";
}

function savedTheme(): Theme | null {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
}

function shownTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** The choice made on this page, for when storage is blocked. */
let chosen: Theme | null = null;

const listeners = new Set<() => void>();

function show(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  listeners.forEach((listener) => listener());
}

deviceLight.addEventListener("change", () => {
  if (!chosen && !savedTheme()) show(deviceTheme());
});

/** Choosing the device's own theme goes back to following the device. */
export function chooseTheme(theme: Theme): void {
  chosen = theme === deviceTheme() ? null : theme;
  try {
    if (chosen) window.localStorage.setItem(THEME_KEY, chosen);
    else window.localStorage.removeItem(THEME_KEY);
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
  show(theme);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, shownTheme);
}
