// src/components/Panel.js
// The one way anything opens and closes in the app: tap anywhere on the row, arrow on the right, a short note under the title.
// `id` remembers on this device whether it was left open. `open` forces it open, for example while editing; it then scrolls
// to itself, unless scroll={false}. `tone` colors the box, and `folded` is what shows while it is closed.
import { useEffect, useRef, useState } from "react";
import { tint } from "../lib/teams";

const KEY = "nwi_open";
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
const remember = (id, open) => { try { localStorage.setItem(KEY, JSON.stringify({ ...saved(), [id]: open })); } catch (e) { /* storage is blocked */ } };

export function FoldRow({ open, onToggle, title, note, icon, size = 17, style }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle}
      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minHeight: 52, padding: "9px 14px", background: "none", border: "none", color: "var(--text)", fontFamily: "inherit", textAlign: "left", cursor: "pointer", ...style }}>
      {icon}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: size, fontWeight: 800, lineHeight: 1.2 }}>{title}</span>
        {note && <span style={{ display: "block", fontSize: 15, color: "var(--soft)", marginTop: 1, lineHeight: 1.3 }}>{note}</span>}
      </span>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, color: "var(--dim)", transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }}><path d="M4 6.5l5 5 5-5"/></svg>
    </button>
  );
}

export default function Panel({ id, title, note, icon, tone, folded, open = false, startOpen = false, scroll = true, flush = false, children }) {
  const [shown, setShown] = useState(() => open || (id && id in saved() ? saved()[id] : startOpen));
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    setShown(true);
    if (scroll) box.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [open, scroll]);
  const toggle = () => { if (id) remember(id, !shown); setShown(!shown); };

  return (
    <div ref={box} style={{ background: tone ? tint(tone, 0.07) : "var(--card)", border: `1px solid ${tone ? tint(tone, 0.28) : "rgba(var(--ink-rgb),0.11)"}`, borderRadius: 12, marginBottom: 8, scrollMarginTop: 12, overflow: "clip" }}>
      <FoldRow open={shown} onToggle={toggle} title={title} note={note} icon={icon}/>
      {shown ? <div style={flush ? undefined : { padding: "2px 14px 14px" }}>{children}</div> : folded}
    </div>
  );
}
