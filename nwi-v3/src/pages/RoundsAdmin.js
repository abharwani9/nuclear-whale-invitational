// src/pages/RoundsAdmin.js
// Rounds, the match types played in each, and who plays who. Results are entered in Enter Scores.
import { Fragment, useEffect, useState } from "react";
import { firestore } from "../firebase/hooks";
import Panel from "../components/Panel";
import PickPlayers from "../components/PickPlayers";
import { confirmAction } from "../components/ConfirmDialog";
import { newMatchupId, useMatchups } from "../lib/useMatchups";
import { cleanAssignments, matchPlayers, matchSides, names, resultLabel, showPts } from "../lib/teams";
import { SCRAMBLE_PARTS, byFormat, newRows, pickedTeams, sameTeams, stillFree, uneven, usedIn, withPlayers } from "../lib/pairing";

const btn = { minHeight: 42, padding: "6px 14px", borderRadius: 10, border: "1px solid rgba(var(--ink-rgb),0.2)", background: "rgba(var(--ink-rgb),0.05)", color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" };
const fire = { ...btn, border: "none", background: "linear-gradient(135deg,#e63e00,#f07800)", color: "#fff" };
const danger = { ...btn, background: "none", border: "1px solid rgba(var(--bad-rgb),0.45)", color: "var(--bad)" };
const field = { ...btn, background: "var(--field)", fontWeight: 500, cursor: "auto", width: "100%", minWidth: 0 };
const hint = { fontSize: 16, color: "var(--soft)", lineHeight: 1.35 };
const row = { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" };
const link = { ...btn, minHeight: 40, padding: "4px 2px", border: "none", background: "none", color: "var(--gold)" };
const plural = (n) => `${n} match${n === 1 ? "" : "es"}`;
// A match being put together survives folding the round, leaving the page or a reload, until it is added or cleared.
const PICKS = "nwi_picks";
const allPicks = () => { try { return JSON.parse(sessionStorage.getItem(PICKS)) || {}; } catch (e) { return {}; } };
const keepPicks = (key, picked) => { try { sessionStorage.setItem(PICKS, JSON.stringify({ ...allPicks(), [key]: picked })); } catch (e) { /* storage is blocked */ } };
const done = (e) => e.rows.every(r => r.m.winner);

function Choices({ label, options, value, onPick }) {
  return (
    <div role="group" aria-label={label} style={{ display: "inline-flex", borderRadius: 10, border: "1px solid rgba(var(--ink-rgb),0.2)", overflow: "hidden" }}>
      {options.map(([id, text]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onPick(id)} style={{ ...btn, minHeight: 40, border: "none", borderRadius: 0, background: value === id ? "rgba(var(--gold-rgb),0.24)" : "none", color: value === id ? "var(--text)" : "var(--soft)" }}>{text}</button>)}
    </div>
  );
}

// Saves when you leave the box, so typing "2.5" isn't cut short.
function Points({ label, value, placeholder, onSave }) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => { setText(value ?? ""); }, [value]);
  const commit = () => { const next = text === "" ? "" : Number(text); if (Number.isNaN(next)) setText(value ?? ""); else if (next !== (value ?? "")) onSave(next); };
  return <label style={{ ...hint, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>{label}<input inputMode="decimal" value={text} placeholder={placeholder} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} style={{ ...field, fontWeight: 700, width: 58, minHeight: 38, padding: "4px 6px", textAlign: "center" }}/></label>;
}

// One finished line. Tap it to change the players.
function MatchLine({ entry, T, onOpen }) {
  const m = entry.rows[0].m, ids = matchSides(m), res = entry.rows.length > 1 ? null : resultLabel(m, T), scored = entry.rows.filter(r => r.m.winner).length;
  const right = res ? (m.winner ? res : null) : scored ? { text: `${scored} of ${entry.rows.length} scored`, color: "var(--soft)" } : null;
  return (
    <button type="button" onClick={onOpen} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, padding: "6px 2px", border: "none", borderBottom: "1px solid rgba(var(--ink-rgb),0.1)", background: "none", color: "var(--text)", fontFamily: "inherit", fontSize: 16, lineHeight: 1.2, textAlign: "left", cursor: "pointer" }}>
      <span style={{ flex: 1, minWidth: 0 }}>{matchPlayers(m).length ? ids.map((id, i) => <Fragment key={id}>{i > 0 && <span style={{ color: "var(--dim)" }}> v </span>}<b style={{ color: T.of(id).color }}>{names(m[id]).join(" & ") || "?"}</b></Fragment>) : "No players yet"}</span>
      {right && <span style={{ fontSize: 16, fontWeight: 700, color: right.color, whiteSpace: "nowrap" }}>{right.text}</span>}
      <span style={{ fontSize: 16, fontWeight: 700, color: "var(--dim)" }}>Edit</span>
    </button>
  );
}

function EditMatch({ entry, T, namesFor, onSave, onDelete, onClose }) {
  const m = entry.rows[0].m, ids = matchSides(m);
  const [picked, setPicked] = useState(() => Object.fromEntries(ids.map(id => [id, names(m[id])])));
  const on = pickedTeams(picked);
  return (
    <div style={{ margin: "6px 0 10px", padding: 10, borderRadius: 12, border: "2px solid rgba(var(--gold-rgb),0.5)" }}>
      <PickPlayers T={T} namesFor={namesFor} picked={picked} onChange={setPicked} size={Math.max(2, ...ids.map(id => names(m[id]).length))} teams={T.count}/>
      <div style={{ ...row, marginTop: 10 }}>
        <button type="button" style={{ ...fire, opacity: on.length < 2 ? 0.5 : 1 }} disabled={on.length < 2} onClick={() => onSave(picked)}>Save</button>
        <button type="button" style={btn} onClick={onClose}>Cancel</button>
        <button type="button" style={{ ...danger, marginLeft: "auto" }} onClick={onDelete}>Delete</button>
      </div>
      {on.length < 2 && <div style={{ ...hint, marginTop: 6 }}>Pick players from at least two teams.</div>}
    </div>
  );
}

function Format({ round, name, comp, entries, others, T, namesFor, meta, api, showToast }) {
  const key = `${round.id}|${name}`, [tapped, setTapped] = useState(() => allPicks()[key] || {});
  const [twice, setTwice] = useState(false);
  const [editing, setEditing] = useState(null);
  const [points, setPoints] = useState({}); // for a type with no matches yet
  const used = usedIn(entries), everyone = T.list.flatMap(t => namesFor(t.id)), left = everyone.filter(n => !used.has(n));
  const picked = stillFree(tapped, (id, n) => namesFor(id).includes(n) && (twice || !used.has(n))), sides = pickedTeams(picked);
  const setPicked = (next) => { setTapped(next); keepPicks(key, next); };

  const rows = entries.flatMap(e => e.rows), parts = comp?.isScramble ? SCRAMBLE_PARTS : [["", meta?.compPts?.[comp?.id] || 2]];
  const worth = (label) => { const set = [...new Set(rows.filter(r => (r.m.subLabel || "") === label).map(r => String(r.m.pointsWorth ?? "")))]; return set.length > 1 ? null : set.length ? set[0] : points[label] ?? ""; };
  const setWorth = (label, value) => rows.length ? api.edit(round, list => list.map(m => (m.competitionName || "") === name && (m.subLabel || "") === label ? { ...m, pointsWorth: value } : m)) : setPoints(p => ({ ...p, [label]: value }));

  const add = async (groups) => {
    const values = Object.fromEntries(parts.map(([label]) => [label, Number(worth(label)) || ""]));
    const fresh = groups.flatMap(g => newRows({ picked: g, comp: comp || { name }, points: values, newId: newMatchupId })), ids = new Set(fresh.map(m => m.id));
    const ok = await api.edit(round, list => [...list, ...fresh]);
    if (ok) showToast(groups.length > 1 ? `${plural(groups.length)} added` : "Match added", false, () => api.edit(round, list => list.filter(m => !ids.has(m.id))));
    return ok;
  };
  const addPicked = async () => { setPicked({}); setTwice(false); if (!(await add([picked]))) setPicked(picked); }; // not saved: put them back
  const change = (entry, fn) => entry.group ? api.edit(round, list => list.flatMap(m => m.scrambleGroup === entry.group ? [fn(m)].filter(Boolean) : [m])) : api.editOne(round, entry.rows[0].index, fn);
  const save = async (entry, next) => {
    if (entry.rows.some(r => r.m.winner) && !sameTeams(entry.rows[0].m, next) && !(await confirmAction({ title: "Change which teams play?", message: "This match has a result. It will be cleared.", confirm: "Change", cancel: "Keep it" }))) return;
    setEditing(null); change(entry, m => withPlayers(m, next));
  };
  const remove = async (entry) => {
    if (!(await confirmAction({ title: "Delete this match?", message: entry.rows.some(r => r.m.winner) ? "Its result is deleted too." : undefined, confirm: "Delete match" }))) return;
    setEditing(null); change(entry, () => null);
  };

  const finished = entries.filter(done).length;
  const waiting = !entries.length ? "Tap players to start" : left.length ? `Not in yet: ${left.length > 3 ? `${left.length} players` : left.join(", ")}` : "Everyone's in";
  return (
    <Panel id={`format-${round.id}-${name}`} startOpen={!entries.length} title={`${comp?.icon || "🏅"} ${name || "No match type"}`} note={[entries.length > 0 && `${plural(entries.length)}${finished ? `, ${finished} finished` : ""}`, waiting].filter(Boolean).join(" · ")}>
      {entries.map(e => editing === e.key
        ? <EditMatch key={e.key} entry={e} T={T} namesFor={namesFor} onSave={next => save(e, next)} onDelete={() => remove(e)} onClose={() => setEditing(null)}/>
        : <MatchLine key={e.key} entry={e} T={T} onOpen={() => setEditing(e.key)}/>)}

      {!entries.length && others.map(o => <button key={o.name} type="button" style={{ ...btn, width: "100%", marginBottom: 8 }} onClick={() => add(o.entries.map(e => e.rows[0].m))}>Use the same matches as {o.name}</button>)}

      {!editing && (left.length > 0 || twice) && <>
        <div style={{ ...hint, margin: "10px 0 6px" }}>Tap who's playing, up to two from each team.</div>
        <PickPlayers T={T} namesFor={namesFor} picked={picked} onChange={setPicked} size={2} teams={T.count} used={twice ? undefined : used}/>
        <div style={{ ...row, minHeight: 44, marginTop: 8 }}>
          {sides.length > 0 && <span style={{ flex: "1 0 100%", fontSize: 16, lineHeight: 1.3 }}>{sides.map((id, i) => <Fragment key={id}>{i > 0 && <span style={{ color: "var(--dim)" }}> v </span>}<b style={{ color: T.of(id).color }}>{names(picked[id]).join(" & ")}</b></Fragment>)}{sides.length > 1 && uneven(picked) && <span style={hint}> (uneven sides)</span>}</span>}
          <button type="button" style={{ ...fire, flex: 1, opacity: sides.length < 2 ? 0.45 : 1 }} disabled={sides.length < 2} onClick={addPicked}>Add match</button>
          {sides.length > 0 && <button type="button" style={btn} onClick={() => setPicked({})}>Clear</button>}
        </div>
      </>}
      <div style={{ ...row, justifyContent: "space-between" }}>
        {used.size > 0 && !twice && !editing && <button type="button" style={link} onClick={() => setTwice(true)}>Let someone play twice</button>}
        <span style={{ ...row, gap: 12 }}>{parts.map(([label, usual]) => { const v = worth(label); return <Points key={label} label={label || "Points"} value={v ?? ""} placeholder={v === null ? "mix" : showPts(usual)} onSave={n => setWorth(label, n)}/>; })}</span>
      </div>
    </Panel>
  );
}

function Round({ round, rounds, competitions, T, namesFor, meta, api, onEdit, onMove, showToast }) {
  const list = api.getMatchups(round), formats = byFormat(list, competitions);
  const [added, setAdded] = useState([]);
  const main = competitions.filter(c => c.section !== "side").sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const usual = !formats.length && round.competitionName && main.some(c => c.name === round.competitionName) ? [round.competitionName] : [];
  const empty = [...new Set([...usual, ...added])].filter(n => !formats.some(f => f.name === n));
  const free = main.filter(c => !formats.some(f => f.name === c.name) && !empty.includes(c.name));
  const total = formats.reduce((n, f) => n + f.entries.length, 0), finished = formats.reduce((n, f) => n + f.entries.filter(done).length, 0);
  const shared = { round, T, namesFor, meta, api, showToast }, at = rounds.findIndex(r => r.id === round.id);

  const remove = async () => {
    if (await confirmAction({ title: `Delete ${round.name}?`, message: total ? `Its ${plural(total)} and any results go with it. This can't be undone.` : undefined, confirm: "Delete round" })) await firestore.delete("rounds", round.id);
  };
  return (
    <Panel id={`round-${round.id}`} startOpen={!total} title={round.name} note={[round.day, total ? `${plural(total)}${finished ? `, ${finished} finished` : ""}` : "No matches yet"].filter(Boolean).join(" · ")}>
      {[...formats, ...empty.map(name => ({ name, entries: [] }))].map(f => <Format key={f.name} {...shared} name={f.name} entries={f.entries} comp={competitions.find(c => c.name === f.name)} others={formats.filter(o => o.name !== f.name && o.name)}/>)}
      {free.length > 0 && <>
        <div style={{ fontSize: 16, fontWeight: 800, margin: "10px 0 6px" }}>{formats.length || empty.length ? "Add another match type" : "What are they playing?"}</div>
        <div style={row}>{free.map(c => <button key={c.id} type="button" style={btn} onClick={() => setAdded(l => [...l, c.name])}>{c.icon || "🏅"} {c.name}</button>)}</div>
      </>}
      {!main.length && <div style={hint}>Add your match types under Competitions first.</div>}
      <div style={{ ...row, marginTop: 14, paddingTop: 10, borderTop: "1px solid rgba(var(--ink-rgb),0.1)" }}>
        <button type="button" style={btn} onClick={onEdit}>Rename</button>
        <button type="button" style={btn} disabled={at === 0} aria-label={`Move ${round.name} up`} onClick={() => onMove(at, -1)}>↑</button>
        <button type="button" style={btn} disabled={at === rounds.length - 1} aria-label={`Move ${round.name} down`} onClick={() => onMove(at, 1)}>↓</button>
        <button type="button" style={{ ...danger, marginLeft: "auto" }} onClick={remove}>Delete round</button>
      </div>
    </Panel>
  );
}

export default function RoundsAdmin({ rounds, roster, drafts, competitions, meta, T, showToast }) {
  const api = useMatchups(rounds, showToast);
  const sorted = [...rounds].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), real = sorted.filter(r => r.type !== "segment");
  const suggested = `Round ${real.length + 1}`, blank = { kind: "round", name: "", day: real[real.length - 1]?.day || "Day 1" };
  const [form, setForm] = useState(null), [editing, setEditing] = useState(null), f = form || blank;
  const year = meta?.year || new Date().getFullYear(), team = cleanAssignments(drafts.find(d => String(d.year) === String(year))?.assignments, T);
  const namesFor = (id) => roster.filter(p => team[p.name] === id).map(p => p.name).sort();
  const set = (next) => setForm({ ...f, ...next }), close = () => { setForm(null); setEditing(null); };

  const save = async () => {
    const name = f.name.trim() || (f.kind === "round" && !editing ? suggested : "");
    if (!name) return showToast("Type a name first", true);
    const order = Math.max(0, ...rounds.map(r => r.order || 0)) + 10;
    try {
      if (editing) await firestore.update("rounds", editing, f.kind === "round" ? { name, day: f.day } : { label: name });
      else await firestore.add("rounds", f.kind === "round" ? { name, day: f.day, order, matchups: [] } : { type: "segment", label: name, order, matchups: [] });
      showToast(editing ? "Saved" : `${name} added`); close();
    } catch (e) { showToast(e.message, true); }
  };
  const move = async (i, by) => {
    const next = [...sorted]; [next[i], next[i + by]] = [next[i + by], next[i]];
    try { for (let k = 0; k < next.length; k++) if (next[k].order !== k * 10) await firestore.update("rounds", next[k].id, { order: k * 10 }); } catch (e) { showToast(e.message, true); }
  };
  const edit = (r) => { setEditing(r.id); setForm(r.type === "segment" ? { kind: "heading", name: r.label || "", day: "" } : { kind: "round", name: r.name || "", day: r.day || "Day 1" }); };
  const drop = async (r) => { if (await confirmAction({ title: `Delete "${r.label}"?`, message: "The rounds under it stay.", confirm: "Delete heading" })) await firestore.delete("rounds", r.id); };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Rounds and matchups</h1>
      {!T.list.some(t => namesFor(t.id).length) && <div style={{ ...hint, marginBottom: 12, color: "var(--gold)" }}>Nobody is on a team yet. Put players on teams under Teams first.</div>}
      {sorted.map((r, i) => r.type === "segment" ? (
        <div key={r.id} style={{ ...row, margin: "16px 0 8px" }}>
          <div style={{ flex: 1, fontSize: 18, fontWeight: 800 }}>{r.label}</div>
          <button type="button" style={btn} onClick={() => edit(r)}>Rename</button>
          <button type="button" style={btn} disabled={i === 0} aria-label={`Move ${r.label} up`} onClick={() => move(i, -1)}>↑</button>
          <button type="button" style={btn} disabled={i === sorted.length - 1} aria-label={`Move ${r.label} down`} onClick={() => move(i, 1)}>↓</button>
          <button type="button" style={danger} aria-label={`Delete ${r.label}`} onClick={() => drop(r)}>✕</button>
        </div>
      ) : <Round key={r.id} round={r} rounds={sorted} competitions={competitions} T={T} namesFor={namesFor} meta={meta} api={api} showToast={showToast} onMove={move} onEdit={() => edit(r)}/>)}

      <Panel title={editing ? "Rename" : "Add a round"} note={editing ? undefined : "Or a heading, such as Day 1"} open={!!editing} startOpen={!real.length}>
        {!editing && <div style={{ marginBottom: 10 }}><Choices label="What to add" options={[["round", "Round"], ["heading", "Heading"]]} value={f.kind} onPick={kind => set({ kind })}/></div>}
        <div style={{ display: "grid", gridTemplateColumns: f.kind === "round" ? "1fr 1fr" : "1fr", gap: 8 }}>
          <input aria-label="Name" style={field} value={f.name} placeholder={f.kind === "round" ? suggested : "Day 1 morning"} onChange={e => set({ name: e.target.value })}/>
          {f.kind === "round" && <select aria-label="Day" style={field} value={f.day} onChange={e => set({ day: e.target.value })}>{[...new Set(["Day 1", "Day 2", "Day 3", f.day])].map(d => <option key={d}>{d}</option>)}</select>}
        </div>
        <div style={{ ...row, marginTop: 10 }}>
          <button type="button" style={fire} onClick={save}>{editing ? "Save" : f.kind === "round" ? "Add round" : "Add heading"}</button>
          {editing && <button type="button" style={btn} onClick={close}>Cancel</button>}
        </div>
      </Panel>
    </div>
  );
}
