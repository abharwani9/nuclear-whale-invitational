// src/pages/PublicApp.js
import { useState, useRef, useEffect, useMemo, Component } from "react";
import { preload, useCollection, useDocument } from "../firebase/hooks";
import Loading from "../components/Loading";
import { bellWasOn, rememberBell, saveSignUp, savedSignUp, signUpDevice } from "../lib/push";
import { messaging, getToken, onMessage, VAPID_KEY } from "../firebase/config";
import MediaGallery from "./MediaGallery";
import GolfTab from "./GolfTab";
import { justLeft, savedRound } from "../lib/golfsave";
import MatchupsTab from "./MatchupsTab";
import MockDraftTab from "./MockDraftTab";
import { MatchSides, Score, SideGrid, TeamMark } from "../components/Teams";
import { matchupPoints } from "../lib/scoring";
import { projectScore } from "../lib/projection";
import { TEAM_IDS, addMatch, blankStats, cleanAssignments, hasClinched, isEliminated, leader, matchPlayers, matchSides, names, outcome, resultLabel, showPts, sideOf, teamTotals, teamsForYear, tidyStats, tint, winnerOf, wonTitle, yearPoints } from "../lib/teams";
import { menuFor, menuPhase, page } from "../lib/menu";
import { PRACTICE } from "../firebase/practice";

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
  const colors = [color, tint(color, 0.7), "#ffd700", "#ffffff"];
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

function BottomNav({ menu, tab, onSelect }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = e => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const pick = (id) => { setOpen(false); onSelect(id); };
  return (
    <>
      {open && <div onClick={() => setOpen(false)} style={{ position:"fixed", inset:0, zIndex:89, background:"rgba(3,5,9,0.7)" }}/>}
      <nav className="bottom-nav" aria-label="Main">
        {open && (
          <div className="more-sheet" id="nwi-more">
            {menu.more.map(page).map(t => <button key={t.id} className={`more-item${tab === t.id ? " active" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => pick(t.id)}><span aria-hidden="true" style={{ fontSize:22 }}>{t.icon}</span>{t.label}</button>)}
          </div>
        )}
        <div className="nav-row" style={{ gridTemplateColumns:`repeat(${menu.bar.length + 1},minmax(0,1fr))` }}>
          {menu.bar.map(page).map(t => <button key={t.id} className={`nav-item${tab === t.id && !open ? " active" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => pick(t.id)}><span aria-hidden="true" style={{ fontSize:21, lineHeight:1.1 }}>{t.icon}</span>{t.label}</button>)}
          <button className={`nav-item${open || menu.more.includes(tab) ? " active" : ""}`} aria-expanded={open} aria-controls="nwi-more" onClick={() => setOpen(o => !o)}><span aria-hidden="true" style={{ fontSize:21, lineHeight:1.1 }}>☰</span>More</button>
        </div>
      </nav>
    </>
  );
}

function SuperlativesTab({ meta, roster, drafts }) {
  const categories = meta?.superlativeCategories || [];
  const votingOpen = meta?.votingOpen === true;

  const deviceId = (() => {
    let id = localStorage.getItem("nwi_device_id");
    if (!id) { id = Math.random().toString(36).slice(2); localStorage.setItem("nwi_device_id", id); }
    return id;
  })();

  const { data: myVoteDoc } = useDocument("votes", deviceId);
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
    try {
      await firestore.set("votes", deviceId, { votes: selections, submittedAt: new Date().toISOString(), deviceId });
      setSubmitted(true);
    } catch(e) { alert("Your votes didn't save. Check your connection and that voting is still open, then try again."); }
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
  const [picked, setPicked]         = useState(()=>{ if (justLeft(savedRound())) return "golf"; try{ const saved = sessionStorage.getItem("nwi_pub_tab"); return page(saved) ? saved : ""; }catch(e){ return ""; } });
  const [countdown, setCountdown]   = useState({});
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [lbPick, setLbTab]          = useState(()=>{ try{ return sessionStorage.getItem("nwi_pub_lbtab")||""; }catch(e){ return ""; } });
  const [expandedHistory, setExpandedHistory] = useState(null);
  const [atSort, setAtSort]         = useState("record");
  const [atDir, setAtDir]           = useState("desc");
  const atSortLabels = { ptsWon:"total points", ptsWinPct:"points win %", record:"wins", winPct:"match win %", championships:"championships" };
  const [indSort, setIndSort]       = useState("record");
  const [indDir, setIndDir]         = useState("desc");
  const indSortLabels = { ptsWon:"points won", ptsWinPct:"points win %", record:"wins", winPct:"match win %" };
  const [playersSort, setPlayersSort] = useState("alpha");

  const { data: roster, loading: rosterLoading } = useCollection("roster"); // master player profiles
  const { data: rounds, loading: roundsLoading } = useCollection("rounds");
  const { data: schedule }     = useCollection("schedule");
  const { data: competitions } = useCollection("competitions");
  const { data: history, loading: historyLoading } = useCollection("history");
  const { data: rules }        = useCollection("rules", "order");
  const { data: holePool }     = useCollection("holepool");
  const { data: meta, loading: metaLoading } = useDocument("meta", "tournament");
  const { data: drafts, loading: draftsLoading } = useCollection("drafts");
  const waiting = metaLoading || rosterLoading || roundsLoading || historyLoading || draftsLoading;
  useEffect(() => { if (!waiting) preload(["media", "golf_rounds"]); }, [waiting]);

  // Until someone picks a page, show the first one in the menu.
  const menu = menuFor(meta);
  const chosen = picked || (metaLoading ? "" : menu.bar[0]);
  const tab = waiting ? "" : chosen;

  // Current year draft — maps playerName → team
  const currentYear = meta?.year || 2026;
  const currentDraft = drafts.find(d => d.year === currentYear) || drafts.find(d => d.year === String(currentYear));
  const T = useMemo(() => teamsForYear(currentYear, meta, history), [currentYear, meta, history]);
  const teamIds = T.list.map(t => t.id);
  const teamAssign = cleanAssignments(currentDraft?.assignments, T);

  // Players active this tournament = those in the draft assignments
  const activePlayers = roster.filter(p => teamAssign[p.name]); // includes tbd

  const lbTab = lbPick || (menuPhase(meta)==="before" ? "alltime" : "team"); // all-time standings until the tournament starts
  const tournamentDate = new Date((meta?.date || "2026-08-13") + "T" + (meta?.startTime || "10:00") + ":00");
  const tournamentTime = tournamentDate.getTime();

  // Each page gets a step in the browser history, so the phone's back button and swipe work.
  const showTab = (id) => {
    try { sessionStorage.setItem("nwi_pub_tab", id); } catch(e) {}
    setPicked(id);
    window.scrollTo(0, 0);
  };
  const openTab = (id) => {
    if (id !== chosen) window.history.pushState({ nwiTab: id }, "");
    showTab(id);
  };
  useEffect(() => {
    window.history.replaceState({ nwiTab: picked }, "");
    const onBack = (e) => { setSelectedPlayer(null); showTab(page(e.state?.nwiTab) ? e.state.nwiTab : ""); };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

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
            tabsVisited: tab ? [tab] : [],
            duration: 0,
          });
          console.log("analytics: new session", sessionId, dtype, did.slice(0,6));
        } catch(e) { console.log("analytics session error:", e); }
      })();
    }
  }, []);

  // Track tab changes
  useEffect(() => {
    if (PRACTICE || !tab) return;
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

  // The bell always shows. It starts from what this device last knew.
  const [notifEnabled, setBell] = useState(bellWasOn);
  const setNotifEnabled = (on) => { rememberBell(on); setBell(on); };
  const [notifBusy, setNotifBusy] = useState(false);
  const [notifNote, setNotifNote] = useState("");
  const [showReview, setShowReview] = useState(null);
  const [notifToken, setNotifToken]     = useState(null);
  const [tokenKey, setTokenKey]         = useState(null);
  const bellTapped = useRef(false); // a tap always wins over the check that runs when the app opens

  useEffect(() => {
    // Still show the bell: tapping it explains how to get notifications on iPhone.
    if (!messaging) { setNotifEnabled(false); return; }

    // Stable device ID — never changes
    let deviceId = localStorage.getItem("nwi_device_id");
    if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem("nwi_device_id", deviceId); }

    // Only phones that already said yes are set up here. Everyone else taps the bell.
    const allowed = typeof Notification !== "undefined" && Notification.permission === "granted";
    if (!allowed) {
      setNotifEnabled(false);
      // Notifications were blocked in the phone's settings, so take this device off the list.
      const stale = savedSignUp();
      if (stale) import("../firebase/hooks").then(({ firestore }) => firestore.delete("fcm_tokens", stale)).then(() => saveSignUp(null)).catch(() => {});
      return;
    }

    const init = async () => {
      try {
        const token = await signUpDevice(sw => getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: sw }));
        if (!token) { setNotifEnabled(false); return; }
        setNotifToken(token);
        const key = token.slice(-20);
        setTokenKey(key);
        const { firestore } = await import("../firebase/hooks");
        // Phones are given a new sign-up now and then. Remove the one it replaces.
        const before = savedSignUp();
        if (before && before !== key) { try { await firestore.delete("fcm_tokens", before); } catch(e) {} }
        if (bellTapped.current) return;
        saveSignUp(key);
        // Check pref using stable device ID
        const pref = await firestore.getDoc("notif_prefs", deviceId);
        if (bellTapped.current) return;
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
      }
    };
    init();
    // With the app open, phones stay silent unless we show the notification ourselves.
    return onMessage?.(messaging, async payload => {
      const { nwi_title: title, nwi_body: body = "" } = payload.data || {};
      if (!title) return;
      setNotifNote(body ? `${title}: ${body}` : title);
      try { (await navigator.serviceWorker.ready).showNotification(title, { body, icon: "/logo192v2.png", tag: "nwi", renotify: true }); } catch(e) { /* the note above still shows */ }
    });
  }, []);

  const toggleNotifications = async () => {
    if (notifBusy) return;
    setNotifNote("");
    setNotifBusy(true);
    bellTapped.current = true;
    const { firestore } = await import("../firebase/hooks");
    let deviceId = localStorage.getItem("nwi_device_id");
    if (!deviceId) { deviceId = Math.random().toString(36).slice(2); localStorage.setItem("nwi_device_id", deviceId); }
    try {
      if (notifEnabled) {
        await firestore.set("notif_prefs", deviceId, { enabled: false });
        for (const key of new Set([tokenKey, savedSignUp()].filter(Boolean))) await firestore.delete("fcm_tokens", key);
        saveSignUp(null);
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
      setNotifNote("Turning on notifications…");
      const token = notifToken || await signUpDevice(sw => getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: sw }));
      if (!token) throw new Error("no token");
      const key = token.slice(-20);
      setNotifToken(token);
      setTokenKey(key);
      const before = savedSignUp();
      if (before && before !== key) { try { await firestore.delete("fcm_tokens", before); } catch(e) {} }
      saveSignUp(key);
      await firestore.set("fcm_tokens", key, { token, updatedAt: new Date().toISOString(), deviceId });
      await firestore.set("notif_prefs", deviceId, { enabled: true });
      setNotifEnabled(true);
      setNotifNote("You'll get NWI updates on this device.");
    } catch(e) {
      setNotifNote(e.message === "timeout" ? "Your phone didn't answer. Close NWI completely, open it again and tap the bell." : "That didn't work. Check your connection and try again.");
    } finally {
      setNotifBusy(false);
    }
  };

  // ── Points engine ───────────────────────────────────────────────────────────
  // The live score always comes from Rounds. Once this year is in History, all-time stats
  // use History for it instead, so nothing is counted twice.
  const currentTournamentYear = meta?.year || new Date().getFullYear();
  const currentYearHistory = history.find(h=>Number(h.year)===Number(currentTournamentYear));
  const currentYearImported = !!currentYearHistory && (currentYearHistory.matches||[]).some(m=>m.winner);
  const ptsOf = (m) => matchupPoints(m, competitions, meta);
  const liveMatches = rounds.flatMap(r => r.matchups || []);
  const totals = teamTotals(liveMatches, ptsOf);
  const teamPoints = totals.points;

  // This tournament only
  const individualLbStats = Object.fromEntries(activePlayers.map(p => [p.name, blankStats()]));
  liveMatches.forEach(m => addMatch(individualLbStats, m, ptsOf(m), { countPending:true }));
  tidyStats(individualLbStats);

  const individualLb = activePlayers.map(p => {
    const st = individualLbStats[p.name] || {};
    const assignedTeam = T.of(teamAssign[p.name]) ? teamAssign[p.name] : null;
    return { ...p, team: assignedTeam, ...st,
      ptsWinPct:   st.ptsAvail > 0 ? Math.round((st.ptsWon / st.ptsAvail) * 100) : 0,
      matchWinPct: (st.matchWins+st.matchLosses+st.matchTies) > 0 ? Math.round((st.matchWins / (st.matchWins+st.matchLosses+st.matchTies)) * 100) : 0,
    };
  }).sort((a, b) => b.ptsWon - a.ptsWon || b.ptsWinPct - a.ptsWinPct);

  // All-time stats
  const playerStats = Object.fromEntries(activePlayers.map(p => [p.name, blankStats()]));
  if (!currentYearImported) liveMatches.forEach(m => addMatch(playerStats, m, ptsOf(m)));
  const allTimeStats = {};
  history.forEach(yr => {
    if (!currentYearImported && Number(yr.year) === Number(currentTournamentYear)) return;
    (yr.matches || []).forEach(m => addMatch(allTimeStats, m, Number(m.pointsWorth) || 0, { create:true }));
  });
  Object.entries(playerStats).forEach(([name, st]) => {
    const all = allTimeStats[name] ||= blankStats();
    Object.keys(st).forEach(k => { all[k] += st[k]; });
  });
  tidyStats(allTimeStats);
  const allTimeLb = Object.entries(allTimeStats).map(([name, st]) => {
    const tot = st.matchWins + st.matchLosses + st.matchTies;
    return { name, ...st, ptsWinPct: st.ptsAvail > 0 ? Math.round((st.ptsWon / st.ptsAvail) * 100) : 0, matchWinPct: tot > 0 ? Math.round((st.matchWins / tot) * 100) : 0, totalMatches: tot };
  }).filter(p => p.totalMatches > 0).sort((a, b) => b.ptsWinPct - a.ptsWinPct || b.ptsWon - a.ptsWon);

  // Projections
  const totalPtsAvail = totals.total;
  const clinchedTeam = teamIds.find(id => hasClinched(totals, id, teamIds)) || null;
  const projection = projectScore({
    rounds, points:teamPoints, ptsOf,
    membersOf: (id) => activePlayers.filter(p => teamAssign[p.name] === id).map(p => p.name),
    compOf: (m) => (competitions || []).find(c => c.name === m.competitionName),
    allowances: meta?.hcpAllowances,
    ctx: { history, rounds, roster, currentYearImported },
  });

  // Confetti when a team clinches (fires once per session per team)
  const [confettiTeam, setConfettiTeam] = useState(null);
  useEffect(() => {
    const key = clinchedTeam;
    if (!key) return;
    if (sessionStorage.getItem(`clinch-confetti-${key}-${currentTournamentYear}`)) return;
    sessionStorage.setItem(`clinch-confetti-${key}-${currentTournamentYear}`, "1");
    setConfettiTeam(key);
    const t = setTimeout(() => setConfettiTeam(null), 6000);
    return () => clearTimeout(t);
  }, [clinchedTeam]);
  // Everyone who has played for or won a title appears in the series record.
  const seriesTeams = TEAM_IDS.filter(id => teamIds.includes(id) || history.some(h => winnerOf(h) === id || teamsForYear(h.year, meta, history).list.some(t => t.id === id)));
  const teamCard = (t) => ({ borderColor:tint(t.color,0.3), boxShadow:`0 0 20px ${tint(t.color,0.1)}` });

  // ── Styles ──────────────────────────────────────────────────────────────────

  // ── Dynamic team colors ────────────────────────────────────────────────────
  const dynamicColors = (() => {
    if (!meta?.dynamicColors) return null;
    const lead = leader(teamPoints, teamIds), color = lead ? T.of(lead).color : "#ffc800";
    return { leading:lead||"tied", accent:color, glow:tint(color,lead?0.25:0.2), border:tint(color,lead?0.6:0.5), bg:tint(color,lead?0.08:0.06) };
  })();

  const [a, b, c] = T.list.map(t => t.color);
  const titleColors = c ? `linear-gradient(90deg,${a} 28%,${b} 50%,${c} 72%)`
    : a === "#ff4500" && b === "#00aaff" ? "linear-gradient(90deg,#ff4500,#ff8c00 35%,#fff 50%,#00aaff 65%,#0066cc)"
    : `linear-gradient(90deg,${a} 30%,#fff 50%,${b} 70%)`;

  const css = `
    *{box-sizing:border-box;margin:0;padding:0;}
    button,select,a,[role="button"]{touch-action:manipulation;-webkit-tap-highlight-color:transparent;}
    .bottom-nav{position:fixed;left:0;right:0;bottom:0;z-index:90;background:#0b1220;border-top:1px solid rgba(255,255,255,0.1);padding:0 max(10px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left));}
    .nav-row{display:grid;max-width:680px;margin:0 auto;}
    .nav-item{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:58px;min-width:0;padding:4px 0;line-height:1.1;text-align:center;background:none;border:none;border-top:3px solid transparent;color:rgba(255,255,255,0.62);font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;}
    .nav-item.active{color:#fff;border-top-color:${dynamicColors ? dynamicColors.accent : '#ff7a1a'};}
    .more-sheet{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:680px;max-height:70vh;overflow-y:auto;margin:0 auto;padding:14px 12px 10px;}
    .more-item{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:74px;border-radius:12px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.09);color:rgba(255,255,255,0.85);font-family:inherit;font-size:14px;font-weight:700;cursor:pointer;}
    .more-item.active{background:rgba(255,255,255,0.14);border-color:rgba(255,255,255,0.35);color:#fff;}
    button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #ffd700;outline-offset:2px;}
    @media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;}}
    .card{background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:12px;}
    @keyframes glow{0%,100%{text-shadow:0 0 6px var(--glow);}50%{text-shadow:0 0 3px var(--glow);}}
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
    .player-modal{background:#0d1520;border:1px solid rgba(255,255,255,0.1);border-radius:20px 20px 0 0;width:100%;max-width:480px;padding:24px 24px calc(env(safe-area-inset-bottom) + 24px);max-height:85vh;overflow-y:auto;}
    @media(min-width:500px){.player-modal{border-radius:16px;}}
  `;

  return (
    <ErrorBoundary>
    <div style={{ minHeight:"100vh", background:"#07090e", color:"#e8edf3", fontFamily:"'Barlow Condensed',sans-serif" }}>
      <style>{css}</style>
      {confettiTeam && <Confetti color={T.of(confettiTeam).color}/>}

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
              <span><span className="live-dot"/>LIVE{meta?.year ? ` · ${meta.year}` : ""}</span>
              <button onClick={toggleNotifications} aria-busy={notifBusy} aria-label={notifEnabled?"Turn off notifications":"Turn on notifications"} title={notifEnabled?"Turn off notifications":"Turn on notifications"}
                style={{ background:"none", border:"none", cursor:"pointer", fontSize:20, opacity:notifEnabled?1:0.6, minWidth:44, minHeight:44, lineHeight:1 }}>
                {notifEnabled ? "🔔" : "🔕"}
              </button>
            </div>
          </div>
          {notifNote && <div role="status" style={{ fontSize:14, color:"rgba(255,255,255,0.75)", textAlign:"right", marginBottom:8 }}>{notifNote}</div>}
          <div style={{ textAlign:"center", marginBottom:16 }}>
            <h1 style={{ fontWeight:900, fontSize:"clamp(24px,6vw,46px)", letterSpacing:"0.04em", textTransform:"uppercase", lineHeight:1.05, backgroundImage:titleColors, WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent" }}>
              NUCLEAR WHALE<br/>INVITATIONAL
            </h1>
          </div>
          {tab!=="golf" && <SideGrid ids={teamIds}>
            {id => {
              const t = T.of(id);
              return (
                <div className="card" style={{ ...teamCard(t), "--glow":tint(t.color,0.4), padding:"10px 6px", textAlign:"center", minWidth:0, ...(dynamicColors?.leading===id ? { boxShadow:`0 0 20px ${dynamicColors.glow}` } : {}), transition:"box-shadow 1s ease" }}>
                  <div style={{ fontSize:teamIds.length>2?12:13, fontWeight:700, color:"rgba(255,255,255,0.6)", marginBottom:2, textTransform:"uppercase", overflowWrap:"anywhere" }}><TeamMark team={t} size={13}/> {t.name}</div>
                  <div style={{ fontSize:32, fontWeight:900, color:t.color, lineHeight:1, animation:"glow 3s infinite" }}>{waiting ? "–" : showPts(teamPoints[id])}</div>
                  <div style={{ fontSize:11, color:tint(t.color,0.75), marginTop:1 }}>POINTS</div>
                </div>
              );
            }}
          </SideGrid>}
        </div>
      </div>

      <BottomNav menu={menu} tab={chosen} onSelect={openTab}/>

      {/* Content */}
      <div style={{ maxWidth:680, margin:"0 auto", padding:"20px 16px calc(env(safe-area-inset-bottom) + 100px)", animation:"slideIn 0.2s ease" }} key={tab}>

        {waiting && <Loading/>}
        {tab==="golf" && <GolfTab T={T} roster={roster} drafts={drafts} history={history} stats={allTimeStats} year={meta?.year}/>}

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
                  {[...T.list].sort((x,y)=>teamPoints[y.id]-teamPoints[x.id]).map(t=>{
                    const pts=teamPoints[t.id], rec=totals.record[t.id];
                    const place=1+T.list.filter(o=>teamPoints[o.id]>pts).length;
                    const magicNumber=totalPtsAvail/2+0.5, max=totals.possible[t.id];
                    const share=Math.round((pts/totalPtsAvail)*100);
                    return (
                      <div key={t.id} className="card" style={{ ...teamCard(t), padding:"16px" }}>
                        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                          <div style={{ fontSize:24, fontWeight:900, color:place===1&&pts>0?"#ffd700":"rgba(255,255,255,0.35)" }}>{place}</div>
                          <TeamMark team={t} size={28}/>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:17, fontWeight:800, color:t.color }}>{t.full}</div>
                            <div style={{ fontSize:12, color:"rgba(255,255,255,0.5)", marginTop:1 }}>{activePlayers.filter(p=>teamAssign[p.name]===t.id).length} players</div>
                          </div>
                          <div style={{ textAlign:"right" }}>
                            <div style={{ fontSize:36, fontWeight:900, color:t.color, lineHeight:1 }}>{showPts(pts)}</div>
                            <div style={{ fontSize:11, color:"rgba(255,255,255,0.5)" }}>PTS</div>
                          </div>
                        </div>
                        {totalPtsAvail>0&&(
                          <div style={{ marginTop:12 }}>
                            {clinchedTeam===t.id ? (
                              <div style={{ fontSize:13, fontWeight:700, color:"#4ade80" }}>🏆 CLINCHED!</div>
                            ) : totals.left===0&&place===1 ? (
                              <div style={{ fontSize:13, fontWeight:700, color:"#ffd700" }}>🤝 Tied for first</div>
                            ) : isEliminated(totals,t.id,teamIds) ? (
                              <div style={{ fontSize:13, fontWeight:700, color:"#ff5555" }}>❌ Eliminated</div>
                            ) : (
                              <div>
                                <div style={{ fontSize:12, fontWeight:600, color:"rgba(255,255,255,0.5)", marginBottom:5 }}>
                                  {teamIds.length===2
                                    ? `${showPts(pts)} pts · Need ${showPts(magicNumber)} to clinch · ${share}% of pts won`
                                    : `${share}% of pts won · Can still reach ${showPts(max)}`}
                                </div>
                                <div style={{ height:8, background:"rgba(255,255,255,0.07)", borderRadius:4, overflow:"hidden" }}>
                                  <div style={{ height:"100%", borderRadius:4, transition:"width 0.5s", background:t.color, width:`${Math.min(100, Math.round((pts/(teamIds.length===2?magicNumber:max||1))*100))}%` }}/>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                        {(rec.w+rec.t+rec.l)>0&&(
                          <div style={{ marginTop:10, paddingTop:10, borderTop:"1px solid rgba(255,255,255,0.06)", display:"flex", justifyContent:"center", gap:16, fontSize:12, color:"rgba(255,255,255,0.5)" }}>
                            <span><span style={{ fontWeight:800, color:"#4ade80" }}>{rec.w}</span> W</span>
                            <span><span style={{ fontWeight:800, color:"#ffd700" }}>{rec.t}</span> T</span>
                            <span><span style={{ fontWeight:800, color:"#ff5555" }}>{rec.l}</span> L</span>
                            <span>· matches</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {totalPtsAvail>0&&(
                  <div className="card" style={{ padding:"12px 16px" }}>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, textAlign:"center" }}>
                      {[["Total Pts",totalPtsAvail,"#ffd700"],["Pts Played",totals.played,"#4ade80"],["Pts Left",totals.left,"#7dd3fc"]].map(([l,v,c])=>(
                        <div key={l} style={{ background:"rgba(255,255,255,0.04)", borderRadius:8, padding:"8px 4px" }}>
                          <div style={{ fontSize:20, fontWeight:900, color:c }}>{showPts(v)}</div>
                          <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", marginTop:2 }}>{l}</div>
                        </div>
                      ))}
                    </div>
                    <div style={{ marginTop:8, fontSize:11, color:"rgba(255,255,255,0.25)", textAlign:"center" }}>{teamIds.length===2?`Win threshold: more than ${showPts(totalPtsAvail/2)} pts`:"A team clinches once nobody can catch it"}</div>
                  </div>
                )}
                {projection.hasProjected && totalPtsAvail>0 && (
                  <div className="card" style={{ padding:"12px 16px", marginTop:12 }}>
                    <div style={{ fontSize:11, fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase", color:"rgba(255,255,255,0.4)", textAlign:"center", marginBottom:10 }}>📊 Projected Final</div>
                    <SideGrid ids={teamIds} vs="–" gap={14}>
                      {id => (
                        <div style={{ textAlign:"center", minWidth:0 }}>
                          <div style={{ fontSize:26, fontWeight:900, color:teamIds.every(o=>projection.points[id]>=projection.points[o])?T.of(id).color:tint(T.of(id).color,0.6) }}>{showPts(projection.points[id])}</div>
                          <div style={{ fontSize:12, color:"rgba(255,255,255,0.55)", marginTop:1 }}><TeamMark team={T.of(id)} size={12}/> {T.of(id).name}</div>
                        </div>
                      )}
                    </SideGrid>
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
                              const tc = T.of(p.team);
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
                                        <div style={{ fontSize:10, color:tc?tc.color:"rgba(255,255,255,0.3)" }}>{tc?<><TeamMark team={tc} size={12}/> {tc.name}</>:"—"}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td style={{ fontWeight:700, color:tc?tc.color:"rgba(255,255,255,0.5)" }}>{showPts(p.ptsWon)}</td>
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
                        const aTw = history.filter(h=>wonTitle(h,a.name,drafts)).length;
                        const bTw = history.filter(h=>wonTitle(h,b.name,drafts)).length;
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
                                const tournWins = history.filter(h => wonTitle(h, p.name, drafts)).length;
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
                                    <td style={{ color:"#ff8c00", fontWeight:700 }}>{showPts(p.ptsWon)}</td>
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
        {tab==="matchups" && <MatchupsTab rounds={rounds} roster={roster} competitions={competitions} meta={meta} history={history} T={T} year={currentTournamentYear} imported={currentYearImported}/>}

        {/* ── COUNTDOWN ── */}
        {tab==="countdown" && (
          <div style={{ textAlign:"center", padding:"20px 0" }}>
            <div style={{ fontSize:20, fontWeight:800, letterSpacing:"0.1em", color:"#e8edf3", textTransform:"uppercase", marginBottom:6 }}>{meta?.dateTBD ? "Making Waves, Going Nuclear" : countdown.over ? "The Boys Are On The Tee" : "Making Waves, Going Nuclear In"}</div>
            {meta?.dateTBD && (
              <div style={{ margin:"14px 0 24px" }}>
                <div style={{ fontSize:"clamp(64px,22vw,110px)", fontWeight:900, lineHeight:1, color:"#ff4500" }}>TBD</div>
                <div style={{ fontSize:18, fontWeight:700, color:"#e8edf3", marginTop:8 }}>{meta.dateNote || "Date to be decided"}</div>
                <div style={{ fontSize:15, color:"rgba(255,255,255,0.62)", marginTop:4 }}>{meta.year ? `NWI ${meta.year}. ` : ""}The countdown starts when the date is set.</div>
              </div>
            )}
            {!meta?.dateTBD && !countdown.over && (
              <div style={{ fontSize:12, color:"rgba(255,255,255,0.25)", marginBottom:12 }}>{meta?.date||"August 13, 2026"} · {meta?.startTime||"10:00"}</div>
            )}
            {(meta?.course || meta?.location) && (
              <div style={{ marginBottom:28, fontSize:13, color:"rgba(255,255,255,0.45)" }}>
                {meta?.course && <div style={{ fontWeight:700, color:"rgba(255,255,255,0.65)" }}>⛳ {meta.course}</div>}
                {meta?.location && <div style={{ marginTop:2 }}>📍 {meta.location}</div>}
              </div>
            )}
            {!meta?.dateTBD && !countdown.over && (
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
            {!meta?.dateTBD && <WeatherWidget location={meta?.weatherLocation || meta?.location} tournamentDate={meta?.date}/>}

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
                const tc = T.of(teamAssign[p.name]);
                const team = tc?.id || null;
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
                        {tc&&<div style={{ fontSize:12, color:tc.color, marginTop:2 }}><TeamMark team={tc} size={12}/> {tc.name} {currentYear}</div>}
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
            <SideGrid ids={seriesTeams} vs={<span style={{ fontSize:11 }}>ALL<br/>TIME</span>} style={{ marginBottom:20 }}>
              {id => {
                const t = T.of(id), won = history.filter(h => winnerOf(h) === id).length;
                return (
                  <div className="card" style={{ ...teamCard(t), padding:"16px 8px", textAlign:"center", minWidth:0 }}>
                    <div style={{ fontSize:12, fontWeight:700, color:t.color, overflowWrap:"anywhere" }}>{t.full}</div>
                    <div style={{ height:52, display:"flex", alignItems:"center", justifyContent:"center", marginTop:4 }}><TeamMark team={t} size={42}/></div>
                    <div style={{ fontSize:42, fontWeight:900, color:t.color, lineHeight:1, marginTop:6 }}>{won}</div>
                    <div style={{ fontSize:11, color:"rgba(255,255,255,0.5)", marginTop:2 }}>Championship{won!==1?"s":""}</div>
                  </div>
                );
              }}
            </SideGrid>

            {[...history].sort((a,b)=>b.year-a.year).map(h=>{
              const H=teamsForYear(h.year,meta,history), won=H.of(winnerOf(h)), tone=won?.color||"#ffffff";
              const isExp=expandedHistory===h.id;
              const matchCount=(h.matches||[]).filter(m=>m.type!=="heading"&&m.winner).length;
              const captains=H.list.filter(t=>h[`${t.id}_captain`]);
              return (
                <div key={h.id} style={{ marginBottom:10 }}>
                  {/* Year header - always visible */}
                  <div style={{ background:tint(tone,won?0.08:0.04), border:`1px solid ${tint(tone,won?0.25:0.1)}`, borderRadius:isExp?"12px 12px 0 0":"12px", padding:"14px 16px", cursor:"pointer" }} onClick={()=>setExpandedHistory(isExp?null:h.id)}>
                    <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                      <div style={{ fontSize:28, fontWeight:900, color:"rgba(255,255,255,0.1)", minWidth:52, lineHeight:1 }}>{h.year}</div>
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:16, fontWeight:800, color:won?tone:"rgba(255,255,255,0.6)" }}>{won?<><TeamMark team={won} size={16}/> {won.full}</>:h.winner&&matchCount?"No outright winner":"⏳ In Progress"}</div>
                        <div style={{ display:"flex", gap:8, marginTop:3, flexWrap:"wrap" }}>
                          <span style={{ fontSize:13, fontWeight:700 }}><Score points={yearPoints(h)} teams={H.list} show={showPts} gap={5} faded/></span>
                          {matchCount>0&&<span style={{ fontSize:11, color:"rgba(255,255,255,0.25)" }}>· {matchCount} matches</span>}
                        </div>
                        {(h.course||h.location)&&(
                          <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", marginTop:4 }}>
                            {h.course&&<span>⛳ {h.course}</span>}
                            {h.course&&h.location&&<span style={{ margin:"0 6px", opacity:0.4 }}>·</span>}
                            {h.location&&<span>📍 {h.location}</span>}
                          </div>
                        )}
                        {captains.length>0&&(
                          <div style={{ display:"flex", gap:8, marginTop:5, flexWrap:"wrap" }}>
                            {captains.map(t=><span key={t.id} style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:12, color:"rgba(255,255,255,0.7)" }}>
                              <span style={{ background:t.color, color:"#fff", fontWeight:900, fontSize:10, padding:"1px 6px", borderRadius:10 }}>C</span>
                              {h[`${t.id}_captain`]}
                            </span>)}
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
                    <div style={{ border:`1px solid ${tint(tone,won?0.2:0.08)}`, borderTop:"none", borderRadius:"0 0 12px 12px", overflow:"hidden" }}>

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
                                  <div style={{ background:"rgba(255,255,255,0.03)", border:`1px solid ${m.winner==="tie"?"rgba(255,200,0,0.15)":m.winner?tint(H.of(m.winner).color,0.2):"rgba(255,255,255,0.05)"}`, borderRadius:10, padding:"11px 12px", marginBottom:8 }}>
                                    {m.roundName&&<div style={{ fontSize:14, fontWeight:700, color:"rgba(255,200,0,0.8)", marginBottom:10 }}>🏅 {m.roundName}{m.pointsWorth?` · ${m.pointsWorth} pts`:""}</div>}
                                    <MatchSides m={m} T={H}/>
                                  </div>
                                )}
                              </div>
                              );})()}
                              {item.type==="scramble"&&(()=>{
                                const firstM = item.grp[0].mm;
                                return (
                                  <div style={{ background:"rgba(255,200,0,0.04)", border:"1px solid rgba(255,200,0,0.15)", borderRadius:10, padding:"11px 12px", marginBottom:8 }}>
                                    <div style={{ fontSize:14, fontWeight:700, color:"rgba(255,200,0,0.8)", marginBottom:8 }}>🏌️ 9-9-18 Scramble</div>
                                    <SideGrid ids={matchSides(firstM)} vs="vs" gap={8} style={{ marginBottom:8 }}>
                                      {id => <div style={{ textAlign:"center", minWidth:0 }}>{names(firstM[id]).map(n=><div key={n} style={{ fontSize:13, fontWeight:700, color:H.of(id).color }}>{n}</div>)}</div>}
                                    </SideGrid>
                                    {item.grp.map(({mm,mmi})=>{
                                      const lbl=mm.subLabel||mm.roundName||`Match ${mmi+1}`;
                                      const pts=Number(mm.pointsWorth)||0;
                                      const res=resultLabel(mm,H);
                                      const rowBg=mm.winner==="tie"?"rgba(255,200,0,0.08)":mm.winner?tint(H.of(mm.winner).color,0.1):"rgba(255,255,255,0.03)";
                                      return (
                                        <div key={mmi} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"5px 8px", background:rowBg, borderRadius:6, marginBottom:3 }}>
                                          <span style={{ fontSize:11, color:"rgba(255,255,255,0.55)", fontWeight:600 }}>{lbl}</span>
                                          <span style={{ fontSize:11, fontWeight:700, color:res.color }}>{res.text}</span>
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
            <SuperlativesTab meta={meta} roster={roster} drafts={drafts}/>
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
          <MockDraftTab roster={roster} competitions={competitions} meta={meta} history={history} rounds={rounds} T={T} imported={currentYearImported}/>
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
                {T.of(selectedPlayer.team)&&(
                  <div style={{ fontSize:13, color:T.of(selectedPlayer.team).color, marginTop:4 }}><TeamMark team={T.of(selectedPlayer.team)} size={13}/> {T.of(selectedPlayer.team).full} · {currentYear}</div>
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
              const appearances = history.filter(h => (h.matches||[]).some(m=>m.type!=="heading"&&matchPlayers(m).includes(selectedPlayer.name))).sort((a,b)=>b.year-a.year);
              const titles = history.filter(h => wonTitle(h, selectedPlayer.name, drafts));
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
                          const isCap=TEAM_IDS.some(id=>h[`${id}_captain`]===selectedPlayer.name);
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
        const Y = teamsForYear(reviewYear, meta, history), champ = Y.of(winnerOf(histYear)), tone = champ?.color || "#ffc800";
        const yearDraft = drafts?.find(d => String(d.year) === String(reviewYear));

        // Best/worst record from individual leaderboard for this specific year
        const yearMatches = histYear?.matches || [];
        const yearStats = {};
        yearMatches.forEach(m => {
          if (!m.winner) return;
          matchPlayers(m).forEach(name => {
            const st = yearStats[name] ||= { w:0, t:0, l:0 };
            st[{ win:"w", tie:"t", loss:"l" }[outcome(m, sideOf(m, name))]]++;
          });
        });
        const yearPlayers = Object.entries(yearStats).map(([name,s])=>({ name, ...s, total:s.w+s.t+s.l, pct: s.total>0?((s.w+s.t*0.5)/s.total):0 }))
          .filter(p=>p.total>0).sort((a,b)=>b.w-a.w||b.t-a.t||a.l-b.l);
        const getTeamEmoji = (name) => T.of(teamAssign[name]) && !yearDraft ? T.of(teamAssign[name]).emoji : Y.of(yearDraft?.assignments?.[name])?.emoji || "";

        // Hole in one winners this year
        const ledger = holePool?.find(h => h.id === "ledger");
        const holeWinners = (ledger?.winners || []).filter(w => String(w.year) === String(reviewYear));

        // Superlatives
        const superlatives = histYear?.superlatives || [];

        // Match counts
        const matches = (histYear.matches || []).filter(m => m.type !== "heading" && m.winner);
        const ties = matches.filter(m => m.winner === "tie").length;
        const wins = Y.list.map(t => [`${t.emoji} Wins`, matches.filter(m => m.winner === t.id).length, t.color]);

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
              <div style={{ textAlign:"center", padding:"16px", background:tint(tone,0.08), border:`1px solid ${tint(tone,0.25)}`, borderRadius:12, marginBottom:12 }}>
                <div style={{ fontSize:12, color:"rgba(255,255,255,0.55)", marginBottom:4 }}>{champ ? "🏆 Tournament Champion" : "Final score"}</div>
                <div style={{ fontSize:24, fontWeight:900, color:tone }}>{champ ? <><TeamMark team={champ} size={26}/> {champ.full}</> : matches.length ? "No outright winner" : "TBD"}</div>
                <div style={{ fontSize:18, fontWeight:700, marginTop:4 }}><Score points={yearPoints(histYear)} teams={Y.list} show={showPts}/></div>
              </div>

              {/* Match record */}
              <div style={{ display:"grid", gridTemplateColumns:`repeat(${wins.length+1},1fr)`, gap:8, marginBottom:12 }}>
                {[wins[0], ["🤝 Ties", ties, "#ffd700"], ...wins.slice(1)].map(([l,v,c])=>(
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
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:8 }}>
                    {Y.list.map(t=>(
                      <div key={t.id} style={{ padding:"10px 12px", background:tint(t.color,0.06), border:`1px solid ${tint(t.color,0.2)}`, borderRadius:10 }}>
                        <div style={{ fontSize:13, fontWeight:700, color:t.color, marginBottom:8 }}><TeamMark team={t} size={13}/> {t.name}</div>
                        {yearPlayers.filter(p=>yearDraft?.assignments?.[p.name]===t.id).map(p=>(
                          <div key={p.name} style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                            <span style={{ fontSize:12, fontWeight:600 }}>{p.name}</span>
                            <span style={{ fontSize:12, color:"rgba(255,255,255,0.55)" }}>{p.w}-{p.t}-{p.l}</span>
                          </div>
                        ))}
                      </div>
                    ))}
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
