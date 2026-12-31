// Nazwy kolekcji i pól wspólne z Androidem (data/Models.kt).
// Każdą zmianę wprowadzaj w obu aplikacjach w tym samym wydaniu.
export const FIELDS = {
  HOUSEHOLDS: "households",
  NAME: "name",
  OWNER_UID: "ownerUid",
  MEMBER_EMAILS: "memberEmails",
  CREATED_AT: "createdAt",
};

/** Kolekcje w households/{id}/… */
export const COLLECTIONS = {
  LOCATIONS: "locations",
  BOXES: "boxes",
  ITEMS: "items",
  THUMBS: "thumbs",
  HISTORY: "history",
};

/** Wartości pola `type` w historii. */
export const MOVES = { ADDED: "added", MOVED: "moved", QUANTITY: "quantity", DELETED: "deleted", RESTORED: "restored" };

export const UNITS = ["szt.", "m", "l", "kg", "opak."];
export const CATEGORIES = [
  "Narzędzia", "Elektronarzędzia", "Klucze i nasadki", "Wkrętaki i bity", "Szczypce i cęgi",
  "Wiertła, tarcze i ścierne", "Pomiarowe",
  "Silikony, kleje i pianki", "Spreje i smary", "Zaprawy i gipsy", "Taśmy i folie", "Izolacja i wygłuszenie",
  "Malowanie", "Drewno i płyty",
  "Elektryka", "Oświetlenie i baterie", "Hydraulika", "Śruby i mocowania",
  "Garnki i patelnie", "Miski i pojemniki", "Naczynia i sztućce", "Przybory kuchenne", "AGD",
  "Ubrania", "Buty", "Pościel i ręczniki", "Pranie i prasowanie", "Torby i walizki", "Dekoracje",
  "BHP i ochrona", "Środki czystości", "Ogród", "Sezonowe", "Sport", "Dom", "Inne",
];
export const MAX_MEMBERS = 10;

/** Pola rzeczy, które zmienia formularz. */
export const ITEM_FIELDS = [
  "boxId", "locationId", "name", "category", "quantity", "unit", "tags", "brand", "model", "boughtDate", "price", "notes",
];

export const DEFAULT_HOUSEHOLD_NAME = "Mój magazyn";

const text = (v) => (typeof v === "string" ? v : "");
const number = (v, missing) => (typeof v === "number" && Number.isFinite(v) ? v : missing);
const millis = (v) => (typeof v?.toMillis === "function" ? v.toMillis() : number(v, null));

export const locationFrom = (id, d) => ({
  id, name: text(d.name), notes: text(d.notes), deleted: d.deleted === true,
});

export const boxFrom = (id, d) => ({
  id, locationId: text(d.locationId), code: text(d.code), name: text(d.name), notes: text(d.notes),
  photo: text(d.photo), deleted: d.deleted === true,
});

/** locationId liczy się tylko wtedy, gdy rzecz nie leży w skrzyni (boxId jest puste). */
export const itemFrom = (id, d) => ({
  id, boxId: text(d.boxId), locationId: text(d.locationId), name: text(d.name), category: text(d.category),
  quantity: number(d.quantity, 1), unit: text(d.unit) || UNITS[0],
  tags: Array.isArray(d.tags) ? d.tags.filter((t) => typeof t === "string") : [],
  brand: text(d.brand), model: text(d.model), boughtDate: text(d.boughtDate), price: number(d.price, null),
  notes: text(d.notes), photo: text(d.photo), deleted: d.deleted === true,
  updatedAt: millis(d.updatedAt), updatedBy: text(d.updatedBy),
});

export const historyFrom = (id, d) => ({
  id, itemId: text(d.itemId), itemName: text(d.itemName), type: text(d.type), fromBox: text(d.fromBox),
  toBox: text(d.toBox), fromLocation: text(d.fromLocation), toLocation: text(d.toLocation), qty: number(d.qty, 0), by: text(d.by), date: millis(d.date),
});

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
