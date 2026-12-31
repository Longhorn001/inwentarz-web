// Atrapa public/firebase.js: te same funkcje, dane w pamięci. Steruje nią obiekt `fake`.
// W podglądzie logika.js i model.js leżą obok tej strony, w testach – w ../public.
const base = typeof process === "undefined" ? "./" : "../public/";
const { NOW } = await import(`${base}logika.js`);
const { boxFrom, historyFrom, itemFrom, locationFrom } = await import(`${base}model.js`);

const user = { uid: "u1", email: "jan@example.com" };
let onUserCallback = () => {};
let listener = null;
let households = [];
let storageListener = null;
const historyListeners = new Set();
let ids = 0;
const store = { locations: new Map(), boxes: new Map(), items: new Map(), history: new Map(), thumbs: new Map() };

export const fake = {
  failNext: null,
  offline: false,
  store,
  emit(list, fromCache = false) { households = list; listener?.onData({ households, fromCache }); },
  deny(message) { listener?.onError(new Error(message)); },
  denyStorage(message) { storageListener?.onError(new Error(message)); },
  emitStorage,
  get listening() { return listener !== null; },
  get listeningStorage() { return storageListener !== null || historyListeners.size > 0; },
};

function maybeFail() {
  const message = fake.failNext;
  fake.failNext = null;
  if (message) throw new Error(message);
}

export function onUser(callback) { onUserCallback = callback; queueMicrotask(() => callback(null)); }
export async function signIn() { maybeFail(); onUserCallback(user); }
export async function signOut() { onUserCallback(null); }
export function listenHouseholds(email, onData, onError) {
  const mine = { onData, onError };
  listener = mine;
  queueMicrotask(() => { if (listener === mine) onData({ households, fromCache: false }); });
  return () => { if (listener === mine) listener = null; };
}
export async function createHousehold(u) {
  maybeFail();
  fake.emit([{ id: u.uid, name: "Mój magazyn", ownerUid: u.uid, memberEmails: [u.email] }]);
}

const setMembers = (householdId, change) => fake.emit(households.map((x) =>
  (x.id === householdId ? { ...x, memberEmails: change(x.memberEmails) } : x)));
export async function addMember(householdId, email) {
  maybeFail();
  setMembers(householdId, (list) => [...list, email.trim().toLowerCase()]);
}
export async function removeMember(householdId, email) {
  maybeFail();
  setMembers(householdId, (list) => list.filter((e) => e !== email));
}

export const newId = () => `id${++ids}`;
const list = (col, from) => [...store[col]].map(([id, d]) => from(id, d));
function emitStorage() {
  storageListener?.onData({
    locations: list("locations", locationFrom), boxes: list("boxes", boxFrom), items: list("items", itemFrom),
    fromCache: fake.offline, pending: fake.offline,
  });
  historyListeners.forEach((run) => run());
}
export function listenStorage(householdId, onData, onError) {
  const mine = { onData, onError };
  storageListener = mine;
  queueMicrotask(() => { if (storageListener === mine) emitStorage(); });
  return () => { if (storageListener === mine) storageListener = null; };
}
export function listenHistory(householdId, itemId, onData) {
  const run = () => onData(list("history", historyFrom).filter((e) => e.itemId === itemId));
  historyListeners.add(run);
  queueMicrotask(() => { if (historyListeners.has(run)) run(); });
  return () => historyListeners.delete(run);
}
export async function loadThumb(householdId, photoId) {
  const base64 = store.thumbs.get(photoId)?.data;
  return base64 ? `data:image/jpeg;base64,${base64}` : null;
}

/** Jak Firestore: zmiana jest widoczna od razu, a bez sieci obietnica nie kończy się. */
export async function commit(householdId, writes) {
  maybeFail();
  for (const { op, col, id, data } of writes) {
    if (op === "delete") { store[col].delete(id); continue; }
    if (op === "update" && !store[col].has(id)) throw new Error(`No document to update: ${col}/${id}`);
    const doc = op === "update" ? { ...store[col].get(id) } : {};
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) throw new Error(`Unsupported field value: undefined (${col}.${k})`);
      doc[k] = v === NOW ? Date.now() : v?.inc !== undefined ? (doc[k] ?? 0) + v.inc : v?.jpeg !== undefined ? v.jpeg : v;
    }
    store[col].set(id, doc);
  }
  emitStorage();
  if (fake.offline) await new Promise(() => {});
}

if (typeof window !== "undefined") window.fake = fake;
