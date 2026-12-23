// src/pages/GolfTab.js
// The NWI golf game inside the app. The game itself is public/golf/index.html and
// runs in a full-screen frame; this page gives it the roster and saves the scores.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCollection, firestore } from "../firebase/hooks";
import { TeamMark } from "../components/Teams";
import { COURSES, buildGolfers, leaderboard, netToPar, teamRace, toPar } from "../lib/golf";
import Loading from "../components/Loading";

// The 3D toolkit is large, so it only loads when someone opens the test hole.
const Golf3D = lazy(() => import("../golf3d/Golf3D"));
const UNSAVED = "nwi_golf_unsaved";
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage is full or blocked */ } };

export default function GolfTab({ T, roster, drafts, history, stats, year }) {
  const { data: rounds, loading } = useCollection("golf_rounds");
  const [playing, setPlaying] = useState(null); // null, or { challenge }
  const [course, setCourse] = useState("all");
  const [me, setMe] = useState(() => read("nwi_golf_me", ""));
  const [unsaved, setUnsaved] = useState(() => read(UNSAVED, []));
  const [notice, setNotice] = useState("");
  const [in3D, setIn3D] = useState(false);
  const [needName, setNeedName] = useState(false);
  const nameRef = useRef(null);
  const frame = useRef(null);

  const golfers = useMemo(() => buildGolfers({ roster, drafts, history, stats, ids: T.list.map(t => t.id) }), [roster, drafts, history, stats, T]);
  const teamOf = (name) => golfers.find(g => g.name === name)?.team;
  const photoOf = (name) => golfers.find(g => g.name === name)?.photo;

  const save = useCallback(async (round) => {
    try {
      await firestore.set("golf_rounds", round.id, round);
      const left = read(UNSAVED, []).filter(r => r.id !== round.id);
      write(UNSAVED, left); setUnsaved(left);
      return true;
    } catch (e) { return false; }
  }, []);

  useEffect(() => {
    if (!playing) return;
    const onMessage = async (e) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "nwi-golf:ready") {
        frame.current.contentWindow.postMessage({ type: "nwi-golf:config", golfers, teams: Object.values(T.byId), challenge: playing.challenge || null }, window.location.origin);
      } else if (e.data?.type === "nwi-golf:exit") {
        setPlaying(null);
      } else if (e.data?.type === "nwi-golf:result") {
        const round = {
          ...e.data.result,
          id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
          playedBy: me || e.data.result.golfer,
          year: Number(year) || new Date().getFullYear(),
          playedAt: new Date().toISOString(),
        };
        // Keep a copy on the phone until the database has it.
        const queued = [...read(UNSAVED, []), round];
        write(UNSAVED, queued); setUnsaved(queued);
        save(round);
      }
    };
    window.addEventListener("message", onMessage);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("message", onMessage); document.body.style.overflow = overflow; };
  }, [playing, golfers, T, me, year, save]);

  const retry = async () => {
    const results = await Promise.all(unsaved.map(save));
    setNotice(results.every(Boolean) ? "Your rounds are on the leaderboard." : "Still can't save. Check your connection and try again.");
  };

  // Scores are saved under the person playing, whichever golfer they pick.
  const start = (options) => {
    if (!me) { setNeedName(true); nameRef.current?.focus(); nameRef.current?.scrollIntoView?.({ block: "center" }); return; }
    setNotice("");
    setPlaying(options);
  };

  const board = leaderboard(rounds, course);
  const race = teamRace(board, teamOf, T.list.map(t => t.id));
  const recent = [...rounds].sort((a, b) => String(b.playedAt).localeCompare(String(a.playedAt))).slice(0, 6);
  const challengeFrom = (r) => ({ name: r.playedBy, seed: r.seed, course: r.course, holes: r.holes, nets: r.nets, net: r.net });
  const h2 = { fontSize: 18, fontWeight: 800, margin: "26px 0 10px" };
  const muted = "rgba(255,255,255,0.62)";

  return (
    <div>
      <div style={{ fontSize: 26, fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.03em" }}>Play a Round</div>
      <div style={{ fontSize: 16, color: muted, marginBottom: 14 }}>Drumlins West, played as anyone on the roster.</div>

      <label style={{ display: "block", fontSize: 14, color: muted, marginBottom: 12 }}>
        Who's playing? Your scores are saved under this name.
        <select ref={nameRef} aria-invalid={needName} value={me} onChange={e => { setNeedName(false); setMe(e.target.value); write("nwi_golf_me", e.target.value); }}
          style={{ display: "block", width: "100%", marginTop: 6, minHeight: 46, padding: "8px 12px", borderRadius: 10, background: "#1a2035", border: `1px solid ${needName ? "#ffd700" : "rgba(255,255,255,0.18)"}`, color: "#fff", fontFamily: "inherit", fontSize: 16 }}>
          <option value="">Choose your name</option>
          {[...roster].sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
          <option value="Guest">Guest</option>
        </select>
        {needName && <span role="alert" style={{ display: "block", marginTop: 6, color: "#ffd700" }}>Choose your name first, then tee off.</span>}
      </label>

      <button onClick={() => start({})}
        style={{ width: "100%", minHeight: 58, borderRadius: 14, border: "none", background: "linear-gradient(#ff7a3d,#e24a10)", color: "#fff", fontFamily: "inherit", fontSize: 22, fontWeight: 900, textTransform: "uppercase", cursor: "pointer" }}>Tee off</button>
      <button onClick={() => setIn3D(true)}
        style={{ width: "100%", minHeight: 54, marginTop: 10, borderRadius: 14, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(255,255,255,0.06)", color: "#fff", fontFamily: "inherit", fontSize: 19, fontWeight: 800, cursor: "pointer" }}>Try the 3D test hole</button>

      {(unsaved.length > 0 || notice) && (
        <div role="status" style={{ marginTop: 12, padding: "10px 14px", borderRadius: 12, background: "rgba(255,200,0,0.1)", border: "1px solid rgba(255,200,0,0.3)", fontSize: 15, display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>{unsaved.length > 0 ? `${unsaved.length} ${unsaved.length === 1 ? "round is" : "rounds are"} saved on this phone but not on the leaderboard yet.` : notice}</span>
          {unsaved.length > 0 && <button className="ghost-btn" style={{ minHeight: 40, fontSize: 14, color: "#fff" }} onClick={retry}>Try again</button>}
        </div>
      )}

      <h2 style={h2}>Leaderboard</h2>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {COURSES.map(c => <button key={c.id} aria-pressed={course === c.id} className={`lb-tab${course === c.id ? " active" : ""}`} style={{ flex: 1, minHeight: 42, fontSize: 14 }} onClick={() => setCourse(c.id)}>{c.label}</button>)}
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

      {board.length === 0 && <div className="card" style={{ padding: "22px 16px", textAlign: "center", fontSize: 16, color: muted }}>{loading ? "Loading scores…" : "No rounds here yet. Finish one to take the lead."}</div>}
      {board.map((r, i) => (
        <div key={r.id} className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", marginBottom: 8 }}>
          <div style={{ width: 22, textAlign: "center", fontSize: 18, fontWeight: 900, color: i === 0 ? "#ffd700" : muted }}>{i + 1}</div>
          {photoOf(r.playedBy)
            ? <img src={photoOf(r.playedBy)} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }}/>
            : <div style={{ width: 40, height: 40, borderRadius: "50%", background: "rgba(255,255,255,0.1)", display: "grid", placeItems: "center", fontWeight: 800 }}>{r.playedBy?.[0]}</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>{r.playedBy}</div>
            <div style={{ fontSize: 14, color: muted }}>{r.gross} gross, {r.net} net{r.golfer !== r.playedBy ? `, as ${r.golfer}` : ""}</div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 900, color: netToPar(r) < 0 ? "#4ade80" : "#fff" }}>{toPar(netToPar(r))}</div>
          {Array.isArray(r.nets) && <button className="ghost-btn" style={{ minHeight: 42, fontSize: 14, color: "#fff" }} onClick={() => start({ challenge: challengeFrom(r) })}>Challenge</button>}
        </div>
      ))}
      <div style={{ fontSize: 14, color: muted, marginTop: 6 }}>Ranked by net score to par. A challenge gives you the same holes and wind.</div>

      {recent.length > 0 && <>
        <h2 style={h2}>Latest rounds</h2>
        {recent.map(r => (
          <div key={r.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "9px 2px", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: 15 }}>
            <span><strong>{r.playedBy}</strong>{r.golfer !== r.playedBy ? ` as ${r.golfer}` : ""}{r.beat ? `, beat ${r.beat}` : ""}</span>
            <span style={{ color: muted, whiteSpace: "nowrap" }}>{r.gross} in {(r.holes || []).length} holes</span>
          </div>
        ))}
      </>}

      {in3D && <Suspense fallback={<div style={{ position: "fixed", inset: 0, zIndex: 2500, background: "#07090e" }}><Loading text="Building the hole…"/></div>}><Golf3D golfers={golfers} me={me} T={T} onExit={() => setIn3D(false)}/></Suspense>}

      {playing && (
        <div role="dialog" aria-label="NWI Golf" style={{ position: "fixed", inset: 0, zIndex: 2500, background: "#07090e", padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)" }}>
          <iframe ref={frame} title="NWI Golf" src="/golf/index.html" style={{ width: "100%", height: "100%", border: 0, display: "block" }}/>
        </div>
      )}
    </div>
  );
}
