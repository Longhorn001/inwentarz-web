// Jedyne miejsce, które zna Firebase. Testy podstawiają tu atrapę o tych samych funkcjach.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut as fbSignOut,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, doc, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager,
  query, serverTimestamp, setDoc, where,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./config.js";
import { DEFAULT_HOUSEHOLD_NAME, FIELDS, householdFrom, normalizeEmail } from "./model.js";

if (!firebaseConfig.apiKey) throw new Error("Brak konfiguracji Firebase w pliku config.js");

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

export const onUser = (callback) =>
  onAuthStateChanged(auth, (u) => callback(u ? { uid: u.uid, email: u.email } : null));
export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const signOut = () => fbSignOut(auth);

/** Zmiany metadanych są potrzebne, żeby zauważyć przejście „pusto z pamięci” → „pusto z serwera”. */
export function listenHouseholds(email, onData, onError) {
  const mine = query(
    collection(db, FIELDS.HOUSEHOLDS),
    where(FIELDS.MEMBER_EMAILS, "array-contains", normalizeEmail(email)),
  );
  return onSnapshot(mine, { includeMetadataChanges: true }, (snap) => onData({
    households: snap.docs.map((d) => householdFrom(d.id, d.data())),
    fromCache: snap.metadata.fromCache,
  }), onError);
}

/** Id magazynu = uid właściciela, więc dwa urządzenia nie założą dwóch osobnych magazynów. */
export const createHousehold = (user) => setDoc(doc(db, FIELDS.HOUSEHOLDS, user.uid), {
  [FIELDS.NAME]: DEFAULT_HOUSEHOLD_NAME,
  [FIELDS.OWNER_UID]: user.uid,
  [FIELDS.MEMBER_EMAILS]: [normalizeEmail(user.email)],
  [FIELDS.CREATED_AT]: serverTimestamp(),
});
