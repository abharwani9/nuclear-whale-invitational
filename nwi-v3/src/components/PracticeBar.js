// src/components/PracticeBar.js
import { useEffect, useState } from "react";
import { PRACTICE, hasPracticeChanges, onPracticeChange, resetPractice } from "../firebase/practice";

export default function PracticeBar() {
  const [changed, setChanged] = useState(hasPracticeChanges);
  useEffect(() => onPracticeChange(() => setChanged(hasPracticeChanges())), []);
  if (!PRACTICE) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, padding: "8px 14px", background: "#ffd700", color: "#1a1400", fontFamily: "'Barlow Condensed',sans-serif", fontSize: 15, fontWeight: 700, lineHeight: 1.2 }}>
      <span>Practice copy. Nothing you change here reaches the real tournament.</span>
      {changed && <button onClick={resetPractice} style={{ minHeight: 36, padding: "4px 12px", borderRadius: 8, border: "1px solid #1a1400", background: "none", color: "#1a1400", fontFamily: "inherit", fontSize: 14, fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}>Start over</button>}
    </div>
  );
}
