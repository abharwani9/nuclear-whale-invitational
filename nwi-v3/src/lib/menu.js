// src/lib/menu.js
// The players' menu: which pages sit in the bottom bar and which are under More.
// There are two arrangements, swapped automatically on the tournament date.

export const BAR_MAX = 4;

export const PAGES = [
  { id: "leaderboard",  label: "Scores",       icon: "🏆" },
  { id: "matchups",     label: "Matchups",     icon: "⚔️" },
  { id: "golf",         label: "Play a Round", icon: "🏌️" },
  { id: "schedule",     label: "Schedule",     icon: "📅" },
  { id: "countdown",    label: "Countdown",    icon: "⏳" },
  { id: "players",      label: "Players",      icon: "👤" },
  { id: "competitions", label: "Competitions", icon: "🎯" },
  { id: "hole",         label: "Hole-in-One",  icon: "⛳" },
  { id: "superlatives", label: "Superlatives", icon: "🏅" },
  { id: "mockdraft",    label: "Mock Draft",   icon: "🃏" },
  { id: "history",      label: "History",      icon: "📜" },
  { id: "media",        label: "Media",        icon: "🎬" },
  { id: "rules",        label: "Rules",        icon: "📋" },
];
export const page = (id) => PAGES.find(p => p.id === id);

const DEFAULT_BAR = {
  before: ["countdown", "matchups", "golf", "schedule"],
  during: ["leaderboard", "matchups", "golf", "schedule"],
};

// "before" until the tournament date, then "during" until a new date is set.
export function menuPhase(meta, now = new Date()) {
  if (meta?.dateTBD) return "before";
  return meta?.date && now < new Date(`${meta.date}T00:00:00`) ? "before" : "during";
}

// Always returns every page exactly once, whatever was saved.
export function menuFor(meta, phase = menuPhase(meta)) {
  const seen = new Set();
  const clean = (ids) => (Array.isArray(ids) ? ids : []).filter(id => page(id) && !seen.has(id) && seen.add(id));
  const saved = meta?.menu?.[phase];
  let bar = clean(saved?.bar);
  if (!bar.length) bar = clean(DEFAULT_BAR[phase]);
  const extra = bar.splice(BAR_MAX);
  return { bar, more: [...extra, ...clean(saved?.more), ...PAGES.map(p => p.id).filter(id => !seen.has(id))] };
}

// Moves a page one place up or down within its own list.
export function shift(menu, id, by) {
  const key = menu.bar.includes(id) ? "bar" : "more";
  const list = [...menu[key]], from = list.indexOf(id), to = from + by;
  if (from < 0 || to < 0 || to >= list.length) return menu;
  [list[from], list[to]] = [list[to], list[from]];
  return { ...menu, [key]: list };
}

// Moves a page between the bar and More. Returns the same menu if it can't.
export function swapList(menu, id) {
  if (menu.bar.includes(id)) {
    if (menu.bar.length === 1) return menu;
    return { bar: menu.bar.filter(x => x !== id), more: [id, ...menu.more] };
  }
  if (menu.bar.length >= BAR_MAX) return menu;
  return { bar: [...menu.bar, id], more: menu.more.filter(x => x !== id) };
}
