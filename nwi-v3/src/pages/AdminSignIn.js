// src/pages/AdminSignIn.js
import { useState } from "react";
import { signInAdmin, signOutAdmin } from "../firebase/useAdmin";

const button = { width: "100%", minHeight: 50, borderRadius: 10, fontFamily: "inherit", fontSize: 17, fontWeight: 700, cursor: "pointer" };
const plain = { ...button, background: "none", border: "1px solid rgba(255,255,255,0.25)", color: "#fff" };

export default function AdminSignIn({ checking, user, onBack }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const signIn = async () => { setBusy(true); setNote(""); setNote(await signInAdmin()); setBusy(false); };
  const copy = async () => { try { await navigator.clipboard.writeText(user.uid); setCopied(true); } catch (e) { setNote("Couldn't copy. Press and hold the ID to select it."); } };

  return (
    <div style={{ minHeight: "100vh", background: "#07090e", color: "#e8edf3", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "'Barlow Condensed',sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;600;700;800;900&display=swap');*{box-sizing:border-box;margin:0;padding:0;}button:focus-visible{outline:2px solid #ffd700;outline-offset:2px;}`}</style>
      <div style={{ width: "100%", maxWidth: 380, display: "grid", gap: 12 }}>
        <h1 style={{ fontSize: 28, fontWeight: 900 }}>Admin</h1>
        {checking && <p style={{ fontSize: 17 }}>Checking your sign-in…</p>}
        {!checking && !user && <>
          <p style={{ fontSize: 17, color: "rgba(255,255,255,0.75)" }}>Sign in with the Google account that runs the tournament.</p>
          <button style={{ ...button, background: "#fff", border: "none", color: "#1a1a1a" }} disabled={busy} onClick={signIn}>{busy ? "Waiting for Google…" : "Sign in with Google"}</button>
        </>}
        {!checking && user && <>
          <p style={{ fontSize: 17, color: "rgba(255,255,255,0.75)" }}>{user.email} isn't an admin. If it should be, add this account ID to the app:</p>
          <code style={{ padding: 12, borderRadius: 10, background: "rgba(255,255,255,0.08)", fontSize: 15, overflowWrap: "anywhere", userSelect: "all" }}>{user.uid}</code>
          <button style={plain} onClick={copy}>{copied ? "Copied" : "Copy account ID"}</button>
          <button style={plain} onClick={signOutAdmin}>Use a different account</button>
        </>}
        <div role="alert" style={{ fontSize: 16, color: "#ffd700" }}>{note}</div>
        <button style={plain} onClick={onBack}>Back to app</button>
      </div>
    </div>
  );
}
