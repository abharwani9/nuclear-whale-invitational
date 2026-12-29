// src/components/PickPlayers.js
// Each team's players as buttons, side by side. Tap to put them in the match.
import { names, tint } from "../lib/teams";
import { canPick, tapPlayer } from "../lib/pairing";
import { Avatar, TeamMark } from "./Teams";

export default function PickPlayers({ T, namesFor, picked, onChange, size, teams, used = new Set(), roster }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${T.list.length},minmax(0,1fr))`, gap: 6 }}>
      {T.list.map(t => {
        const on = names(picked[t.id]), room = canPick(picked, t.id, { size, teams });
        const list = [...new Set([...namesFor(t.id), ...on])].sort((a, b) => used.has(a) - used.has(b) || a.localeCompare(b));
        return (
          <div key={t.id} role="group" aria-label={t.name} style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 3, minHeight: 28, fontSize: 16, fontWeight: 800, color: t.color }}><TeamMark team={t} size={12}/><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span></div>
            <div style={{ display: "grid", gap: 4 }}>
              {list.map(n => {
                const chosen = on.includes(n), taken = !chosen && used.has(n), off = !chosen && (taken || !room);
                return (
                  <button key={n} type="button" aria-pressed={chosen} disabled={off} onClick={() => onChange(tapPlayer(picked, t.id, n, { size, teams }))}
                    style={{ display: "flex", alignItems: "center", gap: roster ? 4 : 6, minHeight: 44, minWidth: 0, padding: roster ? "3px 2px 3px 3px" : "3px 8px", borderRadius: 9, border: `2px solid ${chosen ? t.color : "rgba(var(--ink-rgb),0.13)"}`, background: chosen ? tint(t.color, 0.24) : "var(--card)", color: taken ? "var(--faint)" : "var(--text)", opacity: off && !taken ? 0.5 : 1, textDecoration: taken ? "line-through" : "none", fontFamily: "inherit", fontSize: 16, fontWeight: 700, lineHeight: 1.05, textAlign: "left", cursor: off ? "default" : "pointer", overflowWrap: "anywhere" }}>{roster && <Avatar name={n} roster={roster} size={T.count > 2 ? 24 : 30} color={t.color}/>}<span style={{ minWidth: 0 }}>{n}</span></button>
                );
              })}
              {!list.length && <div style={{ fontSize: 16, color: "var(--soft)" }}>No players yet</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
