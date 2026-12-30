// src/pages/CloseOut.js
// One place to finish a tournament. Shows the final score before anything is saved.
import { useState } from "react";
import { firestore } from "../firebase/hooks";
import { mergeRoundResults } from "../lib/scoring";
import { confirmAction } from "../components/ConfirmDialog";
import { showPts, teamsConfig } from "../lib/teams";
import { Score, TeamMark } from "../components/Teams";

const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

export default function CloseOut({ history, rounds, competitions, meta, T, showToast }) {
  const year = Number(meta?.year || new Date().getFullYear());
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState({ review: true, clearRounds: false, advance: false, preferRounds: true });

  const entry = history.find(h => Number(h.year) === year);
  const result = mergeRoundResults({ rounds, existing: entry?.matches, competitions, meta, preferRounds: opts.preferRounds });
  const { score } = result;

  const save = async () => {
    if (opts.clearRounds && rounds.length && !(await confirmAction({
      title: rounds.length === 1 ? "Delete the round?" : `Delete all ${rounds.length} rounds?`,
      message: `The live leaderboard goes blank for everyone and Enter Scores will be empty. The ${year} results stay in History.${result.pending ? ` ${plural(result.pending, "match", "matches")} without a result will be lost.` : ""}`,
      confirm: "Delete rounds", cancel: "Go back",
    }))) return;
    setBusy(true);
    try {
      const data = {
        matches: result.matches,
        ...Object.fromEntries(T.list.map(t => [`${t.id}_pts`, score.points[t.id]])),
        winner: score.winner ? T.of(score.winner).full : "TBD",
        winnerTeam: score.winner,
        // This year keeps its own team names and colors, whatever they are renamed to later.
        teams: teamsConfig(T),
        ...(opts.review ? { reviewData: { generated: new Date().toISOString() } } : {}),
      };
      // Everything is saved together, so a dropped connection can't leave it half done.
      await firestore.batch(b => {
        if (entry) b.update("history", entry.id, data);
        else b.add("history", { year, notes: "", location: meta?.location || "", course: meta?.course || "", superlatives: [], ...data });
        if (opts.clearRounds) rounds.forEach(r => b.delete("rounds", r.id));
        if (opts.advance) b.update("meta", "tournament", { year: year + 1 });
      });
      setOpen(false);
      showToast(`${year} is closed out`);
    } catch (e) {
      showToast(`Nothing was saved: ${e.message}`, true);
    }
    setBusy(false);
  };

  const check = (key, label, hint) => (
    <label style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 0", cursor: "pointer" }}>
      <input type="checkbox" checked={opts[key]} onChange={e => setOpts(o => ({ ...o, [key]: e.target.checked }))} style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0, accentColor: "#ff7a1a" }}/>
      <span><span style={{ fontSize: 16, fontWeight: 700 }}>{label}</span><br/><span style={{ fontSize: 16, color: "var(--soft)" }}>{hint}</span></span>
    </label>
  );
  const btn = { minHeight: 48, borderRadius: 12, fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer", padding: "10px 16px" };

  return (
    <div style={{ background: "rgba(var(--gold-rgb),0.05)", border: "1px solid rgba(var(--gold-rgb),0.28)", borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 18, fontWeight: 800, color: "var(--gold)" }}>Close out {year}</div>
          <div style={{ fontSize: 16, color: "var(--soft)", marginTop: 2 }}>Moves results from Rounds into History and saves the final score.</div>
        </div>
        {!open && <button onClick={() => setOpen(true)} style={{ ...btn, background: "rgba(var(--gold-rgb),0.16)", border: "1px solid rgba(var(--gold-rgb),0.45)", color: "var(--gold)" }}>Review and close out</button>}
      </div>

      {open && (
        <div style={{ marginTop: 14, borderTop: "1px solid rgba(var(--ink-rgb),0.1)", paddingTop: 14 }}>
          <div style={{ fontSize: 26, fontWeight: 900, textAlign: "center" }}>
            <Score points={score.points} teams={T.list} show={showPts}/>
          </div>
          <div style={{ textAlign: "center", fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
            {score.winner ? <span style={{ color: T.of(score.winner).color }}><TeamMark team={T.of(score.winner)} size={16}/> {T.of(score.winner).name} win</span> : "No outright winner"}
          </div>
          {T.count === 2 && score.points.invitationals > 0 && <div role="status" style={{ background: "rgba(var(--gold-rgb),0.12)", borderRadius: 10, padding: "10px 12px", fontSize: 16, marginBottom: 6 }}>Some matches include {T.of("invitationals").name}, but {year} is set to two teams. Change that under Teams, or fix those matches first.</div>}
          <div style={{ textAlign: "center", fontSize: 16, color: "var(--soft)", marginBottom: 10 }}>
            {plural(result.added, "new result")}, {result.already} already in History
          </div>
          {result.pending > 0 && <div role="status" style={{ background: "rgba(var(--gold-rgb),0.12)", borderRadius: 10, padding: "10px 12px", fontSize: 16, marginBottom: 6 }}>{plural(result.pending, "match has", "matches have")} no result yet and won't be counted.</div>}
          {result.conflicts > 0 && check("preferRounds", "Use the results from Rounds", `${plural(result.conflicts, "result differs", "results differ")} between Rounds and History.`)}
          {check("review", "Create the Year in Review", "Stays hidden from players until you unlock it below.")}
          {check("clearRounds", rounds.length === 1 ? "Delete the round" : `Delete all ${rounds.length} rounds`, "Clears the live leaderboard. This can't be undone.")}
          {check("advance", `Start ${year + 1}`, "Switches the app to next year's tournament.")}
          <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
            <button onClick={() => setOpen(false)} disabled={busy} style={{ ...btn, flex: 1, background: "rgba(var(--ink-rgb),0.06)", border: "1px solid rgba(var(--ink-rgb),0.18)", color: "var(--text)" }}>Not yet</button>
            <button onClick={save} disabled={busy || !result.matches.length} style={{ ...btn, flex: 1, border: "none", background: "linear-gradient(135deg,#ff4500,#ff8c00)", color: "#fff", opacity: busy || !result.matches.length ? 0.5 : 1 }}>{busy ? "Saving…" : `Close out ${year}`}</button>
          </div>
        </div>
      )}
    </div>
  );
}
