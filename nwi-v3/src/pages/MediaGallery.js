// src/pages/MediaGallery.js
import { useState, useRef } from "react";
import { useCollection, firestore } from "../firebase/hooks";
import { uploadToCloudinary } from "../cloudinary/config";
import { notice } from "../components/ConfirmDialog";

function PublicVideoUpload() {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [name, setName] = useState("");
  const [file, setFile] = useState(null);
  const [done, setDone] = useState(false);
  const inputRef = useRef();

  const handleUpload = async () => {
    if (!file) return;
    setUploading(true);
    setProgress(0);
    try {
      const url = await uploadToCloudinary(file, "video", p => setProgress(p));
      await firestore.add("media", {
        type: "video",
        url,
        name: name.trim() || file.name,
        uploadedAt: new Date().toISOString(),
      });
      setDone(true);
      setFile(null);
      setName("");
      setTimeout(() => setDone(false), 3000);
    } catch(e) {
      notice("Upload failed: " + e.message);
    }
    setUploading(false);
    setProgress(0);
  };

  return (
    <div style={{ background:"var(--card)", border:"1px solid rgba(var(--ink-rgb),0.08)", borderRadius:12, padding:16, marginBottom:16 }}>
      <div style={{ fontSize:16, fontWeight:700, marginBottom:10 }}>🎬 Upload a Video</div>
      {done
        ? <div style={{ color:"var(--good)", fontSize:16, textAlign:"center", padding:"10px 0" }}>✓ Video uploaded!</div>
        : <>
          <input type="text" placeholder="Title (optional)" value={name} onChange={e=>setName(e.target.value)}
            style={{ width:"100%", background:"rgba(var(--ink-rgb),0.06)", border:"1px solid rgba(var(--ink-rgb),0.12)", borderRadius:8, color:"var(--text)", fontFamily:"inherit", fontSize:16, padding:"8px 12px", marginBottom:8, boxSizing:"border-box" }}/>
          <div onClick={()=>inputRef.current?.click()}
            style={{ border:"2px dashed rgba(var(--ink-rgb),0.15)", borderRadius:8, padding:"14px", textAlign:"center", cursor:"pointer", marginBottom:8 }}>
            {file
              ? <span style={{ fontSize:16, color:"var(--good)" }}>✓ {file.name}</span>
              : <span style={{ fontSize:16, color:"var(--soft)" }}>Tap to choose video</span>}
          </div>
          <input ref={inputRef} type="file" accept="video/*,.mp4,.mov,.m4v,.webm" style={{ display:"none" }}
            onChange={e=>setFile(e.target.files[0]||null)}/>
          {uploading
            ? <div style={{ background:"rgba(var(--ink-rgb),0.06)", borderRadius:20, overflow:"hidden", height:8, marginBottom:8 }}>
                <div style={{ width:`${progress}%`, background:"var(--good)", height:"100%", transition:"width 0.3s" }}/>
              </div>
            : null}
          <button disabled={!file||uploading} onClick={handleUpload}
            style={{ width:"100%", padding:"10px", background:file&&!uploading?"linear-gradient(135deg,#15803d,#22c55e)":"rgba(var(--ink-rgb),0.06)", border:"none", borderRadius:8, color:file&&!uploading?"#000":"var(--dim)", fontFamily:"inherit", fontSize:16, fontWeight:700, cursor:file&&!uploading?"pointer":"default" }}>
            {uploading?`Uploading ${progress}%...`:"Upload video"}
          </button>
        </>}
    </div>
  );
}

export default function MediaGallery() {
  const [mediaTab, setMediaTab] = useState("photos");
  const [lightbox, setLightbox] = useState(null);
  const [pdfViewer, setPdfViewer] = useState(null);
  const { data: media, loading } = useCollection("media");

  const photos = media.filter(m => m.type === "photo");
  const video  = media.filter(m => m.type === "video");
  const docs   = media.filter(m => m.type === "doc");
  const links  = media.filter(m => m.type === "link");

  return (
    <div>
      <style>{`
        .media-tab-btn{padding:7px 14px;background:var(--card);border:1px solid rgba(var(--ink-rgb),0.08);border-radius:20px;color:var(--dim);font-family:inherit;font-size:16px;font-weight:600;cursor:pointer;white-space:nowrap;}
        .media-tab-btn.active{background:rgba(var(--ink-rgb),0.1);border-color:rgba(var(--ink-rgb),0.25);color:var(--ink);}
        .photo-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px;}
        .photo-thumb{aspect-ratio:1;border-radius:10px;overflow:hidden;cursor:pointer;position:relative;background:rgba(var(--ink-rgb),0.06);}
        .photo-thumb img{width:100%;height:100%;object-fit:cover;transition:transform 0.2s;}
        .photo-thumb:hover img{transform:scale(1.04);}
        .photo-thumb .ov{position:absolute;inset:0;background:rgba(0,0,0,0.5);opacity:0;transition:opacity 0.2s;display:flex;align-items:center;justify-content:center;font-size:20px;}
        .photo-thumb:hover .ov{opacity:1;}
        .lightbox-backdrop{position:fixed;inset:0;background:rgba(0,0,0,0.93);z-index:200;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top) + 20px) 20px calc(env(safe-area-inset-bottom) + 20px);}
        .lightbox-img{max-width:100%;max-height:80vh;border-radius:10px;object-fit:contain;}
        .pdf-backdrop{position:fixed;inset:0;background:#0d1117;z-index:200;display:flex;flex-direction:column;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom);}
        audio{width:100%;height:36px;outline:none;border-radius:8px;margin-top:6px;}
        .dl-btn{padding:6px 12px;background:none;border:1px solid rgba(var(--ink-rgb),0.2);border-radius:8px;color:var(--soft);font-family:inherit;font-size:16px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block;}
      `}</style>

      <div style={{ fontSize:26, fontWeight:900, marginBottom:16 }}>Media Vault</div>

      <div style={{ display:"flex", gap:8, marginBottom:20, flexWrap:"wrap" }}>
        {[["photos",`📸 Photos (${photos.length})`],["video",`🎬 Video (${video.length})`],["docs",`📄 Docs (${docs.length})`],["links",`🔗 Links (${links.length})`]].map(([id,label])=>(
          <button key={id} className={`media-tab-btn${mediaTab===id?" active":""}`} onClick={()=>setMediaTab(id)}>{label}</button>
        ))}
      </div>

      {loading && <div style={{ textAlign:"center", padding:"40px 0", color:"var(--dim)" }}>Loading...</div>}

      {/* PHOTOS */}
      {mediaTab==="photos" && (
        <div>
          {/* Public upload zone - always visible */}
          <PublicPhotoUpload/>

          {photos.length>0 && (
            <div style={{ marginTop:20 }}>
              <div style={{ fontSize:16, fontWeight:700, color:"var(--dim)", marginBottom:12 }}>Gallery ({photos.length})</div>
              <div className="photo-grid">
                {[...photos].reverse().map(p=>(
                  <div key={p.id} className="photo-thumb" onClick={()=>setLightbox({url:p.url,caption:p.caption,uploader:p.uploader})}>
                    <img src={p.url} alt={p.caption||"photo"} loading="lazy"/>
                    <div className="ov">🔍</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* AUDIO */}
      {mediaTab==="video" && (
        <div>
          {/* Public upload */}
          <PublicVideoUpload/>
          {video.length===0
            ? <EmptyState icon="🎬" text="No videos yet — be the first to upload!"/>
            : video.map(a=>(
              <div key={a.id} style={{ background:"var(--card)", border:"1px solid rgba(var(--ink-rgb),0.08)", borderRadius:12, padding:16, marginBottom:10 }}>
                <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                  <div style={{ fontSize:26 }}>🎬</div>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:16, fontWeight:700 }}>{a.name||"Video"}</div>
                    {a.description&&<div style={{ fontSize:16, color:"var(--soft)" }}>{a.description}</div>}
                  </div>
                  <a href={a.url} download={a.name||"video"} className="dl-btn">⬇</a>
                </div>
                <video controls src={a.url} style={{ width:"100%", borderRadius:8, marginTop:6 }} preload="none"/>
              </div>
            ))
          }
        </div>
      )}

      {/* DOCS */}
      {mediaTab==="docs" && (
        <div>
          {docs.length===0
            ? <EmptyState icon="📄" text="No documents yet — admins can add scorecards and PDFs"/>
            : docs.map(d=>(
              <div key={d.id} style={{ background:"var(--card)", border:"1px solid rgba(var(--ink-rgb),0.08)", borderRadius:12, padding:"13px 16px", marginBottom:10, display:"flex", alignItems:"center", gap:12, cursor:"pointer" }}
                onClick={()=>setPdfViewer({url:d.url,name:d.name||"Document"})}>
                <div style={{ fontSize:28 }}>📋</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:16, fontWeight:700 }}>{d.name||"Document"}</div>
                  {d.description&&<div style={{ fontSize:16, color:"var(--soft)" }}>{d.description}</div>}
                </div>
                <div style={{ display:"flex", gap:8 }}>
                  <a href={d.url} download={d.name} className="dl-btn" onClick={e=>e.stopPropagation()}>⬇</a>
                  <button className="dl-btn" style={{ borderColor:"rgba(0,170,255,0.3)", color:"var(--water)" }}>👁 View</button>
                </div>
              </div>
            ))
          }
        </div>
      )}

      {/* LINKS */}
      {mediaTab==="links" && (
        <div>
          {/* Public link upload */}
          <PublicLinkUpload/>

          {links.length>0 && (
            <div style={{ marginTop:20 }}>
              <div style={{ fontSize:16, fontWeight:700, color:"var(--dim)", marginBottom:12 }}>All Links ({links.length})</div>
              {[...links].reverse().map(l=>(
                <a key={l.id} href={l.url} target="_blank" rel="noreferrer"
                  style={{ display:"block", background:"var(--card)", border:"1px solid rgba(var(--ink-rgb),0.08)", borderRadius:12, padding:"13px 16px", marginBottom:10, textDecoration:"none" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                    <div style={{ fontSize:26 }}>{l.icon||"🔗"}</div>
                    <div style={{ flex:1 }}>
                      <div style={{ fontSize:16, fontWeight:700, color:"var(--text)" }}>{l.name||l.url}</div>
                      {l.description&&<div style={{ fontSize:16, color:"var(--soft)" }}>{l.description}</div>}
                      <div style={{ fontSize:15, color:"rgba(0,170,255,0.6)", marginTop:3 }}>{l.url}</div>
                    </div>
                    <div style={{ fontSize:16, color:"var(--soft)" }}>→</div>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lightbox */}
      {lightbox && (
        <div data-theme="dark" className="lightbox-backdrop" style={{ color:"#f1f5f9" }} onClick={()=>setLightbox(null)}>
          <div style={{ position:"absolute", top:16, right:16, display:"flex", gap:8 }}>
            <a href={lightbox.url} download className="dl-btn" onClick={e=>e.stopPropagation()}>⬇ Save</a>
            <button className="dl-btn" style={{ borderColor:"rgba(255,80,80,0.4)", color:"var(--bad)" }} onClick={()=>setLightbox(null)}>✕</button>
          </div>
          <img className="lightbox-img" src={lightbox.url} alt={lightbox.caption||""} onClick={e=>e.stopPropagation()}/>
          {(lightbox.caption||lightbox.uploader)&&(
            <div style={{ marginTop:12, textAlign:"center" }}>
              {lightbox.caption&&<div style={{ fontSize:16, color:"var(--soft)" }}>{lightbox.caption}</div>}
              {lightbox.uploader&&<div style={{ fontSize:16, color:"var(--soft)", marginTop:3 }}>📸 {lightbox.uploader}</div>}
            </div>
          )}
        </div>
      )}

      {/* PDF Viewer */}
      {pdfViewer && (
        <div data-theme="dark" className="pdf-backdrop" style={{ color:"#f1f5f9" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, padding:"12px 16px", borderBottom:"1px solid rgba(var(--ink-rgb),0.08)", background:"var(--panel)" }}>
            <button className="dl-btn" onClick={()=>setPdfViewer(null)}>← Back</button>
            <div style={{ flex:1, fontSize:16, fontWeight:700 }}>{pdfViewer.name}</div>
            <a href={pdfViewer.url} download={pdfViewer.name} className="dl-btn">⬇ Save</a>
          </div>
          <iframe src={pdfViewer.url} style={{ flex:1, border:"none", width:"100%", background:"#fff" }} title={pdfViewer.name}/>
        </div>
      )}
    </div>
  );
}

// ── PUBLIC PHOTO UPLOAD (no required fields) ──────────────────────────────
function PublicPhotoUpload() {
  const [file, setFile]         = useState(null);
  const [preview, setPreview]   = useState(null);
  const [caption, setCaption]   = useState("");
  const [uploaderName, setUploaderName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(null);
  const [done, setDone]         = useState(false);
  const fileRef = useRef();

  const handleFile = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 20*1024*1024) { notice("File too large — max 20MB"); return; }
    setFile(f); setPreview(URL.createObjectURL(f)); setDone(false);
  };

  const upload = async () => {
    if (!file) return;
    setUploading(true); setProgress(0);
    try {
      const url = await uploadToCloudinary(file, "photo", setProgress);
      await firestore.add("media", {
        type: "photo",
        url,
        caption: caption.trim() || "",
        uploader: uploaderName.trim() || "Anonymous",
        uploadedAt: new Date().toISOString(),
      });
      setFile(null); setPreview(null); setCaption(""); setUploaderName(""); setProgress(null); setDone(true);
      if (fileRef.current) fileRef.current.value = "";
    } catch(e) {
      const msg = e.message.includes("YOUR_CLOUD") ? "Cloudinary not configured yet — contact admin" : "Upload failed: " + e.message;
      notice(msg); setProgress(null);
    }
    setUploading(false);
  };

  const iStyle = { background:"rgba(var(--ink-rgb),0.06)", border:"1px solid rgba(var(--ink-rgb),0.1)", borderRadius:8, color:"var(--text)", fontFamily:"inherit", fontSize:16, padding:"8px 11px", width:"100%", outline:"none" };

  return (
    <div style={{ background:"rgba(0,170,255,0.05)", border:"1px dashed rgba(0,170,255,0.25)", borderRadius:12, padding:16 }}>
      <div style={{ fontSize:16, fontWeight:700, color:"var(--water)", marginBottom:12 }}>📸 Add a Photo</div>

      {done && (
        <div style={{ padding:"10px 14px", background:"rgba(var(--good-rgb),0.12)", border:"1px solid rgba(var(--good-rgb),0.3)", borderRadius:8, fontSize:16, color:"var(--good)", marginBottom:12, textAlign:"center" }}>
          ✅ Photo uploaded! <button onClick={()=>setDone(false)} style={{ background:"none", border:"none", color:"var(--good)", cursor:"pointer", textDecoration:"underline", fontSize:16 }}>Add another</button>
        </div>
      )}

      {!done && (
        <>
          <input ref={fileRef} type="file" accept="image/*" style={{ display:"none" }} onChange={handleFile}/>
          {preview
            ? <div style={{ position:"relative", marginBottom:10 }}>
                <img src={preview} alt="preview" style={{ width:"100%", maxHeight:200, objectFit:"cover", borderRadius:8 }}/>
                <button onClick={()=>{setFile(null);setPreview(null);if(fileRef.current)fileRef.current.value="";}}
                  style={{ position:"absolute", top:6, right:6, background:"rgba(0,0,0,0.7)", border:"none", borderRadius:"50%", width:28, height:28, color:"#fff", cursor:"pointer", fontSize:16, display:"flex", alignItems:"center", justifyContent:"center" }}>✕</button>
              </div>
            : <button onClick={()=>fileRef.current.click()}
                style={{ width:"100%", padding:"14px", background:"var(--card)", border:"2px dashed rgba(var(--ink-rgb),0.15)", borderRadius:10, color:"var(--dim)", fontFamily:"inherit", fontSize:16, cursor:"pointer", marginBottom:10 }}>
                📷 Choose Photo
              </button>
          }

          {file && (
            <>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:8 }}>
                <div>
                  <div style={{ fontSize:15, color:"var(--soft)", marginBottom:4 }}>Your name (optional)</div>
                  <input style={iStyle} value={uploaderName} onChange={e=>setUploaderName(e.target.value)} placeholder="e.g. Mike T."/>
                </div>
                <div>
                  <div style={{ fontSize:15, color:"var(--soft)", marginBottom:4 }}>Caption (optional)</div>
                  <input style={iStyle} value={caption} onChange={e=>setCaption(e.target.value)} placeholder="What's this?"/>
                </div>
              </div>

              {progress !== null && (
                <div style={{ marginBottom:10 }}>
                  <div style={{ height:5, background:"rgba(var(--ink-rgb),0.08)", borderRadius:3, overflow:"hidden" }}>
                    <div style={{ height:"100%", width:`${progress}%`, background:"linear-gradient(90deg,#0066cc,#00ccff)", borderRadius:3, transition:"width 0.3s" }}/>
                  </div>
                  <div style={{ fontSize:15, color:"var(--soft)", marginTop:3 }}>{progress}% uploading...</div>
                </div>
              )}

              <button onClick={upload} disabled={uploading}
                style={{ width:"100%", padding:"11px", background:"linear-gradient(135deg,#0066cc,#00ccff)", border:"none", borderRadius:8, color:"#fff", fontFamily:"inherit", fontSize:16, fontWeight:700, cursor:uploading?"not-allowed":"pointer", opacity:uploading?0.7:1 }}>
                {uploading ? `Uploading ${progress}%...` : "⬆ Upload Photo"}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ── PUBLIC LINK UPLOAD (no required fields) ───────────────────────────────
function PublicLinkUpload() {
  const [url, setUrl]       = useState("");
  const [name, setName]     = useState("");
  const [icon, setIcon]     = useState("🔗");
  const [saving, setSaving] = useState(false);
  const [done, setDone]     = useState(false);

  const save = async () => {
    if (!url.trim()) return notice("Paste a link first");
    setSaving(true);
    try {
      await firestore.add("media", {
        type: "link",
        url: url.trim(),
        name: name.trim() || url.trim(),
        icon: icon || "🔗",
        uploadedAt: new Date().toISOString(),
      });
      setUrl(""); setName(""); setIcon("🔗"); setDone(true);
    } catch(e) { notice("Error: " + e.message); }
    setSaving(false);
  };

  const iStyle = { background:"rgba(var(--ink-rgb),0.06)", border:"1px solid rgba(var(--ink-rgb),0.1)", borderRadius:8, color:"var(--text)", fontFamily:"inherit", fontSize:16, padding:"8px 11px", width:"100%", outline:"none" };

  return (
    <div style={{ background:"rgba(255,69,0,0.05)", border:"1px dashed rgba(255,69,0,0.25)", borderRadius:12, padding:16, marginBottom:4 }}>
      <div style={{ fontSize:16, fontWeight:700, color:"var(--amber)", marginBottom:12 }}>🔗 Add a Link</div>

      {done && (
        <div style={{ padding:"10px 14px", background:"rgba(var(--good-rgb),0.12)", border:"1px solid rgba(var(--good-rgb),0.3)", borderRadius:8, fontSize:16, color:"var(--good)", marginBottom:12, textAlign:"center" }}>
          ✅ Link added! <button onClick={()=>setDone(false)} style={{ background:"none", border:"none", color:"var(--good)", cursor:"pointer", textDecoration:"underline", fontSize:16 }}>Add another</button>
        </div>
      )}

      {!done && (
        <>
          <div style={{ marginBottom:8 }}>
            <div style={{ fontSize:15, color:"var(--soft)", marginBottom:4 }}>URL *</div>
            <input style={iStyle} value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://rapchat.com/..."/>
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr auto", gap:8, marginBottom:12 }}>
            <div>
              <div style={{ fontSize:15, color:"var(--soft)", marginBottom:4 }}>Label (optional)</div>
              <input style={iStyle} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Nukes Theme Song"/>
            </div>
            <div>
              <div style={{ fontSize:15, color:"var(--soft)", marginBottom:4 }}>Icon</div>
              <input style={{ ...iStyle, width:60, textAlign:"center" }} value={icon} onChange={e=>setIcon(e.target.value)}/>
            </div>
          </div>
          <button onClick={save} disabled={saving}
            style={{ width:"100%", padding:"11px", background:"linear-gradient(135deg,#ff4500,#ff8c00)", border:"none", borderRadius:8, color:"#fff", fontFamily:"inherit", fontSize:16, fontWeight:700, cursor:saving?"not-allowed":"pointer", opacity:saving?0.7:1 }}>
            {saving ? "Saving..." : "Add link"}
          </button>
        </>
      )}
    </div>
  );
}

function EmptyState({ icon, text }) {
  return (
    <div style={{ textAlign:"center", padding:"50px 20px", color:"var(--faint)" }}>
      <div style={{ fontSize:40, marginBottom:12 }}>{icon}</div>
      <div style={{ fontSize:16, lineHeight:1.4 }}>{text}</div>
    </div>
  );
}

// Keep PlayerUploadZone export for backward compatibility
export function PlayerUploadZone() { return null; }
