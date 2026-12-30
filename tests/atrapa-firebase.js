// Atrapa public/firebase.js: te same funkcje, dane w pamięci. Steruje nią obiekt `fake`.
const user = { uid: "u1", email: "jan@example.com" };
let onUserCallback = () => {};
let listener = null;
let households = [];

export const fake = {
  failNext: null,
  emit(list, fromCache = false) { households = list; listener?.onData({ households, fromCache }); },
  deny(message) { listener?.onError(new Error(message)); },
  get listening() { return listener !== null; },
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

if (typeof window !== "undefined") window.fake = fake;
