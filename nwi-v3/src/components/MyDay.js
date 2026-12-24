// src/components/MyDay.js
// A player picks their name once and this phone shows their next match, what's later and how they've done.
import { Fragment, useMemo, useState } from "react";
import Panel from "./Panel";
import { Avatar, TeamMark } from "./Teams";
import { myDay } from "../lib/myday";
import { showPts, tint } from "../lib/teams";

const KEY = "nwi_me";
const read = () => { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
const small = { fontSize: 15, color: "var(--soft)", lineHeight: 1.35 };
const link = { minHeight: 44, padding: "4px 0", border: "none", background: "none", color: "var(--gold)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" };
const first = (n) => n.split(" ")[0], points = (n) => `${showPts(n)} ${Number(n) === 1 ? "point" : "points"}`;
const WORDS = { win: "Won", loss: "Lost", tie: "Tied" };

const Against = ({ m, T, full }) => m.against.map((a, i) => <Fragment key={a.id}>{i > 0 && " and "}<b style={{ color: T.of(a.id).color }}>{a.names.map(n => (full ? n : first(n))).join(" & ") || "to be decided"}</b></Fragment>);

export default function MyDay({ T, roster, players, teamOf, rounds, schedule, meta, ptsOf, fmtTime, onOpen }) {
  const [saved, setSaved] = useState(read), [picking, setPicking] = useState(false);
  const me = roster.some(p => p.name === saved) ? saved : "";
  const day = useMemo(() => (me ? myDay({ me, rounds, schedule, scheduleDays: meta?.scheduleDays, ptsOf }) : null), [me, rounds, schedule, meta, ptsOf]);
  const pick = (name) => { try { localStorage.setItem(KEY, name); } catch (e) { /* storage is blocked, so it lasts until the app closes */ } setSaved(name); setPicking(false); };

  if (!me || picking) return (
    <Panel key="pick" title="My Day" note="Pick your name to see your matches" open={picking} scroll={false}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(140px,1fr))", gap: 6 }}>
        {players.map(n => <button key={n} type="button" aria-pressed={n === me} onClick={() => pick(n)} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 46, padding: "4px 8px", borderRadius: 10, border: `1px solid ${n === me ? "var(--gold)" : "rgba(var(--ink-rgb),0.15)"}`, background: "var(--card)", color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, lineHeight: 1.1, textAlign: "left", cursor: "pointer" }}><Avatar name={n} roster={roster} size={30}/>{n}</button>)}
      </div>
      <div style={{ ...small, marginTop: 8 }}>Saved on this phone only. You can change it anytime.</div>
    </Panel>
  );

  const team = T.of(teamOf(me)), { next, later, finished, record, any } = day, when = (m) => (m.tee ? `${m.round.day || m.tee.day}, ${fmtTime(m.tee.time)}` : m.round.day);
  const start = meta?.date && !meta?.dateTBD ? new Date(`${meta.date}T00:00:00`) : null, today = new Date(); today.setHours(0, 0, 0, 0); const togo = start ? Math.round((start - today) / 864e5) : null;
  const wait = togo === null ? "Date to be decided" : togo > 1 ? `${togo} days to go` : togo === 1 ? "It starts tomorrow" : togo === 0 ? "It starts today" : "No matches yet";
  const note = next ? <>{when(next) ? `${when(next)} · ` : ""}v <Against m={next} T={T}/></> : any ? "All your matches are done" : wait;
  return (
    <Panel key="day" id="myday" startOpen tone={team?.color} icon={<Avatar name={me} roster={roster} size={38} color={team?.color}/>} title={`${first(me)}'s day`} note={note}>
      {next && <div style={{ padding: 12, borderRadius: 10, background: "var(--card)", border: `1px solid ${tint(team?.color || "var(--ink)", 0.3)}` }}>
        <div style={small}>{next.results.length ? "Playing now" : "Next match"} · {next.round.name}{next.format && next.format !== next.round.name ? ` · ${next.format}` : ""}</div>
        <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.15, margin: "2px 0 6px" }}>{next.tee ? fmtTime(next.tee.time) : next.round.day || "Time to be decided"}<span style={{ ...small, fontWeight: 500 }}>{next.tee ? ` ${[next.round.day, next.tee.course].filter(Boolean).join(", ")}` : ""}</span></div>
        <div style={{ fontSize: 17, lineHeight: 1.4 }}>
          {next.partners.length > 0 && <div>With <b style={{ color: team?.color }}>{next.partners.join(" & ")}</b></div>}
          <div>Against <Against m={next} T={T} full/></div>
          <div>For <b>{points(next.worth)}</b></div>
        </div>
        {next.results.length > 0 && <div style={{ ...small, marginTop: 4 }}>{next.results.map(r => `${r.label ? `${r.label}: ` : ""}${WORDS[r.outcome].toLowerCase()}`).join(" · ")}</div>}
      </div>}
      {!any && <div style={{ fontSize: 16, lineHeight: 1.4 }}>{team ? <>You're on the <b style={{ color: team.color }}><TeamMark team={team} size={14}/> {team.name}</b>. </> : "You're not on a team yet. "}Your matches show up here once they're set.</div>}
      {later.length > 0 && <><div style={{ fontSize: 16, fontWeight: 800, margin: "12px 0 2px" }}>After that</div>{later.map(m => <div key={m.key} style={{ ...small, padding: "5px 0" }}>{[when(m), m.format || m.round.name].filter(Boolean).join(" · ")} {m.partners.length > 0 && <>with {m.partners.map(first).join(" & ")} </>}v <Against m={m} T={T}/></div>)}</>}
      {record.w + record.l + record.t > 0 && <><div style={{ fontSize: 16, fontWeight: 800, margin: "12px 0 2px" }}>So far: {record.w}-{record.t}-{record.l}, {points(day.points)}</div>{finished.map(m => <div key={m.key} style={{ ...small, padding: "5px 0" }}><b style={{ color: m.won * 2 > m.worth ? "var(--good)" : m.won ? "var(--gold)" : "var(--bad)" }}>{m.results.length > 1 ? `${showPts(m.won)} of ${showPts(m.worth)}` : WORDS[m.results[0].outcome]}</b> {m.format || m.round.name} v <Against m={m} T={T}/></div>)}</>}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 4 }}>
        {any ? <button type="button" style={link} onClick={() => onOpen("matchups")}>All matchups</button> : <span/>}
        <button type="button" style={{ ...link, color: "var(--soft)" }} onClick={() => setPicking(true)}>Not {first(me)}?</button>
      </div>
    </Panel>
  );
}
