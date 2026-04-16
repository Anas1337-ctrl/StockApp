// src/config/firebase.js

import AsyncStorage from "@react-native-async-storage/async-storage";
import { initializeApp } from "firebase/app";
import { getReactNativePersistence, initializeAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// const firebaseConfig = {
//   apiKey: 'AIzaSyCFZOY13_yfhFvJ-fkHQ-guUEZxJmzAdtY',
//   authDomain: 'stockmaster-193bf.firebaseapp.com',
//   projectId: 'stockmaster-193bf',
//   storageBucket: 'stockmaster-193bf.firebasestorage.app',
//   messagingSenderId: '1008624038854',
//   appId: '1:1008624038854:web:2308a781322545011cb8c7',
//   measurementId: 'G-5Y1NRJ9J4E',
// };

const firebaseConfig = {
  apiKey: "AIzaSyDx9agHBu97F0L_T_kZCX2vSSZFGppkczo",
  authDomain: "mcistockapp.firebaseapp.com",
  projectId: "mcistockapp",
  storageBucket: "mcistockapp.firebasestorage.app",
  messagingSenderId: "26426921052",
  appId: "1:26426921052:web:6042ef71c156f95d235699",
  measurementId: "G-93HH8K0VVL",
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);

export const auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage),
});

export default app;
