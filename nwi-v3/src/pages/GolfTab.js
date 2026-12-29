// src/pages/GolfTab.js
// Play a Round: pick a course and a golfer, play in 3D, then post the score or don't.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCollection, firestore } from "../firebase/hooks";
import { TeamMark } from "../components/Teams";
import { PLACES, ROUNDS, buildGolfers, leaderboard, makeRound, netToPar, teamRace } from "../lib/golf";
import { POWERUPS } from "../lib/perks";
import { tint } from "../lib/teams";
import { dropRound, justLeft, keepRound, savedRound } from "../lib/golfsave";
import { part } from "../lib/part";
import { notice as tell } from "../components/ConfirmDialog";
import Loading from "../components/Loading";
import PostRound from "../components/PostRound";
import { FoldRow } from "../components/Panel";

// The 3D toolkit is large, so it only loads when someone tees off.
const game = () => part(() => import("../golf3d/Golf3D"));
const rules = () => part(() => Promise.all([import("../golf3d/quirks"), import("../golf3d/courses")]));
const UNSAVED = "nwi_golf_unsaved";
const SETUP = "nwi_golf_setup";
const FINISHED = "nwi_golf_finished"; // a finished round still waiting for a yes or no
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage is full or blocked */ } };
const parWords = (r) => { const n = netToPar(r); return n === 0 ? "Net even par" : `Net ${Math.abs(n)} ${n < 0 ? "under" : "over"} par`; };
const muted = "rgba(var(--ink-rgb),0.62)";
const h2 = { fontSize: 18, fontWeight: 800, margin: "22px 0 10px" };

const Score = ({ name, value, color = "#fff" }) => <div style={{ textAlign: "center", lineHeight: 1.1, minWidth: 38 }}><div style={{ fontSize: 14, color: muted }}>{name}</div><div style={{ fontSize: 24, fontWeight: 900, color }}>{value ?? "–"}</div></div>;

export default function GolfTab({ T, roster, drafts, history, stats, year }) {
  const { data: rounds, loading } = useCollection("golf_rounds");
  const [setup, setSetupState] = useState(() => ({ place: PLACES[0].id, golfer: "", length: "all", shirt: "", ...read(SETUP, {}) }));
  const setSetup = (change) => setSetupState(now => ({ ...now, ...change }));
  useEffect(() => write(SETUP, setup), [setup]);
  const [round, setRound] = useState(savedRound); // the round in progress
  const [playing, setPlaying] = useState(() => justLeft(round)); // the phone closed the app mid-round: go straight back in
  const [asking, setAsking] = useState(""), [starting, setStarting] = useState(false);
  const [needGolfer, setNeedGolfer] = useState(false);
  const [showGolfers, setShowGolfers] = useState(true); // folded, it shows only the golfer you picked
  const [finished, setFinishedRound] = useState(() => read(FINISHED, null));
  const setFinished = useCallback((round) => { write(FINISHED, round); setFinishedRound(round); }, []);
  const [unsaved, setUnsaved] = useState(() => read(UNSAVED, []));
  const [notice, setNotice] = useState("");
  const [length, setLength] = useState("all");

  const golfers = useMemo(() => buildGolfers({ roster, drafts, history, stats, ids: T.list.map(t => t.id) }).sort((a, b) => a.name.localeCompare(b.name)), [roster, drafts, history, stats, T]);
  const inRound = round && golfers.find(g => g.name === round.golfer), thru = round?.strokes.length || 0;
  const chosen = golfers.find(g => g.name === setup.golfer);
  const place = PLACES.find(p => p.id === setup.place) || PLACES[0];
  const shirt = T.list.some(t => t.id === setup.shirt) ? setup.shirt : ""; // "" is the golfer's own shirt
  const teamOf = (name) => golfers.find(g => g.name === name)?.team;
  const photoOf = (r) => (golfers.find(g => g.name === r.playedBy) || golfers.find(g => g.name === r.golfer))?.photo;

  useEffect(() => {
    if (!playing) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [playing]);

  const [Golf3D, setGame] = useState(null);
  useEffect(() => {
    if (!playing || Golf3D) return;
    let here = true;
    game().then(m => here && setGame(() => m.default), () => { if (here) { keepRound(savedRound(), false); setPlaying(false); tell("Couldn't load the game", "Check your connection and tap Resume. Your round is saved."); } });
    return () => { here = false; };
  }, [playing, Golf3D]);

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
  const teeOff = async () => {
    if (!chosen) { setShowGolfers(true); return setNeedGolfer(true); }
    const doubt = [chosen.name === "Patrick McGlew" && "Are you sure you want to do this to yourself?", round && "This ends your round in progress."].filter(Boolean).join(" ");
    if (doubt && !asking) return setAsking(doubt);
    setAsking(""); setNotice(""); setStarting(true);
    try {
      const [{ newRound }, { holesFor }] = await rules();
      const fresh = newRound({ place: place.id, length: setup.length, holes: holesFor(setup.length), golfer: chosen.name, shirt, perks: chosen.perks });
      keepRound(fresh, true); setRound(fresh); setPlaying(true);
    } catch (e) { setNotice("Couldn't load the game. Check your connection and try again."); }
    setStarting(false);
  };
  const leave = () => { keepRound(round, false); setPlaying(false); };
  const finish = async () => {
    const [, { cardOf }] = await rules();
    setFinished(makeRound({ place: PLACES.find(p => p.id === round.place), card: cardOf(round.place, round.holes), golfer: inRound, strokes: round.strokes, year }));
    dropRound(); setRound(null); setPlaying(false);
  };

  const board = leaderboard(rounds, place.id, length);
  const race = teamRace(board, teamOf, T.list.map(t => t.id));

  return (
    <div>
      <div style={{ fontSize: 26, fontWeight: 900 }}>Play a Round</div>
      <div style={{ fontSize: 16, color: muted }}>Pick a course and a golfer.</div>
      {round && inRound && <div className="card" style={{ marginTop: 14, padding: 14, borderColor: "var(--gold)" }}>
        <div style={{ fontSize: 18, fontWeight: 800 }}>Round in progress</div>
        <div style={{ fontSize: 16, color: muted, margin: "2px 0 10px" }}>{round.golfer} at {PLACES.find(p => p.id === round.place)?.name}, {thru ? `through ${thru} of ${round.holes.length}` : "on the first hole"}</div>
        <button onClick={() => { keepRound(round, true); setPlaying(true); }} style={{ width: "100%", minHeight: 52, borderRadius: 12, border: "none", background: "#ffd700", color: "#1a1400", fontFamily: "inherit", fontSize: 19, fontWeight: 900, cursor: "pointer" }}>Resume</button>
      </div>}

      <h2 style={{ ...h2, marginTop: 16 }}>Pick Your Course</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8 }}>
        {PLACES.map(c => { const on = place.id === c.id; return (
          <button key={c.id} aria-pressed={on} onClick={() => setSetup({ place: c.id })} style={{ minHeight: 64, padding: "8px 14px", borderRadius: 12, textAlign: "left", fontFamily: "inherit", color: "var(--text)", cursor: "pointer", background: on ? "rgba(var(--gold-rgb),0.12)" : "rgba(var(--ink-rgb),0.05)", border: `2px solid ${on ? "var(--gold)" : "rgba(var(--ink-rgb),0.14)"}` }}>
            <span style={{ display: "block", fontSize: 18, fontWeight: 800 }}>{c.name}</span><span style={{ display: "block", fontSize: 15, color: muted }}>{c.note}</span><span style={{ fontSize: 15, color: muted }}>Par {c.par}, {c.yards.toLocaleString()} yd</span>
          </button>); })}
      </div>

      <div style={{ fontSize: 14, color: muted, marginTop: 6 }}>Course maps © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={{ color: "inherit" }}>OpenStreetMap contributors</a></div>

      <div role="group" aria-label="How many holes" style={{ display: "flex", gap: 8, marginTop: 10 }}>
        {ROUNDS.map(c => <button key={c.id} aria-pressed={setup.length === c.id} className={`lb-tab${setup.length === c.id ? " active" : ""}`} style={{ flex: 1, minHeight: 44, fontSize: 15 }} onClick={() => setSetup({ length: c.id })}>{c.label}</button>)}
      </div>

      <h2 style={{ ...h2, margin: "14px 0 4px" }}><FoldRow open={showGolfers} onToggle={() => setShowGolfers(on => !on)} title="Pick Your Golfer" size={18} style={{ padding: 0, minHeight: 48 }}/></h2>
      <div id="golfer-list" style={{ display: "grid", gap: 6 }}>
        {!showGolfers && !chosen && <div style={{ fontSize: 16, color: muted }}>No golfer picked yet.</div>}
        {(showGolfers ? golfers : golfers.filter(p => p === chosen)).map(p => { const on = setup.golfer === p.name, color = T.of(p.team)?.color || "#888", power = POWERUPS[p.perks.power]; return (
          <button key={p.name} aria-pressed={on} aria-label={p.name} onClick={() => { setNeedGolfer(false); setAsking(""); setSetup({ golfer: p.name }); }} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 64, padding: "7px 12px", borderRadius: 12, textAlign: "left", fontFamily: "inherit", color: "var(--text)", cursor: "pointer", background: on ? "rgba(var(--gold-rgb),0.12)" : "rgba(var(--ink-rgb),0.04)", border: `2px solid ${on ? "var(--gold)" : "transparent"}` }}>
            {p.photo ? <img src={p.photo} alt="" loading="lazy" style={{ width: 48, height: 48, flexShrink: 0, borderRadius: "50%", objectFit: "cover", border: `2px solid ${color}` }}/> : <span style={{ width: 48, height: 48, flexShrink: 0, borderRadius: "50%", background: color, display: "grid", placeItems: "center", fontSize: 20, fontWeight: 900 }}>{p.name[0]}</span>}
            <span style={{ flex: 1, minWidth: 0, lineHeight: 1.2 }}>
              <span style={{ display: "block", fontSize: 18, fontWeight: 800 }}>{p.name}</span>
              {power && <span style={{ display: "block", fontSize: 16, color: muted }}><b style={{ color: "var(--gold)", fontWeight: 700 }}>{power.name}</b>{power.text && ` · ${power.text}`}</span>}
            </span>
            <span style={{ textAlign: "center", lineHeight: 1.1, color: muted, fontSize: 14 }}><b style={{ display: "block", fontSize: 18, color: "var(--text)" }}>{Math.round(p.handicap)}</b>hcp</span>
          </button>); })}
      </div>

      <h2 style={h2}>Pick Your Team <span style={{ fontSize: 16, fontWeight: 400, color: muted }}>(optional)</span></h2>
      <div role="group" aria-label="Pick your team" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {[{ id: "", name: "Free Agent", color: "var(--gold)" }, ...T.list].map(t => <button key={t.id} aria-pressed={shirt === t.id} onClick={() => setSetup({ shirt: t.id })} style={{ minHeight: 52, display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: 12, textAlign: "left", fontFamily: "inherit", fontSize: 16, fontWeight: 800, lineHeight: 1.15, color: "var(--text)", cursor: "pointer", background: shirt === t.id ? tint(t.color, 0.22) : "rgba(var(--ink-rgb),0.05)", border: `2px solid ${shirt === t.id ? t.color : "rgba(var(--ink-rgb),0.14)"}` }}>{t.id && <TeamMark team={t} size={20}/>}{t.name}</button>)}
      </div>
      <div style={{ fontSize: 15, color: muted, marginTop: 6 }}>Free Agent keeps the golfer's usual shirt. A team changes the shirt color and logo for this round, not whose team the score counts for.</div>

      <div style={{ position: "sticky", bottom: "calc(env(safe-area-inset-bottom) + 76px)", zIndex: 5, padding: "12px 0 8px", background: "linear-gradient(transparent,var(--bg) 30%)" }}>
        {needGolfer && !chosen && <div role="alert" style={{ color: "var(--gold)", fontSize: 16, marginBottom: 8, textAlign: "center" }}>Pick a golfer first.</div>}
        {asking && <div role="alert" style={{ color: "var(--gold)", fontSize: 16, marginBottom: 8, textAlign: "center" }}>{asking}</div>}
        <button onClick={teeOff} disabled={starting} style={{ width: "100%", minHeight: 58, borderRadius: 14, border: "none", background: "linear-gradient(#ff7a3d,#e24a10)", color: "#fff", fontFamily: "inherit", fontSize: 22, fontWeight: 900, cursor: "pointer" }}>{asking ? "Yes, tee off anyway" : `Tee off${chosen ? ` as ${chosen.name.split(" ")[0]}` : ""}`}</button>
        {asking && <button onClick={() => setAsking("")} style={{ width: "100%", minHeight: 48, marginTop: 8, borderRadius: 14, border: "1px solid rgba(var(--ink-rgb),0.3)", background: "var(--panel)", color: "var(--text)", fontFamily: "inherit", fontSize: 18, fontWeight: 800, cursor: "pointer" }}>No, go back</button>}
      </div>

      {(unsaved.length > 0 || notice) && (
        <div role="status" style={{ marginTop: 12, padding: "10px 14px", borderRadius: 12, background: "rgba(var(--gold-rgb),0.1)", border: "1px solid rgba(var(--gold-rgb),0.3)", fontSize: 16, display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>{unsaved.length > 0 ? `${unsaved.length} ${unsaved.length === 1 ? "round is" : "rounds are"} saved on this phone but not on the leaderboard yet.` : notice}</span>
          {unsaved.length > 0 && <button className="ghost-btn" style={{ minHeight: 40, fontSize: 15, color: "var(--text)" }} onClick={retry}>Try again</button>}
        </div>
      )}

      <h2 style={h2}>Leaderboard: {place.name}</h2>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {ROUNDS.map(c => <button key={c.id} aria-pressed={length === c.id} className={`lb-tab${length === c.id ? " active" : ""}`} style={{ flex: 1, minHeight: 44, fontSize: 15 }} onClick={() => setLength(c.id)}>{c.label}</button>)}
      </div>
      {board.length > 0 && (
        <div className="card" style={{ display: "grid", gridTemplateColumns: `repeat(${T.count},minmax(0,1fr))`, textAlign: "center", padding: "12px 8px", marginBottom: 10 }}>
          {T.list.map(({ id, name, color }) => (
            <div key={id}>
              <div style={{ fontSize: 15, fontWeight: 700, color }}><TeamMark team={T.of(id)} size={14}/> {name}</div>
              <div style={{ display: "flex", justifyContent: "center", gap: 14, marginTop: 4 }}><Score name="Gross" value={race[id].gross}/><Score name="Net" value={race[id].net}/></div>
              <div style={{ fontSize: 14, color: muted, marginTop: 2 }}>{race[id].players > 1 ? `average of ${race[id].players} players` : race[id].players ? "1 player" : "no rounds yet"}</div>
            </div>
          ))}
        </div>
      )}
      {board.length === 0 && <div className="card" style={{ padding: "22px 16px", textAlign: "center", fontSize: 16, color: muted }}>{loading ? "Loading scores…" : "No scores here yet. Post one to take the lead."}</div>}
      {board.map((r, i) => (
        <div key={r.id} className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", marginBottom: 8 }}>
          <div style={{ width: 22, textAlign: "center", fontSize: 18, fontWeight: 900, color: i === 0 ? "var(--gold)" : muted }}>{i + 1}</div>
          {photoOf(r)
            ? <img src={photoOf(r)} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }}/>
            : <div style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(var(--ink-rgb),0.1)", display: "grid", placeItems: "center", fontWeight: 800 }}>{r.playedBy?.[0]}</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800, overflowWrap: "anywhere" }}>{r.playedBy}</div>
            <div style={{ fontSize: 15, color: muted }}>{parWords(r)}{r.golfer !== r.playedBy ? `, as ${r.golfer}` : ""}</div>
          </div>
          <Score name="Gross" value={r.gross}/><Score name="Net" value={r.net} color={netToPar(r) < 0 ? "var(--good)" : "#fff"}/>
        </div>
      ))}

      {playing && round && inRound && (Golf3D
        ? <Golf3D golfer={inRound} round={round} T={T} onSave={() => keepRound(round, true)} onDone={finish} onExit={leave}/>
        : <div style={{ position: "fixed", inset: 0, zIndex: 2500, background: "var(--bg)" }}><Loading text="Building the course…"/></div>)}
      {finished && <PostRound round={finished} onPost={post} onSkip={() => setFinished(null)}/>}
    </div>
  );
}
