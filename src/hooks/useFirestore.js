// src/hooks/useFirestore.js
import { useState, useEffect } from 'react';
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc,
  doc, query, orderBy, serverTimestamp, getDocs,
} from 'firebase/firestore';
import { db } from '../config/firebase';

// ── Generic real-time collection hook ─────────────────────────────────────────
export function useCollection(collectionName, orderField = 'createdAt') {
  const [data,    setData]    = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    const q = query(collection(db, collectionName), orderBy(orderField, 'desc'));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        setData(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => {
        console.error(`Error fetching ${collectionName}:`, err);
        setError(err);
        setLoading(false);
      }
    );
    return unsub;
  }, [collectionName]);

  const add = async (item) =>
    addDoc(collection(db, collectionName), { ...item, createdAt: serverTimestamp() });

  const update = async (id, item) =>
    updateDoc(doc(db, collectionName, id), { ...item, updatedAt: serverTimestamp() });

  const remove = async (id) =>
    deleteDoc(doc(db, collectionName, id));

  return { data, loading, error, add, update, remove };
}

// ── Batch number generator ────────────────────────────────────────────────────
export async function generateBatchNumber() {
  const snapshot = await getDocs(collection(db, 'purchases'));
  return `BATCH-${String(snapshot.size + 1).padStart(3, '0')}`;
}