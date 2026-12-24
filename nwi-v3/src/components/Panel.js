// src/components/Panel.js
// A card that stays closed until you need it. `open` forces it open, for example while editing.
// It then scrolls to itself; pass scroll={false} if the page does its own scrolling.
import { useEffect, useRef, useState } from "react";

export default function Panel({ title, note, open = false, startOpen = false, scroll = true, children }) {
  const [shown, setShown] = useState(startOpen || open);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    setShown(true);
    if (scroll) box.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [open, scroll]);

  return (
    <div ref={box} style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.09)", borderRadius: 12, marginBottom: 10, scrollMarginTop: 12 }}>
      <button type="button" aria-expanded={shown} onClick={() => setShown(v => !v)}
        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 54, padding: "10px 16px", background: "none", border: "none", color: "#e8edf3", fontFamily: "inherit", textAlign: "left", cursor: "pointer" }}>
        <span style={{ flex: 1 }}>
          <span style={{ display: "block", fontSize: 16, fontWeight: 700 }}>{title}</span>
          {note && <span style={{ display: "block", fontSize: 13, color: "rgba(255,255,255,0.6)", marginTop: 2 }}>{note}</span>}
        </span>
        <span aria-hidden="true" style={{ fontSize: 13, color: "rgba(255,255,255,0.6)", transform: shown ? "rotate(180deg)" : "none" }}>▼</span>
      </button>
      {shown && <div style={{ padding: "4px 16px 18px" }}>{children}</div>}
    </div>
  );
}
