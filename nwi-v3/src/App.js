// src/App.js
import { useState } from "react";
import PublicApp from "./pages/PublicApp";
import AdminPanel from "./pages/AdminPanel";
import AdminSignIn from "./pages/AdminSignIn";
import ConfirmHost from "./components/ConfirmDialog";
import ErrorBoundary from "./components/ErrorBoundary";
import PracticeBar from "./components/PracticeBar";
import { useAdmin } from "./firebase/useAdmin";
import { FreshOnly } from "./firebase/hooks";
import { useTheme } from "./lib/theme";
import "./theme.css";

export default function App() {
  const [page, setPage] = useState(() => sessionStorage.getItem("nwi_page") || "public");
  const { checking, user, isAdmin } = useAdmin();
  useTheme(); // redraw when it changes, because team colors are worked out in code

  const goAdmin = () => { sessionStorage.setItem("nwi_page","admin"); setPage("admin"); };
  // Switch pages here instead of reloading: a reload does nothing when the address ends in "#".
  const onBack = () => {
    sessionStorage.setItem("nwi_page","public");
    sessionStorage.removeItem("nwi_admin_section");
    setPage("public");
    window.scrollTo(0, 0);
  };

  return (
    <>
      <ConfirmHost/>
      <PracticeBar/>
      {page === "public" && <PublicApp onGoAdmin={goAdmin}/>}
      {/* The admin page only loads its data once the right account is signed in. */}
      {page === "admin" && (isAdmin
        ? <FreshOnly.Provider value={true}><ErrorBoundary><AdminPanel onBack={onBack}/></ErrorBoundary></FreshOnly.Provider>
        : <AdminSignIn checking={checking} user={user} onBack={onBack}/>)}
    </>
  );
}
