// src/firebase/useAdmin.js
import { useEffect, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { auth } from "./config";
import { ADMIN_IDS } from "./admins";

const MESSAGES = {
  "auth/popup-closed-by-user": "",
  "auth/cancelled-popup-request": "",
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site and try again.",
  "auth/operation-not-allowed": "Google sign-in isn't turned on in Firebase yet.",
  "auth/configuration-not-found": "Google sign-in isn't turned on in Firebase yet.",
  "auth/unauthorized-domain": `Firebase doesn't allow sign-in from this address yet. Add ${window.location.hostname} to its authorized domains.`,
  "auth/network-request-failed": "No connection. Check your internet and try again.",
};

export function useAdmin() {
  const [user, setUser] = useState(undefined); // undefined until Firebase has checked
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return { checking: user === undefined, user: user || null, isAdmin: !!user && ADMIN_IDS.includes(user.uid) };
}

// Returns a message to show, or "" if there is nothing to say.
export async function signInAdmin() {
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, google); return ""; }
  catch (e) { return MESSAGES[e.code] ?? `Sign-in didn't work (${e.code || e.message}). If NWI is open from your Home Screen, try it in your browser.`; }
}
export const signOutAdmin = () => signOut(auth);
