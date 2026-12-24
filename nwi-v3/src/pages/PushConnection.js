// src/pages/PushConnection.js
// Where notifications are sent from. Kept in private/push, which only the admin can read.
import { useState } from "react";
import { firestore } from "../firebase/hooks";
import Panel from "../components/Panel";

const input = { display: "block", width: "100%", minHeight: 46, marginTop: 6, padding: "9px 12px", borderRadius: 8, background: "rgba(var(--ink-rgb),0.07)", border: "1px solid rgba(var(--ink-rgb),0.18)", color: "var(--text)", fontFamily: "inherit", fontSize: 16 };

// Falls back to the old public spot until the connection has been saved once.
export function pushConnection(priv, meta) {
  const from = priv?.workerSecret ? priv : meta;
  return { url: from?.workerUrl || "", secret: from?.workerSecret || "" };
}

export default function PushConnection({ priv, meta, showToast }) {
  const now = pushConnection(priv, meta);
  const [url, setUrl] = useState(null);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const next = { workerUrl: (url ?? now.url).trim(), workerSecret: secret.trim() || now.secret };
    if (!/^https:\/\//.test(next.workerUrl)) return showToast("The address should start with https://", true);
    if (!next.workerSecret) return showToast("Enter the notification key", true);
    setBusy(true);
    try {
      await firestore.set("private", "push", next);
      // Remove the copies everyone could read.
      if (meta?.workerSecret || meta?.workerUrl) await firestore.update("meta", "tournament", { workerSecret: "", workerUrl: "" });
      setSecret(""); setUrl(null);
      showToast("Connection saved");
    } catch (e) { showToast("Couldn't save. Check your connection and try again.", true); }
    setBusy(false);
  };

  return (
    <Panel title="Connection" note={priv?.workerSecret ? "Set up and private" : "Needs a new key"}>
      <label style={{ display: "block", fontSize: 16, marginBottom: 12 }}>Cloudflare Worker address
        <input style={input} type="url" value={url ?? now.url} onChange={e => setUrl(e.target.value)} placeholder="https://…workers.dev"/>
      </label>
      <label style={{ display: "block", fontSize: 16 }}>New notification key
        <input style={input} type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} placeholder={now.secret ? "Leave blank to keep the current key" : "The key you set in Cloudflare"}/>
      </label>
      <button disabled={busy} onClick={save} style={{ width: "100%", minHeight: 48, marginTop: 14, borderRadius: 8, border: "none", background: "linear-gradient(135deg,#ff4500,#ff8c00)", color: "#fff", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" }}>{busy ? "Saving…" : "Save connection"}</button>
    </Panel>
  );
}
