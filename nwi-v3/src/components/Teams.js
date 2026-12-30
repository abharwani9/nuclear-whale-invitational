// src/components/Teams.js
// Shared pieces for showing teams and the sides of a match.
import { Fragment } from "react";
import { matchSides, names, outcome, resultLabel, tint } from "../lib/teams";
import { logoSrc } from "../lib/logo";

// The team's logo, or its emoji if it has none.
export function TeamMark({ team, size = 20 }) {
  if (!team) return null;
  return team.logo
    ? <img src={logoSrc(team.logo)} alt="" style={{ width: size * 1.25, height: size * 1.25, objectFit: "contain", verticalAlign: "middle", flexShrink: 0 }}/>
    : <span aria-hidden="true" style={{ fontSize: size, lineHeight: 1 }}>{team.emoji}</span>;
}

// "Whales" with their logo, "Tie", or "Pending".
export function Result({ m, T, size = 13 }) {
  const { text, teams, color } = resultLabel(m, T), marks = teams.map(t => <TeamMark key={t.id} team={t} size={size}/>);
  return <span style={{ fontWeight: 700, color }}>{m.winner === "tie" ? <>{text} {marks}</> : <>{marks} {text}</>}</span>;
}

export function Avatar({ name, roster, size = 28, color }) {
  const photo = roster?.find(r => r.name === name)?.photoURL;
  return photo
    ? <img src={photo} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}/>
    : <div style={{ width: size, height: size, borderRadius: "50%", background: color ? tint(color, 0.2) : "rgba(var(--ink-rgb),0.08)", color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.4, fontWeight: 800, flexShrink: 0 }}>{name?.[0]}</div>;
}

// Two sides sit either side of "vs"; three sides share the row.
export function SideGrid({ ids, vs = "VS", gap = 10, style, children }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: ids.length === 2 ? "1fr auto 1fr" : `repeat(${ids.length},minmax(0,1fr))`, gap: ids.length === 2 ? gap : 6, alignItems: ids.length === 2 ? "center" : "stretch", ...style }}>
      {ids.map((id, i) => (
        <Fragment key={id}>
          {i === 1 && ids.length === 2 && <div style={{ fontSize: 16, fontWeight: 900, color: "var(--dim)", textAlign: "center" }}>{vs}</div>}
          {children(id)}
        </Fragment>
      ))}
    </div>
  );
}

// Players on each side with the result marked. `roster` adds their photos.
export function MatchSides({ m, T, roster, strong = false, style }) {
  const ids = matchSides(m);
  return (
    <SideGrid ids={ids} gap={strong ? 10 : 8} style={style}>
      {id => {
        const team = T.of(id), o = outcome(m, id), won = o === "win";
        return (
          <div style={{ background: tint(team.color, won ? (strong ? 0.18 : 0.12) : 0.05), border: strong ? `1px solid ${tint(team.color, won ? 0.6 : 0.15)}` : "none", borderRadius: strong ? 10 : 8, padding: ids.length > 2 ? "8px 5px" : strong ? 10 : 8, textAlign: "center", boxShadow: strong && won ? `0 0 14px ${tint(team.color, 0.35)}` : "none", opacity: strong && o === "loss" ? 0.45 : 1, transition: "all 0.3s", minWidth: 0 }}>
            <div style={{ marginBottom: 3 }}><TeamMark team={team} size={strong ? 16 : 14}/></div>
            {names(m[id]).map((n, i) => (
              <div key={i} style={{ display: "flex", flexDirection: ids.length > 2 ? "column" : "row", alignItems: "center", justifyContent: "center", gap: ids.length > 2 ? 2 : 6, marginTop: i && roster ? 6 : 0 }}>
                {roster && <Avatar name={n} roster={roster} size={28} color={team.color}/>}
                <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.25, overflowWrap: "anywhere", color: strong || won ? team.color : "var(--soft)" }}>{n}</div>
              </div>
            ))}
            {won && (strong
              ? <div style={{ fontSize: 15, fontWeight: 900, color: "#fff", background: team.color, borderRadius: 12, padding: "2px 10px", marginTop: 6, display: "inline-block" }}>🏆 WIN</div>
              : <div style={{ fontSize: 15, color: team.color, marginTop: 5 }}>✓ WIN</div>)}
            {o === "tie" && <div style={{ fontSize: 15, color: "var(--gold)", marginTop: 5 }}>Tie</div>}
          </div>
        );
      }}
    </SideGrid>
  );
}

// "35 – 19", each number in its team's color.
export function Score({ points, teams, show, faded = false, gap = 8, size }) {
  return teams.map((t, i) => (
    <Fragment key={t.id}>
      {i > 0 && <span style={{ color: "var(--dim)", margin: `0 ${gap}px`, fontSize: size }}>–</span>}
      <span style={{ color: faded ? tint(t.color, 0.8) : t.color, fontSize: size }}>{show(points[t.id])}</span>
    </Fragment>
  ));
}
