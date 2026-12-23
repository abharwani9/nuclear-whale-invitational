// src/App.js
import { useState } from "react";
import PublicApp from "./pages/PublicApp";
import AdminPanel from "./pages/AdminPanel";
import ConfirmHost from "./components/ConfirmDialog";
import PracticeBar from "./components/PracticeBar";

export default function App() {
  const [page, setPage] = useState(() => sessionStorage.getItem("nwi_page") || "public");
  const [adminAuthed, setAdminAuthed] = useState(() => sessionStorage.getItem("nwi_admin_authed") === "true");

  const goAdmin = () => { sessionStorage.setItem("nwi_page","admin"); setPage("admin"); };
  const onAuth = () => { sessionStorage.setItem("nwi_admin_authed","true"); setAdminAuthed(true); };
  // Switch pages here instead of reloading: a reload does nothing when the address ends in "#".
  const onBack = () => {
    sessionStorage.setItem("nwi_page","public");
    sessionStorage.removeItem("nwi_admin_authed");
    sessionStorage.removeItem("nwi_admin_section");
    setAdminAuthed(false);
    setPage("public");
    window.scrollTo(0, 0);
  };

  return (
    <>
      <ConfirmHost/>
      <PracticeBar/>
      {page === "public" && (
        <PublicApp onGoAdmin={goAdmin} />
      )}
      {page === "admin" && (
        <AdminPanel
          authed={adminAuthed}
          onAuth={onAuth}
          onBack={onBack}
        />
      )}
    </>
  );
}
