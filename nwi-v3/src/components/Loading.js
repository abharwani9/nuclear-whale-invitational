// src/components/Loading.js
import { useEffect, useState } from "react";

export default function Loading({ text = "Loading the tournament…" }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 8000); return () => clearTimeout(t); }, []);
  return (
    <div role="status" style={{ padding: "48px 16px", textAlign: "center", fontSize: 17, color: "var(--soft)" }}>
      {slow ? "This is taking longer than usual. Check your connection." : text}
      {slow && <button onClick={() => window.location.reload()} style={{ display: "block", margin: "16px auto 0", minHeight: 46, padding: "8px 22px", borderRadius: 10, border: "1px solid rgba(var(--ink-rgb),0.3)", background: "none", color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" }}>Try again</button>}
    </div>
  );
}
