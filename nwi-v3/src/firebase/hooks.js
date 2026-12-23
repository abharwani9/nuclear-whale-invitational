// src/firebase/hooks.js
import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import app, { db } from "./config";
import { PRACTICE, onPracticeChange, practiceStore, withPractice } from "./practice";
import { createStore } from "./store";
import {
  collection, onSnapshot, doc, updateDoc, addDoc, disableNetwork, enableNetwork,
  deleteDoc, setDoc, getDoc as fsGetDoc, query, orderBy, runTransaction, writeBatch
} from "firebase/firestore";

// Public lists that are kept up to date between pages and saved on the device.
const SHARED = ["roster", "rounds", "schedule", "competitions", "history", "rules", "holepool", "drafts", "media", "golf_rounds", "meta"];
const SAVED = "nwi_saved_";
const toDocs = (snap, id) => id ? (snap.exists() ? [{ id: snap.id, ...snap.data() }] : []) : snap.docs.map(d => ({ id: d.id, ...d.data() }));

let reconnecting = false;
async function reconnect() {
  if (reconnecting) return;
  reconnecting = true;
  try { await disableNetwork(db); await enableNetwork(db); } catch (e) { /* tried again next time */ }
  setTimeout(() => { reconnecting = false; }, 10000);
}

const store = createStore({
  listen: ({ col, order, id }, onData, onError) => {
    const ref = id ? doc(db, col, id) : order ? query(collection(db, col), orderBy(order)) : collection(db, col);
    return onSnapshot(ref, { includeMetadataChanges: true },
      snap => onData(toDocs(snap, id), !snap.metadata.fromCache, id ? true : snap.docChanges().length > 0),
      err => { console.error(`Could not load ${col}:`, err.message); onError(); });
  },
  fetchOnce: async ({ col, order, id }) => {
    const lite = await import("firebase/firestore/lite");
    const plain = lite.getFirestore(app);
    if (id) return toDocs(await lite.getDoc(lite.doc(plain, col, id)), id);
    const all = lite.collection(plain, col);
    return toDocs(await lite.getDocs(order ? lite.query(all, lite.orderBy(order)) : all));
  },
  reconnect,
  saved: {
    read: (key) => { try { const d = JSON.parse(localStorage.getItem(SAVED + key)); return Array.isArray(d) ? d : null; } catch (e) { return null; } },
    write: (key, docs) => { try { localStorage.setItem(SAVED + key, JSON.stringify(docs)); } catch (e) { /* storage is full or blocked */ } },
  },
  view: ({ col, order }, docs) => PRACTICE ? withPractice(col, docs, order) : docs,
  shared: ({ col }) => SHARED.includes(col),
});
if (PRACTICE) onPracticeChange(store.redraw);

// Phones drop the connection while the app is in the background.
if (typeof document !== "undefined") {
  let left = 0;
  const back = () => { if (left && Date.now() - left > 15000) { store.refresh(); reconnect(); } left = 0; };
  document.addEventListener("visibilitychange", () => { if (document.hidden) left = Date.now(); else back(); });
  window.addEventListener("online", () => { store.refresh(); reconnect(); });
}

// Admin pages wait for the server's copy, so nobody edits an old one.
export const FreshOnly = createContext(false);
const NONE = [];

function useLive(col, order, id) {
  const freshOnly = useContext(FreshOnly);
  const subscribe = useCallback(fn => store.subscribe({ col, order, id }, fn), [col, order, id]);
  const { docs, fresh, failed } = useSyncExternalStore(subscribe, () => store.get({ col, order, id }));
  const ready = docs && (fresh || !freshOnly);
  return { docs: ready ? docs : null, loading: !ready && !failed };
}

export function useCollection(collectionName, orderField = null) {
  const { docs, loading } = useLive(collectionName, orderField, null);
  return { data: docs || NONE, loading };
}
export function useDocument(collectionName, docId) {
  const { docs, loading } = useLive(collectionName, null, docId);
  return { data: docs?.find(d => d.id === docId) || null, loading };
}
// Load pages people are likely to open next.
export const preload = (names) => names.forEach(col => store.subscribe({ col, order: null, id: null }, () => {}));

// CRUD helpers
const readReal = async (col, id) => { const snap = await fsGetDoc(doc(db, col, id)); return snap.exists() ? { id: snap.id, ...snap.data() } : null; };

const live = {
  add: (col, data) => addDoc(collection(db, col), data),
  update: (col, id, data) => updateDoc(doc(db, col, id), data),
  delete: (col, id) => deleteDoc(doc(db, col, id)),
  set: (col, id, data) => setDoc(doc(db, col, id), data),
  // Read the latest copy, change it, and save, without overwriting anyone else's edit.
  transact: (col, id, change) => runTransaction(db, async tx => {
    const ref = doc(db, col, id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("this was deleted on another device.");
    tx.update(ref, change(snap.data()));
  }),
  // Several writes that all succeed or all fail.
  batch: async (build) => {
    const b = writeBatch(db);
    build({
      add: (col, data) => b.set(doc(collection(db, col)), data),
      update: (col, id, data) => b.update(doc(db, col, id), data),
      delete: (col, id) => b.delete(doc(db, col, id)),
    });
    await b.commit();
  },
  getDoc: readReal,
};

export const firestore = PRACTICE ? practiceStore(readReal) : live;
