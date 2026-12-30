// src/pages/TeamsAdmin.js
// How many teams play this year, what they're called and look like, and who is on them.
import { useEffect, useRef, useState } from "react";
import { firestore } from "../firebase/hooks";
import { uploadToCloudinary } from "../cloudinary/config";
import { trimLogo } from "../lib/logo";
import { confirmAction } from "../components/ConfirmDialog";
import Panel from "../components/Panel";
import { Avatar, TeamMark } from "../components/Teams";
import { matchPlayers, names, readTeams, teamsConfig, teamsForYear, tint } from "../lib/teams";

const btn = { minHeight: 44, padding: "8px 14px", borderRadius: 10, border: "1px solid rgba(var(--ink-rgb),0.2)", background: "rgba(var(--ink-rgb),0.05)", color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" };
const field = { background: "rgba(var(--ink-rgb),0.07)", border: "1px solid rgba(var(--ink-rgb),0.16)", borderRadius: 8, color: "var(--text)", fontFamily: "inherit", fontSize: 16, padding: "9px 12px", minHeight: 44, width: "100%" };
const soft = { fontSize: 16, color: "var(--soft)" };

function TeamCard({ team, onSave, showToast }) {
  const [name, setName] = useState(team.name);
  const [color, setColor] = useState(team.shirt);
  const [busy, setBusy] = useState(false);
  const picker = useRef(null);
  useEffect(() => { setName(team.name); }, [team.name]);
  useEffect(() => { setColor(team.shirt); }, [team.shirt]);

  // The browser's "change" event fires once, when the color picker closes.
  const save = useRef(null);
  save.current = (value) => { if (value !== team.shirt) onSave({ color: value }); };
  useEffect(() => {
    const el = picker.current, done = () => save.current(el.value);
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, []);

  const upload = async (e) => {
    const input = e.target, file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    try { await onSave({ logo: await uploadToCloudinary(await trimLogo(file), "photo"), spare: "" }); }
    catch (err) { showToast(err.message || "The logo didn't upload. Try again.", true); }
    setBusy(false);
    input.value = "";
  };
  const commit = () => { const next = name.trim(); if (!next) setName(team.name); else if (next !== team.name) onSave({ name: next }); };

  return (
    <div style={{ border: `1px solid ${tint(team.color, 0.45)}`, background: tint(team.color, 0.07), borderRadius: 12, padding: 12, marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ width: 48, textAlign: "center" }}><TeamMark team={team} size={36}/></div>
        <input aria-label={`Name of the ${team.name}`} maxLength={24} style={{ ...field, flex: 1, fontWeight: 700 }} value={name}
          onChange={e => setName(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}/>
        <input ref={picker} type="color" aria-label={`Color of the ${team.name}`} value={color} onChange={e => setColor(e.target.value)}
          style={{ width: 48, height: 44, padding: 3, borderRadius: 8, border: "1px solid rgba(var(--ink-rgb),0.2)", background: "none", cursor: "pointer" }}/>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <label style={{ ...btn, display: "inline-flex", alignItems: "center" }}>
          {busy ? "Uploading…" : team.logo ? "Change logo" : team.spare ? "Upload a new logo" : "Add a logo"}
          <input type="file" accept="image/*" onChange={upload} disabled={busy} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}/>
        </label>
        {team.logo && <button style={btn} onClick={() => onSave({ logo: "", spare: team.logo })}>Use {team.emoji} instead</button>}
        {team.spare && <button style={{ ...btn, display: "inline-flex", alignItems: "center", gap: 6 }} onClick={() => onSave({ logo: team.spare, spare: "" })}>Use <TeamMark team={{ logo: team.spare }} size={20}/> instead</button>}
      </div>
    </div>
  );
}

function YearTeams({ T, year, meta, rounds, sizes, showToast }) {
  const save = async (change) => {
    try { await firestore.update("meta", "tournament", { teams: { ...teamsConfig(T), ...change } }); return true; }
    catch (e) { showToast("Couldn't save. Check your connection and try again.", true); return false; }
  };
  const saveTeam = async (id, change) => {
    const list = teamsConfig(T).list;
    if (await save({ list: { ...list, [id]: { ...list[id], ...change } } })) showToast("Team saved");
  };
  const setCount = async (count) => {
    if (count === T.count) return;
    const matches = rounds.flatMap(r => r.matchups || []).filter(m => matchPlayers(m).length);
    const third = T.of("invitationals").name;
    const affected = count === 2 ? matches.filter(m => names(m.invitationals).length).length : matches.length;
    if (affected || (count === 2 && sizes.invitationals)) {
      const ok = await confirmAction(count === 2
        ? { title: "Go back to two teams?", message: `${third} disappear from the app. ${sizes.invitationals ? `Their ${sizes.invitationals} players become undecided. ` : ""}${affected ? `${affected} of your matchups include them and need new players.` : ""}`, confirm: "Use two teams", cancel: "Keep three" }
        : { title: "Switch to three teams?", message: `Your ${affected} matchups stay as they are. Check them after you add players to ${third}.`, confirm: "Use three teams", cancel: "Keep two", danger: false });
      if (!ok) return;
    }
    if (await save({ count })) showToast(`${year} has ${count === 3 ? "three" : "two"} teams`);
  };

  return (
    <section style={{ marginBottom: 24 }}>
      <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>Teams in {year}</h2>
      <p style={{ ...soft, marginBottom: 12 }}>Choose this before you set up matchups. Past years keep the names and colors they had, and show the logo or emoji you pick here.</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
        {[2, 3].map(n => (
          <button key={n} aria-pressed={T.count === n} disabled={!meta} onClick={() => setCount(n)}
            style={{ ...btn, minHeight: 52, fontSize: 18, background: T.count === n ? "rgba(var(--gold-rgb),0.14)" : btn.background, borderColor: T.count === n ? "var(--gold)" : "rgba(var(--ink-rgb),0.2)" }}>{n === 2 ? "Two teams" : "Three teams"}</button>
        ))}
      </div>
      {T.list.map(t => <TeamCard key={t.id} team={t} onSave={change => saveTeam(t.id, change)} showToast={showToast}/>)}
      <label style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 0", cursor: "pointer" }}>
        <input type="checkbox" checked={T.uneven} disabled={!meta} onChange={e => save({ uneven: e.target.checked })} style={{ width: 22, height: 22, flexShrink: 0, accentColor: "#ff7a1a" }}/>
        <span><span style={{ fontSize: 16, fontWeight: 700 }}>Allow uneven teams this year</span><br/><span style={soft}>Turns off the warning when team sizes don't match.</span></span>
      </label>
    </section>
  );
}

const sizesOf = (assignments, T) => Object.fromEntries([...T.list.map(t => t.id), "tbd"].map(id => [id, Object.values(assignments || {}).filter(t => t === id).length]));

function Sizes({ sizes, T }) {
  const uneven = new Set(T.list.map(t => sizes[t.id])).size > 1;
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", fontSize: 16, fontWeight: 700 }}>
        {T.list.map(t => <span key={t.id} style={{ color: t.color }}>{t.name} {sizes[t.id]}</span>)}
        {sizes.tbd > 0 && <span style={{ color: "var(--gold)" }}>Undecided {sizes.tbd}</span>}
      </div>
      {uneven && !T.uneven && <div role="status" style={{ marginTop: 8, padding: "9px 12px", borderRadius: 10, background: "rgba(var(--gold-rgb),0.12)", color: "var(--gold)", fontSize: 16 }}>The teams aren't the same size.</div>}
    </>
  );
}

export default function TeamsAdmin({ roster, drafts, rounds, history, meta, T, showToast }) {
  const year = Number(meta?.year) || new Date().getFullYear();
  const [editing, setEditing] = useState(null); // null, "new" or a draft id
  const [form, setForm] = useState({ year: "", notes: "" });
  const [assignments, setAssignments] = useState({}); // name → team id, "tbd" or "out"
  const [saving, setSaving] = useState(false);

  const thisYear = drafts.find(d => Number(d.year) === year);
  const players = [...roster].filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name));
  const teamsOf = (y) => (Number(y) === year ? T : teamsForYear(y, meta, history));

  const startEdit = (d) => { setEditing(d.id); setForm({ year: d.year, notes: d.notes || "" }); setAssignments({ ...(d.assignments || {}) }); };
  const startNew = (y) => { setEditing("new"); setForm({ year: y, notes: "" }); setAssignments({}); };
  const close = () => { setEditing(null); setAssignments({}); };

  const save = async () => {
    const y = Number(form.year);
    if (!(y > 1900 && y < 3000)) return showToast("Enter the year as four digits", true);
    if (drafts.some(d => Number(d.year) === y && d.id !== editing)) return showToast(`${y} already has a player list. Edit that one instead.`, true);
    const active = Object.fromEntries(Object.entries(assignments).filter(([, t]) => t && t !== "out"));
    const data = { year: y, notes: form.notes, assignments: active, updatedAt: new Date().toISOString() };
    setSaving(true);
    try {
      if (editing === "new") await firestore.add("drafts", { ...data, createdAt: data.updatedAt });
      else await firestore.update("drafts", editing, data);
      showToast("Players saved");
      close();
    } catch (e) { showToast(`Not saved: ${e.message}`, true); }
    setSaving(false);
  };

  const editor = () => {
    const E = teamsOf(form.year), active = E.list.map(t => t.id);
    const options = [...E.list.map(t => ({ id: t.id, name: t.name, color: t.color, mark: <TeamMark team={t} size={18}/> })),
      { id: "tbd", name: "Undecided", color: "var(--gold)", mark: "?" }, { id: "out", name: "Not playing", color: "var(--ink)", mark: "✕" }];
    const current = (n) => { const t = assignments[n]; return !t || t === "out" ? "out" : active.includes(t) ? t : "tbd"; };
    const shown = Object.fromEntries(players.map(p => [p.name, current(p.name)]));
    return (
      <div style={{ background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.12)", borderRadius: 12, padding: 14, marginBottom: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "100px 1fr", gap: 10, marginBottom: 12 }}>
          <label style={soft}>Year<input style={{ ...field, marginTop: 4 }} inputMode="numeric" value={form.year} onChange={e => setForm(f => ({ ...f, year: e.target.value }))}/></label>
          <label style={soft}>Notes<input style={{ ...field, marginTop: 4 }} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional"/></label>
        </div>
        <div style={{ position: "sticky", top: 0, zIndex: 2, background: "var(--panel)", padding: "10px 0", borderBottom: "1px solid rgba(var(--ink-rgb),0.1)" }}><Sizes sizes={sizesOf(shown, E)} T={E}/></div>
        {players.map(p => (
          <div key={p.id || p.name} role="group" aria-label={p.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: "1px solid rgba(var(--ink-rgb),0.06)" }}>
            <Avatar name={p.name} roster={roster} size={30}/>
            <div style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.15 }}>{p.name}</div>
            <div style={{ display: "flex", gap: 4 }}>
              {options.map(o => {
                const on = shown[p.name] === o.id;
                return <button key={o.id} aria-pressed={on} aria-label={o.name} title={o.name} onClick={() => setAssignments(a => ({ ...a, [p.name]: o.id }))}
                  style={{ width: 40, height: 44, borderRadius: 8, border: `2px solid ${on ? o.color : "rgba(var(--ink-rgb),0.1)"}`, background: on ? tint(o.color, 0.22) : "none", color: on ? o.color : "var(--dim)", opacity: on ? 1 : 0.6, fontFamily: "inherit", fontSize: 16, fontWeight: 800, cursor: "pointer", padding: 0 }}>{o.mark}</button>;
              })}
            </div>
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button style={{ ...btn, flex: 1 }} onClick={close} disabled={saving}>Cancel</button>
          <button style={{ ...btn, flex: 1, border: "none", color: "#fff", background: "linear-gradient(135deg,#e63e00,#f07800)" }} onClick={save} disabled={saving}>{saving ? "Saving…" : "Save players"}</button>
        </div>
      </div>
    );
  };

  const summary = (d) => {
    const D = teamsOf(d.year), active = D.list.map(t => t.id);
    const list = Object.fromEntries(Object.entries(d.assignments || {}).map(([n, t]) => [n, active.includes(t) ? t : "tbd"]));
    return <Sizes sizes={sizesOf(list, D)} T={Number(d.year) === year ? D : { ...D, uneven: true }}/>;
  };
  const past = [...drafts].filter(d => d !== thisYear).sort((a, b) => Number(b.year) - Number(a.year));

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Teams</h1>
      <YearTeams T={T} year={year} meta={meta} rounds={rounds} sizes={sizesOf(thisYear?.assignments, readTeams({ count: 3 }))} showToast={showToast}/>

      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>Players in {year}</h2>
        {editing && (editing === thisYear?.id || (editing === "new" && !thisYear)) ? editor() : thisYear ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.1)", borderRadius: 12, padding: 14 }}>
            <div style={{ flex: 1 }}>{summary(thisYear)}</div>
            <button style={btn} onClick={() => startEdit(thisYear)}>Edit players</button>
          </div>
        ) : (
          <button style={{ ...btn, width: "100%", minHeight: 52, border: "none", color: "#fff", background: "linear-gradient(135deg,#e63e00,#f07800)" }} onClick={() => startNew(year)}>Choose the {year} players</button>
        )}
      </section>

      <Panel title="Other years" note={`${past.length} saved`} open={!!editing && editing !== thisYear?.id && !(editing === "new" && !thisYear)}>
        {editing && editing !== thisYear?.id && !(editing === "new" && !thisYear) && editor()}
        {past.filter(d => d.id !== editing).map(d => (
          <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 0", borderBottom: "1px solid rgba(var(--ink-rgb),0.08)" }}>
            <div style={{ fontSize: 19, fontWeight: 900, minWidth: 48 }}>{d.year}</div>
            <div style={{ flex: 1 }}>{summary(d)}{d.notes && <div style={soft}>{d.notes}</div>}</div>
            <button style={btn} aria-label={`Edit ${d.year} players`} onClick={() => startEdit(d)}>Edit</button>
            <button style={{ ...btn, color: "var(--bad)", borderColor: "rgba(255,85,85,0.4)" }} aria-label={`Delete ${d.year} players`} onClick={async () => {
              if (await confirmAction({ title: `Delete the ${d.year} player list?`, message: "This removes who was on which team that year. This can't be undone.", confirm: "Delete list" })) await firestore.delete("drafts", d.id);
            }}>✕</button>
          </div>
        ))}
        {thisYear && !editing && <button style={{ ...btn, marginTop: 12 }} onClick={() => startNew("")}>Add another year</button>}
      </Panel>
    </div>
  );
}
