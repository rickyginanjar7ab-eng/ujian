import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// GANTI blok ini dengan firebaseConfig milik Anda (Langkah 2)
const firebaseConfig = {
  apiKey: "AIzaSyCM1bMC98ku12m0Xpsg6grVodcb8x2ZvNU",
  authDomain: "ujian-56126.firebaseapp.com",
  projectId: "ujian-56126",
  storageBucket: "ujian-56126.firebasestorage.app",
  messagingSenderId: "790876832137",
  appId: "1:790876832137:web:557012c468926dc3ce2158"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export * from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
export * from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
