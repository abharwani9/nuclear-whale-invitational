// src/pages/GolfTab.js
// Play a Round: pick a course and a golfer, play in 3D, then post the score or don't.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { useCollection, firestore } from "../firebase/hooks";
import { TeamMark } from "../components/Teams";
import { PLACES, ROUNDS, buildGolfers, leaderboard, makeRound, netToPar, powerOf, teamRace, toPar } from "../lib/golf";
import Loading from "../components/Loading";
import PostRound from "../components/PostRound";

// The 3D toolkit is large, so it only loads when someone tees off.
const Golf3D = lazy(() => import("../golf3d/Golf3D"));
const UNSAVED = "nwi_golf_unsaved";
const SETUP = "nwi_golf_setup";
const FINISHED = "nwi_golf_finished"; // a finished round still waiting for a yes or no
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage is full or blocked */ } };
const muted = "rgba(255,255,255,0.62)";
const h2 = { fontSize: 18, fontWeight: 800, margin: "22px 0 10px" };

export default function GolfTab({ T, roster, drafts, history, stats, year }) {
  const { data: rounds, loading } = useCollection("golf_rounds");
  const [setup, setSetupState] = useState(() => ({ place: PLACES[0].id, golfer: "", ...read(SETUP, {}) }));
  const setSetup = (change) => setSetupState(now => ({ ...now, ...change }));
  useEffect(() => write(SETUP, setup), [setup]);
  const [playing, setPlaying] = useState(false);
  const [needGolfer, setNeedGolfer] = useState(false);
  const [finished, setFinishedRound] = useState(() => read(FINISHED, null));
  const setFinished = useCallback((round) => { write(FINISHED, round); setFinishedRound(round); }, []);
  const [unsaved, setUnsaved] = useState(() => read(UNSAVED, []));
  const [notice, setNotice] = useState("");
  const [length, setLength] = useState("all");

  const golfers = useMemo(() => buildGolfers({ roster, drafts, history, stats, ids: T.list.map(t => t.id) }).sort((a, b) => a.name.localeCompare(b.name)), [roster, drafts, history, stats, T]);
  const chosen = golfers.find(g => g.name === setup.golfer);
  const place = PLACES.find(p => p.id === setup.place) || PLACES[0];
  const teamOf = (name) => golfers.find(g => g.name === name)?.team;
  const photoOf = (r) => (golfers.find(g => g.name === r.playedBy) || golfers.find(g => g.name === r.golfer))?.photo;

  useEffect(() => {
    if (!playing) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [playing]);

  const save = async (round) => {
    try {
      await firestore.set("golf_rounds", round.id, round);
      const left = read(UNSAVED, []).filter(r => r.id !== round.id);
      write(UNSAVED, left); setUnsaved(left);
      return true;
    } catch (e) { return false; }
  };
  const post = (nickname) => {
    const round = { ...finished, playedBy: nickname };
    // Keep a copy on the phone until the database has it.
    const queued = [...read(UNSAVED, []), round];
    write(UNSAVED, queued); setUnsaved(queued); setFinished(null);
    save(round);
  };
  const retry = async () => {
    const results = await Promise.all(unsaved.map(save));
    setNotice(results.every(Boolean) ? "Your rounds are on the leaderboard." : "Still can't save. Check your connection and try again.");
  };
  const teeOff = () => { if (!chosen) return setNeedGolfer(true); setNotice(""); setPlaying(true); };

  const board = leaderboard(rounds, place.id, length);
  const race = teamRace(board, teamOf, T.list.map(t => t.id));

  return (
    <div>
      <div style={{ fontSize: 26, fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.03em" }}>Play a Round</div>
      <div style={{ fontSize: 16, color: muted }}>Pick a course and a golfer.</div>

      <h2 style={{ ...h2, marginTop: 16 }}>Course</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8 }}>
        {PLACES.map(c => { const on = place.id === c.id; return (
          <button key={c.id} aria-pressed={on} onClick={() => setSetup({ place: c.id })} style={{ minHeight: 64, padding: "8px 14px", borderRadius: 12, textAlign: "left", fontFamily: "inherit", color: "#fff", cursor: "pointer", background: on ? "rgba(255,215,0,0.12)" : "rgba(255,255,255,0.05)", border: `2px solid ${on ? "#ffd700" : "rgba(255,255,255,0.14)"}` }}>
            <span style={{ display: "block", fontSize: 18, fontWeight: 800 }}>{c.name}</span><span style={{ fontSize: 14, color: muted }}>{c.note}</span>
          </button>); })}
      </div>

      <h2 style={{ ...h2, marginBottom: 2 }}>Golfer</h2>
      <div style={{ fontSize: 14, color: muted, marginBottom: 10 }}>Powerups switch on in a coming update.</div>
      <div style={{ display: "grid", gap: 6 }}>
        {golfers.map(p => { const on = setup.golfer === p.name, color = T.of(p.team)?.color || "#888", power = powerOf(p.name); return (
          <button key={p.name} aria-pressed={on} aria-label={p.name} onClick={() => { setNeedGolfer(false); setSetup({ golfer: p.name }); }} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 64, padding: "7px 12px", borderRadius: 12, textAlign: "left", fontFamily: "inherit", color: "#fff", cursor: "pointer", background: on ? "rgba(255,215,0,0.12)" : "rgba(255,255,255,0.04)", border: `2px solid ${on ? "#ffd700" : "transparent"}` }}>
            {p.photo ? <img src={p.photo} alt="" loading="lazy" style={{ width: 48, height: 48, flexShrink: 0, borderRadius: "50%", objectFit: "cover", border: `2px solid ${color}` }}/> : <span style={{ width: 48, height: 48, flexShrink: 0, borderRadius: "50%", background: color, display: "grid", placeItems: "center", fontSize: 20, fontWeight: 900 }}>{p.name[0]}</span>}
            <span style={{ flex: 1, minWidth: 0, lineHeight: 1.2 }}>
              <span style={{ display: "block", fontSize: 18, fontWeight: 800 }}>{p.name}</span>
              {power && <span style={{ display: "block", fontSize: 15, color: muted }}><b style={{ color: "#ffd700", fontWeight: 700 }}>{power[0]}</b> · {power[1]}</span>}
            </span>
            <span style={{ textAlign: "center", lineHeight: 1.1, color: muted, fontSize: 13 }}><b style={{ display: "block", fontSize: 18, color: "#fff" }}>{p.handicap === "" ? "–" : p.handicap}</b>hcp</span>
          </button>); })}
      </div>

      <div style={{ position: "sticky", bottom: "calc(env(safe-area-inset-bottom) + 76px)", zIndex: 5, padding: "12px 0 8px", background: "linear-gradient(transparent,#07090e 30%)" }}>
        {needGolfer && !chosen && <div role="alert" style={{ color: "#ffd700", fontSize: 16, marginBottom: 8, textAlign: "center" }}>Pick a golfer first.</div>}
        <button onClick={teeOff} style={{ width: "100%", minHeight: 58, borderRadius: 14, border: "none", background: "linear-gradient(#ff7a3d,#e24a10)", color: "#fff", fontFamily: "inherit", fontSize: 22, fontWeight: 900, textTransform: "uppercase", cursor: "pointer" }}>Tee off{chosen ? ` as ${chosen.name.split(" ")[0]}` : ""}</button>
      </div>

      {(unsaved.length > 0 || notice) && (
        <div role="status" style={{ marginTop: 12, padding: "10px 14px", borderRadius: 12, background: "rgba(255,200,0,0.1)", border: "1px solid rgba(255,200,0,0.3)", fontSize: 15, display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>{unsaved.length > 0 ? `${unsaved.length} ${unsaved.length === 1 ? "round is" : "rounds are"} saved on this phone but not on the leaderboard yet.` : notice}</span>
          {unsaved.length > 0 && <button className="ghost-btn" style={{ minHeight: 40, fontSize: 14, color: "#fff" }} onClick={retry}>Try again</button>}
        </div>
      )}

      <h2 style={h2}>Leaderboard: {place.name}</h2>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {ROUNDS.map(c => <button key={c.id} aria-pressed={length === c.id} className={`lb-tab${length === c.id ? " active" : ""}`} style={{ flex: 1, minHeight: 44, fontSize: 14 }} onClick={() => setLength(c.id)}>{c.label}</button>)}
      </div>
      {board.length > 0 && (
        <div className="card" style={{ display: "grid", gridTemplateColumns: `repeat(${T.count},minmax(0,1fr))`, textAlign: "center", padding: "12px 8px", marginBottom: 10 }}>
          {T.list.map(({ id, name, color }) => (
            <div key={id}>
              <div style={{ fontSize: 14, fontWeight: 700, color }}><TeamMark team={T.of(id)} size={14}/> {name}</div>
              <div style={{ fontSize: 28, fontWeight: 900, lineHeight: 1.1 }}>{race[id].score === null ? "–" : toPar(race[id].score)}</div>
              <div style={{ fontSize: 13, color: muted }}>{race[id].players ? `average of ${race[id].players}` : "no rounds yet"}</div>
            </div>
          ))}
        </div>
      )}
      {board.length === 0 && <div className="card" style={{ padding: "22px 16px", textAlign: "center", fontSize: 16, color: muted }}>{loading ? "Loading scores…" : place.holes.length < 9 ? "Opens when the full course is ready. Single holes don't count." : "No scores here yet. Post one to take the lead."}</div>}
      {board.map((r, i) => (
        <div key={r.id} className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", marginBottom: 8 }}>
          <div style={{ width: 22, textAlign: "center", fontSize: 18, fontWeight: 900, color: i === 0 ? "#ffd700" : muted }}>{i + 1}</div>
          {photoOf(r)
            ? <img src={photoOf(r)} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }}/>
            : <div style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.1)", display: "grid", placeItems: "center", fontWeight: 800 }}>{r.playedBy?.[0]}</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800, overflowWrap: "anywhere" }}>{r.playedBy}</div>
            <div style={{ fontSize: 14, color: muted }}>{r.gross} gross, {r.net} net{r.golfer !== r.playedBy ? `, as ${r.golfer}` : ""}</div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 900, color: netToPar(r) < 0 ? "#4ade80" : "#fff" }}>{toPar(netToPar(r))}</div>
        </div>
      ))}
      {board.length > 0 && <div style={{ fontSize: 14, color: muted, marginTop: 6 }}>Best score per nickname, ranked by net score to par.</div>}

      {playing && chosen && <Suspense fallback={<div style={{ position: "fixed", inset: 0, zIndex: 2500, background: "#07090e" }}><Loading text="Building the hole…"/></div>}>
        <Golf3D golfer={chosen} T={T} onDone={({ strokes }) => { const round = makeRound({ place, golfer: chosen, strokes, year }); if (round.ranked) setFinished(round); }} onExit={() => setPlaying(false)}/>
      </Suspense>}
      {finished && <PostRound round={finished} onPost={post} onSkip={() => setFinished(null)}/>}
    </div>
  );
}
