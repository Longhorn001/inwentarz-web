// Jedyne miejsce, które zna Firebase. Testy podstawiają tu atrapę o tych samych funkcjach.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut as fbSignOut,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  arrayRemove, arrayUnion, Bytes, collection, doc, getDoc, getDocFromCache, increment, initializeFirestore, onSnapshot,
  persistentLocalCache, persistentMultipleTabManager, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./config.js";
import { NOW } from "./logika.js";
import {
  boxFrom, COLLECTIONS, DEFAULT_HOUSEHOLD_NAME, FIELDS, historyFrom, householdFrom, itemFrom, locationFrom, normalizeEmail,
} from "./model.js";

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

const setMembers = (householdId, change) =>
  updateDoc(doc(db, FIELDS.HOUSEHOLDS, householdId), { [FIELDS.MEMBER_EMAILS]: change });
export const addMember = (householdId, email) => setMembers(householdId, arrayUnion(normalizeEmail(email)));
export const removeMember = (householdId, email) => setMembers(householdId, arrayRemove(email));

const inside = (householdId, col) => collection(db, FIELDS.HOUSEHOLDS, householdId, col);
export const newId = () => doc(collection(db, FIELDS.HOUSEHOLDS)).id;

/** Miejsca, skrzynie i rzeczy na żywo; pierwszy wynik dopiero, gdy są wszystkie trzy. */
export function listenStorage(householdId, onData, onError) {
  const parts = {};
  const listen = (key, from) => onSnapshot(inside(householdId, key), { includeMetadataChanges: true }, (snap) => {
    parts[key] = { list: snap.docs.map((d) => from(d.id, d.data({ serverTimestamps: "estimate" }))), meta: snap.metadata };
    const all = Object.values(parts);
    if (all.length < 3) return;
    onData({
      locations: parts.locations.list,
      boxes: parts.boxes.list,
      items: parts.items.list,
      fromCache: all.some((p) => p.meta.fromCache),
      pending: all.some((p) => p.meta.hasPendingWrites),
    });
  }, onError);
  const stops = [
    listen(COLLECTIONS.LOCATIONS, locationFrom),
    listen(COLLECTIONS.BOXES, boxFrom),
    listen(COLLECTIONS.ITEMS, itemFrom),
  ];
  return () => stops.forEach((stop) => stop());
}

export const listenHistory = (householdId, itemId, onData, onError) => onSnapshot(
  query(inside(householdId, COLLECTIONS.HISTORY), where("itemId", "==", itemId)),
  (snap) => onData(snap.docs.map((d) => historyFrom(d.id, d.data({ serverTimestamps: "estimate" })))),
  onError,
);

/** Miniatura jako adres data: albo `null`. Id jest niezmienne, więc pamięć lokalna zawsze wystarcza. */
export async function loadThumb(householdId, photoId) {
  const ref = doc(inside(householdId, COLLECTIONS.THUMBS), photoId);
  const snap = await getDocFromCache(ref).then((s) => (s.exists() ? s : getDoc(ref)), () => getDoc(ref));
  const bytes = snap.data()?.data;
  return bytes ? `data:image/jpeg;base64,${bytes.toBase64()}` : null;
}

function encode(value) {
  if (value === NOW) return serverTimestamp();
  if (value?.inc !== undefined) return increment(value.inc);
  if (value?.jpeg !== undefined) return Bytes.fromBase64String(value.jpeg);
  return value;
}

/**
 * Zapisy z logika.js w paczkach (limit Firestore to 500). Bez sieci czekają w kolejce,
 * a obietnica kończy się dopiero po potwierdzeniu serwera – ekran nie może na nią czekać.
 */
export async function commit(householdId, writes) {
  const packs = [];
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    for (const { op, col, id, data } of writes.slice(i, i + 400)) {
      const ref = doc(inside(householdId, col), id);
      if (op === "delete") batch.delete(ref);
      else batch[op](ref, Object.fromEntries(Object.entries(data).map(([k, v]) => [k, encode(v)])));
    }
    packs.push(batch.commit());
  }
  await Promise.all(packs);
}
