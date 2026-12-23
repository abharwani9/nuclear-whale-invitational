// src/pages/HomeTab.js
import { homeHighlight } from "../lib/home";

// Every page that isn't in the bottom bar.
export const TILES = [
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

export default function HomeTab({ meta, rounds, history, onOpen }) {
  const now = homeHighlight({ meta, rounds, history });
  return (
    <div>
      {now && (
        <button className="home-now" onClick={() => onOpen(now.tab)}>
          <span aria-hidden="true" style={{ fontSize: 32 }}>{now.icon}</span>
          <span style={{ flex: 1 }}>
            <span style={{ display: "block", fontSize: 23, fontWeight: 800, lineHeight: 1.1 }}>{now.title}</span>
            <span style={{ display: "block", fontSize: 15, color: "rgba(255,255,255,0.7)", marginTop: 3 }}>{now.text}</span>
          </span>
          <span aria-hidden="true" style={{ fontSize: 22, color: "rgba(255,255,255,0.6)" }}>›</span>
        </button>
      )}
      <div className="home-tiles">
        {TILES.map(t => (
          <button key={t.id} className="home-tile" onClick={() => onOpen(t.id)}>
            <span aria-hidden="true" style={{ fontSize: 28, lineHeight: 1.15 }}>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}
