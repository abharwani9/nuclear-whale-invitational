// src/pages/RoundsAdmin.js
// Rounds, the match types played in each, who plays who, and who won.
import { useEffect, useRef, useState } from "react";
import { firestore } from "../firebase/hooks";
import Panel from "../components/Panel";
import Sortable, { SortHint } from "../components/Sortable";
import PickPlayers from "../components/PickPlayers";
import MatchCard, { Faces } from "../components/MatchCard";
import { confirmAction } from "../components/ConfirmDialog";
import { newMatchupId, useMatchups } from "../lib/useMatchups";
import { matchupPoints } from "../lib/scoring";
import { cleanAssignments, matchSides, names, showPts } from "../lib/teams";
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

// Saves when you leave the box, so typing "2.5" isn't cut short.
function Points({ label, value, placeholder, onSave }) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => { setText(value ?? ""); }, [value]);
  const commit = () => { const next = text === "" ? "" : Number(text); if (Number.isNaN(next)) setText(value ?? ""); else if (next !== (value ?? "")) onSave(next); };
  return <label style={{ ...hint, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>{label}<input inputMode="decimal" value={text} placeholder={placeholder} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} style={{ ...field, fontWeight: 700, width: 46, minHeight: 38, padding: "4px 6px", textAlign: "center" }}/></label>;
}

function EditMatch({ entry, T, roster, namesFor, onSave, onDelete, onClose }) {
  const m = entry.rows[0].m, ids = matchSides(m);
  const [picked, setPicked] = useState(() => Object.fromEntries(ids.map(id => [id, names(m[id])])));
  const on = pickedTeams(picked);
  return (
    <div style={{ margin: "6px 0 10px", padding: 10, borderRadius: 12, border: "2px solid rgba(var(--gold-rgb),0.5)" }}>
      <PickPlayers T={T} namesFor={namesFor} picked={picked} onChange={setPicked} size={Math.max(2, ...ids.map(id => names(m[id]).length))} teams={T.count} roster={roster}/>
      <div style={{ ...row, marginTop: 10 }}>
        <button type="button" style={{ ...fire, opacity: on.length < 2 ? 0.5 : 1 }} disabled={on.length < 2} onClick={() => onSave(picked)}>Save</button>
        <button type="button" style={btn} onClick={onClose}>Cancel</button>
        <button type="button" style={{ ...danger, marginLeft: "auto" }} onClick={onDelete}>Delete</button>
      </div>
      {on.length < 2 && <div style={{ ...hint, marginTop: 6 }}>Pick players from at least two teams.</div>}
    </div>
  );
}

// Every match of one type, then the players to tap for the next one.
function Format({ round, name, comp, entries, others, T, roster, namesFor, competitions, meta, api, showToast }) {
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

  return (
    <div>
      <div style={{ ...row, gap: 10, margin: "10px 0" }}>{parts.map(([label, usual]) => { const v = worth(label); return <Points key={label} label={label === "18-Holes" ? "18 Holes" : label || "Points each"} value={v ?? ""} placeholder={v === null ? "mix" : showPts(usual)} onSave={n => setWorth(label, n)}/>; })}</div>

      {entries.map(e => editing === e.key
        ? <EditMatch key={e.key} entry={e} T={T} roster={roster} namesFor={namesFor} onSave={next => save(e, next)} onDelete={() => remove(e)} onClose={() => setEditing(null)}/>
        : <MatchCard key={e.key} rows={e.rows} T={T} roster={roster} title={`Match ${entries.indexOf(e) + 1}`} ptsOf={m => matchupPoints(m, competitions, meta)} onScore={(index, ...result) => api.setWinner(round, index, ...result)} onEdit={() => setEditing(e.key)}/>)}

      {!entries.length && others.map(o => <button key={o.name} type="button" style={{ ...btn, width: "100%", marginBottom: 8 }} onClick={() => add(o.entries.map(e => e.rows[0].m))}>Use the same matches as {o.name}</button>)}

      {!editing && (left.length > 0 || twice) && <>
        <div style={{ fontSize: 17, fontWeight: 800, margin: "14px 0 6px" }}>{entries.length ? "Next match" : "Tap who's playing"}</div>
        {sides.length > 0 && <div style={{ padding: 12, marginBottom: 10, borderRadius: 12, border: "2px solid rgba(var(--gold-rgb),0.5)" }}>
          <Faces m={picked} ids={sides.length > 1 ? sides : [sides[0], null]} T={T} roster={roster} open="Tap the other team"/>
          {sides.length > 1 && uneven(picked) && <div style={{ ...hint, color: "var(--gold)", marginTop: 8 }}>Uneven sides</div>}
          <div style={{ ...row, marginTop: 10 }}>
            <button type="button" style={{ ...fire, flex: 1, opacity: sides.length < 2 ? 0.45 : 1 }} disabled={sides.length < 2} onClick={addPicked}>Add match</button>
            <button type="button" style={btn} onClick={() => setPicked({})}>Clear</button>
          </div>
        </div>}
        <PickPlayers T={T} namesFor={namesFor} picked={picked} onChange={setPicked} size={2} teams={T.count} used={twice ? undefined : used} roster={roster}/>
      </>}
      {!editing && entries.length > 0 && !left.length && !twice && <div style={hint}>Everyone's in.</div>}
      {used.size > 0 && !twice && !editing && <button type="button" style={link} onClick={() => setTwice(true)}>Let someone play twice</button>}
    </div>
  );
}

// Rename and delete, kept out of the way until asked for.
function Tools({ what, onRename, onDelete }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" style={{ ...link, color: "var(--soft)" }} onClick={() => setOpen(true)}>{what} options</button>;
  return (
    <div style={{ ...row, margin: "4px 0" }}>
      <button type="button" style={btn} onClick={onRename}>Rename</button>
      <button type="button" style={{ ...danger, marginLeft: "auto" }} onClick={onDelete}>Delete</button>
    </div>
  );
}

function Round({ round, competitions, T, roster, namesFor, meta, api, onEdit, showToast }) {
  const list = api.getMatchups(round), formats = byFormat(list, competitions);
  const [chosen, setChosen] = useState(null), [more, setMore] = useState(false);
  const main = competitions.filter(c => c.section !== "side").sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const usual = main.some(c => c.name === round.competitionName) ? round.competitionName : null;
  const known = (n) => formats.some(f => f.name === n) || main.some(c => c.name === n);
  const type = chosen !== null && known(chosen) ? chosen : formats.length ? formats[0].name : usual;
  const total = formats.reduce((n, f) => n + f.entries.length, 0), finished = formats.reduce((n, f) => n + f.entries.filter(done).length, 0);
  const inUse = [...formats.map(f => f.name), ...(type !== null && !formats.some(f => f.name === type) ? [type] : [])], free = main.map(c => c.name).filter(n => !inUse.includes(n)), all = !formats.length || more;
  const iconOf = (n) => competitions.find(c => c.name === n)?.icon || "🏅";
  const chip = (n) => { const on = n === type, count = formats.find(f => f.name === n)?.entries.length; return <button key={n} type="button" aria-pressed={on} onClick={() => { setChosen(n); setMore(false); }} style={{ ...btn, border: `2px solid ${on ? "var(--gold)" : "rgba(var(--ink-rgb),0.16)"}`, background: on ? "rgba(var(--gold-rgb),0.18)" : "none" }}>{iconOf(n)} {n || "No match type"}{count ? <span style={{ color: "var(--soft)" }}> · {count}</span> : ""}</button>; };

  const remove = async () => {
    if (await confirmAction({ title: `Delete ${round.name}?`, message: total ? `Its ${plural(total)} and any results go with it. This can't be undone.` : undefined, confirm: "Delete round" })) await firestore.delete("rounds", round.id);
  };
  return (
    <Panel id={`round-${round.id}`} startOpen={!total} title={round.name} note={[round.day, total ? `${plural(total)}${finished ? `, ${finished} finished` : ""}` : "No matches yet"].filter(Boolean).join(" · ")}>
      {main.length > 0 && !formats.length && <div style={{ fontSize: 17, fontWeight: 800, margin: "4px 0 6px" }}>What are they playing?</div>}
      <div role="group" aria-label="Match type" style={row}>
        {(formats.length ? [...inUse, ...(all ? free : [])] : main.map(c => c.name)).map(chip)}
        {formats.length > 0 && !more && free.length > 0 && <button type="button" style={link} onClick={() => setMore(true)}>+ Match type</button>}
      </div>
      {!main.length && <div style={hint}>Add your match types under Competitions first.</div>}
      {type !== null && <Format key={type} round={round} T={T} roster={roster} namesFor={namesFor} competitions={competitions} meta={meta} api={api} showToast={showToast} name={type} entries={formats.find(f => f.name === type)?.entries || []} comp={competitions.find(c => c.name === type)} others={formats.filter(o => o.name !== type && o.name)}/>}
      <div style={{ marginTop: 10, paddingTop: 4, borderTop: "1px solid rgba(var(--ink-rgb),0.1)" }}>
        <Tools what="Round" onRename={onEdit} onDelete={remove}/>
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
  const box = useRef(null), title = `${editing ? "Rename" : "Add"} ${f.kind === "round" ? "round" : "divider"}`;
  useEffect(() => { if (editing) box.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [editing]);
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
  const [sorting, setSorting] = useState(false);
  const reorder = async (next) => { try { await Promise.all(next.map((r, i) => r.order === i * 10 ? null : firestore.update("rounds", r.id, { order: i * 10 }))); } catch (e) { showToast(e.message, true); } };
  const edit = (r) => { setEditing(r.id); setForm(r.type === "segment" ? { kind: "heading", name: r.label || "", day: "" } : { kind: "round", name: r.name || "", day: r.day || "Day 1" }); };
  const drop = async (r) => { if (await confirmAction({ title: `Delete "${r.label}"?`, message: "The rounds under it stay.", confirm: "Delete divider" })) await firestore.delete("rounds", r.id); };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Rounds and matchups</h1>
      {!T.list.some(t => namesFor(t.id).length) && <div style={{ ...hint, marginBottom: 12, color: "var(--gold)" }}>Nobody is on a team yet. Put players on teams under Teams first.</div>}
      {sorting && <div style={{ marginBottom: 14 }}>
        <SortHint/>
        <Sortable items={sorted} keyOf={r => r.id} nameOf={r => r.name || r.label} onSave={reorder}>{(r, i, handle) => (
          <div style={{ ...row, flexWrap: "nowrap", minHeight: 50, padding: "2px 12px 2px 4px", marginBottom: 6, borderRadius: 10, background: "var(--panel)", border: "1px solid rgba(var(--ink-rgb),0.13)", fontSize: 16, fontWeight: 700 }}>{handle}<span style={{ flex: 1 }}>{r.name || r.label}</span><span style={{ color: "var(--soft)" }}>{r.type === "segment" ? "Divider" : r.day}</span></div>
        )}</Sortable>
        <button type="button" style={{ ...fire, width: "100%" }} onClick={() => setSorting(false)}>Done</button>
      </div>}
      {!sorting && sorted.map(r => r.type === "segment" ? (
        <div key={r.id} style={{ ...row, margin: "16px 0 8px" }}>
          <div style={{ flex: 1, fontSize: 18, fontWeight: 800 }}>{r.label}</div>
          <Tools what="Divider" onRename={() => edit(r)} onDelete={() => drop(r)}/>
        </div>
      ) : <Round key={r.id} round={r} competitions={competitions} T={T} roster={roster} namesFor={namesFor} meta={meta} api={api} showToast={showToast} onEdit={() => edit(r)}/>)}

      {sorting ? null : form ? (
        <div ref={box} role="group" aria-label={title} style={{ padding: 14, marginTop: 14, borderRadius: 12, background: "var(--card)", border: "2px solid rgba(var(--gold-rgb),0.5)" }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{title}</div>
          <div style={{ ...hint, margin: "2px 0 10px" }}>{f.kind === "round" ? "A round holds the matches." : "Just a label between rounds, such as Day 1 morning. It has no matches."}</div>
          <div style={{ display: "grid", gridTemplateColumns: f.kind === "round" ? "1fr 1fr" : "1fr", gap: 8 }}>
            <input aria-label="Name" style={field} value={f.name} placeholder={f.kind === "round" ? suggested : "Day 1 morning"} onChange={e => set({ name: e.target.value })}/>
            {f.kind === "round" && <select aria-label="Day" style={field} value={f.day} onChange={e => set({ day: e.target.value })}>{[...new Set(["Day 1", "Day 2", "Day 3", f.day])].map(d => <option key={d}>{d}</option>)}</select>}
          </div>
          <div style={{ ...row, marginTop: 10 }}>
            <button type="button" style={fire} onClick={save}>{editing ? "Save" : title}</button>
            <button type="button" style={btn} onClick={close}>Cancel</button>
          </div>
        </div>
      ) : (
        <div style={{ ...row, gap: 14, marginTop: 14 }}>
          <button type="button" style={{ ...fire, flex: 1 }} onClick={() => setForm(blank)}>+ Add {suggested}</button>
          <button type="button" style={{ ...link, color: "var(--soft)" }} onClick={() => setForm({ kind: "heading", name: "", day: "" })}>Add a divider</button>
          {sorted.length > 1 && <button type="button" style={{ ...link, color: "var(--soft)" }} onClick={() => setSorting(true)}>Reorder</button>}
        </div>
      )}
    </div>
  );
}
