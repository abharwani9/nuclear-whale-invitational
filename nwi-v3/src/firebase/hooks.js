// src/firebase/hooks.js
import { useState, useEffect } from "react";
import { db } from "./config";
import { PRACTICE, onPracticeChange, practiceStore, withPractice } from "./practice";
import {
  collection, onSnapshot, doc, updateDoc, addDoc,
  deleteDoc, setDoc, getDoc as fsGetDoc, query, orderBy, runTransaction, writeBatch
} from "firebase/firestore";

// Generic real-time collection hook
export function useCollection(collectionName, orderField = null) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ref = orderField
      ? query(collection(db, collectionName), orderBy(orderField))
      : collection(db, collectionName);

    let real = null;
    const show = () => { if (real) setData(PRACTICE ? withPractice(collectionName, real, orderField) : real); };
    const stop = PRACTICE ? onPracticeChange(show) : () => {};
    const unsub = onSnapshot(ref, { includeMetadataChanges: false }, snap => {
      real = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      show();
      setLoading(false);
    }, err => { console.error(`Could not load ${collectionName}:`, err.message); setLoading(false); });
    return () => { stop(); unsub(); };
  }, [collectionName, orderField]);

  return { data, loading };
}

// Single document hook
export function useDocument(collectionName, docId) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let real = null;
    const show = () => {
      if (!real) return;
      setData((PRACTICE ? withPractice(collectionName, real) : real).find(d => d.id === docId) || null);
    };
    const stop = PRACTICE ? onPracticeChange(show) : () => {};
    const unsub = onSnapshot(doc(db, collectionName, docId), snap => {
      real = snap.exists() ? [{ id: snap.id, ...snap.data() }] : [];
      show();
      setLoading(false);
    }, err => { console.error(`Could not load ${collectionName}/${docId}:`, err.message); setLoading(false); });
    return () => { stop(); unsub(); };
  }, [collectionName, docId]);

  return { data, loading };
}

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
