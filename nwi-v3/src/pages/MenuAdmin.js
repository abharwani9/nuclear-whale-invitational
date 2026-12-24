// src/pages/MenuAdmin.js
import { useState } from "react";
import { firestore } from "../firebase/hooks";
import { BAR_MAX, menuFor, menuPhase, page, shift, swapList } from "../lib/menu";

const PHASES = [
  { id: "before", label: "Before the tournament" },
  { id: "during", label: "From tournament day" },
];
const small = { minWidth: 44, minHeight: 44, borderRadius: 8, background: "rgba(var(--ink-rgb),0.06)", border: "1px solid rgba(var(--ink-rgb),0.16)", color: "var(--text)", fontFamily: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" };

export default function MenuAdmin({ meta, showToast }) {
  const live = menuPhase(meta);
  const [picked, setPhase] = useState(null);
  const phase = picked || live;
  const [note, setNote] = useState("");
  const menu = menuFor(meta, phase);
  const date = !meta?.dateTBD && meta?.date && new Date(`${meta.date}T00:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

  const save = async (next) => {
    setNote("");
    try { await firestore.update("meta", "tournament", { menu: { ...(meta?.menu || {}), [phase]: next } }); }
    catch (e) { showToast("Couldn't save. Check your connection and try again.", true); }
  };
  const swap = (id) => {
    const next = swapList(menu, id);
    if (next !== menu) return save(next);
    setNote(menu.bar.includes(id) ? "The bottom bar needs at least one page." : `The bottom bar holds ${BAR_MAX}. Move one to More first.`);
  };

  const row = (id, i, list, inBar) => (
    <li key={id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 0", borderBottom: "1px solid rgba(var(--ink-rgb),0.07)" }}>
      <span aria-hidden="true" style={{ fontSize: 20, width: 28 }}>{page(id).icon}</span>
      <span style={{ flex: 1, fontSize: 16, fontWeight: 700, lineHeight: 1.1 }}>{page(id).label}</span>
      <button style={{ ...small, opacity: i === 0 ? 0.3 : 1 }} disabled={i === 0} aria-label={`Move ${page(id).label} up`} onClick={() => save(shift(menu, id, -1))}>▲</button>
      <button style={{ ...small, opacity: i === list.length - 1 ? 0.3 : 1 }} disabled={i === list.length - 1} aria-label={`Move ${page(id).label} down`} onClick={() => save(shift(menu, id, 1))}>▼</button>
      <button style={{ ...small, minWidth: 84 }} aria-label={inBar ? `Move ${page(id).label} to More` : `Add ${page(id).label} to the bottom bar`} onClick={() => swap(id)}>{inBar ? "To More" : "To bar"}</button>
    </li>
  );
  const list = (title, ids, inBar) => (
    <section style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 17, fontWeight: 800 }}>{title}</h2>
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>{ids.map((id, i) => row(id, i, ids, inBar))}</ul>
    </section>
  );

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>Page Menu</h1>
      <p style={{ fontSize: 16, color: "var(--soft)", marginBottom: 14 }}>
        {date ? `The menu switches by itself on ${date}.` : "Set a tournament date in Settings and the menu will switch by itself."} Changes save as you make them. The first page is the one that opens with the app.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 16 }}>
        {PHASES.map(p => (
          <button key={p.id} aria-pressed={phase === p.id} onClick={() => { setPhase(p.id); setNote(""); }}
            style={{ ...small, minHeight: 56, padding: "6px 8px", fontSize: 16, background: phase === p.id ? "rgba(var(--gold-rgb),0.14)" : small.background, border: `1px solid ${phase === p.id ? "var(--gold)" : "rgba(var(--ink-rgb),0.16)"}` }}>
            {p.label}
            {live === p.id && <span style={{ display: "block", fontSize: 14, color: "var(--good)" }}>Showing now</span>}
          </button>
        ))}
      </div>
      <div role="status" style={{ minHeight: 20, marginBottom: 8, fontSize: 16, color: "var(--gold)" }}>{note}</div>
      {list(`Bottom bar (${menu.bar.length} of ${BAR_MAX})`, menu.bar, true)}
      {list("Under More", menu.more, false)}
    </div>
  );
}
