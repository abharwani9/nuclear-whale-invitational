// src/components/Sortable.js
// The one way to reorder a list: hold the dots and drag, with a finger or a mouse. With a keyboard, use the up and down
// arrow keys on the dots. Nothing moves in the page until you let go, then onSave gets the whole list in its new order.
//   <Sortable items={rules} keyOf={r => r.id} nameOf={r => r.title} onSave={save}>{(rule, i, handle) => <div>{handle}...</div>}</Sortable>
import { useEffect, useRef, useState } from "react";

export const moved = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };
// Where a row lands: it swaps with another once its leading edge passes that row's middle.
export const landing = (middles, from, top, bottom) => middles.filter((m, i) => (i < from ? m < top : i > from && m < bottom)).length;

const scrollerOf = (el) => { for (let e = el?.parentElement; e; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) return e; return document.scrollingElement || document.documentElement; };
const EDGE = 90; // this near the top or bottom of the screen, the page scrolls along

export default function Sortable({ items, keyOf, nameOf, onSave, children }) {
  const box = useRef(null), stop = useRef(null), live = useRef(true);
  const [drag, setDrag] = useState(null);
  const [kept, setKept] = useState(null); // the new order, shown until it is saved
  const list = kept || items;
  useEffect(() => { live.current = true; return () => { live.current = false; stop.current?.(); }; }, []);

  const save = async (from, to) => {
    if (to === from || to < 0 || to >= list.length) return;
    const next = moved(list, from, to); setKept(next);
    try { await onSave(next); } finally { setTimeout(() => { if (live.current) setKept(k => (k === next ? null : k)); }, 250); }
  };

  const start = (e, from) => {
    if (e.button > 0 || stop.current) return;
    e.preventDefault();
    const page = scrollerOf(box.current), rows = [...box.current.children].map(r => r.getBoundingClientRect()), y0 = e.clientY, s0 = page.scrollTop, id = e.pointerId;
    const middles = rows.map(r => r.top + r.height / 2), step = rows.length > 1 ? (from ? rows[from].bottom - rows[from - 1].bottom : rows[1].top - rows[0].top) : 0;
    let y = y0, to = from, frame = 0;
    const show = () => { const by = y - y0 + page.scrollTop - s0; to = landing(middles, from, rows[from].top + by, rows[from].bottom + by); setDrag({ from, to, by, step }); };
    const follow = () => { const near = y < EDGE ? y - EDGE : y > window.innerHeight - EDGE ? y - window.innerHeight + EDGE : 0; if (near) { page.scrollTop += near / 7; show(); } frame = requestAnimationFrame(follow); };
    const move = (ev) => { if (ev.pointerId === id) { y = ev.clientY; show(); } };
    const end = (ev) => { if (ev && ev.pointerId !== id) return; stop.current?.(); setDrag(null); if (ev?.type === "pointerup") save(from, to); };
    stop.current = () => { cancelAnimationFrame(frame); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end); stop.current = null; };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    show(); frame = requestAnimationFrame(follow);
  };
  const onKeyDown = (e, i) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (by) { e.preventDefault(); save(i, i + by); } };

  return (
    <div ref={box}>
      {list.map((item, i) => {
        const me = drag?.from === i, shift = !drag || me ? 0 : i > drag.from && i <= drag.to ? -drag.step : i < drag.from && i >= drag.to ? drag.step : 0;
        const handle = list.length > 1 && (
          <button type="button" aria-label={`Move ${nameOf(item)}`} title="Drag to reorder" onPointerDown={e => start(e, i)} onKeyDown={e => onKeyDown(e, i)} onContextMenu={e => e.preventDefault()}
            style={{ width: 36, minHeight: 44, flexShrink: 0, padding: 0, border: "none", background: "none", color: "var(--dim)", fontSize: 22, lineHeight: 1, cursor: me ? "grabbing" : "grab", touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}>⠿</button>
        );
        return <div key={keyOf(item, i)} style={{ position: "relative", zIndex: me ? 2 : undefined, transform: me ? `translateY(${drag.by}px)` : shift ? `translateY(${shift}px)` : undefined, transition: drag && !me ? "transform 0.15s" : "none", opacity: me ? 0.85 : 1 }}>{children(item, i, handle || null)}</div>;
      })}
    </div>
  );
}
export const SortHint = () => <div style={{ fontSize: 16, color: "var(--soft)", margin: "0 0 8px" }}>Drag the dots (⠿) to reorder.</div>;
