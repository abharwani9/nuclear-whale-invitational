// src/pages/GolfAdmin.js
import { useCollection, firestore } from "../firebase/hooks";
import { confirmAction } from "../components/ConfirmDialog";
import { PLACES, ROUNDS } from "../lib/golf";

export default function GolfAdmin({ showToast }) {
  const { data: rounds, loading } = useCollection("golf_rounds");
  const list = [...rounds].sort((a, b) => String(b.playedAt).localeCompare(String(a.playedAt)));
  const courseName = (r) => { const p = PLACES.find(c => c.id === r.place); return p ? `${p.name}, ${ROUNDS.find(c => c.id === r.course)?.label || "short round"}` : "Drumlins (old game)"; };

  const remove = async (r) => {
    if (!(await confirmAction({ title: `Delete ${r.playedBy}'s round of ${r.gross}?`, message: "It comes off the golf leaderboard for everyone.", confirm: "Delete round" }))) return;
    try { await firestore.delete("golf_rounds", r.id); showToast("Round deleted"); }
    catch (e) { showToast(`Not deleted: ${e.message}`, true); }
  };

  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Golf game rounds</div>
      <div style={{ fontSize: 14, color: "rgba(255,255,255,0.6)", marginBottom: 14 }}>Remove test rounds or anything that shouldn't be on the leaderboard.</div>
      {!list.length && <div style={{ padding: "28px 0", textAlign: "center", color: "rgba(255,255,255,0.6)", fontSize: 15 }}>{loading ? "Loading…" : "No rounds played yet."}</div>}
      {list.map(r => (
        <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{r.playedBy}{r.golfer !== r.playedBy ? ` as ${r.golfer}` : ""}</div>
            <div style={{ fontSize: 14, color: "rgba(255,255,255,0.6)" }}>{courseName(r)}, {r.gross} gross, {r.net} net{r.playedAt ? `, ${new Date(r.playedAt).toLocaleDateString()}` : ""}</div>
          </div>
          <button onClick={() => remove(r)} style={{ minHeight: 42, padding: "6px 14px", borderRadius: 8, background: "rgba(220,30,30,0.15)", border: "1px solid rgba(220,30,30,0.4)", color: "#ff8080", fontFamily: "inherit", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>Delete</button>
        </div>
      ))}
    </div>
  );
}
