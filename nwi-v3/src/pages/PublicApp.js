// src/pages/PublicApp.js
import { useState, useEffect, Component } from "react";
import { useCollection, useDocument } from "../firebase/hooks";
import { messaging, getToken, onMessage, VAPID_KEY } from "../firebase/config";
import MediaGallery from "./MediaGallery";
import GolfTab from "./GolfTab";
import { PRACTICE } from "../firebase/practice";

const TEAMS = {
  nukes:  { name: "THE NUKES",  emoji: "☢️", color: "#ff4500", bg: "rgba(255,69,0,0.1)"   },
  whales: { name: "THE WHALES", emoji: "🐋", color: "#00aaff", bg: "rgba(0,170,255,0.1)" },
};

// ── Canonical head-to-head odds model ─────────────────────────────────────────
// Single source of truth for win probability, mirroring the exact blend used by
// the Matchups (calcOdds) and Mock Draft (calcProb) tabs so the Leaderboard
// projection stays numerically consistent with them.
function nwiGetHcp(name, roster) {
  const p = (roster || []).find(r => r.name === name);
  const h = parseFloat(p?.handicap);
  if (!h || isNaN(h) || h <= 1) return 27; // scratch/plus default
  if (h > 50) return 36;                    // very high handicap default
  return h;
}
// Team handicap = 35% of lower + 15% of higher, adjusted by allowance %
function nwiTeamHcp(players, allowancePct, roster) {
  if (!players?.length) return 18;
  const pct = (allowancePct || 100) / 100;
  const hc = players.map(n => nwiGetHcp(n, roster) * pct).sort((a, b) => a - b);
  if (hc.length === 1) return Math.round(hc[0] * 0.5);
  return Math.round(hc[0] * 0.35 + hc[1] * 0.15);
}
// Opponent-quality-weighted win rate for a set of players. compName=null → all-time.
function nwiWinRate(players, compName, ctx) {
  if (!players?.length) return null;
  const { history, rounds, roster, currentYearImported } = ctx;
  let ww = 0, tw = 0;
  const proc = (m) => {
    if (!m.winner || m.type === "heading") return;
    if (compName) {
      const mc = (m.roundName || m.competitionName || "").toLowerCase();
      if (!mc.includes(compName.toLowerCase().split(" ")[0])) return;
    }
    const inN = players.some(p => (m.nukes || []).includes(p));
    const inW = players.some(p => (m.whales || []).includes(p));
    if (!inN && !inW) return;
    const opp = (inN ? m.whales : m.nukes) || [];
    const oppHcp = opp.length ? opp.map(n => nwiGetHcp(n, roster)).reduce((s, h) => s + h, 0) / opp.length : 18;
    const wt = Math.max(0.5, 1 + (18 - oppHcp) / 18);
    const pt = inN ? "nukes" : "whales";
    ww += (m.winner === pt ? 1 : m.winner === "tie" ? 0.5 : 0) * wt;
    tw += wt;
  };
  (history || []).forEach(yr => (yr.matches || []).forEach(proc));
  if (!currentYearImported) (rounds || []).forEach(r => (r.matchups || []).forEach(proc));
  return tw >= 2 ? ww / tw : null;
}
// NUKE win probability in [0.1, 0.9]. Identical blend to Matchups calcOdds:
// both comp+all-time → 50/25/25, all-time only → 75/25, else handicap only.
function nwiNukeProb(nukes, whales, allowancePct, compName, ctx) {
  const hcpProb = 0.5 + (nwiTeamHcp(whales, allowancePct, ctx.roster) - nwiTeamHcp(nukes, allowancePct, ctx.roster)) * 0.03;
  const nAll = nwiWinRate(nukes, null, ctx), wAll = nwiWinRate(whales, null, ctx);
  const hasAll = nAll !== null || wAll !== null;
  const nA = nAll ?? 0.5, wA = wAll ?? 0.5;
  const allProb = hasAll ? (nA + wA > 0 ? nA / (nA + wA) : 0.5) : null;
  const nC = compName ? nwiWinRate(nukes, compName, ctx) : null;
  const wC = compName ? nwiWinRate(whales, compName, ctx) : null;
  const hasComp = nC !== null || wC !== null;
  const nCv = nC ?? 0.5, wCv = wC ?? 0.5;
  const compProb = hasComp ? (nCv + wCv > 0 ? nCv / (nCv + wCv) : 0.5) : null;
  let p;
  if (hasComp && allProb !== null) p = hcpProb * 0.50 + allProb * 0.25 + compProb * 0.25;
  else if (allProb !== null)       p = hcpProb * 0.75 + allProb * 0.25;
  else                             p = hcpProb;
  return Math.max(0.1, Math.min(0.9, p));
}
// Greedy "optimal untried pairing" picker. Given a team's available player names,
// returns a group of `k` that avoids partnerships already used (state.usedPairs),
// spreads playing time (state.usage), and tie-breaks toward stronger players.
function nwiPickGroup(names, k, roster, state) {
  const pairKey = (a, b) => [a, b].sort().join("|");
  const usage = (n) => state.usage[n] || 0;
  if (!names.length) return [];
  if (k <= 1) {
    const pick = [...names].sort((a, b) => usage(a) - usage(b) || nwiGetHcp(a, roster) - nwiGetHcp(b, roster))[0];
    state.usage[pick] = usage(pick) + 1;
    return [pick];
  }
  // Build all same-team pairs
  const pairs = [];
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++)
      pairs.push([names[i], names[j]]);
  if (!pairs.length) return names.slice(0, k);
  const score = ([a, b]) => {
    const used = state.usedPairs.has(pairKey(a, b)) ? 1 : 0;
    const spread = usage(a) + usage(b);                          // prefer less-used players
    const strength = nwiGetHcp(a, roster) + nwiGetHcp(b, roster); // lower = stronger
    return used * 1000 + spread * 10 + strength;                 // avoid-repeat ≫ spread ≫ strength
  };
  const best = [...pairs].sort((p1, p2) => score(p1) - score(p2))[0];
  state.usedPairs.add(pairKey(best[0], best[1]));
  best.forEach(n => { state.usage[n] = usage(n) + 1; });
  return best;
}

// Format a stored time for display. Accepts 24h "14:30" (from <input type=time>)
// or legacy "2:30 PM" strings and always returns a friendly 12-hour label.
function fmtTime(t) {
  if (!t) return "";
  if (/[ap]\.?m\.?/i.test(t)) return t.trim(); // already 12h with AM/PM
  const m = String(t).match(/^(\d{1,2}):(\d{2})/);
  if (!m) return t;
  let h = parseInt(m[1], 10);
  const min = m[2];
  const period = h >= 12 ? "PM" : "AM";
  h = h % 12; if (h === 0) h = 12;
  return `${h}:${min} ${period}`;
}

function Confetti({ color }) {
  // 60 CSS-animated pieces, self-removing — no libraries
  const pieces = Array.from({ length: 60 }, (_, i) => i);
  const colors = color === "#ff4500"
    ? ["#ff4500", "#ff8c00", "#ffd700", "#ffffff"]
    : ["#00aaff", "#4ade80", "#ffd700", "#ffffff"];
  return (
    <div style={{ position:"fixed", inset:0, pointerEvents:"none", zIndex:9999, overflow:"hidden" }}>
      {pieces.map(i => {
        const left = Math.random()*100;
        const delay = Math.random()*2;
        const duration = 2.5 + Math.random()*2;
        const size = 6 + Math.random()*8;
        const c = colors[i % colors.length];
        const rot = Math.random()*360;
        return (
          <div key={i} style={{
            position:"absolute", top:"-20px", left:`${left}%`,
            width:size, height:size*0.6, background:c, borderRadius:2,
            transform:`rotate(${rot}deg)`,
            animation:`confettiFall ${duration}s linear ${delay}s forwards`,
          }}/>
        );
      })}
      <style>{`
        @keyframes confettiFall {
          0% { transform: translateY(0) rotate(0deg); opacity: 1; }
          100% { transform: translateY(110vh) rotate(720deg); opacity: 0.7; }
        }
      `}</style>
    </div>
  );
}

class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error:null }; }
  static getDerivedStateFromError(e) { return { error:e }; }
  render() {
    if (this.state.error) return (
      <div style={{color:"#ff5555",padding:20,fontFamily:"monospace",background:"#07090e",minHeight:"100vh"}}>
        <h2 style={{marginBottom:10}}>App Error</h2>
        <pre style={{whiteSpace:"pre-wrap",fontSize:12}}>{this.state.error?.message}</pre>
        <pre style={{whiteSpace:"pre-wrap",fontSize:10,color:"rgba(255,255,255,0.4)",marginTop:10}}>{this.state.error?.stack}</pre>
        <button onClick={()=>window.location.reload()} style={{marginTop:16,padding:"8px 16px",background:"#ff4500",border:"none",borderRadius:8,color:"#fff",cursor:"pointer"}}>Reload</button>
      </div>
    );
    return this.props.children;
  }
}

const TABS = [
  { id: "leaderboard",  label: "Leaderboard",  icon: "🏆" },
  { id: "matchups",     label: "Matchups",      icon: "⚔️"  },
  { id: "golf",         label: "Play a Round",  icon: "🏌️" },
  { id: "countdown",    label: "Countdown",     icon: "⏳" },
  { id: "schedule",     label: "Schedule",      icon: "📅" },
  { id: "competitions", label: "Competitions",  icon: "🎯" },
  { id: "hole",         label: "Hole-in-One",   icon: "⛳" },
  { id: "superlatives", label: "Superlatives",  icon: "🏅" },
  { id: "players",      label: "Players",       icon: "👤" },
  { id: "history",      label: "History",       icon: "📜" },
  { id: "media",        label: "Media",         icon: "🎬" },
  { id: "rules",        label: "Rules",         icon: "📋" },
  { id: "mockdraft",    label: "Mock Draft",    icon: "🃏" },
];

// The four things people open most sit in the bottom bar; the rest are under More.
const MAIN_TABS = [
  { id: "leaderboard", label: "Scores",   icon: "🏆" },
  { id: "matchups",    label: "Matchups", icon: "⚔️" },
  { id: "golf",        label: "Play a Round", icon: "🏌️" },
  { id: "schedule",    label: "Schedule", icon: "📅" },
];

function BottomNav({ tab, onSelect }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = e => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const more = TABS.filter(t => !MAIN_TABS.some(m => m.id === t.id));
  const inMore = more.some(t => t.id === tab);
  const pick = (id) => { setOpen(false); onSelect(id); };
  return (
    <>
      {open && <div onClick={() => setOpen(false)} style={{ position:"fixed", inset:0, zIndex:89, background:"rgba(3,5,9,0.7)" }}/>}
      <nav className="bottom-nav" aria-label="Main">
        {open && (
          <div className="more-sheet" id="nwi-more">
            {more.map(t => <button key={t.id} className={`more-item${tab === t.id ? " active" : ""}`} onClick={() => pick(t.id)}><span aria-hidden="true" style={{ fontSize:22 }}>{t.icon}</span>{t.label}</button>)}
          </div>
        )}
        <div className="nav-row">
          {MAIN_TABS.map(t => <button key={t.id} className={`nav-item${tab === t.id && !open ? " active" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => pick(t.id)}><span aria-hidden="true" style={{ fontSize:21, lineHeight:1.1 }}>{t.icon}</span>{t.label}</button>)}
          <button className={`nav-item${open || inMore ? " active" : ""}`} aria-expanded={open} aria-controls="nwi-more" onClick={() => setOpen(o => !o)}><span aria-hidden="true" style={{ fontSize:21, lineHeight:1.1 }}>☰</span>More</button>
        </div>
      </nav>
    </>
  );
}

function SuperlativesTab({ meta, roster, votes, drafts }) {
  const categories = meta?.superlativeCategories || [];
  const votingOpen = meta?.votingOpen === true;

  const deviceId = (() => {
    let id = localStorage.getItem("nwi_device_id");
    if (!id) { id = Math.random().toString(36).slice(2); localStorage.setItem("nwi_device_id", id); }
    return id;
  })();

  const myVoteDoc = votes?.find(v => v.id === deviceId);
  const myVotes = myVoteDoc?.votes || {};
  const hasSubmitted = !!myVoteDoc?.submittedAt;

  const [selections, setSelections] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Only show players in the current year draft
  const currentYearStr = String(meta?.year || new Date().getFullYear());
  const currentDraft = (drafts || []).find(d => String(d.year) === currentYearStr);
  const assignments = currentDraft?.assignments || {};
  const draftedPlayers = roster.filter(p => assignments[p.name] && assignments[p.name] !== "out");
  const sortedRoster = draftedPlayers.length > 0
    ? [...draftedPlayers].sort((a,b)=>a.name.localeCompare(b.name))
    : [...roster].sort((a,b)=>a.name.localeCompare(b.name));

  const handleSubmit = async () => {
    const allAnswered = categories.every(c => selections[c]);
    if (!allAnswered) { alert("Please vote in every category before submitting."); return; }
    setSubmitting(true);
    const { firestore } = await import("../firebase/hooks");
    await firestore.set("votes", deviceId, { votes: selections, submittedAt: new Date().toISOString(), deviceId });
    setSubmitted(true);
    setSubmitting(false);
  };

  if (!votingOpen) return (
    <div style={{ textAlign:"center", padding:"60px 20px" }}>
      <div style={{ fontSize:48, marginBottom:16 }}>🏅</div>
      <div style={{ fontSize:22, fontWeight:800, color:"#e8edf3", marginBottom:8 }}>Voting Not Open Yet</div>
      <div style={{ fontSize:14, color:"rgba(255,255,255,0.35)" }}>Check back during the tournament when voting opens.</div>
    </div>
  );

  if (submitted || hasSubmitted) {
    const displayVotes = hasSubmitted ? myVotes : selections;
    return (
      <div>
        <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:4 }}>🏅 Superlatives</div>
        <div style={{ fontSize:13, color:"rgba(255,255,255,0.4)", marginBottom:20 }}>Your votes are in! Results will be revealed by the admin.</div>
        {categories.map(cat => {
          const pick = displayVotes[cat];
          const p = roster.find(r => r.name === pick);
          return (
            <div key={cat} className="card" style={{ padding:"12px 14px", marginBottom:8, display:"flex", alignItems:"center", gap:12 }}>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:11, color:"rgba(255,255,255,0.35)", letterSpacing:"0.08em", textTransform:"uppercase", marginBottom:4 }}>{cat}</div>
                <div style={{ fontWeight:700, fontSize:15 }}>{pick || "—"}</div>
              </div>
              {p?.photoURL
                ? <img src={p.photoURL} alt={pick} style={{ width:36, height:36, borderRadius:"50%", objectFit:"cover" }}/>
                : <div style={{ width:36, height:36, borderRadius:"50%", background:"rgba(255,255,255,0.07)", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:800 }}>{pick?.[0]}</div>}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:4 }}>🏅 Superlatives</div>
      <div style={{ fontSize:13, color:"rgba(255,255,255,0.4)", marginBottom:20 }}>Vote for one player in each category. One submission per person.</div>
      {categories.map(cat => (
        <div key={cat} style={{ marginBottom:24 }}>
          <div style={{ position:"sticky", top:0, zIndex:5, background:"#07090e", fontSize:13, fontWeight:700, color:"#ffd700", letterSpacing:"0.08em", textTransform:"uppercase", padding:"10px 0 8px", marginBottom:10, borderBottom:"1px solid rgba(255,255,255,0.06)" }}>{cat}</div>
          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
            {sortedRoster.map(p => {
              const selected = selections[cat] === p.name;
              return (
                <div key={p.id} onClick={() => setSelections(s => ({ ...s, [cat]: selected ? null : p.name }))}
                  style={{ display:"flex", alignItems:"center", gap:12, padding:"10px 14px",
                    background: selected ? "rgba(255,200,0,0.1)" : "rgba(255,255,255,0.03)",
                    border: `1px solid ${selected ? "rgba(255,200,0,0.4)" : "rgba(255,255,255,0.07)"}`,
                    borderRadius:10, cursor:"pointer" }}>
                  {p.photoURL
                    ? <img src={p.photoURL} alt={p.name} style={{ width:38, height:38, borderRadius:"50%", objectFit:"cover" }}/>
                    : <div style={{ width:38, height:38, borderRadius:"50%", background:"rgba(255,255,255,0.07)", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:800, fontSize:16 }}>{p.name?.[0]}</div>}
                  <div style={{ flex:1, fontWeight:600, fontSize:14 }}>{p.name}</div>
                  {selected && <div style={{ fontSize:20, color:"#ffd700" }}>✓</div>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <button onClick={handleSubmit} disabled={submitting}
        style={{ width:"100%", padding:"14px", background:"linear-gradient(135deg,#ff8c00,#ff4500)", border:"none", borderRadius:12, color:"#fff", fontSize:16, fontWeight:800, cursor:"pointer", marginTop:8 }}>
        {submitting ? "Submitting..." : "🏅 Submit My Votes"}
      </button>
    </div>
  );
}

function CustomPicker({ label, value, options, onSelect, setModalPicker, color="rgba(255,255,255,0.5)" }) {
  return (
    <div style={{ marginBottom:6 }}>
      <button onClick={()=>setModalPicker({label, options, onSelect, color, current:value})}
        style={{ width:"100%", padding:"8px 10px", background:"rgba(255,255,255,0.06)", border:`1px solid ${value?"rgba(255,255,255,0.2)":"rgba(255,255,255,0.1)"}`, borderRadius:8, color:value?color:"rgba(255,255,255,0.35)", fontFamily:"inherit", fontSize:12, fontWeight:value?700:400, cursor:"pointer", textAlign:"left", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <span>{value ? (options.find(o=>o.value===value)?.label||value) : label}</span>
        <span style={{ fontSize:10, opacity:0.5 }}>▼</span>
      </button>
    </div>
  );
}

class MockDraftErrorBoundary extends Component {
  constructor(p){super(p);this.state={err:null};}
  static getDerivedStateFromError(e){return{err:e};}
  render(){
    if(this.state.err) return (
      <div style={{padding:20,color:"#ff5555",fontSize:12}}>
        <div style={{fontWeight:700,marginBottom:8}}>Mock Draft Error:</div>
        <div style={{fontFamily:"monospace",fontSize:10,color:"rgba(255,85,85,0.7)"}}>{this.state.err?.message||String(this.state.err)}</div>
        <button onClick={()=>this.setState({err:null})} style={{marginTop:10,padding:"6px 12px",background:"rgba(255,255,255,0.08)",border:"1px solid rgba(255,255,255,0.15)",borderRadius:6,color:"rgba(255,255,255,0.6)",cursor:"pointer",fontFamily:"inherit",fontSize:11}}>Retry</button>
      </div>
    );
    return this.props.children;
  }
}

function PhotoAvatar({ name, roster, size=28 }) {
  const p = roster?.find(r=>r.name===name);
  return p?.photoURL
    ? <img src={p.photoURL} alt={name} style={{width:size,height:size,borderRadius:"50%",objectFit:"cover",flexShrink:0}}/>
    : <div style={{width:size,height:size,borderRadius:"50%",background:"rgba(255,255,255,0.08)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:size*0.4,fontWeight:800,flexShrink:0}}>{name[0]}</div>;
}

function SortSelect({ value, onChange }) {
  return (
    <select value={value} onChange={e=>onChange(e.target.value)}
      style={{background:"#1a2235",border:"1px solid rgba(255,255,255,0.2)",borderRadius:6,color:"#e8edf3",fontFamily:"inherit",fontSize:11,padding:"4px 6px"}}>
      <option value="hcp">By HCP</option>
      <option value="alpha">A–Z</option>
      <option value="record">By Record</option>
      <option value="winRate">By Win%</option>
      <option value="ptsRate">By Pts%</option>
    </select>
  );
}

function MockDraftTab({ roster, competitions, meta, getHandicap, history, rounds }) {
  const sortedRoster = [...roster].sort((a,b)=>a.name.localeCompare(b.name));
  const teamFormats = meta?.teamFormats || {};
  const hcpAllowances = meta?.hcpAllowances || {};
  const compOrder = competitions.reduce((acc,c,i)=>({...acc,[c.id]:i}),{});

  // Scramble detection — group all scramble competitions
  const scrambleComps = competitions.filter(c=>c.isScramble||c.name?.toLowerCase().includes("scramble"));
  const scrambleIds = scrambleComps.map(c=>c.id);
  const isScrambleGroup = (id) => scrambleIds.includes(id);
  const SCRAMBLE_KEY = "__scramble__";

  // Team competitions sorted (scrambles last, grouped)
  const nonScrambleTeamComps = competitions.filter(c=>teamFormats[c.id]&&!isScrambleGroup(c.id))
    .sort((a,b)=>(compOrder[a.id]||0)-(compOrder[b.id]||0));
  const hasScramble = scrambleComps.some(c=>teamFormats[c.id]);

  // Board entries: non-scramble comps + optional scramble group
  // ── State ──────────────────────────────────────────────────────────────────
  const [nukes, setNukes_] = useState([]);
  const [whales, setWhales_] = useState([]);
  // Worked out from the roster each time, so it fills in when the roster arrives late.
  const unassigned = sortedRoster.map(p=>p.name).filter(n=>!nukes.includes(n)&&!whales.includes(n));
  const [assignSort, setAssignSort] = useState("hcp");
  const [selComp, setSelComp] = useState(null); // restored after load
  const [selNukes, setSelNukes] = useState([]);
  const [selWhales, setSelWhales] = useState([]);
  const [explorerSort, setExplorerSort] = useState("hcp");
  const [savedMatchups, setSavedMatchups] = useState({});
  const [ptsOverride, setPtsOverride] = useState({});
  const [modalPicker, setModalPicker] = useState(null);
  const [saveWarnings, setSaveWarnings] = useState([]);

  const setNukes = (v) => { const val=typeof v==="function"?v(nukes):v; setNukes_(val); try{sessionStorage.setItem("nwi_mock_nukes",JSON.stringify(val));}catch(e){} };
  const setWhales = (v) => { const val=typeof v==="function"?v(whales):v; setWhales_(val); try{sessionStorage.setItem("nwi_mock_whales",JSON.stringify(val));}catch(e){} };

  useEffect(()=>{
    try {
      const sn=JSON.parse(sessionStorage.getItem("nwi_mock_nukes")||"[]");
      const sw=JSON.parse(sessionStorage.getItem("nwi_mock_whales")||"[]");
      const ss=JSON.parse(sessionStorage.getItem("nwi_mock_saved")||"{}");
      const sp=JSON.parse(sessionStorage.getItem("nwi_mock_pts")||"{}");
      if(sn.length) setNukes_(sn);
      if(sw.length) setWhales_(sw);
      if(Object.keys(ss).length) setSavedMatchups(ss);
      if(Object.keys(sp).length) setPtsOverride(sp);
      // Restore selected competition
      const sc = sessionStorage.getItem("nwi_mock_selcomp");
      if(sc) { try { setSelComp(JSON.parse(sc)); } catch(e){} }
    } catch(e) {}
    try { localStorage.removeItem("nwi_mock_matchups"); localStorage.removeItem("nwi_mock_pts"); } catch(e) {}
  }, []);

  // ── Helpers ────────────────────────────────────────────────────────────────
  const defaultPts = Number(meta?.defaultMatchPts)||2;

  const teamHcp = (players, allowPct=100) => {
    const pct=allowPct/100;
    const hcps=players.filter(Boolean).map(n=>getHandicap(n)*pct).sort((a,b)=>a-b);
    if(!hcps.length) return 18;
    if(hcps.length===1) return Math.round(hcps[0]*0.5);
    return Math.round(hcps[0]*0.35+hcps[1]*0.15);
  };

  const toOdds = p => {
    p=Math.max(0.05,Math.min(0.95,p));
    return p>=0.5?`-${Math.round((p/(1-p))*100)}`:`+${Math.round(((1-p)/p)*100)}`;
  };

  const getPlayerStats = (name) => {
    let w=0,l=0,t=0,pts=0,ptsAvail=0;
    (history||[]).forEach(yr=>(yr.matches||[]).forEach(m=>{
      if(!m.winner) return;
      const onN=(m.nukes||[]).includes(name),onW=(m.whales||[]).includes(name);
      if(!onN&&!onW) return;
      const pt=onN?"nukes":"whales",p=m.pointsWorth||defaultPts,tie=p/2;
      if(m.winner===pt){w++;pts+=p;}else if(m.winner==="tie"){t++;pts+=tie;}else l++;
      ptsAvail+=p;
    }));
    return {w,l,t,pts,ptsAvail,total:w+l+t};
  };

  const getBlendedStats = (players, compName) => {
    let w=0,t=0,total=0;
    players.forEach(name=>{
      (history||[]).forEach(yr=>(yr.matches||[]).forEach(m=>{
        if(!m.winner) return;
        if(compName){const mc=(m.roundName||"").toLowerCase();if(!mc.includes(compName.toLowerCase().split(" ")[0])) return;}
        const onN=(m.nukes||[]).includes(name),onW=(m.whales||[]).includes(name);
        if(!onN&&!onW) return;
        const pt=onN?"nukes":"whales";
        if(m.winner===pt) w++; else if(m.winner==="tie") t+=0.5;
        total++;
      }));
    });
    if(total<2) return null;
    return {w:Math.round(w*10)/10,t:Math.round(t*10)/10,l:Math.round((total-w-t)*10)/10,total,pct:Math.round((w/total)*100)};
  };

  // ── Adaptive odds model ───────────────────────────────────────────────────
  // Opponent-quality weighted win rate for a set of players
  // compName: if provided, filter to that competition only
  // ── Win probability: delegates to the shared canonical model ────────────────
  // nwiNukeProb is the single source of truth also used by Matchups (calcOdds)
  // and the Leaderboard projection, so all three now compute odds identically.
  // (This also means Mock Draft now reflects the current year's live results.)
  const _mdCurYear  = meta?.year || new Date().getFullYear();
  const _mdCurHist  = (history || []).find(h => Number(h.year) === Number(_mdCurYear));
  const mockCurrentYearImported = !!(_mdCurHist && (_mdCurHist.matches || []).some(m => m.winner));
  const mockCtx = { history, rounds, roster, currentYearImported: mockCurrentYearImported };
  const calcProb = (nPair, wPair, comp) => {
    if (!comp) return 0.5;
    const isScr    = comp.id === SCRAMBLE_KEY;
    const compId   = isScr ? scrambleComps[0]?.id : comp.id;
    const compName = isScr ? null : comp.name; // scramble uses all-time only
    const allow    = hcpAllowances[compId] || 100;
    return nwiNukeProb(nPair, wPair, allow, compName, mockCtx);
  };

  const getPairs = players => {
    const p=[];
    for(let i=0;i<players.length;i++) for(let j=i+1;j<players.length;j++) p.push([players[i],players[j]]);
    return p;
  };

  const getCompPts = (comp) => {
    if(!comp) return defaultPts;
    if(ptsOverride[comp.id]) return Number(ptsOverride[comp.id]);
    if(meta?.compPts?.[comp.id]) return Number(meta.compPts[comp.id]);
    const r=(rounds||[]).find(r=>r.competitionName===comp.name||(r.matchups||[]).some(mu=>mu.competitionName===comp.name));
    return r?.pointsPerWin||defaultPts;
  };

  // Dynamic max slots based on team size
  const maxSlots = Math.max(1, Math.floor(Math.min(nukes.length||1, whales.length||1)/2));

  // Players already used in saved matchups for current competition
  const selCompIsScramble = selComp ? isScrambleGroup(selComp.id) : false;
  const usedInSelComp = selComp ? (
    selCompIsScramble
      ? (savedMatchups[SCRAMBLE_KEY]||[]).flatMap(m=>[...(m.np||[]),...(m.wp||[])])
      : (savedMatchups[selComp.id]||[]).flatMap(m=>[...(m.np||[]),...(m.wp||[])])
  ) : [];

  const checkPartnerRepeat = (p1, p2) => {
    if(!p1||!p2) return false;
    const key=[p1,p2].sort().join("|");
    return Object.entries(savedMatchups).some(([,ms])=>
      ms.some(m=>[...(m.np||[])].sort().join("|")===key||[...(m.wp||[])].sort().join("|")===key)
    );
  };

  const checkRepeat = (np, wp, cid) => {
    if(!np?.length||!wp?.length) return false;
    try {
      const nKey=[...np].sort().join("|"), wKey=[...wp].sort().join("|");
      const pairKeys=Object.entries(savedMatchups).flatMap(([ocid,ms])=>ms.flatMap(m=>[
        {key:[...(m.np||[])].sort().join("|"),cid:ocid},
        {key:[...(m.wp||[])].sort().join("|"),cid:ocid}
      ]));
      return pairKeys.some(({key,cid:ocid})=>(key===nKey||key===wKey)&&ocid!==cid&&!(isScrambleGroup(cid)&&isScrambleGroup(ocid)));
    } catch(e){return false;}
  };

  // Auto-compute suggestions
  const suggestions = (() => {
    if(!selComp) return null;
    const np=selNukes.filter(Boolean), wp=selWhales.filter(Boolean);
    if(np.length<2&&wp.length<2) return null;
    const allow=hcpAllowances[selComp.id]||100;
    if(np.length===2&&wp.length===2){
      const prob=calcProb(np,wp,selComp);
      const altPool=whales.length>=2?whales.filter(n=>!np.includes(n)):sortedRoster.map(p=>p.name).filter(n=>!np.includes(n));
      const altPairs=getPairs(altPool).filter(p=>p.join("|")!==[...wp].sort().join("|"));
      const ranked=altPairs.map(ap=>({pair:ap,prob:calcProb(np,ap,selComp),diff:Math.abs(calcProb(np,ap,selComp)-0.5)})).sort((a,b)=>a.diff-b.diff);
      const nextBest=ranked[0]?{pair:ranked[0].pair,prob:ranked[0].prob,diffFromBest:Math.abs(ranked[0].prob-prob)}:null;
      return [{label:"Projected Matchup",emoji:"🎯",np,wp,prob,nHcp:teamHcp(np,allow),wHcp:teamHcp(wp,allow),color:"rgba(255,200,0,0.8)",bg:"rgba(255,200,0,0.04)",border:"rgba(255,200,0,0.2)",nextBest}];
    }
    const knownIsNuke=np.length===2;
    const known=knownIsNuke?np:wp;
    const pool=knownIsNuke?(whales.length>=2?whales:sortedRoster.map(p=>p.name).filter(n=>!known.includes(n))):(nukes.length>=2?nukes:sortedRoster.map(p=>p.name).filter(n=>!known.includes(n)));
    const filtered=selCompIsScramble?pool:pool.filter(n=>!usedInSelComp.includes(n));
    // All pairs already saved across ALL competitions (cross-comp dedup)
    const allSavedPairs=new Set(
      Object.entries(savedMatchups).flatMap(([,ms])=>
        ms.flatMap(m=>[[...(m.np||[])].sort().join("|"),[...(m.wp||[])].sort().join("|")])
      )
    );
    const allCandidatePairs=getPairs(filtered);
    // Filter out pairs already used anywhere; fall back to all if none remain
    const freshPairs=allCandidatePairs.filter(p=>!allSavedPairs.has([...p].sort().join("|")));
    const candidatePairs=freshPairs.length>0?freshPairs:allCandidatePairs;
    const matchups=candidatePairs.map(op=>{
      const nP=knownIsNuke?known:op, wP=knownIsNuke?op:known;
      const prob=calcProb(nP,wP,selComp);
      return {nPair:nP,wPair:wP,prob,diff:Math.abs(prob-0.5),nHcp:teamHcp(nP,allow),wHcp:teamHcp(wP,allow)};
    });
    if(!matchups.length) return [];
    const byComp=[...matchups];
    byComp.sort((a,b)=>a.diff-b.diff); const mostComp=byComp[0];
    const byNuke=[...matchups].sort((a,b)=>b.prob-a.prob); const nukeStamp=byNuke[0];
    const byWhale=[...matchups].sort((a,b)=>a.prob-b.prob); const whaleStamp=byWhale[0];
    const nextFor=(base,sorted)=>{const alt=sorted.filter(m=>m!==base);if(!alt.length)return null;return{pair:knownIsNuke?alt[0].wPair:alt[0].nPair,prob:alt[0].prob,diffFromBest:Math.abs(alt[0].prob-base.prob)};};
    return [
      {label:"Most Competitive",emoji:"⚖️",np:mostComp.nPair,wp:mostComp.wPair,prob:mostComp.prob,nHcp:mostComp.nHcp,wHcp:mostComp.wHcp,color:"rgba(74,222,128,0.8)",bg:"rgba(74,222,128,0.04)",border:"rgba(74,222,128,0.2)",nextBest:nextFor(mostComp,byComp)},
      {label:nukeStamp.prob>=0.6?"☢️ Nuke Stomp":"Most Nuke-Favored",emoji:"☢️",np:nukeStamp.nPair,wp:nukeStamp.wPair,prob:nukeStamp.prob,nHcp:nukeStamp.nHcp,wHcp:nukeStamp.wHcp,color:"rgba(255,69,0,0.8)",bg:"rgba(255,69,0,0.04)",border:"rgba(255,69,0,0.2)",nextBest:nextFor(nukeStamp,byNuke)},
      {label:whaleStamp.prob<=0.4?"🐋 Whale Stomp":"Most Whale-Favored",emoji:"🐋",np:whaleStamp.nPair,wp:whaleStamp.wPair,prob:whaleStamp.prob,nHcp:whaleStamp.nHcp,wHcp:whaleStamp.wHcp,color:"rgba(0,170,255,0.8)",bg:"rgba(0,170,255,0.04)",border:"rgba(0,170,255,0.2)",nextBest:nextFor(whaleStamp,byWhale)},
    ];
  })();

  const saveMatchup = (m) => {
    if(!selComp) return;
    try {
      const isScr=isScrambleGroup(selComp.id);
      const cid=isScr?SCRAMBLE_KEY:selComp.id;
      const current=savedMatchups[cid]||[];
      if(current.length>=maxSlots) return;
      const pts=getCompPts(selComp);
      const entry={np:m.np,wp:m.wp,prob:m.prob,nHcp:m.nHcp,wHcp:m.wHcp,label:m.label,compId:cid,pointsWorth:pts,isScramble:isScr};
      const next={...savedMatchups,[cid]:[...current,entry]};
      setSavedMatchups(s=>{try{sessionStorage.setItem("nwi_mock_saved",JSON.stringify(next));}catch(e){}return next;});
      setSelNukes([]); setSelWhales([]);
      // (1) After saving, check if any remaining players are now locked out
      const warnings=[];
      nonScrambleTeamComps.forEach(comp=>{
        const compSaved=(next[comp.id]||[]);
        const slotsLeft=maxSlots-compSaved.length;
        if(slotsLeft<=0) return;
        const usedN=[...new Set(compSaved.flatMap(s=>s.np||[]))];
        const usedW=[...new Set(compSaved.flatMap(s=>s.wp||[]))];
        const availN=nukes.filter(n=>!usedN.includes(n));
        const availW=whales.filter(n=>!usedW.includes(n));
        if(availN.length<2&&nukes.length>=2) warnings.push(`⚠️ ${comp.name}: only ${availN.length} Nuke${availN.length!==1?"s":""} left`);
        if(availW.length<2&&whales.length>=2) warnings.push(`⚠️ ${comp.name}: only ${availW.length} Whale${availW.length!==1?"s":""} left`);
      });
      setSaveWarnings(warnings);
    } catch(e){console.log("save error:",e);}
  };

  const deleteMatchup=(cid,idx)=>setSavedMatchups(s=>{const next={...s,[cid]:(s[cid]||[]).filter((_,i)=>i!==idx)};try{sessionStorage.setItem("nwi_mock_saved",JSON.stringify(next));}catch(e){}return next;});

  const assign=(name,team)=>{
    setNukes(n=>n.filter(n2=>n2!==name));
    setWhales(w=>w.filter(n=>n!==name));
    if(team==="nukes") setNukes(n=>[...n,name]);
    if(team==="whales") setWhales(w=>[...w,name]);
    setSelNukes([]); setSelWhales([]);
  };

  const sortPlayers=(players,by)=>[...players].sort((a,b)=>{
    if(by==="alpha") return a.localeCompare(b);
    if(by==="hcp") return getHandicap(a)-getHandicap(b);
    const sa=getPlayerStats(a),sb=getPlayerStats(b);
    if(by==="record") return sb.w-sa.w||sb.t-sa.t||sa.l-sb.l;
    if(by==="winRate") return (sb.total?(sb.w+sb.t*0.5)/sb.total:0)-(sa.total?(sa.w+sa.t*0.5)/sa.total:0);
    if(by==="ptsRate") return (sb.ptsAvail?sb.pts/sb.ptsAvail:0)-(sa.ptsAvail?sa.pts/sa.ptsAvail:0);
    return 0;
  });

  // PhotoAvatar and SortSelect defined at top level (outside component)

  // Sort non-scramble comps by order they appear in rounds/matchups tab
  const roundsCompNames = [];
  [...(rounds||[])].sort((a,b)=>(a.order??0)-(b.order??0)).forEach(r=>{
    const n=r.competitionName||"";
    if(n&&!roundsCompNames.includes(n)) roundsCompNames.push(n);
    (r.matchups||[]).forEach(m=>{
      const mn=m.competitionName||"";
      if(mn&&!roundsCompNames.includes(mn)) roundsCompNames.push(mn);
    });
  });
  // Sort by order competitions appear in rounds (same as matchups tab), then by competitions order
  const sortedNonScramble = [...nonScrambleTeamComps].sort((a,b)=>{
    const ai=roundsCompNames.indexOf(a.name);
    const bi=roundsCompNames.indexOf(b.name);
    // If both found in rounds, use that order
    if(ai>=0&&bi>=0) return ai-bi;
    // If only one found, it goes first
    if(ai>=0) return -1;
    if(bi>=0) return 1;
    // Fall back to competitions collection order
    return (a.order??0)-(b.order??0);
  });
  const boardEntries = [
    ...sortedNonScramble.map(c=>({type:"comp",comp:c,id:c.id})),
    ...(hasScramble?[{type:"scramble",id:SCRAMBLE_KEY}]:[]),
  ];

  // Explorer competition options (non-scramble + single "Scramble" entry)
  const explorerComps=[
    ...sortedNonScramble,
    ...(hasScramble?[{id:SCRAMBLE_KEY,name:"Scramble",icon:"🏌️",_scramble:true}]:[]),
  ];
  // When scramble is selected in explorer, use first scramble comp for hcp calc
  const effectiveComp = selComp?.id===SCRAMBLE_KEY ? scrambleComps[0] : selComp;

  return (
    <div>
      {/* ── HEADER ── */}
      <div style={{fontSize:22,fontWeight:900,letterSpacing:"0.06em",textTransform:"uppercase",marginBottom:4}}>🃏 Mock Draft</div>
      <div style={{fontSize:12,color:"rgba(255,255,255,0.4)",marginBottom:20}}>Build your mock draft and explore optimal matchups. Nothing saves to the app.</div>

      {/* ══ STEP 1 ══════════════════════════════════════════════════════════ */}
      <div style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:12,padding:"14px",marginBottom:20}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:12}}>
          <div>
            <div style={{fontSize:16,fontWeight:800,letterSpacing:"0.04em",textTransform:"uppercase"}}>Step 1 — Assign Players</div>
            <div style={{fontSize:11,color:"rgba(255,255,255,0.4)",marginTop:2}}>Assign everyone to a team before exploring matchups</div>
          </div>
          <SortSelect value={assignSort} onChange={setAssignSort}/>
        </div>

        {unassigned.length>0&&(
          <div style={{marginBottom:12,display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(150px,1fr))",gap:6}}>
            {sortPlayers(unassigned,assignSort).map(name=>{
              const s=getPlayerStats(name);
              return (
                <div key={name} style={{display:"flex",alignItems:"center",gap:6,padding:"5px 7px",background:"rgba(255,255,255,0.03)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:8}}>
                  <PhotoAvatar roster={roster} name={name} size={24}/>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:13,fontWeight:600,lineHeight:1.1}}>{name}</div>
                    <div style={{fontSize:11,color:"rgba(255,255,255,0.55)"}}>HCP {getHandicap(name)}</div>
                  </div>
                  <button aria-label={`${name} to Nukes`} onClick={()=>assign(name,"nukes")} style={{minWidth:32,minHeight:38,padding:"2px 6px",background:"rgba(255,69,0,0.15)",border:"1px solid rgba(255,69,0,0.3)",borderRadius:5,color:"#ff4500",fontFamily:"inherit",fontSize:10,fontWeight:700,cursor:"pointer"}}>☢️</button>
                  <button aria-label={`${name} to Whales`} onClick={()=>assign(name,"whales")} style={{minWidth:32,minHeight:38,padding:"2px 6px",background:"rgba(0,170,255,0.15)",border:"1px solid rgba(0,170,255,0.3)",borderRadius:5,color:"#00aaff",fontFamily:"inherit",fontSize:10,fontWeight:700,cursor:"pointer"}}>🐋</button>
                </div>
              );
            })}
          </div>
        )}

        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:10}}>
          {[["nukes","☢️ Nukes","#ff4500","rgba(255,69,0,0.08)","rgba(255,69,0,0.25)",nukes],["whales","🐋 Whales","#00aaff","rgba(0,170,255,0.06)","rgba(0,170,255,0.2)",whales]].map(([team,label,color,bg,border,players])=>(
            <div key={team} style={{padding:"8px 10px",background:bg,border:`1px solid ${border}`,borderRadius:10}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}><div style={{fontSize:10,color,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase"}}>{label}</div><div style={{fontSize:10,color:"rgba(255,255,255,0.3)"}}>{players.length} players</div></div>
              {players.length===0?<div style={{fontSize:11,color:"rgba(255,255,255,0.2)"}}>None yet</div>:players.map(name=>(
                <div key={name} style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:3}}>
                  <div style={{display:"flex",alignItems:"center",gap:5}}>
                    <PhotoAvatar roster={roster} name={name} size={18}/>
                    <span style={{fontSize:11,fontWeight:600}}>{name}</span>
                  </div>
                  <button onClick={()=>assign(name,"none")} style={{background:"none",border:"none",color:"rgba(255,255,255,0.3)",cursor:"pointer",fontSize:11}}>✕</button>
                </div>
              ))}
            </div>
          ))}
        </div>

        <button onClick={()=>{setNukes([]);setWhales([]);setSelNukes([]);setSelWhales([]);setSavedMatchups({});setPtsOverride({});try{["nwi_mock_saved","nwi_mock_nukes","nwi_mock_whales","nwi_mock_pts","nwi_mock_selcomp"].forEach(k=>sessionStorage.removeItem(k));}catch(e){}}}
          style={{width:"100%",padding:"8px",background:"rgba(255,140,0,0.12)",border:"1px solid rgba(255,140,0,0.35)",borderRadius:8,color:"#ff8c00",fontFamily:"inherit",fontSize:12,fontWeight:700,cursor:"pointer"}}>
          🔄 Reset All Players
        </button>
      </div>

      {/* ══ STEP 2 ══════════════════════════════════════════════════════════ */}
      <div style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:12,padding:"14px",marginBottom:20}}>
        <div style={{marginBottom:12}}>
          <div style={{fontSize:16,fontWeight:800,letterSpacing:"0.04em",textTransform:"uppercase"}}>Step 2 — Matchup Explorer</div>
          <div style={{fontSize:11,color:"rgba(255,255,255,0.4)",marginTop:2}}>Select a competition, then tap up to 2 players per side to build a matchup or choose from suggested pairings below</div>
        </div>

        {explorerComps.length===0?(
          <div style={{fontSize:12,color:"rgba(255,255,255,0.3)"}}>No team competitions flagged — set them in Admin → Settings</div>
        ):(
          <div style={{marginBottom:12}}>
            <CustomPicker setModalPicker={setModalPicker}
              label="— Select competition —"
              value={selComp?.id||""}
              options={explorerComps.map(c=>({value:c.id,label:`${c.icon||"🏅"} ${c.name} · ${c.id===SCRAMBLE_KEY?((Number(ptsOverride[`${SCRAMBLE_KEY}_f9`]||"")||defaultPts)+(Number(ptsOverride[`${SCRAMBLE_KEY}_b9`]||"")||defaultPts)+(Number(ptsOverride[`${SCRAMBLE_KEY}_18`]||"")||defaultPts*2))+" pts (F9+B9+18)":getCompPts(c)+" pts"}`}))}
              onSelect={v=>{
                const found=explorerComps.find(c=>c.id===v)||null;
                setSelComp(found); setSelNukes([]); setSelWhales([]);
                try{sessionStorage.setItem("nwi_mock_selcomp",JSON.stringify(found));}catch(e){}
              }}
              color="#ffd700"
            />
          </div>
        )}

        {selComp&&(
          <>
            {selComp.id===SCRAMBLE_KEY&&(
              <div style={{marginBottom:10,padding:"8px 12px",background:"rgba(255,200,0,0.06)",border:"1px solid rgba(255,200,0,0.2)",borderRadius:8}}>
                <div style={{fontSize:11,color:"#ffd700",fontWeight:700,marginBottom:4}}>🏌️ Scramble — One pairing, three sub-matches</div>
                <div style={{display:"flex",gap:12,fontSize:11,color:"rgba(255,255,255,0.5)"}}>
                  <span>Front 9: {defaultPts} pts</span>
                  <span>Back 9: {defaultPts} pts</span>
                  <span>Full 18: {defaultPts*2} pts</span>
                  <span style={{color:"#ffd700",fontWeight:700}}>Total: {defaultPts*4} pts</span>
                </div>
              </div>
            )}

            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8}}>
              <div style={{fontSize:11,color:"rgba(255,255,255,0.4)"}}>Tap to select · max 2 per side</div>
              <SortSelect value={explorerSort} onChange={setExplorerSort}/>
            </div>

            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:16}}>
              {[
                ["nukes","☢️ Nukes","#ff4500","rgba(255,69,0,0.08)","rgba(255,69,0,0.2)",nukes.length>0?nukes:sortedRoster.map(p=>p.name),selNukes,setSelNukes],
                ["whales","🐋 Whales","#00aaff","rgba(0,170,255,0.06)","rgba(0,170,255,0.15)",whales.length>0?whales:sortedRoster.map(p=>p.name),selWhales,setSelWhales],
              ].map(([team,label,color,bg,border,players,sel,setSel])=>(
                <div key={team} style={{background:bg,border:`1px solid ${border}`,borderRadius:10,overflow:"hidden"}}>
                  <div style={{padding:"8px 10px",borderBottom:`1px solid ${border}`,fontSize:10,color,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase"}}>{label}</div>
                  <div style={{padding:"6px",display:"flex",flexDirection:"column",gap:3,maxHeight:260,overflowY:"auto"}}>
                    {sortPlayers(players,explorerSort).map(name=>{
                      const isSelected=sel.includes(name);
                      const isUsed=!selCompIsScramble&&usedInSelComp.includes(name);
                      const canSelect=!isUsed&&(isSelected||sel.length<2);
                      const s=getPlayerStats(name);
                      const partnerWarn=sel.length===1&&!isSelected&&checkPartnerRepeat(sel[0],name);
                      return (
                        <div key={name} onClick={()=>{if(isUsed)return;if(isSelected)setSel(v=>v.filter(n=>n!==name));else if(sel.length<2)setSel(v=>[...v,name]);}}
                          style={{display:"flex",alignItems:"center",gap:6,padding:"6px 7px",borderRadius:7,
                            background:isSelected?`${color}22`:isUsed?"rgba(255,255,255,0.01)":"rgba(255,255,255,0.03)",
                            border:`1px solid ${isSelected?color:"rgba(255,255,255,0.05)"}`,
                            opacity:isUsed?0.3:canSelect?1:0.5,cursor:isUsed?"not-allowed":canSelect?"pointer":"default"}}>
                          <PhotoAvatar roster={roster} name={name} size={24}/>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontSize:11,fontWeight:700,color:isSelected?color:"#e8edf3",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{name}</div>
                            <div style={{fontSize:9,color:"rgba(255,255,255,0.3)"}}>
                              HCP {getHandicap(name)}&nbsp;<span style={{opacity:0.4}}>|</span>&nbsp;{s.w}W{s.t>0?` · ${s.t}T`:""} · {s.l}L
                            </div>
                          </div>
                          {isSelected&&<div style={{fontSize:13,color,flexShrink:0}}>✓</div>}
                          {isUsed&&<div style={{fontSize:9,color:"rgba(255,85,85,0.6)",flexShrink:0}}>used</div>}
                          {partnerWarn&&<div style={{fontSize:10,flexShrink:0}}>⚠️</div>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Live suggestions */}
            {suggestions&&suggestions.length>0&&suggestions.map((s,si)=>{
              const cid=selCompIsScramble?SCRAMBLE_KEY:selComp.id;
              const alreadySaved=(savedMatchups[cid]||[]).some(m=>JSON.stringify([...(m.np||[])].sort())===JSON.stringify([...s.np].sort())&&JSON.stringify([...(m.wp||[])].sort())===JSON.stringify([...s.wp].sort()));
              const compSlots=(savedMatchups[cid]||[]).length;
              const playerConflict=!alreadySaved&&!selCompIsScramble&&[...s.np,...s.wp].some(p=>usedInSelComp.includes(p));

              const repeat=checkRepeat(s.np,s.wp,cid);
              const partnerRepeatNuke=checkPartnerRepeat(s.np[0],s.np[1]);
              const partnerRepeatWhale=checkPartnerRepeat(s.wp[0],s.wp[1]);
              const nHist=getBlendedStats(s.np,effectiveComp?.name);
              const wHist=getBlendedStats(s.wp,effectiveComp?.name);
              const compPtsDisplay=selComp.id===SCRAMBLE_KEY?`${defaultPts}+${defaultPts}+${defaultPts*2} pts`:getCompPts(selComp)+" pts/win";
              return (
                <div key={si} style={{padding:"10px 12px",background:s.bg,border:`2px solid ${repeat?"rgba(255,200,0,0.5)":s.border}`,borderRadius:10,marginBottom:8}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
                    <div>
                      <div style={{fontSize:13,color:s.color,fontWeight:800,letterSpacing:"0.06em",textTransform:"uppercase"}}>{s.emoji} {s.label}</div>
                      <div style={{fontSize:10,color:"rgba(255,255,255,0.35)",marginTop:1}}>{compPtsDisplay}</div>
                    </div>
                    <button onClick={()=>{if(!alreadySaved&&!playerConflict&&compSlots<maxSlots) saveMatchup(s);}}
                      style={{padding:"5px 12px",background:alreadySaved?"rgba(74,222,128,0.15)":playerConflict?"rgba(255,85,85,0.1)":"rgba(255,255,255,0.08)",border:`1px solid ${alreadySaved?"rgba(74,222,128,0.3)":playerConflict?"rgba(255,85,85,0.3)":"rgba(255,255,255,0.15)"}`,borderRadius:6,color:alreadySaved?"#4ade80":playerConflict?"#ff5555":"rgba(255,255,255,0.7)",fontFamily:"inherit",fontSize:12,fontWeight:700,cursor:alreadySaved||playerConflict||compSlots>=maxSlots?"default":"pointer",flexShrink:0}}>
                      {alreadySaved?"✓ Saved":playerConflict?"Player used":compSlots>=maxSlots?"Full":"+ Save"}
                    </button>
                  </div>
                  {repeat&&<div style={{fontSize:10,color:"#ffd700",marginBottom:4}}>⚠️ Repeat pairing detected</div>}
                  {partnerRepeatNuke&&<div style={{fontSize:10,color:"#ffd700",marginBottom:4}}>⚠️ {s.np[0]} & {s.np[1]} have been paired before</div>}
                  {partnerRepeatWhale&&<div style={{fontSize:10,color:"#ffd700",marginBottom:4}}>⚠️ {s.wp[0]} & {s.wp[1]} have been paired before</div>}
                  {playerConflict&&<div style={{fontSize:10,color:"#ff5555",marginBottom:4}}>🚫 Player already used in this competition</div>}

                  <div style={{display:"grid",gridTemplateColumns:"1fr auto 1fr",gap:8,alignItems:"center"}}>
                    <div style={{textAlign:"center"}}>
                      <div style={{display:"flex",justifyContent:"center",gap:3,marginBottom:4}}>{s.np.map(n=><PhotoAvatar roster={roster} key={n} name={n} size={26}/>)}</div>
                      {s.np.map(n=><div key={n} style={{fontSize:11,fontWeight:700,color:"#ff4500",lineHeight:1.3}}>{n}</div>)}
                      <div style={{fontSize:17,fontWeight:900,color:"#ff4500",marginTop:3,lineHeight:1}}>{toOdds(s.prob)}</div>
                      <div style={{fontSize:10,color:"rgba(255,255,255,0.5)",marginTop:2}}>{Math.round(s.prob*100)}% win · HCP {s.nHcp}</div>
                      {nHist&&<div style={{fontSize:9,color:"rgba(255,69,0,0.6)",marginTop:2}}>{nHist.w}W·{nHist.l}L ({nHist.pct}%){effectiveComp?` in ${effectiveComp.name}`:""}</div>}
                    </div>
                    <div style={{fontSize:10,fontWeight:900,color:"rgba(255,255,255,0.15)"}}>VS</div>
                    <div style={{textAlign:"center"}}>
                      <div style={{display:"flex",justifyContent:"center",gap:3,marginBottom:4}}>{s.wp.map(n=><PhotoAvatar roster={roster} key={n} name={n} size={26}/>)}</div>
                      {s.wp.map(n=><div key={n} style={{fontSize:11,fontWeight:700,color:"#00aaff",lineHeight:1.3}}>{n}</div>)}
                      <div style={{fontSize:17,fontWeight:900,color:"#00aaff",marginTop:3,lineHeight:1}}>{toOdds(1-s.prob)}</div>
                      <div style={{fontSize:10,color:"rgba(255,255,255,0.5)",marginTop:2}}>{Math.round((1-s.prob)*100)}% win · HCP {s.wHcp}</div>
                      {wHist&&<div style={{fontSize:9,color:"rgba(0,170,255,0.6)",marginTop:2}}>{wHist.w}W·{wHist.l}L ({wHist.pct}%){effectiveComp?` in ${effectiveComp.name}`:""}</div>}
                    </div>
                  </div>
                  {s.nextBest&&(
                    <div style={{marginTop:8,padding:"5px 8px",background:"rgba(255,255,255,0.04)",borderRadius:6,fontSize:10,color:"rgba(255,255,255,0.35)"}}>
                      Next best: {s.nextBest.pair.join(" & ")} → {toOdds(s.nextBest.prob)} ({s.nextBest.diffFromBest<0.01?"similar":Math.round(s.nextBest.diffFromBest*100)+"% shift"})
                    </div>
                  )}
                </div>
              );
            })}
            {suggestions&&suggestions.length===0&&<div style={{fontSize:12,color:"rgba(255,255,255,0.3)",textAlign:"center",padding:10}}>Not enough players to generate suggestions</div>}
            {!suggestions&&(selNukes.length>0||selWhales.length>0)&&<div style={{fontSize:12,color:"rgba(255,255,255,0.35)",textAlign:"center",padding:10}}>Select 2 players on at least one side</div>}
          </>
        )}
      </div>

      {/* ══ MATCHUP BOARD ═══════════════════════════════════════════════════ */}
      <div style={{background:"rgba(255,255,255,0.03)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:12,padding:"14px"}}>
        <div style={{fontSize:16,fontWeight:800,letterSpacing:"0.04em",textTransform:"uppercase",marginBottom:4}}>📋 Matchup Board</div>
        <div style={{fontSize:11,color:"rgba(255,255,255,0.4)",marginBottom:14}}>{maxSlots} slot{maxSlots!==1?"s":""} per competition · based on {Math.min(nukes.length,whales.length)||"?"} players per team</div>

        {boardEntries.map(entry=>{
          if(entry.type==="scramble"){
            const ms=savedMatchups[SCRAMBLE_KEY]||[];
            const slots=Math.max(maxSlots,ms.length);
            return (
              <div key="scramble" style={{marginBottom:14}}>
                <div style={{marginBottom:8}}>
                  <div style={{fontSize:11,fontWeight:700,color:"#ffd700",letterSpacing:"0.06em",textTransform:"uppercase",marginBottom:6}}>🏌️ Scramble</div>
                  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                    {[["Front 9",`${SCRAMBLE_KEY}_f9`,defaultPts],["Back 9",`${SCRAMBLE_KEY}_b9`,defaultPts],["18-Holes",`${SCRAMBLE_KEY}_18`,defaultPts*2]].map(([lbl,key,def])=>(
                      <div key={key} style={{display:"flex",alignItems:"center",gap:4}}>
                        <span style={{fontSize:10,color:"rgba(255,255,255,0.4)"}}>{lbl}:</span>
                        <input type="number" min="0" step="0.5"
                          value={ptsOverride[key]!==undefined?ptsOverride[key]:def}
                          onChange={e=>setPtsOverride(p=>({...p,[key]:e.target.value}))}
                          style={{width:36,background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.12)",borderRadius:4,color:"#ffd700",fontFamily:"inherit",fontSize:11,fontWeight:700,textAlign:"center",padding:"2px 4px"}}/>
                        <span style={{fontSize:10,color:"rgba(255,255,255,0.3)"}}>pts</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{display:"grid",gridTemplateColumns:`repeat(${Math.min(slots,4)},1fr)`,gap:6}}>
                  {Array.from({length:slots}).map((_,i)=>{
                    const m=ms[i];
                    if(!m) return (
                      <div key={i} style={{padding:"10px",background:"rgba(255,255,255,0.02)",border:"1px dashed rgba(255,255,255,0.1)",borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",minHeight:80}}>
                        <span style={{fontSize:16,color:"rgba(255,255,255,0.12)"}}>+</span>
                      </div>
                    );
                    const f9Pts=Number(ptsOverride[`${SCRAMBLE_KEY}_f9`]||"")||defaultPts;
                    const b9Pts=Number(ptsOverride[`${SCRAMBLE_KEY}_b9`]||"")||defaultPts;
                    const full18Pts=Number(ptsOverride[`${SCRAMBLE_KEY}_18`]||"")||defaultPts*2;
                    const totalPts=f9Pts+b9Pts+full18Pts;
                    const nExp=(m.prob*totalPts).toFixed(1);
                    const wExp=((1-m.prob)*totalPts).toFixed(1);
                    return (
                      <div key={i} style={{padding:"8px",background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:8,position:"relative"}}>
                        <button onClick={()=>deleteMatchup(SCRAMBLE_KEY,i)} style={{position:"absolute",top:4,right:4,background:"none",border:"none",color:"rgba(255,85,85,0.5)",cursor:"pointer",fontSize:10}}>✕</button>
                        <div style={{display:"flex",justifyContent:"center",gap:2,marginBottom:2}}>{(m.np||[]).map(n=><PhotoAvatar roster={roster} key={n} name={n} size={18}/>)}</div>
                        {(m.np||[]).map(n=><div key={n} style={{fontSize:9,fontWeight:700,color:"#ff4500",textAlign:"center",lineHeight:1.2}}>{n}</div>)}
                        <div style={{fontSize:11,fontWeight:800,color:"#ff4500",textAlign:"center",margin:"2px 0"}}>{toOdds(m.prob)}</div>
                        <div style={{fontSize:9,color:"#ff4500",textAlign:"center",marginBottom:3}}>{nExp}pts exp</div>
                        {(()=>{
                          const sc9=scrambleComps.find(c=>c.name?.toLowerCase().includes("9")||c.name?.toLowerCase().includes("front")||c.name?.toLowerCase().includes("back"));
                          const sc18=scrambleComps.find(c=>!c.name?.toLowerCase().includes("9")&&!c.name?.toLowerCase().includes("front")&&!c.name?.toLowerCase().includes("back"));
                          const nH9=getBlendedStats(m.np||[],sc9?.name);
                          const wH9=getBlendedStats(m.wp||[],sc9?.name);
                          const nH18=getBlendedStats(m.np||[],sc18?.name);
                          const wH18=getBlendedStats(m.wp||[],sc18?.name);
                          return (
                            <>
                              {/* Nukes records */}
                              {nH9&&<div style={{fontSize:8,color:"rgba(255,69,0,0.5)",textAlign:"center"}}>9H: {Math.round(nH9.w)}W-{Math.round(nH9.t)}T-{Math.round(nH9.l)}L</div>}
                              {nH18&&<div style={{fontSize:8,color:"rgba(255,69,0,0.5)",textAlign:"center",marginBottom:3}}>18H: {Math.round(nH18.w)}W-{Math.round(nH18.t)}T-{Math.round(nH18.l)}L</div>}
                              {/* Single vs */}
                              <div style={{fontSize:8,color:"rgba(255,255,255,0.2)",textAlign:"center",margin:"3px 0"}}>vs</div>
                              {/* Whales side */}
                              <div style={{display:"flex",justifyContent:"center",gap:2,marginBottom:2}}>{(m.wp||[]).map(n=><PhotoAvatar roster={roster} key={n} name={n} size={18}/>)}</div>
                              {(m.wp||[]).map(n=><div key={n} style={{fontSize:9,fontWeight:700,color:"#00aaff",textAlign:"center",lineHeight:1.2}}>{n}</div>)}
                              <div style={{fontSize:11,fontWeight:800,color:"#00aaff",textAlign:"center",margin:"2px 0"}}>{toOdds(1-m.prob)}</div>
                              <div style={{fontSize:9,color:"#00aaff",textAlign:"center",marginBottom:2}}>{wExp}pts exp</div>
                              {wH9&&<div style={{fontSize:8,color:"rgba(0,170,255,0.5)",textAlign:"center"}}>9H: {Math.round(wH9.w)}W-{Math.round(wH9.t)}T-{Math.round(wH9.l)}L</div>}
                              {wH18&&<div style={{fontSize:8,color:"rgba(0,170,255,0.5)",textAlign:"center"}}>18H: {Math.round(wH18.w)}W-{Math.round(wH18.t)}T-{Math.round(wH18.l)}L</div>}
                            </>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }
          // Regular competition
          const comp=entry.comp;
          const ms=savedMatchups[comp.id]||[];
          const slots=Math.max(maxSlots,ms.length);
          return (
            <div key={comp.id} style={{marginBottom:14}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:6}}>
                <div style={{fontSize:11,fontWeight:700,color:"#ffd700",letterSpacing:"0.06em",textTransform:"uppercase"}}>{comp.icon||"🏅"} {comp.name}</div>
                <div style={{display:"flex",alignItems:"center",gap:4}}>
                  <span style={{fontSize:10,color:"rgba(255,255,255,0.3)"}}>pts/win:</span>
                  <input type="number" min="0" step="0.5"
                    value={ptsOverride[comp.id]!==undefined?ptsOverride[comp.id]:getCompPts(comp)}
                    onChange={e=>setPtsOverride(p=>({...p,[comp.id]:e.target.value}))}
                    style={{width:38,background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.12)",borderRadius:4,color:"#ffd700",fontFamily:"inherit",fontSize:11,fontWeight:700,textAlign:"center",padding:"2px 4px"}}/>
                </div>
              </div>
              <div style={{display:"grid",gridTemplateColumns:`repeat(${Math.min(slots,4)},1fr)`,gap:6}}>
                {Array.from({length:slots}).map((_,i)=>{
                  const m=ms[i];
                  if(!m) return (
                    <div key={i} style={{padding:"10px",background:"rgba(255,255,255,0.02)",border:"1px dashed rgba(255,255,255,0.1)",borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",minHeight:80}}>
                      <span style={{fontSize:16,color:"rgba(255,255,255,0.12)"}}>+</span>
                    </div>
                  );
                  const repeat=checkRepeat(m.np||[],m.wp||[],comp.id);
                  const allOther=ms.filter((_,idx)=>idx!==i).flatMap(x=>[...(x.np||[]),...(x.wp||[])]);
                  const conflict=[...(m.np||[]),...(m.wp||[])].some(p=>allOther.includes(p));
                  return (
                    <div key={i} style={{padding:"8px",background:"rgba(255,255,255,0.04)",border:`1px solid ${conflict?"rgba(255,140,0,0.5)":repeat?"rgba(255,200,0,0.4)":"rgba(255,255,255,0.08)"}`,borderRadius:8,position:"relative"}}>
                      {conflict&&<div style={{fontSize:8,color:"#ff8c00",marginBottom:2}}>⚠️ Conflict</div>}
                      {repeat&&!conflict&&<div style={{fontSize:8,color:"#ffd700",marginBottom:2}}>⚠️ Repeat</div>}
                      {(()=>{
                        const pts=Number(ptsOverride[comp.id]||"")||getCompPts(comp);
                        const nExp=(m.prob*pts).toFixed(1);
                        const wExp=((1-m.prob)*pts).toFixed(1);
                        const nH=getBlendedStats(m.np||[],comp.name);
                        const wH=getBlendedStats(m.wp||[],comp.name);
                        return(<>
                        <div style={{display:"flex",justifyContent:"center",gap:2,marginBottom:2}}>{(m.np||[]).map(n=><PhotoAvatar roster={roster} key={n} name={n} size={18}/>)}</div>
                        {(m.np||[]).map(n=><div key={n} style={{fontSize:10,fontWeight:700,color:"#ff4500",textAlign:"center",lineHeight:1.2}}>{n}</div>)}
                        <div style={{fontSize:13,fontWeight:800,color:"#ff4500",textAlign:"center",margin:"2px 0"}}>{toOdds(m.prob)}</div>
                        <div style={{fontSize:9,color:"#ff4500",textAlign:"center",marginBottom:1}}>{nExp}pts exp</div>
                        {nH&&<div style={{fontSize:9,color:"rgba(255,69,0,0.5)",textAlign:"center",marginBottom:2}}>{Math.round(nH.w)}W-{Math.round(nH.t)}T-{Math.round(nH.l)}L</div>}
                        <div style={{fontSize:8,color:"rgba(255,255,255,0.2)",textAlign:"center"}}>vs</div>
                        <div style={{display:"flex",justifyContent:"center",gap:2,margin:"2px 0"}}>{(m.wp||[]).map(n=><PhotoAvatar roster={roster} key={n} name={n} size={18}/>)}</div>
                        {(m.wp||[]).map(n=><div key={n} style={{fontSize:10,fontWeight:700,color:"#00aaff",textAlign:"center",lineHeight:1.2}}>{n}</div>)}
                        <div style={{fontSize:13,fontWeight:800,color:"#00aaff",textAlign:"center",margin:"2px 0"}}>{toOdds(1-m.prob)}</div>
                        <div style={{fontSize:9,color:"#00aaff",textAlign:"center",marginBottom:1}}>{wExp}pts exp</div>
                        {wH&&<div style={{fontSize:9,color:"rgba(0,170,255,0.5)",textAlign:"center",marginBottom:2}}>{Math.round(wH.w)}W-{Math.round(wH.t)}T-{Math.round(wH.l)}L</div>}
                        </>);})()}
                      <button onClick={()=>deleteMatchup(comp.id,i)} style={{position:"absolute",top:4,right:4,background:"none",border:"none",color:"rgba(255,85,85,0.5)",cursor:"pointer",fontSize:10}}>✕</button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Projected Outcum */}
        {(()=>{
          const all=Object.entries(savedMatchups).flatMap(([cid,ms])=>ms.map(m=>({...m,cid})));
          if(!all.length) return null;
          let nExp=0,wExp=0,tPts=0;
          all.forEach(m=>{
            const isScr=m.isScramble||m.cid===SCRAMBLE_KEY;
            const scrPts=(Number(ptsOverride[`${SCRAMBLE_KEY}_f9`]||"")||defaultPts)+(Number(ptsOverride[`${SCRAMBLE_KEY}_b9`]||"")||defaultPts)+(Number(ptsOverride[`${SCRAMBLE_KEY}_18`]||"")||defaultPts*2);
            const pts=isScr?scrPts:(Number(ptsOverride[m.cid]||"")||Number(m.pointsWorth)||defaultPts);
            nExp+=m.prob*pts; wExp+=(1-m.prob)*pts; tPts+=pts;
          });
          const nPct=tPts>0?Math.round((nExp/tPts)*100):50;
          return (
            <div style={{marginTop:16}}>
              <div style={{fontSize:11,fontWeight:700,color:"rgba(255,255,255,0.35)",letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:10}}>📊 Projected Outcum</div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
                {[["☢️ Nukes","#ff4500","rgba(255,69,0,0.08)","rgba(255,69,0,0.25)",nPct,nExp],["🐋 Whales","#00aaff","rgba(0,170,255,0.08)","rgba(0,170,255,0.25)",100-nPct,wExp]].map(([label,color,bg,border,pct,exp])=>(
                  <div key={label} style={{padding:"12px",background:bg,border:`1px solid ${border}`,borderRadius:12,textAlign:"center"}}>
                    <div style={{fontSize:11,color,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",marginBottom:4}}>{label}</div>
                    <div style={{fontSize:30,fontWeight:900,color,lineHeight:1}}>{pct}%</div>
                    <div style={{fontSize:12,color,fontWeight:700,marginTop:3}}>{exp.toFixed(1)} pts</div>
                    <div style={{fontSize:9,color:"rgba(255,255,255,0.3)"}}>projected</div>
                  </div>
                ))}
              </div>
              <div style={{height:8,background:"rgba(255,255,255,0.06)",borderRadius:4,overflow:"hidden",display:"flex"}}>
                <div style={{width:`${nPct}%`,background:"#ff4500",transition:"width 0.5s"}}/>
                <div style={{flex:1,background:"#00aaff"}}/>
              </div>
              <div style={{fontSize:10,color:"rgba(255,255,255,0.25)",marginTop:6,textAlign:"center"}}>Based on {all.length} saved matchup{all.length!==1?"s":""}</div>
            </div>
          );
        })()}

        {/* Team Strength Index */}
        {(nukes.length>=2||whales.length>=2)&&(()=>{
          const nAvgHcp=nukes.length?nukes.reduce((s,n)=>s+getHandicap(n),0)/nukes.length:null;
          const wAvgHcp=whales.length?whales.reduce((s,n)=>s+getHandicap(n),0)/whales.length:null;
          if(!nAvgHcp&&!wAvgHcp) return null;
          const diff=(wAvgHcp||nAvgHcp)-(nAvgHcp||wAvgHcp);
          const nStr=Math.max(5,Math.min(95,50+diff*2));
          const wStr=100-nStr;
          const nukeStronger=nStr>=wStr;
          return (
            <div style={{marginTop:12,padding:"12px 14px",background:"rgba(255,255,255,0.03)",border:"1px solid rgba(255,255,255,0.07)",borderRadius:10}}>
              <div style={{fontSize:11,fontWeight:700,color:"rgba(255,255,255,0.35)",letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:8}}>💪 Team Strength (by HCP)</div>
              <div style={{display:"flex",justifyContent:"space-between",fontSize:11,marginBottom:4}}>
                <span style={{color:"#ff4500",fontWeight:700}}>☢️ Nukes {nAvgHcp?`HCP ${nAvgHcp.toFixed(1)}`:"—"}</span>
                <span style={{color:"#00aaff",fontWeight:700}}>{wAvgHcp?`HCP ${wAvgHcp.toFixed(1)}`:"—"} 🐋 Whales</span>
              </div>
              <div style={{height:8,background:"rgba(255,255,255,0.06)",borderRadius:4,overflow:"hidden",display:"flex"}}>
                <div style={{width:`${nStr}%`,background:"#ff4500",transition:"width 0.5s"}}/>
                <div style={{flex:1,background:"#00aaff"}}/>
              </div>
              <div style={{display:"flex",justifyContent:nukeStronger?"flex-start":"flex-end",marginTop:3}}>
                {nukeStronger
                  ?<span style={{fontSize:10,color:"#ff4500",fontWeight:600}}>☢️ {Math.round(Math.abs(nStr-wStr))}% stronger on paper</span>
                  :<span style={{fontSize:10,color:"#00aaff",fontWeight:600}}>🐋 {Math.round(Math.abs(wStr-nStr))}% stronger on paper</span>
                }
              </div>
            </div>
          );
        })()}
      </div>

      {/* Modal picker */}
      {modalPicker&&(
        <div style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(0,0,0,0.85)",display:"flex",alignItems:"center",justifyContent:"center",padding:"20px"}} onClick={()=>setModalPicker(null)}>
          <div style={{background:"#0d1520",borderRadius:"16px",width:"100%",maxWidth:480,maxHeight:"75vh",overflow:"hidden",display:"flex",flexDirection:"column"}} onClick={e=>e.stopPropagation()}>
            <div style={{padding:"16px 16px 10px",borderBottom:"1px solid rgba(255,255,255,0.08)",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{fontSize:14,fontWeight:700,color:modalPicker.color||"#e8edf3"}}>{modalPicker.label}</div>
              <button onClick={()=>setModalPicker(null)} style={{background:"none",border:"none",color:"rgba(255,255,255,0.4)",fontSize:18,cursor:"pointer",padding:"0 4px"}}>✕</button>
            </div>
            <div style={{overflowY:"auto",flex:1}}>
              {modalPicker.current&&<div onClick={()=>{modalPicker.onSelect("");setModalPicker(null);}} style={{padding:"14px 16px",fontSize:13,color:"rgba(255,255,255,0.4)",borderBottom:"1px solid rgba(255,255,255,0.06)",cursor:"pointer"}}>— Clear selection —</div>}
              {modalPicker.options.map(opt=>(
                <div key={opt.value} onClick={()=>{modalPicker.onSelect(opt.value);setModalPicker(null);}}
                  style={{padding:"14px 16px",fontSize:13,fontWeight:600,color:opt.value===modalPicker.current?"#ffd700":"rgba(255,255,255,0.85)",background:opt.value===modalPicker.current?"rgba(255,200,0,0.08)":"transparent",borderBottom:"1px solid rgba(255,255,255,0.04)",cursor:"pointer"}}>
                  {opt.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function WeatherWidget({ location, tournamentDate }) {
  const [weather, setWeather] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!location) return;
    setLoading(true);
    setWeather(null);
    const fetchWeather = async () => {
      try {
        const parts = location.split(",").map(s => s.trim());
        const city  = parts[0] || "";
        const state = parts[1] || "";

        let lat = null, lon = null, matchedName = location;

        // Try US Census Bureau geocoder first — covers every US city/town
        if (city) {
          const censusUrl = `https://nominatim.openstreetmap.org/search?city=${encodeURIComponent(city)}&state=${encodeURIComponent(state)}&country=US&format=json&limit=1`;
          const censusRes = await fetch(censusUrl, { headers: { "User-Agent": "NuclearWhaleInvitational/1.0 contact@nwi.app" } });
          const censusData = await censusRes.json();
          if (censusData.length) {
            lat = parseFloat(censusData[0].lat);
            lon = parseFloat(censusData[0].lon);
            matchedName = censusData[0].display_name.split(",").slice(0,2).join(",").trim();
          }
        }

        // Fallback to Open-Meteo geocoding
        if (!lat) {
          const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&language=en&format=json`);
          const geoData = await geoRes.json();
          if (geoData.results?.length) {
            const stateMatch = state ? geoData.results.find(r =>
              r.country_code === "US" &&
              r.admin1?.toLowerCase().includes(state.toLowerCase())
            ) : null;
            const best = stateMatch || geoData.results.find(r => r.country_code === "US") || geoData.results[0];
            lat = best.latitude;
            lon = best.longitude;
            matchedName = `${best.name}, ${best.admin1}`;
          }
        }

        if (!lat) { setLoading(false); return; }

        const wxRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode&current_weather=true&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=7`);
        const wxData = await wxRes.json();
        setWeather({ ...wxData, matchedCity: matchedName });
      } catch(e) { console.log("Weather error:", e); }
      setLoading(false);
    };
    fetchWeather();
  }, [location]);

  const wxIcon = code => {
    if (code === 0) return "☀️";
    if (code <= 2) return "⛅";
    if (code <= 3) return "☁️";
    if (code <= 49) return "🌫️";
    if (code <= 59) return "🌦️";
    if (code <= 69) return "🌧️";
    if (code <= 79) return "🌨️";
    if (code <= 84) return "🌧️";
    if (code <= 99) return "⛈️";
    return "🌡️";
  };

  const wxDesc = code => {
    if (code === 0) return "Clear";
    if (code <= 2) return "Partly Cloudy";
    if (code <= 3) return "Cloudy";
    if (code <= 49) return "Foggy";
    if (code <= 59) return "Drizzle";
    if (code <= 69) return "Rain";
    if (code <= 79) return "Snow";
    if (code <= 84) return "Showers";
    if (code <= 99) return "Thunderstorm";
    return "Unknown";
  };

  if (!location) return null;

  return (
    <div style={{ textAlign:"left", marginBottom:24 }}>
      <div style={{ fontSize:12, fontWeight:700, color:"rgba(255,255,255,0.35)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:10 }}>
        🌤️ Weather · {weather?.matchedCity || location}
      </div>
      {loading ? (
        <div className="card" style={{ padding:16, textAlign:"center", fontSize:13, color:"rgba(255,255,255,0.3)" }}>Loading forecast...</div>
      ) : weather ? (
        <div>
          <div className="card" style={{ padding:"14px 16px", marginBottom:8, display:"flex", alignItems:"center", gap:14 }}>
            <div style={{ fontSize:40 }}>{wxIcon(weather.current_weather?.weathercode)}</div>
            <div style={{ flex:1 }}>
              <div style={{ fontSize:28, fontWeight:900, color:"#e8edf3", lineHeight:1 }}>{Math.round(weather.current_weather?.temperature)}°F</div>
              <div style={{ fontSize:13, color:"rgba(255,255,255,0.4)", marginTop:2 }}>{wxDesc(weather.current_weather?.weathercode)} · Wind {Math.round(weather.current_weather?.windspeed)} mph</div>
            </div>
          </div>
          <div style={{ display:"flex", gap:6, overflowX:"auto", paddingBottom:4, scrollbarWidth:"none" }}>
            {(weather.daily?.time||[]).map((date, i) => {
              const isTournament = tournamentDate && date === tournamentDate;
              const hi = Math.round(weather.daily.temperature_2m_max[i]);
              const lo = Math.round(weather.daily.temperature_2m_min[i]);
              const rain = weather.daily.precipitation_probability_max[i];
              const code = weather.daily.weathercode[i];
              const dayName = i === 0 ? "Today" : new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday:"short" });
              return (
                <div key={date} className="card" style={{ flex:"0 0 auto", width:72, padding:"10px 6px", textAlign:"center",
                  borderColor:isTournament?"rgba(255,200,0,0.4)":undefined,
                  background:isTournament?"rgba(255,200,0,0.06)":undefined }}>
                  {isTournament && <div style={{ fontSize:8, color:"#ffd700", fontWeight:700, letterSpacing:"0.05em", marginBottom:3 }}>⛳ TRN</div>}
                  <div style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginBottom:4 }}>{dayName}</div>
                  <div style={{ fontSize:20 }}>{wxIcon(code)}</div>
                  <div style={{ fontSize:12, fontWeight:700, marginTop:4 }}>{hi}°</div>
                  <div style={{ fontSize:10, color:"rgba(255,255,255,0.35)" }}>{lo}°</div>
                  {rain > 0 && <div style={{ fontSize:9, color:"#00aaff", marginTop:3 }}>💧{rain}%</div>}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="card" style={{ padding:16, textAlign:"center", fontSize:13, color:"rgba(255,255,255,0.3)" }}>
          Could not load weather for "{location}"<br/>
          <span style={{ fontSize:11 }}>Try a city + state format, e.g. "Myrtle Beach, SC"</span>
        </div>
      )}
    </div>
  );
}

export default function PublicApp({ onGoAdmin }) {
  const [tab, setTab]               = useState(()=>{ try{ return sessionStorage.getItem("nwi_pub_tab")||"leaderboard"; }catch(e){ return "leaderboard"; } });
  const [countdown, setCountdown]   = useState({});
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [lbTab, setLbTab]           = useState(()=>{ try{ return sessionStorage.getItem("nwi_pub_lbtab")||"team"; }catch(e){ return "team"; } });
  const [expandedHistory, setExpandedHistory] = useState(null);
  const [atSort, setAtSort]         = useState("record");
  const [atDir, setAtDir]           = useState("desc");
  const atSortLabels = { ptsWon:"total points", ptsWinPct:"points win %", record:"wins", winPct:"match win %", championships:"championships" };
  const [indSort, setIndSort]       = useState("record");
  const [indDir, setIndDir]         = useState("desc");
  const indSortLabels = { ptsWon:"points won", ptsWinPct:"points win %", record:"wins", winPct:"match win %" };
  const [playersSort, setPlayersSort] = useState("alpha");

  const { data: roster }       = useCollection("roster");       // master player profiles
  const { data: rounds }       = useCollection("rounds");
  const { data: schedule }     = useCollection("schedule");
  const { data: competitions } = useCollection("competitions");
  const { data: history }      = useCollection("history");
  const { data: rules }        = useCollection("rules", "order");
  const { data: holePool }     = useCollection("holepool");
  const { data: meta }         = useDocument("meta", "tournament");
  const { data: drafts }       = useCollection("drafts");
  const { data: votes }        = useCollection("votes");

  // Current year draft — maps playerName → team
  const currentYear = meta?.year || 2026;
  const currentDraft = drafts.find(d => d.year === currentYear) || drafts.find(d => d.year === String(currentYear));
  const teamAssign = currentDraft?.assignments || {};

  // Players active this tournament = those in the draft assignments
  const activePlayers = roster.filter(p => teamAssign[p.name]); // includes tbd

  const tournamentDate = new Date((meta?.date || "2026-08-13") + "T" + (meta?.startTime || "10:00") + ":00");
  const tournamentTime = tournamentDate.getTime();

  // Smart landing tab: before the tournament starts, first-time visits land on Countdown;
  // once tournament day arrives, land on Leaderboard. A tab the user already picked (sessionStorage) always wins.
  useEffect(() => {
    try { if (sessionStorage.getItem("nwi_pub_tab")) return; } catch(e) {}
    if (!meta?.date) return;
    const start = new Date(meta.date + "T00:00:00");
    if (new Date() < start) setTab("countdown");
  }, [meta?.date]);

  // ── Analytics tracking ─────────────────────────────────────────────────────
  useEffect(() => {
    if (PRACTICE) return;
    const sessionKey = "nwi_session_id";
    const sessionStartKey = "nwi_session_start";
    const now = Date.now();
    const ua = navigator.userAgent;
    const dtype = /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "desktop";
    const did = (() => { let id = localStorage.getItem("nwi_device_id"); if(!id){id=Math.random().toString(36).slice(2);localStorage.setItem("nwi_device_id",id);} return id; })();

    let sessionId = sessionStorage.getItem(sessionKey);
    const sessionStart = parseInt(sessionStorage.getItem(sessionStartKey) || "0");
    const isNewSession = !sessionId || (now - sessionStart) > 30 * 60 * 1000;

    if (isNewSession) {
      sessionId = Math.random().toString(36).slice(2);
      sessionStorage.setItem(sessionKey, sessionId);
      sessionStorage.setItem(sessionStartKey, String(now));
      sessionStorage.setItem("nwi_session_tabs", "[]");
      sessionStorage.setItem("nwi_session_device", dtype);
      sessionStorage.setItem("nwi_session_did", did);
      (async () => {
        try {
          const { db } = await import("../firebase/config");
          const { doc, setDoc } = await import("firebase/firestore");
          await setDoc(doc(db, "analytics", sessionId), {
            deviceId: did,
            deviceType: dtype,
            sessionId,
            startedAt: new Date(now).toISOString(),
            lastActiveAt: new Date(now).toISOString(),
            tabsVisited: ["leaderboard"],
            duration: 0,
          });
          console.log("analytics: new session", sessionId, dtype, did.slice(0,6));
        } catch(e) { console.log("analytics session error:", e); }
      })();
    }
  }, []);

  // Track tab changes
  useEffect(() => {
    if (PRACTICE) return;
    const sessionId = sessionStorage.getItem("nwi_session_id");
    if (!sessionId) return;
    (async () => {
      try {
        const { db } = await import("../firebase/config");
        const { doc, setDoc } = await import("firebase/firestore");
        const tabs = JSON.parse(sessionStorage.getItem("nwi_session_tabs") || "[]");
        if (!tabs.includes(tab)) tabs.push(tab);
        sessionStorage.setItem("nwi_session_tabs", JSON.stringify(tabs));
        const start = parseInt(sessionStorage.getItem("nwi_session_start") || "0");
        const dtype = sessionStorage.getItem("nwi_session_device") || "desktop";
        const did = sessionStorage.getItem("nwi_session_did") || localStorage.getItem("nwi_device_id") || "unknown";
        await setDoc(doc(db, "analytics", sessionId), {
          tabsVisited: tabs,
          lastActiveAt: new Date().toISOString(),
          duration: Math.round((Date.now() - start) / 1000),
          startedAt: start ? new Date(start).toISOString() : new Date().toISOString(),
          deviceType: dtype,
          deviceId: did,
        }, { merge: true });
      } catch(e) { console.log("analytics tab error:", e); }
    })();
  }, [tab]);

  // ── Countdown ───────────────────────────────────────────────────────────────
  useEffect(() => {
    if (tab !== "countdown") return;
    const tick = () => {
      const diff = tournamentTime - Date.now();
      if (diff <= 0) { setCountdown({ over: true }); return; }
      setCountdown({
        days:    Math.floor(diff / 86400000),
        hours:   Math.floor((diff % 86400000) / 3600000),
        minutes: Math.floor((diff % 3600000)  / 60000),
        seconds: Math.floor((diff % 60000)    / 1000),
      });
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [tournamentTime, tab]);

  const [notifEnabled, setNotifEnabled] = useState(null);
  const [notifNote, setNotifNote] = useState("");
  const [selectedMatchup, setSelectedMatchup] = useState(null);
  const [collapsedRounds, setCollapsedRounds] = useState({});
  const [showReview, setShowReview] = useState(null);
  const [notifToken, setNotifToken]     = useState(null);
  const [tokenKey, setTokenKey]         = useState(null);

  useEffect(() => {
    // Still show the bell: tapping it explains how to get notifications on iPhone.
    if (!messaging) { setNotifEnabled(false); return; }

    // Stable device ID — never changes
    let deviceId = localStorage.getItem("nwi_device_id");
    if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem("nwi_device_id", deviceId); }

    // Only phones that already said yes are set up here. Everyone else taps the bell.
    const allowed = typeof Notification !== "undefined" && Notification.permission === "granted";
    if (!allowed) { setNotifEnabled(false); return; }

    const init = async () => {
      try {
        const sw = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { updateViaCache:"none" });
        const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: sw });
        if (!token) { setNotifEnabled(false); return; }
        setNotifToken(token);
        const key = token.slice(-20);
        setTokenKey(key);
        localStorage.setItem("nwi_token_key", key);
        const { firestore } = await import("../firebase/hooks");
        // Check pref using stable device ID
        const pref = await firestore.getDoc("notif_prefs", deviceId);
        if (pref?.enabled === false) {
          // User turned off — remove token, don't re-add
          try { await firestore.delete("fcm_tokens", key); } catch(e) {}
          setNotifEnabled(false);
        } else {
          // On — register token
          await firestore.set("fcm_tokens", key, { token, updatedAt: new Date().toISOString(), deviceId });
          await firestore.set("notif_prefs", deviceId, { enabled: true });
          setNotifEnabled(true);
        }
      } catch(e) {
        console.log("Notification init:", e.message);
        setNotifEnabled(on => on ?? false);
      }
    };
    init();
    if (onMessage) onMessage(messaging, payload => console.log("Foreground:", payload));
  }, []);

  const toggleNotifications = async () => {
    setNotifNote("");
    const { firestore } = await import("../firebase/hooks");
    let deviceId = localStorage.getItem("nwi_device_id");
    if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem("nwi_device_id", deviceId); }
    try {
      if (notifEnabled) {
        if (tokenKey) await firestore.delete("fcm_tokens", tokenKey);
        await firestore.set("notif_prefs", deviceId, { enabled: false });
        setNotifEnabled(false);
        setNotifNote("Notifications are off.");
        return;
      }
      if (typeof Notification === "undefined" || !messaging) {
        setNotifNote("On iPhone, add NWI to your Home Screen first, then open it there and tap the bell.");
        return;
      }
      if (await Notification.requestPermission() !== "granted") {
        setNotifNote("Notifications are blocked. Allow them for NWI in your phone or browser settings.");
        return;
      }
      const sw = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { updateViaCache:"none" });
      const token = notifToken || await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: sw });
      if (!token) throw new Error("no token");
      const key = token.slice(-20);
      setNotifToken(token);
      setTokenKey(key);
      localStorage.setItem("nwi_token_key", key);
      await firestore.set("fcm_tokens", key, { token, updatedAt: new Date().toISOString(), deviceId });
      await firestore.set("notif_prefs", deviceId, { enabled: true });
      setNotifEnabled(true);
      setNotifNote("You'll get NWI updates on this device.");
    } catch(e) {
      setNotifNote("That didn't work. Check your connection and try again.");
    }
  };

  // ── Points engine ───────────────────────────────────────────────────────────
  const teamPoints = { nukes: 0, whales: 0 };
  const teamPtsAvail = { nukes: 0, whales: 0 };
  const currentTournamentYear = meta?.year || new Date().getFullYear();
  const currentYearHistory = history.find(h=>Number(h.year)===Number(currentTournamentYear));
  const currentYearImported = currentYearHistory && (currentYearHistory.matches||[]).some(m=>m.winner);

  const playerStats = {};
  activePlayers.forEach(p => {
    playerStats[p.name] = { wins:0, losses:0, ties:0, ptsWon:0, ptsAvail:0, matchWins:0, matchLosses:0, matchTies:0 };
  });

  // Always compute teamPoints/teamPtsAvail from rounds (live score)
  // Only use rounds for playerStats if current year NOT yet imported to history
  rounds.forEach(round => {
    (round.matchups || []).forEach(m => {
      const _comp = (competitions||[]).find(c=>c.name===m.competitionName); const pts = Number(m.pointsWorth) || Number(meta?.compPts?.[_comp?.id]) || 2;
      const tiePts = pts / 2;
      const nk = m.nukes || [], wh = m.whales || [];
      const hasResult = m.winner === "nukes" || m.winner === "whales" || m.winner === "tie";
      // Always count team pts available for clinch/elimination math
      teamPtsAvail.nukes += pts; teamPtsAvail.whales += pts;
      // Only update playerStats if current year not already in history (avoid double count)
      if (!currentYearImported) {
        if (hasResult) {
          nk.forEach(n => { if (playerStats[n]) playerStats[n].ptsAvail += pts; });
          wh.forEach(n => { if (playerStats[n]) playerStats[n].ptsAvail += pts; });
        }
        if (m.winner === "nukes") {
          teamPoints.nukes += pts;
          nk.forEach(n => { if (playerStats[n]) { playerStats[n].ptsWon += pts; playerStats[n].wins++; playerStats[n].matchWins++; } });
          wh.forEach(n => { if (playerStats[n]) { playerStats[n].losses++; playerStats[n].matchLosses++; } });
        } else if (m.winner === "whales") {
          teamPoints.whales += pts;
          wh.forEach(n => { if (playerStats[n]) { playerStats[n].ptsWon += pts; playerStats[n].wins++; playerStats[n].matchWins++; } });
          nk.forEach(n => { if (playerStats[n]) { playerStats[n].losses++; playerStats[n].matchLosses++; } });
        } else if (m.winner === "tie") {
          teamPoints.nukes += tiePts; teamPoints.whales += tiePts;
          [...nk, ...wh].forEach(n => { if (playerStats[n]) { playerStats[n].ptsWon += tiePts; playerStats[n].ties++; playerStats[n].matchTies++; } });
        }
      } else {
        // Still need teamPoints from rounds even when imported
        if (m.winner === "nukes")  teamPoints.nukes += pts;
        else if (m.winner === "whales") teamPoints.whales += pts;
        else if (m.winner === "tie") { teamPoints.nukes += tiePts; teamPoints.whales += tiePts; }
      }
    });
  });

  // Individual leaderboard always uses live rounds data (current tournament only)
  const individualLbStats = {};
  activePlayers.forEach(p => {
    individualLbStats[p.name] = { wins:0, losses:0, ties:0, ptsWon:0, ptsAvail:0, matchWins:0, matchLosses:0, matchTies:0 };
  });
  rounds.forEach(round => {
    (round.matchups || []).forEach(m => {
      const _comp = (competitions||[]).find(c=>c.name===m.competitionName);
      const pts = Number(m.pointsWorth) || Number(meta?.compPts?.[_comp?.id]) || 2;
      const tiePts = pts / 2;
      const nk = m.nukes || [], wh = m.whales || [];
      if (m.winner === "nukes") {
        nk.forEach(n => { if (individualLbStats[n]) { individualLbStats[n].ptsWon += pts; individualLbStats[n].ptsAvail += pts; individualLbStats[n].wins++; individualLbStats[n].matchWins++; } });
        wh.forEach(n => { if (individualLbStats[n]) { individualLbStats[n].ptsAvail += pts; individualLbStats[n].losses++; individualLbStats[n].matchLosses++; } });
      } else if (m.winner === "whales") {
        wh.forEach(n => { if (individualLbStats[n]) { individualLbStats[n].ptsWon += pts; individualLbStats[n].ptsAvail += pts; individualLbStats[n].wins++; individualLbStats[n].matchWins++; } });
        nk.forEach(n => { if (individualLbStats[n]) { individualLbStats[n].ptsAvail += pts; individualLbStats[n].losses++; individualLbStats[n].matchLosses++; } });
      } else if (m.winner === "tie") {
        [...nk, ...wh].forEach(n => { if (individualLbStats[n]) { individualLbStats[n].ptsWon += tiePts; individualLbStats[n].ptsAvail += pts; individualLbStats[n].ties++; individualLbStats[n].matchTies++; } });
      } else {
        [...nk, ...wh].forEach(n => { if (individualLbStats[n]) individualLbStats[n].ptsAvail += pts; });
      }
    });
  });

  const individualLb = activePlayers.map(p => {
    const st = individualLbStats[p.name] || {};
    const assignedTeam = teamAssign[p.name]==="tbd" ? null : teamAssign[p.name];
    return { ...p, team: assignedTeam, ...st,
      ptsWinPct:   st.ptsAvail > 0 ? Math.round((st.ptsWon / st.ptsAvail) * 100) : 0,
      matchWinPct: (st.matchWins+st.matchLosses+st.matchTies) > 0 ? Math.round((st.matchWins / (st.matchWins+st.matchLosses+st.matchTies)) * 100) : 0,
    };
  }).sort((a, b) => b.ptsWon - a.ptsWon || b.ptsWinPct - a.ptsWinPct);

  // All-time stats
  // Check if current year has been imported to history
  const allTimeStats = {};
  history.forEach(yr => {
    // If current year is imported to history, use history for it too (skip rounds for that year)
    // If NOT imported, exclude current year from history (use rounds live data)
    if (!currentYearImported && Number(yr.year) === Number(currentTournamentYear)) return;
    (yr.matches || []).forEach(m => {
      if (m.type === "heading") return; // skip headings
      const pts = m.pointsWorth || 0, tiePts = pts / 2;
      const nk = m.nukes || [], wh = m.whales || [];
      const hasResult = m.winner === "nukes" || m.winner === "whales" || m.winner === "tie";
      if (!hasResult) return; // skip pending matches entirely
      [...nk, ...wh].forEach(n => { if (!allTimeStats[n]) allTimeStats[n] = { ptsWon:0, ptsAvail:0, matchWins:0, matchLosses:0, matchTies:0 }; allTimeStats[n].ptsAvail += pts; });
      if (m.winner === "nukes")  { nk.forEach(n => { if (allTimeStats[n]) { allTimeStats[n].ptsWon += pts; allTimeStats[n].matchWins++; } }); wh.forEach(n => { if (allTimeStats[n]) allTimeStats[n].matchLosses++; }); }
      else if (m.winner === "whales") { wh.forEach(n => { if (allTimeStats[n]) { allTimeStats[n].ptsWon += pts; allTimeStats[n].matchWins++; } }); nk.forEach(n => { if (allTimeStats[n]) allTimeStats[n].matchLosses++; }); }
      else if (m.winner === "tie")  { [...nk, ...wh].forEach(n => { if (allTimeStats[n]) { allTimeStats[n].ptsWon += tiePts; allTimeStats[n].matchTies++; } }); }
    });
  });
  Object.entries(playerStats).forEach(([name, st]) => {
    if (!allTimeStats[name]) allTimeStats[name] = { ptsWon:0, ptsAvail:0, matchWins:0, matchLosses:0, matchTies:0 };
    allTimeStats[name].ptsWon += st.ptsWon || 0; allTimeStats[name].ptsAvail += st.ptsAvail || 0;
    allTimeStats[name].matchWins += st.matchWins || 0; allTimeStats[name].matchLosses += st.matchLosses || 0; allTimeStats[name].matchTies += st.matchTies || 0;
  });
  const allTimeLb = Object.entries(allTimeStats).map(([name, st]) => {
    const tot = st.matchWins + st.matchLosses + st.matchTies;
    return { name, ...st, ptsWinPct: st.ptsAvail > 0 ? Math.round((st.ptsWon / st.ptsAvail) * 100) : 0, matchWinPct: tot > 0 ? Math.round((st.matchWins / tot) * 100) : 0, totalMatches: tot };
  }).filter(p => p.totalMatches > 0).sort((a, b) => b.ptsWinPct - a.ptsWinPct || b.ptsWon - a.ptsWon);

  // Projections
  const totalPtsAvail = teamPtsAvail.nukes;
  const playedPts = teamPoints.nukes + teamPoints.whales;
  const remainingPts = totalPtsAvail - playedPts;
  const nukeWinPts  = Math.max(0, totalPtsAvail / 2 + 0.5 - teamPoints.nukes);
  const whaleWinPts = Math.max(0, totalPtsAvail / 2 + 0.5 - teamPoints.whales);
  // Team match record (W-T-L) from current rounds
  const teamRecord = { nukes:{w:0,t:0,l:0}, whales:{w:0,t:0,l:0} };
  rounds.forEach(r => (r.matchups||[]).forEach(m => {
    if (!m.winner) return;
    if (m.winner === "nukes")  { teamRecord.nukes.w++; teamRecord.whales.l++; }
    else if (m.winner === "whales") { teamRecord.whales.w++; teamRecord.nukes.l++; }
    else if (m.winner === "tie") { teamRecord.nukes.t++; teamRecord.whales.t++; }
  }));

  const nukesClinched = teamPoints.nukes  > totalPtsAvail / 2;
  const whalesClinched = teamPoints.whales > totalPtsAvail / 2;

  // ── Projected final score ─────────────────────────────────────────────────
  // Earned points + expected points from (a) pending matchups that already have
  // players assigned and (b) matchups that exist but have no players yet ("up for
  // grabs but not set"). For (b) we simulate optimal untried pairings from each
  // team's drafted roster, then run every matchup through the same odds model the
  // Matchups & Mock Draft tabs use (nwiNukeProb).
  const projection = (() => {
    const ctx = { history, rounds, roster, currentYearImported };
    const compFor  = (m) => (competitions || []).find(c => c.name === m.competitionName);
    const ptsFor   = (m, comp) => Number(m.pointsWorth) || Number(meta?.compPts?.[comp?.id]) || 2;
    const allowFor = (comp) => (comp && meta?.hcpAllowances?.[comp.id] !== undefined) ? meta.hcpAllowances[comp.id] : 100;

    // Drafted rosters per team (exclude tbd / undrafted)
    const nukeRoster  = activePlayers.filter(p => teamAssign[p.name] === "nukes").map(p => p.name);
    const whaleRoster = activePlayers.filter(p => teamAssign[p.name] === "whales").map(p => p.name);

    let nExp = teamPoints.nukes, wExp = teamPoints.whales;

    // All matchups in display order (rounds by order, skip segment subheadings)
    const orderedRounds = [...rounds].filter(r => r.type !== "segment").sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const allMatchups = [];
    orderedRounds.forEach(r => (r.matchups || []).forEach(m => allMatchups.push(m)));

    // Seed already-used partnerships + playing-time usage from every matchup that
    // has players assigned (played OR pending) so the simulation avoids repeats
    // and spreads playing time realistically.
    const state = {
      nukes:  { usedPairs: new Set(), usage: {} },
      whales: { usedPairs: new Set(), usage: {} },
    };
    const pairKey = (a, b) => [a, b].sort().join("|");
    allMatchups.forEach(m => {
      const nk = (m.nukes || []).filter(Boolean);
      const wh = (m.whales || []).filter(Boolean);
      nk.forEach(n => { state.nukes.usage[n] = (state.nukes.usage[n] || 0) + 1; });
      wh.forEach(n => { state.whales.usage[n] = (state.whales.usage[n] || 0) + 1; });
      if (nk.length >= 2) state.nukes.usedPairs.add(pairKey(nk[0], nk[1]));
      if (wh.length >= 2) state.whales.usedPairs.add(pairKey(wh[0], wh[1]));
    });

    let simulatedPts = 0; // points estimated from unassigned matchups

    allMatchups.forEach(m => {
      if (m.winner) return; // decided — already counted in teamPoints
      const comp     = compFor(m);
      const pts      = ptsFor(m, comp);
      const allowPct = allowFor(comp);
      const compName = comp?.name || m.competitionName || "";
      const nk = (m.nukes || []).filter(Boolean);
      const wh = (m.whales || []).filter(Boolean);

      let nk2 = nk, wh2 = wh;
      if (!nk.length || !wh.length) {
        // Unassigned (or half-assigned) matchup → simulate a plausible lineup.
        const isScramble = !!(comp?.isScramble) || /scramble/i.test(compName);
        const nSlots = Math.max(1, (m.nukes  || []).length || 2);
        const wSlots = Math.max(1, (m.whales || []).length || 2);
        if (isScramble || nSlots > 2 || wSlots > 2) {
          // Whole-team format → use full-roster strength, no pairing needed.
          nk2 = nk.length ? nk : nukeRoster;
          wh2 = wh.length ? wh : whaleRoster;
        } else {
          nk2 = nk.length ? nk : nwiPickGroup(nukeRoster,  nSlots, roster, state.nukes);
          wh2 = wh.length ? wh : nwiPickGroup(whaleRoster, wSlots, roster, state.whales);
        }
        simulatedPts += pts;
      }
      if (!nk2.length || !wh2.length) return; // no rostered players to estimate with

      const np = nwiNukeProb(nk2, wh2, allowPct, compName, ctx);
      nExp += pts * np;
      wExp += pts * (1 - np);
    });

    const hasPending = allMatchups.some(m => !m.winner && (m.nukes || []).filter(Boolean).length && (m.whales || []).filter(Boolean).length);
    return {
      nukes:  Math.round(nExp * 10) / 10,
      whales: Math.round(wExp * 10) / 10,
      hasPending,
      hasProjected: hasPending || simulatedPts > 0, // anything left to project at all
      simulatedPts,                                 // pts estimated from unassigned matchups
    };
  })();

  // Confetti when a team clinches (fires once per session per team)
  const [confettiTeam, setConfettiTeam] = useState(null);
  useEffect(() => {
    const key = nukesClinched ? "nukes" : whalesClinched ? "whales" : null;
    if (!key) return;
    if (sessionStorage.getItem(`clinch-confetti-${key}-${currentTournamentYear}`)) return;
    sessionStorage.setItem(`clinch-confetti-${key}-${currentTournamentYear}`, "1");
    setConfettiTeam(key);
    const t = setTimeout(() => setConfettiTeam(null), 6000);
    return () => clearTimeout(t);
  }, [nukesClinched, whalesClinched]);
  const nukesElim  = teamPoints.nukes  + remainingPts <= teamPoints.whales;
  const whalesElim = teamPoints.whales + remainingPts <= teamPoints.nukes;
  const nukeWins  = history.filter(h => h.winner === "THE NUKES").length;
  const whaleWins = history.filter(h => h.winner === "THE WHALES").length;

  // ── Styles ──────────────────────────────────────────────────────────────────

  // ── Dynamic team colors ────────────────────────────────────────────────────
  const dynamicColors = (() => {
    if (!meta?.dynamicColors) return null;
    const nPts = teamPoints.nukes, wPts = teamPoints.whales;
    if (nPts === wPts) return { leading:"tied",   accent:"rgba(255,200,0,1)",    glow:"rgba(255,200,0,0.2)",   border:"rgba(255,200,0,0.5)",   bg:"rgba(255,200,0,0.06)" };
    if (nPts > wPts)  return { leading:"nukes",  accent:"rgba(255,69,0,1)",     glow:"rgba(255,69,0,0.25)",   border:"rgba(255,69,0,0.6)",    bg:"rgba(255,69,0,0.08)" };
    return                   { leading:"whales", accent:"rgba(0,170,255,1)",    glow:"rgba(0,170,255,0.25)",  border:"rgba(0,170,255,0.6)",   bg:"rgba(0,170,255,0.08)" };
  })();

  const css = `
    @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@300;400;500;600;700;800;900&family=Barlow:wght@300;400;500&display=swap');
    *{box-sizing:border-box;margin:0;padding:0;}
    button,select,a,[role="button"]{touch-action:manipulation;-webkit-tap-highlight-color:transparent;}
    .bottom-nav{position:fixed;left:0;right:0;bottom:0;z-index:90;background:#0b1220;border-top:1px solid rgba(255,255,255,0.1);padding-bottom:env(safe-area-inset-bottom);}
    .nav-row{display:grid;grid-template-columns:repeat(5,1fr);max-width:680px;margin:0 auto;}
    .nav-item{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:58px;background:none;border:none;border-top:3px solid transparent;color:rgba(255,255,255,0.62);font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;}
    .nav-item.active{color:#fff;border-top-color:${dynamicColors ? dynamicColors.accent : '#ff7a1a'};}
    .more-sheet{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:680px;margin:0 auto;padding:14px 12px 10px;}
    .more-item{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:74px;border-radius:12px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.09);color:rgba(255,255,255,0.85);font-family:inherit;font-size:14px;font-weight:700;cursor:pointer;}
    .more-item.active{background:rgba(255,255,255,0.14);border-color:rgba(255,255,255,0.35);color:#fff;}
    button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #ffd700;outline-offset:2px;}
    @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;}}
    .card{background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:12px;}
    .nuke-card{border-color:rgba(255,69,0,0.3)!important;box-shadow:0 0 20px rgba(255,69,0,0.1);}
    .whale-card{border-color:rgba(0,170,255,0.25)!important;box-shadow:0 0 20px rgba(0,170,255,0.08);}
    @keyframes flicker{0%,100%{text-shadow:0 0 6px rgba(255,69,0,0.4);}50%{text-shadow:0 0 3px rgba(255,106,0,0.3);}}
    @keyframes wave{0%,100%{text-shadow:0 0 6px rgba(0,170,255,0.4);}50%{text-shadow:0 0 3px rgba(0,204,255,0.3);}}
    @keyframes pulse{0%,100%{opacity:1;}50%{opacity:0.5;}}
    @keyframes slideIn{from{opacity:0;transform:translateY(8px);}to{opacity:1;transform:translateY(0);}}
    .live-dot{width:7px;height:7px;border-radius:50%;background:${dynamicColors ? dynamicColors.accent : '#4ade80'};animation:pulse 1.5s infinite;display:inline-block;margin-right:6px;}
    .ghost-btn{padding:7px 14px;background:none;border:1px solid rgba(255,255,255,0.15);border-radius:8px;color:rgba(255,255,255,0.5);font-family:inherit;font-size:11px;font-weight:600;cursor:pointer;}
    .lb-tab{padding:6px 14px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:20px;color:rgba(255,255,255,0.4);font-family:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap;}
    .lb-tab.active{background:${dynamicColors ? dynamicColors.glow : 'rgba(255,255,255,0.1)'};border-color:${dynamicColors ? dynamicColors.accent : 'rgba(255,255,255,0.2)'};color:#fff;}
    table{width:100%;border-collapse:collapse;}
    th{font-size:10px;color:rgba(255,255,255,0.35);letter-spacing:0.1em;text-transform:uppercase;padding:8px 8px;text-align:left;border-bottom:1px solid rgba(255,255,255,0.07);}
    td{font-size:13px;padding:9px 8px;border-bottom:1px solid rgba(255,255,255,0.05);}
    tr:last-child td{border-bottom:none;}
    .player-modal-backdrop{position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:100;display:flex;align-items:flex-end;justify-content:center;padding:0;}
    @media(min-width:500px){.player-modal-backdrop{align-items:center;padding:20px;}}
    .player-modal{background:#0d1520;border:1px solid rgba(255,255,255,0.1);border-radius:20px 20px 0 0;width:100%;max-width:480px;padding:24px;max-height:85vh;overflow-y:auto;}
    @media(min-width:500px){.player-modal{border-radius:16px;}}
  `;

  return (
    <ErrorBoundary>
    <div style={{ minHeight:"100vh", background:"#07090e", color:"#e8edf3", fontFamily:"'Barlow Condensed',sans-serif" }}>
      <style>{css}</style>
      {confettiTeam && <Confetti color={TEAMS[confettiTeam].color}/>}

      {/* Header */}
      <div style={{ background: dynamicColors ? `linear-gradient(180deg, #0d1520, ${dynamicColors.bg})` : "linear-gradient(180deg,#0d1520,#07090e)", borderBottom:`1px solid ${dynamicColors ? dynamicColors.border : "rgba(255,255,255,0.06)"}`, padding:"14px 16px 14px", transition:"all 1s ease" }}>
        <div style={{ maxWidth:680, margin:"0 auto" }}>
          {/* Admin button + notification bell row */}
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
            <button onClick={onGoAdmin}
              style={{ background:"rgba(255,255,255,0.06)", border:"1px solid rgba(255,255,255,0.12)", borderRadius:8, color:"rgba(255,255,255,0.45)", fontFamily:"inherit", fontSize:11, fontWeight:700, padding:"5px 12px", cursor:"pointer", letterSpacing:"0.05em" }}>
              ⚙️ Admin
            </button>
            <div style={{ fontSize:11, letterSpacing:"0.2em", color:"rgba(255,255,255,0.3)", textTransform:"uppercase", display:"flex", alignItems:"center", gap:8 }}>
              <span><span className="live-dot"/>LIVE · {meta?.year || 2026}</span>
              {notifEnabled !== null && (
                <button onClick={toggleNotifications} aria-label={notifEnabled?"Turn off notifications":"Turn on notifications"} title={notifEnabled?"Turn off notifications":"Turn on notifications"}
                  style={{ background:"none", border:"none", cursor:"pointer", fontSize:20, opacity:notifEnabled?1:0.6, minWidth:44, minHeight:44, lineHeight:1 }}>
                  {notifEnabled ? "🔔" : "🔕"}
                </button>
              )}
            </div>
          </div>
          {notifNote && <div role="status" style={{ fontSize:14, color:"rgba(255,255,255,0.75)", textAlign:"right", marginBottom:8 }}>{notifNote}</div>}
          <div style={{ textAlign:"center", marginBottom:16 }}>
            <h1 style={{ fontWeight:900, fontSize:"clamp(24px,6vw,46px)", letterSpacing:"0.04em", textTransform:"uppercase", lineHeight:1.05, background:"linear-gradient(90deg,#ff4500,#ff8c00 35%,#fff 50%,#00aaff 65%,#0066cc)", WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent" }}>
              NUCLEAR WHALE<br/>INVITATIONAL
            </h1>
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr auto 1fr", gap:10, alignItems:"center" }}>
            <div className="card nuke-card" style={{ padding:"10px", textAlign:"center", boxShadow: dynamicColors?.leading==="nukes" ? `0 0 20px ${dynamicColors.glow}` : undefined, transition:"box-shadow 1s ease" }}>
              <div style={{ fontSize:10, color:"rgba(255,255,255,0.35)", letterSpacing:"0.1em", marginBottom:2 }}>☢️ NUKES</div>
              <div style={{ fontSize:32, fontWeight:900, color:"#ff4500", lineHeight:1, animation:"flicker 3s infinite" }}>{teamPoints.nukes%1===0?teamPoints.nukes:teamPoints.nukes.toFixed(1)}</div>
              <div style={{ fontSize:10, color:"rgba(255,80,0,0.5)", marginTop:1 }}>POINTS</div>
            </div>
            <div style={{ textAlign:"center", fontSize:14, fontWeight:900, color:"rgba(255,255,255,0.15)" }}>VS</div>
            <div className="card whale-card" style={{ padding:"10px", textAlign:"center", boxShadow: dynamicColors?.leading==="whales" ? `0 0 20px ${dynamicColors.glow}` : undefined, transition:"box-shadow 1s ease" }}>
              <div style={{ fontSize:10, color:"rgba(255,255,255,0.35)", letterSpacing:"0.1em", marginBottom:2 }}>🐋 WHALES</div>
              <div style={{ fontSize:32, fontWeight:900, color:"#00aaff", lineHeight:1, animation:"wave 3s infinite" }}>{teamPoints.whales%1===0?teamPoints.whales:teamPoints.whales.toFixed(1)}</div>
              <div style={{ fontSize:10, color:"rgba(0,150,255,0.5)", marginTop:1 }}>POINTS</div>
            </div>
          </div>
        </div>
      </div>

      <BottomNav tab={tab} onSelect={id=>{ try{sessionStorage.setItem("nwi_pub_tab",id);}catch(e){} setTab(id); window.scrollTo(0,0); }}/>

      {/* Content */}
      <div style={{ maxWidth:680, margin:"0 auto", padding:"20px 16px calc(env(safe-area-inset-bottom) + 100px)", animation:"slideIn 0.2s ease" }} key={tab}>

        {tab==="golf" && <GolfTab roster={roster} drafts={drafts} history={history} stats={allTimeStats} year={meta?.year}/>}

        {/* ── LEADERBOARD ── */}
        {tab==="leaderboard" && (
          <div>
            <div style={{ marginBottom:16 }}>
              <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase" }}>Standings</div>
            </div>
            <div style={{ display:"flex", gap:8, marginBottom:20, flexWrap:"wrap" }}>
              {[["team","🏆 Team"],["individual","👤 Individual"],["alltime","📜 All-Time"]].map(([id,label])=>(
                <button key={id} className={`lb-tab${lbTab===id?" active":""}`} onClick={()=>{ try{sessionStorage.setItem("nwi_pub_lbtab",id);}catch(e){} setLbTab(id); }}>{label}</button>
              ))}
            </div>

            {lbTab==="team" && (
              <div>
                <div style={{ display:"flex", flexDirection:"column", gap:12, marginBottom:16 }}>
                  {[{team:"nukes",pts:teamPoints.nukes},{team:"whales",pts:teamPoints.whales}].sort((a,b)=>b.pts-a.pts).map((t,i)=>{
                    const clinched=t.team==="nukes"?nukesClinched:whalesClinched;
                    const elim=t.team==="nukes"?nukesElim:whalesElim;
                    const needed=t.team==="nukes"?nukeWinPts:whaleWinPts;
                    const magicNumber = totalPtsAvail/2+0.5;
                    return (
                      <div key={t.team} className={`card ${t.team==="nukes"?"nuke-card":"whale-card"}`} style={{ padding:"16px" }}>
                        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                          <div style={{ fontSize:24, fontWeight:900, color:i===0?"#ffd700":"rgba(255,255,255,0.2)" }}>{i+1}</div>
                          <div style={{ fontSize:28 }}>{TEAMS[t.team].emoji}</div>
                          <div style={{ flex:1 }}>
                            <div style={{ fontSize:17, fontWeight:800, color:TEAMS[t.team].color }}>{TEAMS[t.team].name}</div>
                            <div style={{ fontSize:11, color:"rgba(255,255,255,0.35)", marginTop:1 }}>{activePlayers.filter(p=>teamAssign[p.name]===t.team).length} players</div>
                          </div>
                          <div style={{ textAlign:"right" }}>
                            <div style={{ fontSize:36, fontWeight:900, color:TEAMS[t.team].color, lineHeight:1 }}>{t.pts%1===0?t.pts:t.pts.toFixed(1)}</div>
                            <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)" }}>PTS</div>
                          </div>
                        </div>
                        {totalPtsAvail>0&&(
                          <div style={{ marginTop:12 }}>
                            {clinched ? (
                              <div style={{ fontSize:13, fontWeight:700, color:"#4ade80" }}>🏆 CLINCHED!</div>
                            ) : elim ? (
                              <div style={{ fontSize:13, fontWeight:700, color:"#ff5555" }}>❌ Eliminated</div>
                            ) : (
                              <div>
                                <div style={{ display:"flex", justifyContent:"space-between", fontSize:11, color:"rgba(255,255,255,0.35)", marginBottom:5 }}>
                                  <span style={{ fontSize:12, fontWeight:600 }}>{t.pts%1===0?t.pts:t.pts.toFixed(1)} pts · Need {magicNumber%1===0?magicNumber:magicNumber.toFixed(1)} to clinch · {Math.round((t.pts/totalPtsAvail)*100)}% of pts won</span>
                                </div>
                                <div style={{ height:8, background:"rgba(255,255,255,0.07)", borderRadius:4, overflow:"hidden" }}>
                                  <div style={{ height:"100%", borderRadius:4, transition:"width 0.5s",
                                    background:TEAMS[t.team].color,
                                    width:`${Math.min(100, Math.round((t.pts/magicNumber)*100))}%`
                                  }}/>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                        {(teamRecord[t.team].w+teamRecord[t.team].t+teamRecord[t.team].l)>0&&(
                          <div style={{ marginTop:10, paddingTop:10, borderTop:"1px solid rgba(255,255,255,0.06)", display:"flex", justifyContent:"center", gap:16, fontSize:12 }}>
                            <span><span style={{ fontWeight:800, color:"#4ade80" }}>{teamRecord[t.team].w}</span> <span style={{ color:"rgba(255,255,255,0.3)" }}>W</span></span>
                            <span><span style={{ fontWeight:800, color:"#ffd700" }}>{teamRecord[t.team].t}</span> <span style={{ color:"rgba(255,255,255,0.3)" }}>T</span></span>
                            <span><span style={{ fontWeight:800, color:"#ff5555" }}>{teamRecord[t.team].l}</span> <span style={{ color:"rgba(255,255,255,0.3)" }}>L</span></span>
                            <span style={{ color:"rgba(255,255,255,0.25)" }}>· matches</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {totalPtsAvail>0&&(
                  <div className="card" style={{ padding:"12px 16px" }}>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, textAlign:"center" }}>
                      {[["Total Pts",totalPtsAvail,"#ffd700"],["Pts Played",playedPts,"#4ade80"],["Pts Left",remainingPts,"#00aaff"]].map(([l,v,c])=>(
                        <div key={l} style={{ background:"rgba(255,255,255,0.04)", borderRadius:8, padding:"8px 4px" }}>
                          <div style={{ fontSize:20, fontWeight:900, color:c }}>{v}</div>
                          <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", marginTop:2 }}>{l}</div>
                        </div>
                      ))}
                    </div>
                    <div style={{ marginTop:8, fontSize:11, color:"rgba(255,255,255,0.25)", textAlign:"center" }}>Win threshold: more than {Math.floor(totalPtsAvail/2)} pts</div>
                  </div>
                )}
                {projection.hasProjected && totalPtsAvail>0 && (
                  <div className="card" style={{ padding:"12px 16px", marginTop:12 }}>
                    <div style={{ fontSize:11, fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase", color:"rgba(255,255,255,0.4)", textAlign:"center", marginBottom:10 }}>📊 Projected Final</div>
                    <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:14 }}>
                      <div style={{ textAlign:"center", flex:1 }}>
                        <div style={{ fontSize:26, fontWeight:900, color:projection.nukes>=projection.whales?"#ff4500":"rgba(255,69,0,0.55)" }}>{projection.nukes%1===0?projection.nukes:projection.nukes.toFixed(1)}</div>
                        <div style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginTop:1 }}>☢️ Nukes</div>
                      </div>
                      <div style={{ fontSize:12, color:"rgba(255,255,255,0.2)", fontWeight:700 }}>–</div>
                      <div style={{ textAlign:"center", flex:1 }}>
                        <div style={{ fontSize:26, fontWeight:900, color:projection.whales>=projection.nukes?"#00aaff":"rgba(0,170,255,0.55)" }}>{projection.whales%1===0?projection.whales:projection.whales.toFixed(1)}</div>
                        <div style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginTop:1 }}>🐋 Whales</div>
                      </div>
                    </div>
                    <div style={{ marginTop:8, fontSize:10, color:"rgba(255,255,255,0.25)", textAlign:"center" }}>
                      Current pts + projected pts from all remaining matchups{projection.simulatedPts>0?", including points not yet assigned":""} (optimal pairings, handicaps &amp; history)
                    </div>
                  </div>
                )}
            </div>
          )}

                        {lbTab==="individual" && (
              <div>
                {(() => {
                  const handleIndSort = (col) => {
                    if (indSort===col) setIndDir(d=>d==="desc"?"asc":"desc");
                    else { setIndSort(col); setIndDir("desc"); }
                  };
                  const sorted = [...individualLb].sort((a,b) => {
                    let diff = 0;
                    if (indSort==="ptsWon")    diff = b.ptsWon - a.ptsWon;
                    if (indSort==="ptsWinPct") diff = b.ptsWinPct - a.ptsWinPct || b.ptsWon - a.ptsWon;
                    if (indSort==="record")    diff = b.matchWins - a.matchWins || a.matchLosses - b.matchLosses;
                    if (indSort==="winPct")    diff = b.matchWinPct - a.matchWinPct || b.matchWins - a.matchWins;
                    return indDir==="asc" ? -diff : diff;
                  });
                  const thS = (col) => ({ cursor:"pointer", userSelect:"none", color:indSort===col?"#ffd700":"rgba(255,255,255,0.5)", whiteSpace:"nowrap" });
                  const arr = (col) => indSort===col ? (indDir==="desc"?" ▼":" ▲") : " ↕";
                  return (
                    <>
                      <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginBottom:12 }}>Pts% = pts won ÷ pts competed · Win% = match wins ÷ matches played · Sorted by <span style={{ color:"#ffd700" }}>{indSortLabels[indSort]}</span> ({indDir==="desc"?"highest first":"lowest first"}) · tap column to sort</div>
                      <div style={{ background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.07)", borderRadius:12, overflow:"hidden" }}>
                        <table>
                          <thead><tr>
                            <th>#</th>
                            <th>Player</th>
                            <th style={thS("ptsWon")} onClick={()=>handleIndSort("ptsWon")}>Pts{arr("ptsWon")}</th>
                            <th style={thS("ptsWinPct")} onClick={()=>handleIndSort("ptsWinPct")}>Pts%{arr("ptsWinPct")}</th>
                            <th style={thS("record")} onClick={()=>handleIndSort("record")}>Record{arr("record")}</th>
                            <th style={thS("winPct")} onClick={()=>handleIndSort("winPct")}>Win%{arr("winPct")}</th>
                          </tr></thead>
                          <tbody>
                            {sorted.map((p,i)=>{
                              const tc = (p.team && p.team!=="tbd") ? TEAMS[p.team] : null;
                              const totalM = p.matchWins+p.matchTies+p.matchLosses;
                              return (
                                <tr key={p.id||p.name} style={{ background:i%2===0?"rgba(255,255,255,0.02)":"transparent", cursor:"pointer" }} onClick={()=>setSelectedPlayer(p)}>
                                  <td style={{ fontWeight:900, color:i===0?"#ffd700":i===1?"#c0c0c0":i===2?"#cd7f32":"rgba(255,255,255,0.3)" }}>{i+1}</td>
                                  <td>
                                    <div style={{ display:"flex", alignItems:"center", gap:7 }}>
                                      {p.photoURL
                                        ? <img src={p.photoURL} alt={p.name} style={{ width:28, height:28, borderRadius:"50%", objectFit:"cover", flexShrink:0 }}/>
                                        : <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(255,255,255,0.08)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:800, flexShrink:0 }}>{p.name?.[0]}</div>}
                                      <div>
                                        <div style={{ fontWeight:700 }}>{p.name}</div>
                                        <div style={{ fontSize:10, color:tc?tc.color:"rgba(255,255,255,0.3)" }}>{tc?`${tc.emoji} ${p.team}`:"—"}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td style={{ fontWeight:700, color:tc?tc.color:"rgba(255,255,255,0.5)" }}>{p.ptsWon}</td>
                                  <td style={{ fontWeight:800 }}>{p.ptsWinPct}%</td>
                                  <td>
                                    <span style={{ fontWeight:700, color:"#4ade80", fontSize:11 }}>{p.matchWins}W</span>
                                    {" "}<span style={{ fontWeight:700, color:"#ffd700", fontSize:11 }}>{p.matchTies}T</span>
                                    {" "}<span style={{ fontWeight:700, color:"#ff5555", fontSize:11 }}>{p.matchLosses}L</span>
                                  </td>
                                  <td style={{ fontWeight:700, color:"#4ade80" }}>{totalM>0?p.matchWinPct+"%":"—"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {lbTab==="alltime" && (
              <div>
                <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginBottom:12 }}>All-time across all tournaments · Pts% = pts won ÷ pts competed · Win% = match wins ÷ matches played · Sorted by <span style={{ color:"#ffd700" }}>{atSortLabels[atSort]}</span> ({atDir==="desc"?"highest first":"lowest first"}) · tap column to sort</div>
                {allTimeLb.length===0
                  ? <div style={{ textAlign:"center", padding:"40px 0", color:"rgba(255,255,255,0.2)" }}>No historical match data yet — add matches in Admin → History</div>
                  : (() => {
                      const handleSort = (col) => {
                        if (atSort===col) setAtDir(d=>d==="desc"?"asc":"desc");
                        else { setAtSort(col); setAtDir("desc"); }
                      };
                      const sorted = [...allTimeLb].sort((a,b) => {
                        const aTw = history.filter(h=>{if(!h.winner||h.winner==="TBD")return false;const wt=h.winner==="THE NUKES"?"nukes":"whales";const dr=drafts?.find(d=>String(d.year)===String(h.year));return dr?.assignments?.[a.name]===wt;}).length;
                        const bTw = history.filter(h=>{if(!h.winner||h.winner==="TBD")return false;const wt=h.winner==="THE NUKES"?"nukes":"whales";const dr=drafts?.find(d=>String(d.year)===String(h.year));return dr?.assignments?.[b.name]===wt;}).length;
                        let diff = 0;
                        if (atSort==="ptsWon")         diff = b.ptsWon - a.ptsWon;
                        if (atSort==="ptsWinPct")      diff = b.ptsWinPct - a.ptsWinPct || b.ptsWon - a.ptsWon;
                        if (atSort==="record")         diff = b.matchWins - a.matchWins || a.matchLosses - b.matchLosses;
                        if (atSort==="winPct")         diff = b.matchWinPct - a.matchWinPct || b.matchWins - a.matchWins;
                        if (atSort==="championships")  diff = bTw - aTw || b.matchWins - a.matchWins;
                        return atDir==="asc" ? -diff : diff;
                      });
                      const thStyle = (col) => ({ cursor:"pointer", userSelect:"none", color:atSort===col?"#ffd700":"rgba(255,255,255,0.5)", whiteSpace:"nowrap" });
                      const arrow = (col) => atSort===col ? (atDir==="desc"?" ▼":" ▲") : " ↕";
                      return (
                        <div style={{ background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.07)", borderRadius:12, overflow:"hidden" }}>
                          <div style={{ overflowX:"auto", WebkitOverflowScrolling:"touch" }}>
                          <table style={{ fontSize:11, width:"100%" }}>
                            <thead><tr>
                              <th style={{ padding:"8px 4px" }}>#</th>
                              <th style={{ padding:"8px 4px" }}>Player</th>
                              <th style={{...thStyle("championships"), padding:"8px 4px"}} onClick={()=>handleSort("championships")}>Titles{arrow("championships")}</th>
                              <th style={{...thStyle("ptsWon"), padding:"8px 4px"}} onClick={()=>handleSort("ptsWon")}>Pts{arrow("ptsWon")}</th>
                              <th style={{...thStyle("ptsWinPct"), padding:"8px 4px"}} onClick={()=>handleSort("ptsWinPct")}>Pts%{arrow("ptsWinPct")}</th>
                              <th style={{...thStyle("record"), padding:"8px 4px"}} onClick={()=>handleSort("record")}>Record{arrow("record")}</th>
                              <th style={{...thStyle("winPct"), padding:"8px 4px"}} onClick={()=>handleSort("winPct")}>Win%{arrow("winPct")}</th>
                            </tr></thead>
                            <tbody>
                              {sorted.map((p,i)=>{
                                const rp = roster.find(r=>r.name===p.name);
                                const tournWins = history.filter(h => {
                                  if(!h.winner||h.winner==="TBD") return false;
                                  const winTeam = h.winner==="THE NUKES"?"nukes":"whales";
                                  const draft = drafts?.find(d=>String(d.year)===String(h.year));
                                  return draft?.assignments?.[p.name]===winTeam;
                                }).length;
                                return (
                                  <tr key={p.name} style={{ background:i%2===0?"rgba(255,255,255,0.02)":"transparent", cursor:"pointer" }} onClick={()=>rp&&setSelectedPlayer({...rp,...p})}>
                                    <td style={{ fontWeight:900, color:i===0?"#ffd700":i===1?"#c0c0c0":i===2?"#cd7f32":"rgba(255,255,255,0.3)" }}>{i+1}</td>
                                    <td>
                                      <div style={{ display:"flex", alignItems:"center", gap:7 }}>
                                        {rp?.photoURL
                                          ? <img src={rp.photoURL} alt={p.name} style={{ width:28, height:28, borderRadius:"50%", objectFit:"cover", flexShrink:0 }}/>
                                          : <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(255,255,255,0.08)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:800, flexShrink:0 }}>{p.name?.[0]}</div>}
                                        <div>
                                          <div style={{ fontWeight:700 }}>{p.name}</div>
                                          {tournWins>0&&<div style={{ display:"flex", gap:0, marginTop:1 }}>{Array.from({length:tournWins}).map((_,ti)=><span key={ti} style={{ fontSize:9 }}>🏆</span>)}</div>}
                                        </div>
                                      </div>
                                    </td>
                                    <td style={{ textAlign:"center", fontWeight:700, color:tournWins>0?"#ffd700":"rgba(255,255,255,0.4)" }}>
                                      {tournWins}
                                    </td>
                                    <td style={{ color:"#ff8c00", fontWeight:700 }}>{p.ptsWon}</td>
                                    <td style={{ fontWeight:800 }}>{p.ptsWinPct}%</td>
                                    <td style={{ whiteSpace:"nowrap" }}>
                                      <span style={{ fontWeight:700, color:"#4ade80" }}>{p.matchWins}W</span>
                                      {" "}<span style={{ fontWeight:700, color:"#ffd700" }}>{p.matchTies}T</span>
                                      {" "}<span style={{ fontWeight:700, color:"#ff5555" }}>{p.matchLosses}L</span>
                                    </td>
                                    <td style={{ fontWeight:700, color:"#00aaff" }}>{p.totalMatches>0?p.matchWinPct+"%":"—"}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          </div>
                        </div>
                      );
                    })()
                }
              </div>
            )}
          </div>
        )}

        {/* ── MATCHUPS ── */}
        {tab==="matchups" && (() => {
          // ── Odds Model ──────────────────────────────────────────────────────
          // Get player handicap — default to 25-30 range if below 1
          const getHandicap = (name) => {
            const p = roster.find(r => r.name === name);
            const h = parseFloat(p?.handicap);
            if (!h || isNaN(h) || h <= 1) return 27; // scratch/plus default
            if (h > 50) return 36; // very high handicap default
            return h;
          };

          // Team handicap = 35% of lower + 15% of higher, adjusted by allowance %
          const teamHandicap = (players, allowancePct) => {
            if (!players?.length) return 18;
            const pct = (allowancePct || 100) / 100;
            const hcaps = players.map(n => getHandicap(n) * pct).sort((a,b)=>a-b);
            if (hcaps.length === 1) return Math.round(hcaps[0] * 0.5);
            return Math.round(hcaps[0] * 0.35 + hcaps[1] * 0.15);
          };

          // Get opponent-quality weighted win rate for a set of players
          // compName: if provided, filter to that competition only
          const getWeightedWinRateMatchups = (players, compName) => {
            if (!players?.length) return null;
            let weightedWins = 0, totalWeight = 0;

            // Helper to process a single matchup
            const processMatch = (m) => {
              if (!m.winner) return;
              if (compName) {
                const mc = (m.roundName||m.competitionName||"").toLowerCase();
                if (!mc.includes(compName.toLowerCase().split(" ")[0])) return;
              }
              const inN = players.some(p => (m.nukes||[]).includes(p));
              const inW = players.some(p => (m.whales||[]).includes(p));
              if (!inN && !inW) return;
              const oppTeam = inN ? "whales" : "nukes";
              const oppPlayers = m[oppTeam] || [];
              const oppAvgHcp = oppPlayers.length > 0
                ? oppPlayers.map(n => getHandicap(n)).reduce((s,h)=>s+h,0) / oppPlayers.length
                : 18;
              const weight = Math.max(0.5, 1 + (18 - oppAvgHcp) / 18);
              const pt = inN ? "nukes" : "whales";
              const won = m.winner === pt ? 1 : m.winner === "tie" ? 0.5 : 0;
              weightedWins += won * weight;
              totalWeight += weight;
            };

            // Historical matches
            history.forEach(yr => {
              (yr.matches||[]).forEach(m => {
                if (m.type === "heading") return;
                processMatch(m);
              });
            });

            // Current year rounds (always include live results for odds)
            if (!currentYearImported) {
              rounds.forEach(r => {
                (r.matchups||[]).forEach(m => processMatch(m));
              });
            }

            return totalWeight >= 2 ? weightedWins / totalWeight : null;
          };

          // Convert probability to American odds
          const toAmericanOdds = (prob) => {
            prob = Math.max(0.05, Math.min(0.95, prob));
            if (prob >= 0.5) {
              return `-${Math.round((prob / (1 - prob)) * 100)}`;
            } else {
              return `+${Math.round(((1 - prob) / prob) * 100)}`;
            }
          };

          // Adaptive odds model: blends handicap + all-time + competition-specific history
          const calcOdds = (nukes, whales, allowancePct, compName) => {
            const nukeHcp  = teamHandicap(nukes, allowancePct);
            const whaleHcp = teamHandicap(whales, allowancePct);
            const hcpDiff  = whaleHcp - nukeHcp;
            const hcpProb  = 0.5 + (hcpDiff * 0.03);

            // All-time opponent-weighted win rate
            const nAllTime = getWeightedWinRateMatchups(nukes, null);
            const wAllTime = getWeightedWinRateMatchups(whales, null);
            const hasAllTime = nAllTime !== null || wAllTime !== null;
            const nA = nAllTime ?? 0.5, wA = wAllTime ?? 0.5;
            const allTimeProb = hasAllTime ? (nA + wA > 0 ? nA / (nA + wA) : 0.5) : null;

            // Competition-specific win rate
            const nComp = compName ? getWeightedWinRateMatchups(nukes, compName) : null;
            const wComp = compName ? getWeightedWinRateMatchups(whales, compName) : null;
            const hasCompSpec = nComp !== null || wComp !== null;
            const nC = nComp ?? 0.5, wC = wComp ?? 0.5;
            const compSpecProb = hasCompSpec ? (nC + wC > 0 ? nC / (nC + wC) : 0.5) : null;

            // Blend based on available data
            let nukeProb;
            if (hasCompSpec && allTimeProb !== null) {
              nukeProb = hcpProb * 0.50 + allTimeProb * 0.25 + compSpecProb * 0.25;
            } else if (allTimeProb !== null) {
              nukeProb = hcpProb * 0.75 + allTimeProb * 0.25;
            } else {
              nukeProb = hcpProb;
            }

            const clampedProb = Math.max(0.1, Math.min(0.9, nukeProb));
            return {
              nukeProb: clampedProb,
              whaleProb: 1 - clampedProb,
              nukeOdds: toAmericanOdds(clampedProb),
              whaleOdds: toAmericanOdds(1 - clampedProb),
              nukeFav: clampedProb >= 0.5,
            };
          };

          return (
          <div>
            <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:16 }}>Round Matchups</div>
            {rounds.filter(r=>r.type!=="segment").length===0&&<div style={{ textAlign:"center", padding:"40px 0", color:"rgba(255,255,255,0.25)" }}>No rounds set up yet</div>}
            {/* Render rounds in order, segments as subheadings */}
            {[...rounds].sort((a,b)=>(a.order??0)-(b.order??0)).map(round=>{
              if (round.type==="segment") return (
                <div key={round.id} style={{ display:"flex", alignItems:"center", gap:10, marginTop:20, marginBottom:12 }}>
                  <div style={{ fontSize:16, fontWeight:900, letterSpacing:"0.06em", textTransform:"uppercase", color:"#e8edf3" }}>{round.label}</div>
                  <div style={{ flex:1, height:1, background:"rgba(255,255,255,0.08)" }}/>
                </div>
              );
              const isCollapsed = collapsedRounds[round.id] !== false; // default collapsed
              const matchupList = round.matchups||[];
              // Group scramble rows
              const renderedGroups = [];
              const usedMi = new Set();
              matchupList.forEach((m,mi)=>{
                if(usedMi.has(mi)) return;
                if(m.scrambleGroup){
                  const grpRows = matchupList.map((mm,mmi)=>({mm,mmi})).filter(({mm})=>mm.scrambleGroup===m.scrambleGroup);
                  grpRows.forEach(({mmi})=>usedMi.add(mmi));
                  renderedGroups.push({type:"scramble",rows:grpRows});
                } else {
                  usedMi.add(mi);
                  renderedGroups.push({type:"standard",m,mi});
                }
              });
              return (
                <div key={round.id} style={{ marginBottom:20 }}>
                  {/* Round header - tappable to collapse */}
                  <div onClick={()=>setCollapsedRounds(c=>({...c,[round.id]:c[round.id]!==false?false:true}))}
                    style={{ display:"flex", alignItems:"center", gap:8, marginBottom:isCollapsed?4:10, flexWrap:"wrap", cursor:"pointer", padding:"6px 0" }}>
                    <span style={{ fontSize:11, color:"rgba(255,255,255,0.4)", width:14 }}>{isCollapsed?"▶":"▼"}</span>
                    <div style={{ fontSize:14, fontWeight:700, textTransform:"uppercase", color:"rgba(255,255,255,0.7)" }}>{round.name}</div>
                    {round.day&&<div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", background:"rgba(255,255,255,0.05)", padding:"2px 8px", borderRadius:20 }}>{round.day}</div>}
                    {round.competitionName&&<div style={{ fontSize:11, color:"#ffd700", background:"rgba(255,200,0,0.1)", padding:"2px 10px", borderRadius:20 }}>🏅 {round.competitionName}</div>}
                    <div style={{ marginLeft:"auto", fontSize:10, color:"rgba(255,255,255,0.25)" }}>{matchupList.length} match{matchupList.length!==1?"es":""}</div>
                  </div>
                  {!isCollapsed && renderedGroups.map((grp,gi)=>{
                    if(grp.type==="scramble"){
                      // Grouped scramble card
                      const firstM = grp.rows[0].mm;
                      const nukes = firstM.nukes||[];
                      const whales = firstM.whales||[];
                      return (
                        <div key={gi} className="card" style={{ padding:"14px", marginBottom:10 }}>
                          <div style={{ fontSize:12, color:"#ffd700", marginBottom:8 }}>🏌️ 9-9-18 Scramble</div>
                          {(()=>{
                            const scrComp = competitions?.find(c=>c.isScramble||c.name?.toLowerCase().includes("scramble"));
                            const scrAllow = scrComp ? (meta?.hcpAllowances?.[scrComp.id]||100) : 100;
                            const scrOdds = calcOdds(nukes.filter(Boolean), whales.filter(Boolean), Number(scrAllow), scrComp?.name||"");
                            const nHcp = teamHandicap(nukes.filter(Boolean), Number(scrAllow));
                            const wHcp = teamHandicap(whales.filter(Boolean), Number(scrAllow));
                            const isAdj2 = Number(scrAllow) < 100;
                            return (<>
                          <div style={{ display:"grid", gridTemplateColumns:"1fr auto 1fr", gap:10, alignItems:"center", marginBottom:8 }}>
                            <div style={{ textAlign:"center" }}>
                              {nukes.filter(n=>n).map(n=><PhotoAvatar key={n} name={n} roster={roster} size={26}/>)}
                              <div style={{ fontSize:11, fontWeight:700, color:"#ff4500", marginTop:4 }}>{nukes.filter(n=>n).join(" & ")}</div>
                            </div>
                            <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", textAlign:"center" }}>vs</div>
                            <div style={{ textAlign:"center" }}>
                              {whales.filter(n=>n).map(n=><PhotoAvatar key={n} name={n} roster={roster} size={26}/>)}
                              <div style={{ fontSize:11, fontWeight:700, color:"#00aaff", marginTop:4 }}>{whales.filter(n=>n).join(" & ")}</div>
                            </div>
                          </div>
                          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"6px 10px", background:"rgba(255,255,255,0.03)", borderRadius:8, marginBottom:8,
                            cursor:"pointer" }}
                            onClick={()=>setSelectedMatchup(selectedMatchup===`${round.id}-scr-${gi}`?null:`${round.id}-scr-${gi}`)}>
                            <div style={{ textAlign:"center" }}>
                              <div style={{ fontSize:14, fontWeight:900, color:"#ff4500" }}>{Math.round(scrOdds.nukeProb*100)}%</div>
                              <div style={{ fontSize:11, fontWeight:700, color:"#ff4500" }}>{scrOdds.nukeOdds}</div>
                              <div style={{ fontSize:9, color:"rgba(255,255,255,0.3)" }}>Team HCP {nHcp}{isAdj2?` (${scrAllow}%)`:""}</div>
                            </div>
                            <div style={{ fontSize:9, color:"rgba(255,255,255,0.25)", textAlign:"center" }}>Win Probability<br/>ODDS · Tap for Stats</div>
                            <div style={{ textAlign:"center" }}>
                              <div style={{ fontSize:14, fontWeight:900, color:"#00aaff" }}>{Math.round(scrOdds.whaleProb*100)}%</div>
                              <div style={{ fontSize:11, fontWeight:700, color:"#00aaff" }}>{scrOdds.whaleOdds}</div>
                              <div style={{ fontSize:9, color:"rgba(255,255,255,0.3)" }}>Team HCP {wHcp}{isAdj2?` (${scrAllow}%)`:""}</div>
                            </div>
                          </div>
                          {selectedMatchup===`${round.id}-scr-${gi}`&&(()=>{
                            const allP2=[...(firstM.nukes||[]),...(firstM.whales||[])].filter(Boolean);
                            const pStats2=allP2.map(name=>{
                              let w=0,l=0,t=0;
                              history.forEach(yr=>{
                                if(currentYearImported&&Number(yr.year)===Number(currentTournamentYear)) return;
                                (yr.matches||[]).forEach(hm=>{
                                  if(hm.type==="heading"||!hm.winner) return;
                                  const onN=(hm.nukes||[]).includes(name),onW=(hm.whales||[]).includes(name);
                                  if(!onN&&!onW) return;
                                  const pt=onN?"nukes":"whales";
                                  if(hm.winner===pt) w++; else if(hm.winner==="tie") t++; else l++;
                                });
                              });
                              rounds.forEach(r=>(r.matchups||[]).forEach(hm=>{
                                if(!hm.winner) return;
                                const onN=(hm.nukes||[]).includes(name),onW=(hm.whales||[]).includes(name);
                                if(!onN&&!onW) return;
                                const pt=onN?"nukes":"whales";
                                if(hm.winner===pt) w++; else if(hm.winner==="tie") t++; else l++;
                              }));
                              return {name,w,l,t,total:w+l+t};
                            }).filter(p=>p.total>0);
                            if(!pStats2.length) return <div style={{fontSize:12,color:"rgba(255,255,255,0.25)",textAlign:"center",marginBottom:8}}>No historical data yet</div>;
                            return <div style={{padding:"8px 10px",background:"rgba(255,255,255,0.04)",borderRadius:8,marginBottom:8}}>
                              <div style={{display:"flex",justifyContent:"space-between",fontSize:10,color:"rgba(255,255,255,0.3)",marginBottom:6}}><span>Player</span><span>W · T · L</span></div>
                              {pStats2.map(p=><div key={p.name} style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:3}}>
                                <span style={{color:"rgba(255,255,255,0.7)"}}>{p.name}<span style={{fontSize:10,color:"rgba(255,255,255,0.3)",marginLeft:6}}>HCP {getHandicap(p.name)}</span></span>
                                <span style={{color:"rgba(255,255,255,0.4)"}}>{p.w} · {p.t} · {p.l}</span>
                              </div>)}
                            </div>;
                          })()}
                            </>);
                          })()}
                          {grp.rows.map(({mm,mmi})=>{
                            const lbl = mm.subLabel==="Front 9"?"Front 9 Scramble":mm.subLabel==="Back 9"?"Back 9 Scramble":mm.subLabel==="18-Holes"?"18-Hole Scramble":mm.subLabel||(mmi===0?"Front 9 Scramble":mmi===1?"Back 9 Scramble":"18-Hole Scramble");
                            const pts = Number(mm.pointsWorth)||2;
                            const rowBg = mm.winner==="nukes"?"rgba(255,69,0,0.12)":mm.winner==="whales"?"rgba(0,170,255,0.12)":mm.winner==="tie"?"rgba(255,200,0,0.08)":"rgba(255,255,255,0.03)";
                            const rowBorder = mm.winner==="nukes"?"rgba(255,69,0,0.3)":mm.winner==="whales"?"rgba(0,170,255,0.3)":mm.winner==="tie"?"rgba(255,200,0,0.2)":"rgba(255,255,255,0.07)";
                            const winColor = mm.winner==="nukes"?"#ff4500":mm.winner==="whales"?"#00aaff":mm.winner==="tie"?"#ffd700":"rgba(255,255,255,0.25)";
                            const winLabel = mm.winner==="nukes"?"☢️ Nukes":mm.winner==="whales"?"🐋 Whales":mm.winner==="tie"?"🤝 Tie":"Pending";
                            return (
                              <div key={mmi} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"6px 10px", background:rowBg, border:`1px solid ${rowBorder}`, borderRadius:7, marginBottom:4 }}>
                                <span style={{ fontSize:11, color:"rgba(255,255,255,0.6)", fontWeight:600 }}>{lbl}</span>
                                <span style={{ fontSize:11, fontWeight:700, color:winColor }}>{winLabel}</span>
                                <span style={{ fontSize:10, color:"rgba(255,255,255,0.35)", fontWeight:600 }}>{pts}pts</span>
                              </div>
                            );
                          })}
                          {/* Tap for Stats */}
                          <div style={{ fontSize:9, color:"rgba(255,255,255,0.2)", textAlign:"center", marginTop:8, cursor:"pointer" }}
                            onClick={()=>setSelectedMatchup(selectedMatchup===`${round.id}-scr-${gi}`?null:`${round.id}-scr-${gi}`)}>
                            ODDS · Tap for Stats
                          </div>
                          {selectedMatchup===`${round.id}-scr-${gi}`&&(()=>{
                            const firstM2=grp.rows[0].mm;
                            const allP2=[...(firstM2.nukes||[]),...(firstM2.whales||[])].filter(Boolean);
                            const pStats2=allP2.map(name=>{
                              let w=0,l=0,t=0;
                              history.forEach(yr=>{
                                if(currentYearImported&&Number(yr.year)===Number(currentTournamentYear)) return;
                                (yr.matches||[]).forEach(hm=>{
                                  if(hm.type==="heading"||!hm.winner) return;
                                  const onN=(hm.nukes||[]).includes(name),onW=(hm.whales||[]).includes(name);
                                  if(!onN&&!onW) return;
                                  const pt=onN?"nukes":"whales";
                                  if(hm.winner===pt) w++; else if(hm.winner==="tie") t++; else l++;
                                });
                              });
                              rounds.forEach(r=>(r.matchups||[]).forEach(hm=>{
                                if(!hm.winner) return;
                                const onN=(hm.nukes||[]).includes(name),onW=(hm.whales||[]).includes(name);
                                if(!onN&&!onW) return;
                                const pt=onN?"nukes":"whales";
                                if(hm.winner===pt) w++; else if(hm.winner==="tie") t++; else l++;
                              }));
                              return {name,w,l,t,total:w+l+t};
                            }).filter(p=>p.total>0);
                            if(!pStats2.length) return <div style={{fontSize:12,color:"rgba(255,255,255,0.25)",textAlign:"center",marginTop:6}}>No historical data yet</div>;
                            return <div style={{padding:"8px 10px",background:"rgba(255,255,255,0.04)",borderRadius:8,marginTop:6}}>
                              <div style={{display:"flex",justifyContent:"space-between",fontSize:10,color:"rgba(255,255,255,0.3)",marginBottom:6}}><span>Player</span><span>W · T · L</span></div>
                              {pStats2.map(p=><div key={p.name} style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:3}}>
                                <span style={{color:"rgba(255,255,255,0.7)"}}>{p.name}<span style={{fontSize:10,color:"rgba(255,255,255,0.3)",marginLeft:6}}>HCP {getHandicap(p.name)}</span></span>
                                <span style={{color:"rgba(255,255,255,0.4)"}}>{p.w} · {p.t} · {p.l}</span>
                              </div>)}
                            </div>;
                          })()}
                        </div>
                      );
                    }
                    // Standard matchup
                    const {m,mi} = grp;
                    return (
                    <div key={gi} className="card" style={{ padding:"14px", marginBottom:10, cursor:"pointer" }}
                      onClick={()=>setSelectedMatchup(selectedMatchup===`${round.id}-${mi}`?null:`${round.id}-${mi}`)}>
                      {m.competitionName&&(()=>{
                const comp=competitions?.find(c=>c.name===m.competitionName);
                const defaultPtsVal=Number(m.pointsWorth)||Number(comp&&meta?.compPts?.[comp.id])||Number(round.pointsPerWin)||2;
                const subLbl=m.subLabel;
                // For scramble sub-rows, show subLabel as the title (e.g. "Front 9", "18-Holes")
                // For regular matchups, show competition name
                const displayName = subLbl
                  ? (subLbl==="18-Holes"?"18-Hole Scramble":subLbl==="Front 9"?"Front 9 Scramble":subLbl==="Back 9"?"Back 9 Scramble":subLbl)
                  : m.competitionName;
                return <div style={{ fontSize:12, color:"#ffd700", marginBottom:8 }}>
                  🏅 {displayName} · {defaultPtsVal}pts
                </div>;
              })()}
                      <div style={{ display:"grid", gridTemplateColumns:"1fr auto 1fr", gap:10, alignItems:"center" }}>
                        <div style={{ background:m.winner==="nukes"?"rgba(255,69,0,0.18)":"rgba(255,69,0,0.05)", border:`1px solid ${m.winner==="nukes"?"rgba(255,69,0,0.6)":"rgba(255,69,0,0.15)"}`, borderRadius:10, padding:"10px", textAlign:"center", boxShadow:m.winner==="nukes"?"0 0 14px rgba(255,69,0,0.35)":"none", opacity:m.winner==="whales"?0.45:1, transition:"all 0.3s" }}>
                          <div style={{ fontSize:16, marginBottom:3 }}>☢️</div>
                          {(m.nukes||[]).filter(n=>n&&n.trim()).map((n,ni)=>{
                            const p = roster.find(r=>r.name===n);
                            return (
                              <div key={ni} style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:6, marginTop:ni>0?6:0 }}>
                                {p?.photoURL
                                  ? <img src={p.photoURL} alt={n} style={{ width:28, height:28, borderRadius:"50%", objectFit:"cover", flexShrink:0 }}/>
                                  : <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(255,69,0,0.2)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:800, color:"#ff4500", flexShrink:0 }}>{n?.[0]}</div>}
                                <div style={{ fontSize:13, fontWeight:700, color:"#ff4500" }}>{n}</div>
                              </div>
                            );
                          })}
                          {m.winner==="nukes"&&<div style={{ fontSize:11, fontWeight:900, color:"#fff", background:"#ff4500", borderRadius:12, padding:"2px 10px", marginTop:6, display:"inline-block", letterSpacing:"0.08em" }}>🏆 WIN</div>}
                          {m.winner==="tie"&&<div style={{ fontSize:10, color:"#ffd700", marginTop:4 }}>TIE</div>}
                        </div>
                        <div style={{ textAlign:"center" }}>
                          <div style={{ fontSize:12, fontWeight:900, color:"rgba(255,255,255,0.2)" }}>VS</div>
                        </div>
                        <div style={{ background:m.winner==="whales"?"rgba(0,170,255,0.18)":"rgba(0,170,255,0.05)", border:`1px solid ${m.winner==="whales"?"rgba(0,170,255,0.6)":"rgba(0,170,255,0.15)"}`, borderRadius:10, padding:"10px", textAlign:"center", boxShadow:m.winner==="whales"?"0 0 14px rgba(0,170,255,0.35)":"none", opacity:m.winner==="nukes"?0.45:1, transition:"all 0.3s" }}>
                          <div style={{ fontSize:16, marginBottom:3 }}>🐋</div>
                          {(m.whales||[]).filter(n=>n&&n.trim()).map((n,ni)=>{
                            const p = roster.find(r=>r.name===n);
                            return (
                              <div key={ni} style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:6, marginTop:ni>0?6:0 }}>
                                {p?.photoURL
                                  ? <img src={p.photoURL} alt={n} style={{ width:28, height:28, borderRadius:"50%", objectFit:"cover", flexShrink:0 }}/>
                                  : <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(0,170,255,0.2)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:800, color:"#00aaff", flexShrink:0 }}>{n?.[0]}</div>}
                                <div style={{ fontSize:13, fontWeight:700, color:"#00aaff" }}>{n}</div>
                              </div>
                            );
                          })}
                          {m.winner==="whales"&&<div style={{ fontSize:11, fontWeight:900, color:"#fff", background:"#00aaff", borderRadius:12, padding:"2px 10px", marginTop:6, display:"inline-block", letterSpacing:"0.08em" }}>🏆 WIN</div>}
                          {m.winner==="tie"&&<div style={{ fontSize:10, color:"#ffd700", marginTop:4 }}>TIE</div>}
                        </div>
                      </div>
                      {(m.nukes||[]).length > 0 && (m.whales||[]).length > 0 && (() => {
                        const hasPlayers = (m.nukes||[]).filter(n=>n&&n.trim()).length > 0 && (m.whales||[]).filter(n=>n&&n.trim()).length > 0;
                        if (!hasPlayers) return null;
                        const allowance = (() => {
                          const comp = competitions?.find(c => c.name === round.competitionName || c.name === m.competitionName);
                          if (comp && meta?.hcpAllowances?.[comp.id] !== undefined) return meta.hcpAllowances[comp.id];
                          return 100;
                        })();
                        const isAdj = Number(allowance) < 100;
                        const odds = calcOdds(m.nukes, m.whales, Number(allowance), m.competitionName||round.competitionName||"");
                        const nukeHcp = teamHandicap(m.nukes, Number(allowance));
                        const whaleHcp = teamHandicap(m.whales, Number(allowance));
                        return (
                          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:10, padding:"6px 10px", background:"rgba(255,255,255,0.03)", borderRadius:8 }}>
                            <div style={{ textAlign:"center", flex:1 }}>
                              <div style={{ fontSize:12, fontWeight:800, color:odds.nukeFav?"#ff4500":"rgba(255,100,0,0.6)" }}>Win Probability</div>
                              <div style={{ fontSize:18, fontWeight:900, color:odds.nukeFav?"#ff4500":"rgba(255,100,0,0.6)", lineHeight:1.1 }}>{Math.round(odds.nukeProb*100)}%</div>
                              <div style={{ fontSize:11, fontWeight:700, color:odds.nukeFav?"#ff4500":"rgba(255,100,0,0.6)", marginTop:1 }}>{odds.nukeOdds}</div>
                              <div style={{ fontSize:9, color:"rgba(255,255,255,0.3)", marginTop:2 }}>Team HCP {nukeHcp}{isAdj?` (${allowance}% allow.)`:""}</div>
                            </div>
                            <div style={{ fontSize:9, color:"rgba(255,255,255,0.2)", textAlign:"center" }}>ODDS · Tap for Stats</div>
                            <div style={{ textAlign:"center", flex:1 }}>
                              <div style={{ fontSize:12, fontWeight:800, color:!odds.nukeFav?"#00aaff":"rgba(0,150,255,0.6)" }}>Win Probability</div>
                              <div style={{ fontSize:18, fontWeight:900, color:!odds.nukeFav?"#00aaff":"rgba(0,150,255,0.6)", lineHeight:1.1 }}>{Math.round(odds.whaleProb*100)}%</div>
                              <div style={{ fontSize:11, fontWeight:700, color:!odds.nukeFav?"#00aaff":"rgba(0,150,255,0.6)", marginTop:1 }}>{odds.whaleOdds}</div>
                              <div style={{ fontSize:9, color:"rgba(255,255,255,0.25)", marginTop:2 }}>Team HCP {whaleHcp}{isAdj?` (${allowance}% allow.)`:""}</div>
                            </div>
                          </div>
                        );
                      })()}
                      {/* Player records panel — shows on tap */}
                      {selectedMatchup===`${round.id}-${mi}` && (m.nukes||[]).filter(n=>n&&n.trim()).length > 0 && (m.whales||[]).filter(n=>n&&n.trim()).length > 0 && (() => {
                        const allPlayers = [...(m.nukes||[]), ...(m.whales||[])];
                        const playerStats = allPlayers.map(name => {
                          let w=0,l=0,t=0;
                          // Historical results
                          history.forEach(yr => {
                            if (currentYearImported && Number(yr.year)===Number(currentTournamentYear)) return; // skip if also in rounds below
                            (yr.matches||[]).forEach(hm => {
                              if (hm.type==="heading"||!hm.winner) return;
                              const onNukes = (hm.nukes||[]).includes(name);
                              const onWhales = (hm.whales||[]).includes(name);
                              if (!onNukes && !onWhales) return;
                              const playerTeam = onNukes?"nukes":"whales";
                              if (hm.winner===playerTeam) w++;
                              else if (hm.winner==="tie") t++;
                              else l++;
                            });
                          });
                          // Current year rounds (always include live results)
                          rounds.forEach(r => {
                            (r.matchups||[]).forEach(hm => {
                              if (!hm.winner) return;
                              const onNukes = (hm.nukes||[]).includes(name);
                              const onWhales = (hm.whales||[]).includes(name);
                              if (!onNukes && !onWhales) return;
                              const playerTeam = onNukes?"nukes":"whales";
                              if (hm.winner===playerTeam) w++;
                              else if (hm.winner==="tie") t++;
                              else l++;
                            });
                          });
                          return { name, w, l, t, total:w+l+t };
                        }).filter(p=>p.total>0);
                        // Head-to-head: exact same pairing (either orientation), from this matchup's Nukes perspective
                        const curN = (m.nukes||[]).filter(Boolean).sort();
                        const curW = (m.whales||[]).filter(Boolean).sort();
                        const sameSet = (a,b) => a.length===b.length && a.length>0 && a.every((x,i)=>x===b[i]);
                        let h2hN=0, h2hW=0, h2hT=0;
                        const tallyH2H = (hm) => {
                          if (!hm.winner || hm.type==="heading" || hm===m) return;
                          const hN = (hm.nukes||[]).filter(Boolean).sort();
                          const hW = (hm.whales||[]).filter(Boolean).sort();
                          if (sameSet(hN,curN) && sameSet(hW,curW)) {
                            if (hm.winner==="nukes") h2hN++; else if (hm.winner==="whales") h2hW++; else h2hT++;
                          } else if (sameSet(hN,curW) && sameSet(hW,curN)) {
                            if (hm.winner==="whales") h2hN++; else if (hm.winner==="nukes") h2hW++; else h2hT++;
                          }
                        };
                        history.forEach(yr => {
                          if (currentYearImported && Number(yr.year)===Number(currentTournamentYear)) return;
                          (yr.matches||[]).forEach(tallyH2H);
                        });
                        rounds.forEach(r => (r.matchups||[]).forEach(tallyH2H));
                        const h2hTotal = h2hN + h2hW + h2hT;
                        if (!playerStats.length) return <div style={{ marginTop:8, fontSize:12, color:"rgba(255,255,255,0.25)", textAlign:"center" }}>No historical data yet</div>;
                        return (
                          <div style={{ marginTop:10, padding:"10px 12px", background:"rgba(255,255,255,0.04)", borderRadius:8 }}>
                            {h2hTotal>0 && (
                              <div style={{ textAlign:"center", marginBottom:10, paddingBottom:8, borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
                                <div style={{ fontSize:9, color:"rgba(255,200,0,0.6)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:3 }}>Head-to-Head · {h2hTotal} match{h2hTotal!==1?"es":""}</div>
                                <div style={{ fontSize:13, fontWeight:800 }}>
                                  <span style={{ color:"#ff4500" }}>☢️ {h2hN}</span>
                                  <span style={{ color:"rgba(255,255,255,0.25)", margin:"0 8px" }}>–</span>
                                  <span style={{ color:"#00aaff" }}>{h2hW} 🐋</span>
                                  {h2hT>0&&<span style={{ fontSize:11, color:"#ffd700", marginLeft:8 }}>({h2hT} tie{h2hT!==1?"s":""})</span>}
                                </div>
                              </div>
                            )}
                            <div style={{ display:"flex", justifyContent:"space-between", fontSize:10, color:"rgba(255,255,255,0.3)", letterSpacing:"0.08em", textTransform:"uppercase", marginBottom:8 }}>
                              <span>Player</span>
                              <span>W · T · L</span>
                            </div>
                            {playerStats.map(p => (
                              <div key={p.name} style={{ display:"flex", justifyContent:"space-between", fontSize:12, marginBottom:4 }}>
                                <span style={{ color:"rgba(255,255,255,0.7)" }}>
                                  {p.name}
                                  <span style={{ fontSize:10, color:"rgba(255,255,255,0.3)", marginLeft:6 }}>HCP {getHandicap(p.name)}</span>
                                </span>
                                <span style={{ color:"rgba(255,255,255,0.4)" }}>{p.w} · {p.t} · {p.l}</span>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                      {!m.winner&&<div style={{ textAlign:"center", marginTop:6, fontSize:11, color:"rgba(255,255,255,0.2)" }}></div>}
                    </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          );
        })()}

        {/* ── COUNTDOWN ── */}
        {tab==="countdown" && (
          <div style={{ textAlign:"center", padding:"20px 0" }}>
            <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.1em", color:"#e8edf3", textTransform:"uppercase", marginBottom:6 }}>{countdown.over ? "The Boys Are On The Tee" : "Making Waves, Going Nuclear In"}</div>
            {!countdown.over && (
              <div style={{ fontSize:12, color:"rgba(255,255,255,0.25)", marginBottom:12 }}>{meta?.date||"August 13, 2026"} · {meta?.startTime||"10:00"}</div>
            )}
            {(meta?.course || meta?.location) && (
              <div style={{ marginBottom:28, fontSize:13, color:"rgba(255,255,255,0.45)" }}>
                {meta?.course && <div style={{ fontWeight:700, color:"rgba(255,255,255,0.65)" }}>⛳ {meta.course}</div>}
                {meta?.location && <div style={{ marginTop:2 }}>📍 {meta.location}</div>}
              </div>
            )}
            {!countdown.over && (
              <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:10, marginBottom:48 }}>
                {[["days","DAYS"],["hours","HRS"],["minutes","MIN"],["seconds","SEC"]].map(([k,label])=>(
                  <div key={k} className="card" style={{ padding:"18px 6px", borderColor:k==="seconds"?"rgba(255,69,0,0.3)":undefined }}>
                    <div style={{ fontSize:"clamp(28px,8vw,46px)", fontWeight:900, color:k==="seconds"?"#ff4500":"#e8edf3", lineHeight:1 }}>{String(countdown[k]??0).padStart(2,"0")}</div>
                    <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", letterSpacing:"0.12em", marginTop:4 }}>{label}</div>
                  </div>
                ))}
              </div>
            )}
            {meta?.itsTimeImage && (
              <img src={meta.itsTimeImage} alt="Tournament" style={{ display:"block", margin:"24px auto 32px", maxWidth:"min(100%,340px)", height:"auto", borderRadius:16 }}/>
            )}
            <WeatherWidget location={meta?.weatherLocation || meta?.location} tournamentDate={meta?.date}/>

          </div>
        )}

        {/* ── SCHEDULE ── */}
        {tab==="schedule" && (
          <div>
            {/* Accommodations - top of schedule */}
            {(meta?.accommodation?.address||meta?.accommodation?.link||meta?.accommodation?.notes)&&(
              <div className="card" style={{ marginBottom:16, padding:16 }}>
                <div style={{ fontSize:15, fontWeight:800, marginBottom:10 }}>🏠 Accommodations</div>
                {meta.accommodation.address&&<div style={{ fontSize:13, color:"rgba(255,255,255,0.7)", marginBottom:6 }}>📍 {meta.accommodation.address}</div>}
                {meta.accommodation.link&&<a href={meta.accommodation.link} target="_blank" rel="noopener noreferrer"
                  style={{ display:"block", fontSize:13, color:"#4ade80", marginBottom:6, wordBreak:"break-all" }}>🔗 View on Airbnb</a>}
                {meta.accommodation.notes&&<div style={{ fontSize:12, color:"rgba(255,255,255,0.45)", whiteSpace:"pre-line", marginTop:6, lineHeight:1.6 }}>{meta.accommodation.notes}</div>}
              </div>
            )}
            <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:8 }}>Tournament Schedule</div>
            {meta?.location&&<div style={{ fontSize:13, color:"rgba(255,255,255,0.4)", marginBottom:20 }}>📍 {meta.location}</div>}
            {(() => {
              const parseTime = t => { if(!t) return 0; const m=t.match(/(\d+):(\d+)\s*(AM|PM)?/i); if(!m) return 0; let h=parseInt(m[1]),min=parseInt(m[2]); const p=(m[3]||"").toUpperCase(); if(p==="PM"&&h!==12)h+=12; if(p==="AM"&&h===12)h=0; return h*60+min; };
              const seen = [...new Set(schedule.map(s=>s.day))];
              const ordered = (meta?.scheduleDays||[]).filter(d=>seen.includes(d));
              const days = [...ordered, ...seen.filter(d=>!ordered.includes(d))];
              return days.map(day=>{
                const items = [...schedule.filter(s=>s.day===day)].sort((a,b)=>parseTime(a.time)-parseTime(b.time));
                if(!items.length) return null;
                return (
                  <div key={day} style={{ marginBottom:20 }}>
                    <div style={{ fontSize:12, fontWeight:700, letterSpacing:"0.14em", color:"rgba(255,255,255,0.35)", textTransform:"uppercase", marginBottom:8 }}>{day}</div>
                    {items.map((s,i)=>(
                      <div key={i} className="card" style={{ padding:"12px 14px", display:"flex", alignItems:"center", gap:12, marginBottom:6 }}>
                        <div style={{ minWidth:68, fontSize:13, fontWeight:700, color:"#ff8c00" }}>{fmtTime(s.time)}</div>
                        <div style={{ width:1, height:24, background:"rgba(255,255,255,0.07)" }}/>
                        <div style={{ flex:1 }}>
                          <div style={{ fontSize:14, fontWeight:600 }}>{s.icon&&<span style={{ marginRight:5 }}>{s.icon}</span>}{s.event}</div>
                          {s.course&&<div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", marginTop:2 }}>📍 {s.course}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              });
            })()}
          </div>
        )}

        {/* ── COMPETITIONS ── */}
        {tab==="competitions" && (
          <div>
            <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:20 }}>Competitions</div>
            {(()=>{
              const sorted = [...competitions].sort((a,b)=>(a.order??0)-(b.order??0));
              const mainComps = sorted.filter(c=>c.section!=="side");
              const sideComps = sorted.filter(c=>c.section==="side");
              const renderComp = (c) => (
                <div key={c.id} className="card" style={{ padding:18, marginBottom:10 }}>
                  <div style={{ display:"flex", gap:12, alignItems:"center" }}>
                    <div style={{ fontSize:28 }}>{c.icon}</div>
                    <div style={{ flex:1 }}>
                      <div style={{ fontSize:17, fontWeight:800, marginBottom:4 }}>{c.name}</div>
                      {c.desc&&<div style={{ fontSize:13, color:"rgba(255,255,255,0.4)" }}>{c.desc}</div>}
                      {c.detail&&<div style={{ fontSize:12, color:"rgba(255,255,255,0.3)", marginTop:4 }}>{c.detail}</div>}
                    </div>
                  </div>
                </div>
              );
              return (<>
                {mainComps.length>0&&<>
                  <div style={{fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"rgba(74,222,128,0.7)",marginBottom:10}}>⭐ Main Events</div>
                  {mainComps.map(c=>renderComp(c))}
                </>}
                {sideComps.length>0&&<>
                  <div style={{fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"rgba(255,255,255,0.35)",marginBottom:10,marginTop:mainComps.length?20:0}}>🎪 Side Competitions</div>
                  {sideComps.map(c=>renderComp(c))}
                </>}
              </>);
            })()}
          </div>
        )}

        {/* ── PLAYERS ── */}
        {tab==="players" && (
          <div>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:6 }}>
              <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase" }}>Player Profiles</div>
              <select value={playersSort||"alpha"} onChange={e=>setPlayersSort(e.target.value)}
                style={{ background:"#1a2235", border:"1px solid rgba(255,255,255,0.2)", borderRadius:6, color:"#e8edf3", fontFamily:"inherit", fontSize:11, padding:"4px 6px" }}>
                <option value="alpha">A–Z</option>
                <option value="hcp">By HCP</option>
              </select>
            </div>
            <div style={{ fontSize:12, color:"rgba(255,255,255,0.3)", marginBottom:20 }}>Tap any player to see their full profile</div>
            <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
              {[...roster].sort((a,b)=>{
                if((playersSort||"alpha")==="hcp"){
                  const ha=parseFloat(a.handicap)||99, hb=parseFloat(b.handicap)||99;
                  return ha-hb;
                }
                return a.name.localeCompare(b.name);
              }).map(p=>{
                const team = teamAssign[p.name]==="tbd" ? null : teamAssign[p.name];
                const tc = team ? TEAMS[team] : null;
                const at = allTimeStats[p.name];
                return (
                  <div key={p.id||p.name} className="card" style={{ padding:"12px 14px", cursor:"pointer" }} onClick={()=>setSelectedPlayer({...p, team})}>
                    <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                      {p.photoURL
                        ? <img src={p.photoURL} alt={p.name} style={{ width:46, height:46, borderRadius:"50%", objectFit:"cover", border:"2px solid rgba(255,255,255,0.12)" }}/>
                        : <div style={{ width:46, height:46, borderRadius:"50%", background:"rgba(255,255,255,0.06)", border:"2px solid rgba(255,255,255,0.1)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:18, fontWeight:800, color:"rgba(255,255,255,0.3)" }}>{p.name?.[0]}</div>
                      }
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:15, fontWeight:700 }}>{p.name}</div>
                        <div style={{ fontSize:11, color:"rgba(255,255,255,0.35)", marginTop:2 }}>
                          {p.handicap!=null&&p.handicap!==""&&<span>HCP {p.handicap}</span>}
                          {p.hometown&&<span>{p.handicap!=null&&p.handicap!==""?" · ":""}{p.hometown}</span>}
                        </div>
                        {tc&&<div style={{ fontSize:10, color:tc.color, marginTop:2 }}>{tc.emoji} {tc.name} {currentYear}</div>}
                      </div>
                      {at&&at.totalMatches>0&&(
                        <div style={{ textAlign:"right" }}>
                          <div style={{ fontSize:14, fontWeight:800, color:"#ff8c00" }}>{at.ptsWinPct}%</div>
                          <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)" }}>all-time</div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── HISTORY ── */}
        {tab==="history" && (
          <div>
            <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:8 }}>Tournament History</div>
            {/* Series record */}
            <div style={{ marginBottom:20, display:"grid", gridTemplateColumns:"1fr auto 1fr", gap:10 }}>
              <div className="card nuke-card" style={{ padding:"16px 12px", textAlign:"center" }}>
                <div style={{ fontSize:11, fontWeight:700, color:"rgba(255,69,0,0.7)", letterSpacing:"0.1em" }}>THE NUKES</div>
                <div style={{ fontSize:48, lineHeight:1, marginTop:4 }}>☢️</div>
                <div style={{ fontSize:42, fontWeight:900, color:"#ff4500", lineHeight:1, marginTop:6 }}>{nukeWins}</div>
                <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", marginTop:2 }}>Championship{nukeWins!==1?"s":""}</div>
              </div>
              <div style={{ display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:4 }}>
                <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,0.2)", letterSpacing:"0.12em" }}>ALL</div>
                <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,0.2)", letterSpacing:"0.12em" }}>TIME</div>
              </div>
              <div className="card whale-card" style={{ padding:"16px 12px", textAlign:"center" }}>
                <div style={{ fontSize:11, fontWeight:700, color:"rgba(0,170,255,0.7)", letterSpacing:"0.1em" }}>THE WHALES</div>
                <div style={{ fontSize:48, lineHeight:1, marginTop:4 }}>🐋</div>
                <div style={{ fontSize:42, fontWeight:900, color:"#00aaff", lineHeight:1, marginTop:6 }}>{whaleWins}</div>
                <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", marginTop:2 }}>Championship{whaleWins!==1?"s":""}</div>
              </div>
            </div>

            {[...history].sort((a,b)=>b.year-a.year).map(h=>{
              const isNuke=h.winner==="THE NUKES";
              const isWhale=h.winner==="THE WHALES";
              const isTBD=!h.winner||h.winner==="TBD";
              const isExp=expandedHistory===h.id;
              const matchCount=(h.matches||[]).filter(m=>m.type!=="heading"&&m.winner).length;
              // Compute pts live from matches so edits reflect immediately
              const computedNukePts = (h.matches||[]).filter(m=>m.type!=="heading"&&m.winner).reduce((sum,m)=>{
                const pts=Number(m.pointsWorth)||0;
                if(m.winner==="nukes") return sum+pts;
                if(m.winner==="tie") return sum+pts/2;
                return sum;
              },0);
              const computedWhalePts = (h.matches||[]).filter(m=>m.type!=="heading"&&m.winner).reduce((sum,m)=>{
                const pts=Number(m.pointsWorth)||0;
                if(m.winner==="whales") return sum+pts;
                if(m.winner==="tie") return sum+pts/2;
                return sum;
              },0);
              const nukePts = matchCount>0 ? computedNukePts : (h.nukes_pts??0);
              const whalePts = matchCount>0 ? computedWhalePts : (h.whales_pts??0);
              return (
                <div key={h.id} style={{ marginBottom:10 }}>
                  {/* Year header - always visible */}
                  <div style={{ background:isNuke?"rgba(255,69,0,0.08)":isWhale?"rgba(0,170,255,0.06)":"rgba(255,255,255,0.04)", border:`1px solid ${isNuke?"rgba(255,69,0,0.25)":isWhale?"rgba(0,170,255,0.2)":"rgba(255,255,255,0.1)"}`, borderRadius:isExp?"12px 12px 0 0":"12px", padding:"14px 16px", cursor:"pointer" }} onClick={()=>setExpandedHistory(isExp?null:h.id)}>
                    <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                      <div style={{ fontSize:28, fontWeight:900, color:"rgba(255,255,255,0.1)", minWidth:52, lineHeight:1 }}>{h.year}</div>
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:16, fontWeight:800, color:isNuke?"#ff4500":isWhale?"#00aaff":"rgba(255,255,255,0.4)" }}>{isNuke?"☢️ ":isWhale?"🐋 ":"⏳ "}{isTBD?"In Progress":h.winner}</div>
                        <div style={{ display:"flex", gap:8, marginTop:3, flexWrap:"wrap" }}>
                          <span style={{ fontSize:12, color:"rgba(255,69,0,0.7)" }}>{nukePts}</span>
                          <span style={{ fontSize:12, color:"rgba(255,255,255,0.2)" }}>–</span>
                          <span style={{ fontSize:12, color:"rgba(0,170,255,0.7)" }}>{whalePts}</span>
                          {matchCount>0&&<span style={{ fontSize:11, color:"rgba(255,255,255,0.25)" }}>· {matchCount} matches</span>}
                        </div>
                        {(h.course||h.location)&&(
                          <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginTop:4 }}>
                            {h.course&&<span>⛳ {h.course}</span>}
                            {h.course&&h.location&&<span style={{ margin:"0 6px", opacity:0.4 }}>·</span>}
                            {h.location&&<span>📍 {h.location}</span>}
                          </div>
                        )}
                        {(h.nukes_captain||h.whales_captain)&&(
                          <div style={{ display:"flex", gap:8, marginTop:5, flexWrap:"wrap" }}>
                            {h.nukes_captain&&<span style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:11, color:"rgba(255,255,255,0.7)" }}>
                              <span style={{ background:"#ff4500", color:"#fff", fontWeight:900, fontSize:10, padding:"1px 6px", borderRadius:10, letterSpacing:"0.05em" }}>C</span>
                              {h.nukes_captain}
                            </span>}
                            {h.whales_captain&&<span style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:11, color:"rgba(255,255,255,0.7)" }}>
                              <span style={{ background:"#00aaff", color:"#fff", fontWeight:900, fontSize:10, padding:"1px 6px", borderRadius:10, letterSpacing:"0.05em" }}>C</span>
                              {h.whales_captain}
                            </span>}
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize:13, color:"rgba(255,255,255,0.3)" }}>{isExp?"▲":"▼"}</div>
                    </div>
                    {h.reviewUnlocked && (
                      <div style={{ marginTop:10 }} onClick={e=>e.stopPropagation()}>
                        <button onClick={()=>setShowReview(h.id)}
                          style={{ width:"100%", padding:"8px", background:"linear-gradient(135deg,rgba(255,200,0,0.12),rgba(255,140,0,0.08))", border:"1px solid rgba(255,200,0,0.25)", borderRadius:8, color:"#ffd700", fontFamily:"inherit", fontSize:12, fontWeight:800, cursor:"pointer" }}>
                          🏆 {h.year} Year in Review
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Expanded content */}
                  {isExp&&(
                    <div style={{ border:`1px solid ${isNuke?"rgba(255,69,0,0.2)":isWhale?"rgba(0,170,255,0.15)":"rgba(255,255,255,0.08)"}`, borderTop:"none", borderRadius:"0 0 12px 12px", overflow:"hidden" }}>

                      {/* Notes */}
                      {h.notes&&<div style={{ padding:"10px 16px", background:"rgba(255,255,255,0.02)", borderBottom:"1px solid rgba(255,255,255,0.06)", fontSize:13, color:"rgba(255,255,255,0.4)", fontStyle:"italic" }}>{h.notes}</div>}

                      {/* Superlatives */}
                      {(h.superlatives||[]).length>0&&(
                        <div style={{ padding:"12px 16px", background:"rgba(255,200,0,0.04)", borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
                          <div style={{ fontSize:11, color:"rgba(255,200,0,0.6)", letterSpacing:"0.08em", textTransform:"uppercase", marginBottom:8 }}>🏅 Awards</div>
                          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                            {h.superlatives.map((sup,si)=>(
                              <div key={si} style={{ fontSize:12, padding:"3px 10px", borderRadius:20, background:"rgba(255,200,0,0.1)", border:"1px solid rgba(255,200,0,0.2)", color:"rgba(255,220,0,0.8)" }}>🏅 {sup.title}: <strong>{sup.player}</strong></div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Matches */}
                      {matchCount>0&&(
                        <div style={{ padding:"14px 16px", background:"rgba(0,0,0,0.2)" }}>
                          <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:12 }}>⚔️ Match Results</div>
                          {(()=>{
                            // Group scramble rows, show rest individually
                            const matches = h.matches || [];
                            const rendered = [];
                            const usedIdx = new Set();
                            matches.forEach((m,mi)=>{
                              if(usedIdx.has(mi)) return;
                              if(m.scrambleGroup){
                                const grp = matches.map((mm,mmi)=>({mm,mmi})).filter(({mm})=>mm.scrambleGroup===m.scrambleGroup);
                                grp.forEach(({mmi})=>usedIdx.add(mmi));
                                rendered.push({type:"scramble",grp});
                              } else {
                                usedIdx.add(mi);
                                rendered.push({type:"match",m,mi});
                              }
                            });
                            return rendered.map((item,ii)=>(
                            <div key={ii}>
                              {item.type==="match"&&(()=>{const m=item.m;return(
                              <div>
                                {m.type==="heading"&&(
                                  <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:12, marginBottom:8 }}>
                                    <div style={{ fontSize:13, fontWeight:800, color:"rgba(255,255,255,0.55)", letterSpacing:"0.06em", textTransform:"uppercase" }}>{m.label}</div>
                                    <div style={{ flex:1, height:1, background:"rgba(255,255,255,0.08)" }}/>
                                  </div>
                                )}
                                {m.type!=="heading"&&(
                                  <div style={{ background:"rgba(255,255,255,0.03)", border:`1px solid ${m.winner==="nukes"?"rgba(255,69,0,0.2)":m.winner==="whales"?"rgba(0,170,255,0.2)":m.winner==="tie"?"rgba(255,200,0,0.15)":"rgba(255,255,255,0.05)"}`, borderRadius:10, padding:"11px 12px", marginBottom:8 }}>
                                    {m.roundName&&<div style={{ fontSize:14, fontWeight:700, color:"rgba(255,200,0,0.8)", marginBottom:10 }}>🏅 {m.roundName}{m.pointsWorth?` · ${m.pointsWorth} pts`:""}</div>}
                                    <div style={{ display:"grid", gridTemplateColumns:"1fr auto 1fr", gap:8, alignItems:"center" }}>
                                      <div style={{ background:m.winner==="nukes"?"rgba(255,69,0,0.12)":"rgba(255,69,0,0.04)", borderRadius:8, padding:"8px", textAlign:"center" }}>
                                        <div style={{ fontSize:14, marginBottom:2 }}>☢️</div>
                                        {(m.nukes||[]).filter(Boolean).map((n,ni)=><div key={ni} style={{ fontSize:13, fontWeight:700, color:m.winner==="nukes"?"#ff4500":"rgba(255,255,255,0.65)", lineHeight:1.3 }}>{n}</div>)}
                                        {m.winner==="nukes"&&<div style={{ fontSize:10, color:"#ff4500", marginTop:5 }}>✓ WIN</div>}
                                        {m.winner==="tie"&&<div style={{ fontSize:10, color:"#ffd700", marginTop:5 }}>TIE</div>}
                                      </div>
                                      <div style={{ fontSize:10, fontWeight:900, color:"rgba(255,255,255,0.12)", textAlign:"center" }}>VS</div>
                                      <div style={{ background:m.winner==="whales"?"rgba(0,170,255,0.12)":"rgba(0,170,255,0.04)", borderRadius:8, padding:"8px", textAlign:"center" }}>
                                        <div style={{ fontSize:14, marginBottom:2 }}>🐋</div>
                                        {(m.whales||[]).filter(Boolean).map((n,ni)=><div key={ni} style={{ fontSize:13, fontWeight:700, color:m.winner==="whales"?"#00aaff":"rgba(255,255,255,0.65)", lineHeight:1.3 }}>{n}</div>)}
                                        {m.winner==="whales"&&<div style={{ fontSize:10, color:"#00aaff", marginTop:5 }}>✓ WIN</div>}
                                        {m.winner==="tie"&&<div style={{ fontSize:10, color:"#ffd700", marginTop:5 }}>TIE</div>}
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                              );})()}
                              {item.type==="scramble"&&(()=>{
                                const firstM = item.grp[0].mm;
                                return (
                                  <div style={{ background:"rgba(255,200,0,0.04)", border:"1px solid rgba(255,200,0,0.15)", borderRadius:10, padding:"11px 12px", marginBottom:8 }}>
                                    <div style={{ fontSize:14, fontWeight:700, color:"rgba(255,200,0,0.8)", marginBottom:8 }}>🏌️ 9-9-18 Scramble</div>
                                    <div style={{ display:"grid", gridTemplateColumns:"1fr auto 1fr", gap:8, alignItems:"center", marginBottom:8 }}>
                                      <div style={{ textAlign:"center" }}>
                                        {(firstM.nukes||[]).filter(Boolean).map((n,ni)=><div key={ni} style={{ fontSize:13, fontWeight:700, color:"#ff4500" }}>{n}</div>)}
                                      </div>
                                      <div style={{ fontSize:10, color:"rgba(255,255,255,0.2)", textAlign:"center" }}>vs</div>
                                      <div style={{ textAlign:"center" }}>
                                        {(firstM.whales||[]).filter(Boolean).map((n,ni)=><div key={ni} style={{ fontSize:13, fontWeight:700, color:"#00aaff" }}>{n}</div>)}
                                      </div>
                                    </div>
                                    {item.grp.map(({mm,mmi})=>{
                                      const lbl=mm.subLabel||mm.roundName||`Match ${mmi+1}`;
                                      const pts=Number(mm.pointsWorth)||0;
                                      const rowBg=mm.winner==="nukes"?"rgba(255,69,0,0.1)":mm.winner==="whales"?"rgba(0,170,255,0.1)":mm.winner==="tie"?"rgba(255,200,0,0.08)":"rgba(255,255,255,0.03)";
                                      const winColor=mm.winner==="nukes"?"#ff4500":mm.winner==="whales"?"#00aaff":mm.winner==="tie"?"#ffd700":"rgba(255,255,255,0.3)";
                                      const winLabel=mm.winner==="nukes"?"☢️ Nukes":mm.winner==="whales"?"🐋 Whales":mm.winner==="tie"?"🤝 Tie":"Pending";
                                      return (
                                        <div key={mmi} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"5px 8px", background:rowBg, borderRadius:6, marginBottom:3 }}>
                                          <span style={{ fontSize:11, color:"rgba(255,255,255,0.55)", fontWeight:600 }}>{lbl}</span>
                                          <span style={{ fontSize:11, fontWeight:700, color:winColor }}>{winLabel}</span>
                                          <span style={{ fontSize:10, color:"rgba(255,255,255,0.3)" }}>{pts}pts</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              })()}
                            </div>
                            ));
                          })()}
                        </div>
                      )}

                      {matchCount===0&&<div style={{ padding:"20px", textAlign:"center", fontSize:13, color:"rgba(255,255,255,0.2)" }}>No match data entered yet</div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {tab==="media" && <MediaGallery/>}
{tab==="hole" && (() => {
          const ledger = holePool?.find(h=>h.id==="ledger");
          const yearEntries = ledger?.yearEntries || [];
          const winners = ledger?.winners || [];

          // Vesting-by-tenure: each year is a layer (players that year × buy-in). A win
          // consumes the winner's opted-in years; those roll out of the pool for good.
          const layerOf = (e) => (e.optedIn||[]).length * Number(e.buyIn||0);
          const consumedYears = new Set(winners.flatMap(w=>(w.yearsWon||[]).map(Number)));
          const isConsumed = (yr) => consumedYears.has(Number(yr));
          const totalContributed = yearEntries.reduce((s,e)=>s+layerOf(e),0);
          const totalPaidOut = winners.reduce((s,w)=>s+Number(w.amount||0),0);
          const runningTotal = totalContributed - totalPaidOut;

          const couldWin = (name) => yearEntries.filter(e=>(e.optedIn||[]).includes(name)&&!isConsumed(e.year)).reduce((s,e)=>s+layerOf(e),0);
          const boughtIn = (name) => yearEntries.filter(e=>(e.optedIn||[]).includes(name)).reduce((s,e)=>s+Number(e.buyIn||0),0);

          const players = [...new Set(yearEntries.flatMap(e=>e.optedIn||[]))]
            .map(name=>({
              name,
              boughtIn: boughtIn(name),
              couldWin: couldWin(name),
              years: [...yearEntries].sort((a,b)=>Number(a.year)-Number(b.year))
                .filter(e=>(e.optedIn||[]).includes(name))
                .map(e=>({ year:e.year, buyIn:Number(e.buyIn||0), won:isConsumed(e.year) })),
            }))
            .sort((a,b)=> b.couldWin-a.couldWin || b.boughtIn-a.boughtIn || a.name.localeCompare(b.name));

          return (
            <div>
              <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:8 }}>⛳ Hole-in-One Pool</div>
              <div style={{ fontSize:13, color:"rgba(255,255,255,0.4)", marginBottom:20 }}>{meta?.holePoolDescription||"Rolls over every year — hit a hole-in-one and you win the pot from every year you've opted into."}</div>

              {/* Big green total */}
              <div className="card" style={{ padding:"28px 20px", marginBottom:20, textAlign:"center", background:"rgba(74,222,128,0.06)", borderColor:"rgba(74,222,128,0.25)" }}>
                <div style={{ fontSize:15, color:"rgba(255,255,255,0.4)", letterSpacing:"0.12em", textTransform:"uppercase", marginBottom:10 }}>Current Pool</div>
                <div style={{ fontSize:64, fontWeight:900, color:"#4ade80", lineHeight:1 }}>💰 ${Math.round(runningTotal)}</div>
                <div style={{ fontSize:13, color:"rgba(255,255,255,0.3)", marginTop:10 }}>
                  ${Math.round(totalContributed)} total contributed · ${Math.round(totalPaidOut)} paid out
                </div>
              </div>

              {/* Past winners */}
              {winners.length>0&&(
                <div style={{ marginBottom:20 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:"rgba(255,255,255,0.4)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:10 }}>🏆 Past Winners</div>
                  {[...winners].reverse().map((w,i)=>(
                    <div key={i} className="card" style={{ padding:"12px 14px", display:"flex", alignItems:"center", gap:12, marginBottom:8 }}>
                      <div style={{ fontSize:24 }}>⛳</div>
                      <div style={{ flex:1 }}>
                        <div style={{ fontWeight:800, fontSize:15 }}>{w.name}</div>
                        <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)" }}>{w.year}{w.date?` · ${new Date(w.date).toLocaleDateString()}`:""}</div>
                      </div>
                      <div style={{ fontSize:22, fontWeight:900, color:"#ffd700" }}>${Math.round(w.amount||0)}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Individual ledger — what each player put in and could win */}
              {players.length>0&&(
                <div style={{ marginBottom:20 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:"rgba(74,222,128,0.7)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:6 }}>💵 Individual Ledger</div>
                  <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginBottom:12 }}>What each player has put in, and what they'd win by acing — the full pot from every year they've opted into.</div>
                  {players.map(p=>{
                    const person = roster.find(r=>r.name===p.name);
                    return (
                      <div key={p.name} className="card" style={{ padding:"12px 14px", marginBottom:8, borderColor:"rgba(74,222,128,0.12)", background:"rgba(74,222,128,0.03)" }}>
                        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                          {person?.photoURL?<img src={person.photoURL} alt={p.name} style={{ width:36, height:36, borderRadius:"50%", objectFit:"cover" }}/>:<div style={{ width:36, height:36, borderRadius:"50%", background:"rgba(255,255,255,0.06)", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:800, fontSize:15 }}>{p.name?.[0]}</div>}
                          <div style={{ flex:1 }}>
                            <div style={{ fontWeight:700, fontSize:14 }}>{p.name}</div>
                            <div style={{ fontSize:11, color:"rgba(255,255,255,0.35)", marginTop:2 }}>
                              {p.years.map(yl=>(
                                <span key={yl.year} style={{ marginRight:8, textDecoration:yl.won?"line-through":"none", opacity:yl.won?0.5:1 }}>
                                  {yl.year}: ${yl.buyIn}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div style={{ textAlign:"right", marginRight:6 }}>
                            <div style={{ fontSize:13, fontWeight:700, color:"rgba(255,255,255,0.5)" }}>${p.boughtIn}</div>
                            <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)" }}>bought in</div>
                          </div>
                          <div style={{ textAlign:"right" }}>
                            <div style={{ fontSize:18, fontWeight:900, color:"#4ade80" }}>${Math.round(p.couldWin)}</div>
                            <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)" }}>could win</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {/* Total row */}
                  <div style={{ display:"flex", justifyContent:"space-between", padding:"10px 14px", borderTop:"1px solid rgba(255,255,255,0.07)", marginTop:4 }}>
                    <div style={{ fontSize:13, fontWeight:700, color:"rgba(255,255,255,0.5)" }}>{players.length} players · pool outstanding</div>
                    <div style={{ fontSize:15, fontWeight:900, color:"#4ade80" }}>${Math.round(runningTotal)}</div>
                  </div>
                </div>
              )}


            </div>
          );
        })()}

        {/* ── SUPERLATIVES ── */}
        {tab==="superlatives" && (
          <div>
            <SuperlativesTab meta={meta} roster={roster} votes={votes} drafts={drafts}/>
            {/* Hall of Fame — past superlative winners by category */}
            {(()=>{
              const byCategory = {};
              history.forEach(h => {
                (h.superlatives||[]).forEach(sup => {
                  if (!sup.title || !sup.player) return;
                  if (!byCategory[sup.title]) byCategory[sup.title] = [];
                  byCategory[sup.title].push({ year: h.year, player: sup.player });
                });
              });
              const cats = Object.keys(byCategory).sort();
              if (!cats.length) return null;
              cats.forEach(c => byCategory[c].sort((a,b)=>Number(b.year)-Number(a.year)));
              return (
                <div style={{ marginTop:28 }}>
                  <div style={{ fontSize:18, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:4 }}>🏛️ Hall of Fame</div>
                  <div style={{ fontSize:12, color:"rgba(255,255,255,0.35)", marginBottom:14 }}>Past superlative winners through the years</div>
                  {cats.map(cat => (
                    <div key={cat} className="card" style={{ padding:"12px 14px", marginBottom:8 }}>
                      <div style={{ fontSize:13, fontWeight:800, color:"#ffd700", marginBottom:8 }}>🏅 {cat}</div>
                      {byCategory[cat].map((e,ei)=>{
                        const p = roster.find(r=>r.name===e.player);
                        return (
                          <div key={ei} style={{ display:"flex", alignItems:"center", gap:8, marginBottom:ei<byCategory[cat].length-1?6:0 }}>
                            <span style={{ fontSize:11, color:"rgba(255,255,255,0.3)", width:34, flexShrink:0 }}>{e.year}</span>
                            {p?.photoURL
                              ? <img src={p.photoURL} alt={e.player} style={{ width:22, height:22, borderRadius:"50%", objectFit:"cover", flexShrink:0 }}/>
                              : <div style={{ width:22, height:22, borderRadius:"50%", background:"rgba(255,255,255,0.08)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:10, fontWeight:800, flexShrink:0 }}>{e.player?.[0]}</div>}
                            <span style={{ fontSize:13, fontWeight:600, color:"rgba(255,255,255,0.75)" }}>{e.player}</span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        )}

                {tab==="rules" && (
          <div>
            <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", marginBottom:20 }}>Rules & Format</div>
            {rules.map((r,i)=>(
              <div key={r.id} className="card" style={{ padding:"14px 16px", marginBottom:8 }}>
                <div style={{ fontSize:13, fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase", color:i%2===0?"#ff8c00":"#00aaff", marginBottom:6 }}>{r.title}</div>
                <div style={{ fontSize:13, color:"rgba(255,255,255,0.5)", lineHeight:1.65, fontFamily:"'Barlow',sans-serif" }}>
                  {(r.body||"").split("\n").map((line,li)=>{
                    const isBullet = line.trimStart().startsWith("-") || line.trimStart().startsWith("•");
                    const text = isBullet ? line.trimStart().replace(/^[-•]\s*/,"") : line;
                    if (!text.trim()) return <div key={li} style={{ height:"0.5em" }}/>;
                    return (
                      <div key={li} style={{ display:"flex", gap:8, marginBottom:2 }}>
                        {isBullet&&<span style={{ color:"rgba(255,255,255,0.3)", flexShrink:0, marginTop:2 }}>•</span>}
                        <span>{text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab==="mockdraft" && (
          <MockDraftErrorBoundary>
          <MockDraftTab roster={roster} competitions={competitions} meta={meta} history={history} rounds={rounds} getHandicap={n=>{const p=roster.find(r=>r.name===n);const h=parseFloat(p?.handicap);if(!h||isNaN(h)||h<=1)return 27;if(h>50)return 36;return h;}}/>
          </MockDraftErrorBoundary>
        )}
      </div>

      {/* Player profile modal */}
      {selectedPlayer && (
        <div className="player-modal-backdrop" onClick={()=>setSelectedPlayer(null)}>
          <div className="player-modal" onClick={e=>e.stopPropagation()}>
            {/* Header */}
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:16 }}>
              <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", letterSpacing:"0.1em" }}>PLAYER PROFILE</div>
              <button onClick={()=>setSelectedPlayer(null)} style={{ background:"none", border:"none", color:"rgba(255,255,255,0.4)", fontSize:20, cursor:"pointer", lineHeight:1 }}>✕</button>
            </div>

            {/* Photo + name */}
            <div style={{ display:"flex", gap:16, alignItems:"flex-start", marginBottom:20 }}>
              {selectedPlayer.photoURL
                ? <img src={selectedPlayer.photoURL} alt={selectedPlayer.name} style={{ width:80, height:80, borderRadius:"50%", objectFit:"cover", border:"2px solid rgba(255,255,255,0.15)", flexShrink:0 }}/>
                : <div style={{ width:80, height:80, borderRadius:"50%", background:"rgba(255,255,255,0.06)", border:"2px solid rgba(255,255,255,0.1)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:30, fontWeight:900, color:"rgba(255,255,255,0.25)", flexShrink:0 }}>{selectedPlayer.name?.[0]}</div>
              }
              <div style={{ flex:1 }}>
                <div style={{ fontSize:22, fontWeight:900, lineHeight:1.1 }}>{selectedPlayer.name}</div>
                {selectedPlayer.nickname&&<div style={{ fontSize:14, color:"rgba(255,255,255,0.45)", fontStyle:"italic", marginTop:2 }}>"{selectedPlayer.nickname}"</div>}
                {selectedPlayer.team&&selectedPlayer.team!=="tbd"&&TEAMS[selectedPlayer.team]&&(
                  <div style={{ fontSize:12, color:TEAMS[selectedPlayer.team].color, marginTop:4 }}>{TEAMS[selectedPlayer.team].emoji} {TEAMS[selectedPlayer.team].name} · {currentYear}</div>
                )}
                <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginTop:6 }}>
                  {selectedPlayer.hometown&&<span style={{ fontSize:12, color:"rgba(255,255,255,0.4)" }}>📍 {selectedPlayer.hometown}</span>}
                  {selectedPlayer.handicap!=null&&selectedPlayer.handicap!==""&&<span style={{ fontSize:12, color:"rgba(255,255,255,0.4)" }}>⛳ HCP {selectedPlayer.handicap}</span>}
                </div>
              </div>
            </div>

            {/* Bio */}
            {selectedPlayer.bio&&(
              <div style={{ fontSize:13, color:"rgba(255,255,255,0.5)", lineHeight:1.6, fontFamily:"'Barlow',sans-serif", marginBottom:14, padding:"11px 13px", background:"rgba(255,255,255,0.03)", borderRadius:10 }}>
                {selectedPlayer.bio}
              </div>
            )}

            {/* Golf profile fields */}
            {(selectedPlayer.favoriteClub||selectedPlayer.golferComparison||selectedPlayer.strengths||selectedPlayer.weaknesses)&&(
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:14 }}>
                {selectedPlayer.favoriteClub&&(
                  <div style={{ background:"rgba(255,255,255,0.03)", borderRadius:10, padding:"10px 12px" }}>
                    <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", letterSpacing:"0.08em", marginBottom:4 }}>FAVORITE CLUB</div>
                    <div style={{ fontSize:13, fontWeight:600, color:"#e8edf3" }}>🏌️ {selectedPlayer.favoriteClub}</div>
                  </div>
                )}
                {selectedPlayer.golferComparison&&(
                  <div style={{ background:"rgba(255,255,255,0.03)", borderRadius:10, padding:"10px 12px" }}>
                    <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", letterSpacing:"0.08em", marginBottom:4 }}>GOLFER COMPARISON</div>
                    <div style={{ fontSize:13, fontWeight:600, color:"#ffd700" }}>⭐ {selectedPlayer.golferComparison}</div>
                  </div>
                )}
                {selectedPlayer.strengths&&(
                  <div style={{ background:"rgba(74,222,128,0.06)", borderRadius:10, padding:"10px 12px" }}>
                    <div style={{ fontSize:10, color:"rgba(74,222,128,0.5)", letterSpacing:"0.08em", marginBottom:4 }}>STRENGTHS</div>
                    <div style={{ fontSize:13, color:"rgba(255,255,255,0.7)" }}>✅ {selectedPlayer.strengths}</div>
                  </div>
                )}
                {selectedPlayer.weaknesses&&(
                  <div style={{ background:"rgba(255,80,80,0.06)", borderRadius:10, padding:"10px 12px" }}>
                    <div style={{ fontSize:10, color:"rgba(255,80,80,0.5)", letterSpacing:"0.08em", marginBottom:4 }}>WEAKNESSES</div>
                    <div style={{ fontSize:13, color:"rgba(255,255,255,0.7)" }}>⚠️ {selectedPlayer.weaknesses}</div>
                  </div>
                )}
                {selectedPlayer.bestPartOfGame&&(
                  <div style={{ background:"rgba(74,222,128,0.06)", borderRadius:10, padding:"10px 12px", gridColumn:"1 / -1" }}>
                    <div style={{ fontSize:10, color:"rgba(74,222,128,0.5)", letterSpacing:"0.08em", marginBottom:4 }}>BEST PART OF GOLF GAME</div>
                    <div style={{ fontSize:13, color:"rgba(255,255,255,0.7)" }}>⛳ {selectedPlayer.bestPartOfGame}</div>
                  </div>
                )}
              </div>
            )}

            {/* All-time stats */}
            {(() => {
              const at = allTimeStats[selectedPlayer.name] || { ptsWon:0, ptsAvail:0, matchWins:0, matchLosses:0, matchTies:0 };
              const totalW = at.matchWins||0;
              const totalL = at.matchLosses||0;
              const totalT = at.matchTies||0;
              const totalM = totalW + totalL + totalT;
              const totalPtsWon = at.ptsWon||0;
              const totalPtsAvail = at.ptsAvail||0;
              if (totalM === 0 && totalPtsAvail === 0) return null;
              const pct = totalPtsAvail > 0 ? Math.round((totalPtsWon/totalPtsAvail)*100) : 0;
              const winPct = totalM > 0 ? Math.round((totalW/totalM)*100) : null;
              return (
                <div style={{ marginBottom:14 }}>
                  <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", letterSpacing:"0.08em", marginBottom:8 }}>ALL-TIME STATS</div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:8 }}>
                    <div style={{ background:"rgba(255,255,255,0.04)", borderRadius:10, padding:"10px 8px", textAlign:"center" }}>
                      <div style={{ fontSize:20, fontWeight:800, color:"#ffd700" }}>{pct}%</div>
                      <div style={{ fontSize:10, color:"rgba(255,255,255,0.35)", marginTop:3 }}>PTS WIN%</div>
                    </div>
                    <div style={{ background:"rgba(255,255,255,0.04)", borderRadius:10, padding:"10px 8px", textAlign:"center" }}>
                      <div style={{ fontSize:20, fontWeight:800, color:"#4ade80" }}>{winPct!==null?winPct+"%":"—"}</div>
                      <div style={{ fontSize:10, color:"rgba(255,255,255,0.35)", marginTop:3 }}>WIN%</div>
                    </div>
                    <div style={{ background:"rgba(255,255,255,0.04)", borderRadius:10, padding:"10px 8px", textAlign:"center" }}>
                      <div style={{ fontSize:13, fontWeight:800, lineHeight:1.4 }}>
                        <span style={{ color:"#4ade80" }}>{totalW}W</span>{" "}
                        <span style={{ color:"#ffd700" }}>{totalT}T</span>{" "}
                        <span style={{ color:"#ff5555" }}>{totalL}L</span>
                      </div>
                      <div style={{ fontSize:10, color:"rgba(255,255,255,0.35)", marginTop:3 }}>RECORD</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Titles Won + Tournament appearances */}
            {(() => {
              const appearances = history.filter(h => (h.matches||[]).some(m=>m.type!=="heading"&&[...(m.nukes||[]),...(m.whales||[])].includes(selectedPlayer.name))).sort((a,b)=>b.year-a.year);
              const titles = history.filter(h => {
                const draft = drafts.find(d=>String(d.year)===String(h.year));
                const assign = draft?.assignments || {};
                const playerTeam = assign[selectedPlayer.name];
                return playerTeam && h.winner === (playerTeam==="nukes"?"THE NUKES":"THE WHALES");
              });
              // Awards from superlatives across all years
              const awards = [];
              history.forEach(h => {
                (h.superlatives||[]).forEach(sup => {
                  if (sup.player === selectedPlayer.name) {
                    awards.push({ year: h.year, title: sup.title });
                  }
                });
              });
              awards.sort((a,b)=>b.year-a.year);
              // Hole-in-one wins
              const ledger = holePool?.find(h=>h.id==="ledger");
              const holeWins = (ledger?.winners||[]).filter(w=>w.name===selectedPlayer.name).sort((a,b)=>b.year-a.year);
              return (
                <div>
                  {holeWins.length>0&&(
                    <div style={{ marginBottom:14 }}>
                      <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginBottom:8, letterSpacing:"0.08em" }}>⛳ HOLE-IN-ONE ({holeWins.length})</div>
                      <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                        {holeWins.map((w,i)=>(
                          <div key={i} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(74,222,128,0.06)", border:"1px solid rgba(74,222,128,0.2)", borderRadius:8, padding:"7px 12px" }}>
                            <span style={{ fontSize:14 }}>⛳</span>
                            <span style={{ fontSize:13, color:"#4ade80", fontWeight:700, flex:1 }}>Hole-in-One — ${Math.round(w.amount||0)}</span>
                            <span style={{ fontSize:11, color:"rgba(255,255,255,0.35)" }}>{w.year}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {titles.length>0&&(
                    <div style={{ marginBottom:14 }}>
                      <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginBottom:8, letterSpacing:"0.08em" }}>🏆 TITLES WON ({titles.length})</div>
                      <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                        {titles.map(t=><span key={t.id} style={{ fontSize:12, padding:"3px 10px", borderRadius:20, background:"rgba(255,200,0,0.12)", border:"1px solid rgba(255,200,0,0.25)", color:"#ffd700", fontWeight:700 }}>🏆 {t.year}</span>)}
                      </div>
                    </div>
                  )}
                  {awards.length>0&&(
                    <div style={{ marginBottom:14 }}>
                      <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginBottom:8, letterSpacing:"0.08em" }}>🏅 AWARDS ({awards.length})</div>
                      <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                        {awards.map((a,i)=>(
                          <div key={i} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,200,0,0.06)", border:"1px solid rgba(255,200,0,0.15)", borderRadius:8, padding:"7px 12px" }}>
                            <span style={{ fontSize:13, color:"#ffd700", fontWeight:700, flex:1 }}>🏅 {a.title}</span>
                            <span style={{ fontSize:11, color:"rgba(255,255,255,0.35)" }}>{a.year}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {appearances.length>0&&(
                    <div>
                      <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginBottom:8, letterSpacing:"0.08em" }}>TOURNAMENT APPEARANCES</div>
                      <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                        {appearances.map(h=>{
                          const isCap=h.nukes_captain===selectedPlayer.name||h.whales_captain===selectedPlayer.name;
                          return <span key={h.id} style={{ fontSize:12, padding:"3px 10px", borderRadius:20, background:"rgba(255,255,255,0.07)", color:"rgba(255,255,255,0.55)", display:"inline-flex", alignItems:"center", gap:3 }}>
                            {h.year}{isCap&&<span style={{ background:"#ffd700", color:"#000", fontWeight:900, fontSize:9, padding:"1px 5px", borderRadius:8, marginLeft:3, letterSpacing:"0.05em" }}>C</span>}
                          </span>;
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── YEAR IN REVIEW MODAL ── */}
      {showReview && (() => {
        const histYear = history?.find(h => h.id === showReview);
        if (!histYear) return null;
        const reviewYear = histYear.year;
        const review = histYear?.reviewData || {};

        // Calculate stats from current data
        const isNukeWin = histYear?.winner === "THE NUKES";
        const isWhaleWin = histYear?.winner === "THE WHALES";
        const winnerColor = isNukeWin ? "#ff4500" : isWhaleWin ? "#00aaff" : "#ffd700";
        const winnerEmoji = isNukeWin ? "☢️" : isWhaleWin ? "🐋" : "⏳";

        // Best/worst record from individual leaderboard for this specific year
        const yearMatches = histYear?.matches || [];
        const yearStats = {};
        yearMatches.forEach(m => {
          if (!m.winner) return;
          [...(m.nukes||[]), ...(m.whales||[])].filter(Boolean).forEach(name => {
            if (!yearStats[name]) yearStats[name] = { w:0, t:0, l:0 };
            const onNukes = (m.nukes||[]).includes(name);
            const playerTeam = onNukes ? "nukes" : "whales";
            if (m.winner === playerTeam) yearStats[name].w++;
            else if (m.winner === "tie") yearStats[name].t++;
            else yearStats[name].l++;
          });
        });
        const yearPlayers = Object.entries(yearStats).map(([name,s])=>({ name, ...s, total:s.w+s.t+s.l, pct: s.total>0?((s.w+s.t*0.5)/s.total):0 }))
          .filter(p=>p.total>0).sort((a,b)=>b.w-a.w||b.t-a.t||a.l-b.l);
        const bestPct = yearPlayers[0]?.pct;
        const worstPct = yearPlayers[yearPlayers.length-1]?.pct;
        const bestPlayers = yearPlayers.filter(p=>p.pct===bestPct);
        const worstPlayers = bestPct !== worstPct ? yearPlayers.filter(p=>p.pct===worstPct) : [];
        const getTeamEmoji = (name) => {
          // Look up team from the year's draft
          const yearDraft = drafts?.find(d => String(d.year) === String(reviewYear));
          const t = yearDraft?.assignments?.[name] || teamAssign[name];
          return t === "nukes" ? "☢️" : t === "whales" ? "🐋" : "";
        };

        // Hole in one winners this year
        const ledger = holePool?.find(h => h.id === "ledger");
        const holeWinners = (ledger?.winners || []).filter(w => String(w.year) === String(reviewYear));

        // Superlatives
        const superlatives = histYear?.superlatives || [];

        // Match counts
        const matches = histYear?.matches || [];
        const nukeWins = matches.filter(m => m.winner === "nukes").length;
        const whaleWins = matches.filter(m => m.winner === "whales").length;
        const ties = matches.filter(m => m.winner === "tie").length;
        const totalMatches = matches.filter(m => m.winner).length;

        return (
          <div className="player-modal-backdrop" onClick={()=>setShowReview(null)}>
            <div className="player-modal" onClick={e=>e.stopPropagation()} style={{ background:"#0a0f1a", border:"1px solid rgba(255,200,0,0.2)" }}>
              {/* Header */}
              <div style={{ textAlign:"center", marginBottom:20 }}>
                <div style={{ fontSize:11, letterSpacing:"0.2em", color:"rgba(255,255,255,0.3)", textTransform:"uppercase", marginBottom:6 }}>Nuclear Whale Invitational</div>
                <div style={{ fontSize:32, fontWeight:900, letterSpacing:"0.04em", background:"linear-gradient(90deg,#ff4500,#ffd700,#00aaff)", WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent" }}>{reviewYear} YEAR IN REVIEW</div>
                {(histYear?.course || histYear?.location) && (
                  <div style={{ fontSize:12, color:"rgba(255,255,255,0.35)", marginTop:6 }}>
                    {histYear.course && <span>⛳ {histYear.course}</span>}
                    {histYear.course && histYear.location && <span style={{ margin:"0 8px", opacity:0.4 }}>·</span>}
                    {histYear.location && <span>📍 {histYear.location}</span>}
                  </div>
                )}
              </div>

              {/* Winner */}
              <div style={{ textAlign:"center", padding:"16px", background:`rgba(${isNukeWin?"255,69,0":isWhaleWin?"0,170,255":"255,200,0"},0.08)`, border:`1px solid rgba(${isNukeWin?"255,69,0":isWhaleWin?"0,170,255":"255,200,0"},0.25)`, borderRadius:12, marginBottom:12 }}>
                <div style={{ fontSize:11, color:"rgba(255,255,255,0.35)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:4 }}>🏆 Tournament Champion</div>
                <div style={{ fontSize:24, fontWeight:900, color:winnerColor }}>{winnerEmoji} {histYear?.winner || "TBD"}</div>
                <div style={{ fontSize:18, fontWeight:700, color:"rgba(255,255,255,0.6)", marginTop:4 }}>
                  <span style={{ color:"#ff4500" }}>{(()=>{
                    const ms=(histYear?.matches||[]).filter(m=>m.type!=="heading"&&m.winner);
                    if(!ms.length) return histYear?.nukes_pts||0;
                    return ms.reduce((s,m)=>{const p=Number(m.pointsWorth)||0;return m.winner==="nukes"?s+p:m.winner==="tie"?s+p/2:s;},0);
                  })()}</span>
                  <span style={{ color:"rgba(255,255,255,0.3)", margin:"0 8px" }}>–</span>
                  <span style={{ color:"#00aaff" }}>{(()=>{
                    const ms=(histYear?.matches||[]).filter(m=>m.type!=="heading"&&m.winner);
                    if(!ms.length) return histYear?.whales_pts||0;
                    return ms.reduce((s,m)=>{const p=Number(m.pointsWorth)||0;return m.winner==="whales"?s+p:m.winner==="tie"?s+p/2:s;},0);
                  })()}</span>
                </div>
              </div>

              {/* Match record */}
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, marginBottom:12 }}>
                {[["☢️ Wins", nukeWins, "#ff4500"], ["🤝 Ties", ties, "#ffd700"], ["🐋 Wins", whaleWins, "#00aaff"]].map(([l,v,c])=>(
                  <div key={l} style={{ textAlign:"center", padding:"10px 6px", background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.07)", borderRadius:10 }}>
                    <div style={{ fontSize:22, fontWeight:900, color:c }}>{v}</div>
                    <div style={{ fontSize:10, color:"rgba(255,255,255,0.35)", marginTop:2 }}>{l}</div>
                  </div>
                ))}
              </div>

              {/* Player Records */}
              {yearPlayers.length > 0 && (
                <div style={{ marginBottom:12 }}>
                  <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:8 }}>👤 Player Records</div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                    <div style={{ padding:"10px 12px", background:"rgba(255,69,0,0.06)", border:"1px solid rgba(255,69,0,0.2)", borderRadius:10 }}>
                      <div style={{ fontSize:10, color:"#ff4500", letterSpacing:"0.08em", textTransform:"uppercase", marginBottom:8 }}>☢️ Nukes</div>
                      {yearPlayers.filter(p => {
                        const d = drafts?.find(d=>String(d.year)===String(reviewYear));
                        return d?.assignments?.[p.name] === "nukes";
                      }).map(p=>(
                        <div key={p.name} style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                          <span style={{ fontSize:12, fontWeight:600 }}>{p.name}</span>
                          <span style={{ fontSize:11, color:"rgba(255,255,255,0.4)" }}>{p.w}-{p.t}-{p.l}</span>
                        </div>
                      ))}
                    </div>
                    <div style={{ padding:"10px 12px", background:"rgba(0,170,255,0.06)", border:"1px solid rgba(0,170,255,0.2)", borderRadius:10 }}>
                      <div style={{ fontSize:10, color:"#00aaff", letterSpacing:"0.08em", textTransform:"uppercase", marginBottom:8 }}>🐋 Whales</div>
                      {yearPlayers.filter(p => {
                        const d = drafts?.find(d=>String(d.year)===String(reviewYear));
                        return d?.assignments?.[p.name] === "whales";
                      }).map(p=>(
                        <div key={p.name} style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                          <span style={{ fontSize:12, fontWeight:600 }}>{p.name}</span>
                          <span style={{ fontSize:11, color:"rgba(255,255,255,0.4)" }}>{p.w}-{p.t}-{p.l}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Superlatives */}
              {superlatives.length > 0 && (
                <div style={{ marginBottom:12 }}>
                  <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:8 }}>🏅 Superlatives</div>
                  <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                    {superlatives.map((s,i) => (
                      <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"8px 12px", background:"rgba(255,255,255,0.03)", border:"1px solid rgba(255,255,255,0.06)", borderRadius:8 }}>
                        <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)" }}>{s.title}</div>
                        <div style={{ fontSize:13, fontWeight:700 }}>{getTeamEmoji(s.player)} {s.player}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Hole in one */}
              {holeWinners.length > 0 && (
                <div style={{ marginBottom:12, padding:"12px", background:"rgba(255,200,0,0.06)", border:"1px solid rgba(255,200,0,0.2)", borderRadius:10 }}>
                  <div style={{ fontSize:11, color:"rgba(255,200,0,0.7)", letterSpacing:"0.1em", textTransform:"uppercase", marginBottom:8 }}>⛳ Hole-in-One</div>
                  {holeWinners.map((w,i) => (
                    <div key={i} style={{ fontSize:13, fontWeight:700, color:"#ffd700" }}>{w.name} · ${w.amount}</div>
                  ))}
                </div>
              )}

              <button onClick={()=>setShowReview(null)} style={{ width:"100%", padding:"12px", background:"rgba(255,255,255,0.06)", border:"1px solid rgba(255,255,255,0.1)", borderRadius:10, color:"rgba(255,255,255,0.5)", fontFamily:"inherit", fontSize:13, fontWeight:700, cursor:"pointer", marginTop:4 }}>Close</button>
            </div>
          </div>
        );
      })()}
    </div>
    </ErrorBoundary>
  );
}
