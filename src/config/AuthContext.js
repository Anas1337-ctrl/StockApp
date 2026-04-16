// src/config/AuthContext.js
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, db } from './firebase';

const AuthContext = createContext({});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState('user');
  const [mustChangePassword, setMustChangePassword] = useState(false);

  useEffect(() => {
    if (!auth) { 
      setLoading(false); 
      return; 
    }

    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);

      if (u) {
        try {
          const snap = await getDoc(doc(db, 'users', u.uid));
          if (snap.exists()) {
            const data = snap.data();
            setRole(data.role ?? 'user');
            setMustChangePassword(data.mustChangePassword === true);
          } else {
            setRole('user');
            setMustChangePassword(false);
          }
        } catch {
          setRole('user');
          setMustChangePassword(false);
        }
      } else {
        setRole('user');
        setMustChangePassword(false);
      }

      setLoading(false);
    });

    return unsub;
  }, []);

  const login  = (email, password) => signInWithEmailAndPassword(auth, email, password);
  const logout = () => signOut(auth);

  const clearMustChangePassword = async () => {
    if (!auth?.currentUser) return;
    await updateDoc(doc(db, 'users', auth.currentUser.uid), {
      mustChangePassword: false,
    });
    setMustChangePassword(false);
  };

  const isMaster = role === 'master';

const initials = (() => {
  if (!user?.email) return null;

  const namePart = user.email.split('@')[0];

  // Remove separators
  const clean = namePart.replace(/[._\-]/g, '');

  // Extract only letters
  const letters = clean.replace(/[^a-zA-Z]/g, '');

  // Case 1: Has enough letters → take first 2
  if (letters.length >= 2) {
    return letters.slice(0, 2).toUpperCase();
  }

  // Case 2: Only 1 letter → combine with a number (if exists)
  const alphanumeric = clean.slice(0, 2).toUpperCase();
  if (alphanumeric.length === 2) {
    return alphanumeric;
  }

  // Case 3: fallback
  return 'U';
})();

  const displayName = user?.email?.split('@')[0] ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        logout,
        initials,
        displayName,
        isMaster,
        mustChangePassword,
        clearMustChangePassword,
      }}
    >
      {children} 
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);