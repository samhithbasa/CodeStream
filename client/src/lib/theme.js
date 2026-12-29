import { useSyncExternalStore } from "react";
const root = document.documentElement;
const listeners = new Set();
export const isDark = () => root.classList.contains("dark");
export function setDark(dark) {
  const apply = () => {
    root.classList.toggle("dark", dark);
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      /* private windows */
    }
    listeners.forEach((l) => l());
  };
  apply();
}
export const useDark = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), isDark);
