// src/components/PostRound.js
// Shown when a round is finished: post it to the leaderboard under a nickname, or don't.
import { useState } from "react";
import { netToPar, toPar } from "../lib/golf";

const NICK = "nwi_golf_nick";
const lastNick = () => { try { return localStorage.getItem(NICK) || ""; } catch (e) { return ""; } };
export const cleanNick = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 24);

const big = { width: "100%", minHeight: 54, borderRadius: 12, fontFamily: "inherit", fontSize: 19, fontWeight: 800, color: "var(--text)", cursor: "pointer" };
const fire = { ...big, border: "none", background: "linear-gradient(#ff7a3d,#e24a10)" };
const ghost = { ...big, border: "1px solid rgba(var(--ink-rgb),0.3)", background: "none" };

export default function PostRound({ round, onPost, onSkip }) {
  const [naming, setNaming] = useState(false);
  const [nick, setNick] = useState(lastNick);
  const name = cleanNick(nick);
  const post = (e) => {
    e.preventDefault(); if (!name) return;
    try { localStorage.setItem(NICK, name); } catch (err) { /* storage is blocked */ }
    onPost(name);
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Post my round" style={{ position: "fixed", inset: 0, zIndex: 2600, background: "var(--shade)", display: "grid", placeItems: "center", padding: 20 }}>
      <form onSubmit={post} style={{ width: "100%", maxWidth: 360, background: "var(--panel)", border: "1px solid rgba(var(--ink-rgb),0.16)", borderRadius: 16, padding: 22, display: "grid", gap: 12, textAlign: "center", color: "var(--text)" }}>
        <div style={{ fontSize: 26, fontWeight: 900 }}>{naming ? "Name for the leaderboard" : "Post my round to the leaderboard?"}</div>
        <div style={{ fontSize: 16, color: "var(--soft)" }}>{round.gross} gross, {round.net} net ({toPar(netToPar(round))}) as {round.golfer}</div>
        {naming ? <>
          <input autoFocus aria-label="Nickname" value={nick} maxLength={24} onChange={e => setNick(e.target.value)} placeholder="Nickname" style={{ minHeight: 50, padding: "8px 14px", borderRadius: 10, border: "1px solid rgba(var(--ink-rgb),0.25)", background: "var(--field)", color: "var(--text)", fontFamily: "inherit", fontSize: 18, textAlign: "center" }}/>
          <button type="submit" disabled={!name} style={{ ...fire, opacity: name ? 1 : 0.45 }}>Post my round</button>
          <button type="button" style={ghost} onClick={() => setNaming(false)}>Back</button>
        </> : <>
          <button key="yes" type="button" style={fire} onClick={() => setNaming(true)}>Yes</button>
          <button key="no" type="button" style={ghost} onClick={onSkip}>No</button>
        </>}
      </form>
    </div>
  );
}
