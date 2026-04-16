// src/hooks/usePersistedList.js
import { useState, useEffect, useRef } from 'react';
import { collection, onSnapshot, addDoc, updateDoc, query, orderBy, where, getDocs } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../config/AuthContext';

export function usePersistedList(collectionName, defaultValues) {
  const [list, setList] = useState(defaultValues);
  const seeded = useRef(false);
  const { user } = useAuth();

  useEffect(() => {
    const q = query(collection(db, collectionName), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(q, async (snapshot) => {
      if (snapshot.empty && !seeded.current && user && defaultValues.length > 0) {
        seeded.current = true;
        for (const val of defaultValues) {
          await addDoc(collection(db, collectionName), {
            value: val,
            createdAt: new Date(),
          });
        }
      } else if (!snapshot.empty) {
        setList(snapshot.docs.map((d) => d.data().value));
      }
    });
    return unsub;
  }, [collectionName, user]);

  const addItem = async (newValue) => {
    if (!user) return; // guard
    const trimmed = newValue.trim();
    if (!trimmed || list.includes(trimmed)) return;
    await addDoc(collection(db, collectionName), {
      value: trimmed,
      createdAt: new Date(),
    });
  };

  const editItem = async (oldValue, newValue) => {
    if (!user) return; // guard
    const trimmed = newValue.trim();
    if (!trimmed || trimmed === oldValue) return;
    if (list.includes(trimmed)) return;
    const q = query(
      collection(db, collectionName),
      where('value', '==', oldValue)
    );
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      await updateDoc(snapshot.docs[0].ref, { value: trimmed });
    }
  };

  return [list, addItem, editItem];
}