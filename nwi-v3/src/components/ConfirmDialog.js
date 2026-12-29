// src/components/ConfirmDialog.js
// Replaces the browser's OK / Cancel boxes with buttons that say what they do.
//   if (!(await confirmAction({ title:"Delete this round?", confirm:"Delete round" }))) return;
import { useEffect, useRef, useState } from "react";

let openDialog = null;

export function confirmAction(options) {
  const opts = typeof options === "string" ? { title: options } : options;
  if (!openDialog) return Promise.resolve(false);
  return new Promise(resolve => openDialog({ ...opts, resolve }));
}

// Something to read, with one button. Replaces the browser's own pop-up.
export const notice = (title, message) => confirmAction({ title, message, confirm: "OK", only: true, danger: false });

export default function ConfirmHost() {
  const [dialog, setDialog] = useState(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    openDialog = (next) => setDialog(prev => { prev?.resolve(false); return next; });
    return () => { openDialog = null; };
  }, []);

  useEffect(() => {
    if (!dialog) return;
    cancelRef.current?.focus();
    const onKey = e => { if (e.key === "Escape") { dialog.resolve(false); setDialog(null); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  if (!dialog) return null;
  const answer = (value) => { dialog.resolve(value); setDialog(null); };
  const danger = dialog.danger !== false;
  const button = { flex: 1, minHeight: 48, borderRadius: 12, fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer", padding: "10px 12px" };

  return (
    <div onClick={() => answer(false)}
      style={{ position: "fixed", inset: 0, zIndex: 3000, background: "var(--shade)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "'Barlow Condensed',sans-serif", color: "var(--text)" }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="nwi-confirm-title" onClick={e => e.stopPropagation()}
        style={{ width: "100%", maxWidth: 400, background: "var(--panel)", border: "1px solid rgba(var(--ink-rgb),0.14)", borderRadius: 16, padding: 20 }}>
        <div id="nwi-confirm-title" style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.2 }}>{dialog.title}</div>
        {dialog.message && <div style={{ fontSize: 16, color: "var(--soft)", marginTop: 8, lineHeight: 1.45 }}>{dialog.message}</div>}
        <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
          {!dialog.only && <button ref={cancelRef} onClick={() => answer(false)}
            style={{ ...button, background: "rgba(var(--ink-rgb),0.06)", border: "1px solid rgba(var(--ink-rgb),0.18)", color: "var(--text)" }}>{dialog.cancel || "Keep it"}</button>}
          <button ref={dialog.only ? cancelRef : undefined} onClick={() => answer(true)}
            style={{ ...button, border: "none", color: "#fff", background: danger ? "#c62828" : "linear-gradient(135deg,#ff4500,#ff8c00)" }}>{dialog.confirm || "Delete"}</button>
        </div>
      </div>
    </div>
  );
}
