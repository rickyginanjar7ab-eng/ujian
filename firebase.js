import { initializeApp } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// GANTI blok ini dengan firebaseConfig milik Anda (Langkah 2)
const firebaseConfig = {
  apiKey: "ISI",
  authDomain: "ISI",
  projectId: "ISI",
  appId: "ISI"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export * from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
export * from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";
