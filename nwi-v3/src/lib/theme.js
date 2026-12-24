// src/lib/theme.js
// Light, dark, or whatever the phone is set to. The colors themselves are in src/theme.css.
import { useSyncExternalStore } from "react";

const KEY = "nwi_theme";
export const THEMES = [{ id: "light", label: "Light Mode", icon: "☀️" }, { id: "dark", label: "Pat Mode", icon: "🌙👨🏿" }, { id: "phone", label: "Match my phone", icon: "📱" }];
const phone = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
const listeners = new Set();

export const themeChoice = () => { try { const saved = localStorage.getItem(KEY); return THEMES.some(t => t.id === saved) ? saved : "dark"; } catch (e) { return "dark"; } };
export const shownTheme = (choice = themeChoice(), phoneIsLight = !!phone?.matches) => (choice === "phone" ? (phoneIsLight ? "light" : "dark") : choice);

let shown = shownTheme();
function apply() {
  shown = shownTheme();
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = shown;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", shown === "light" ? "#f6f4ef" : "#07090e");
  }
  listeners.forEach(tell => tell());
}
export function setTheme(id) { try { localStorage.setItem(KEY, id); } catch (e) { /* storage is blocked, so it lasts until the app closes */ } apply(); }
apply();
phone?.addEventListener?.("change", apply);

export const useTheme = () => useSyncExternalStore(tell => { listeners.add(tell); return () => listeners.delete(tell); }, () => shown, () => "dark");

// Team colors are picked for a dark page. On the light one, bright colors are deepened until they can be read as text.
const light = (hex) => { const n = parseInt(hex.slice(1), 16), f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
export function readable(hex, theme = shown) {
  if (theme !== "light" || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  let out = hex; const n = parseInt(hex.slice(1), 16);
  for (let k = 1; k > 0.2 && light(out) > 0.16; k -= 0.04) out = `#${[n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * k).toString(16).padStart(2, "0")).join("")}`;
  return out;
}
