// src/firebase/useAdmin.js
// Admin sign-in. Google is the main way in; an email and password is the backup.
// Firebase remembers the sign-in on each device until someone signs out.
import { useEffect, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut } from "firebase/auth";
import { auth } from "./config";
import { ADMIN_IDS } from "./admins";

const OFF = "This way of signing in isn't turned on in Firebase yet.";
const WRONG = "That email and password don't match. Try again, or reset the password.";
const MESSAGES = {
  "auth/popup-closed-by-user": "",
  "auth/cancelled-popup-request": "",
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site, or use email and password.",
  "auth/operation-not-allowed": OFF,
  "auth/configuration-not-found": OFF,
  "auth/unauthorized-domain": `Firebase doesn't allow Google sign-in from this address yet. Add ${window.location.hostname} to its authorized domains.`,
  "auth/network-request-failed": "No connection. Check your internet and try again.",
  "auth/invalid-credential": WRONG,
  "auth/invalid-login-credentials": WRONG,
  "auth/wrong-password": WRONG,
  "auth/user-not-found": WRONG,
  "auth/invalid-email": "Check the email address.",
  "auth/missing-email": "Enter your email first.",
  "auth/missing-password": "Enter your password.",
  "auth/too-many-requests": "Too many tries. Wait a few minutes, or reset the password.",
};

export function useAdmin() {
  const [user, setUser] = useState(undefined); // undefined until Firebase has checked
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return { checking: user === undefined, user: user || null, isAdmin: !!user && ADMIN_IDS.includes(user.uid) };
}

// Each of these returns a message to show, or "" if there is nothing to say.
const attempt = async (action, done = "") => {
  try { await action(); return done; }
  catch (e) { return MESSAGES[e.code] ?? `That didn't work (${e.code || e.message}).`; }
};
export const signInGoogle = () => {
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: "select_account" });
  return attempt(() => signInWithPopup(auth, google));
};
export const signInEmail = (email, password) => attempt(() => signInWithEmailAndPassword(auth, email.trim(), password));
export const resetPassword = (email) => attempt(() => sendPasswordResetEmail(auth, email.trim()), "If that email is set up, a reset link is on its way. Check spam too.");
export const signOutAdmin = () => signOut(auth);
