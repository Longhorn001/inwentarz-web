// Nazwy kolekcji i pól wspólne z Androidem (data/Models.kt).
// Każdą zmianę wprowadzaj w obu aplikacjach w tym samym wydaniu.
export const FIELDS = {
  HOUSEHOLDS: "households",
  NAME: "name",
  OWNER_UID: "ownerUid",
  MEMBER_EMAILS: "memberEmails",
  CREATED_AT: "createdAt",
};

export const DEFAULT_HOUSEHOLD_NAME = "Mój magazyn";

/** Brakujące pole dostaje wartość domyślną, żeby starszy dokument nie zepsuł aplikacji. */
export function householdFrom(id, data) {
  const name = data[FIELDS.NAME];
  const emails = data[FIELDS.MEMBER_EMAILS];
  return {
    id,
    name: typeof name === "string" && name.trim() ? name : DEFAULT_HOUSEHOLD_NAME,
    ownerUid: data[FIELDS.OWNER_UID] ?? "",
    memberEmails: Array.isArray(emails) ? emails.filter((e) => typeof e === "string") : [],
  };
}

/** Adres w takiej postaci, w jakiej porównują go reguły Firestore. */
export const normalizeEmail = (email) => email.trim().toLowerCase();

/**
 * Który ekran pokazać po zalogowaniu.
 * Pusta lista z pamięci przeglądarki nie znaczy, że magazynu nie ma – wtedy czekamy na serwer.
 */
export function chooseScreen(snapshot, chosenId, error) {
  if (error) return { view: "failed", message: error };
  if (!snapshot) return { view: "loading" };
  const list = snapshot.households;
  if (list.length === 0) return { view: snapshot.fromCache ? "waiting" : "create" };
  const chosen = list.length === 1 ? list[0] : list.find((x) => x.id === chosenId);
  if (chosen) return { view: "home", household: chosen };
  return { view: "choose", households: [...list].sort((a, b) => a.name.localeCompare(b.name, "pl")) };
}
