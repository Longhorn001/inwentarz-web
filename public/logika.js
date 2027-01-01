// Logika bez Firebase i bez ekranu. To samo robi Android: data/Logic.kt i data/Operations.kt.
import { COLLECTIONS, ITEM_FIELDS, MAX_MEMBERS, MOVES, normalizeEmail } from "./model.js";

// ---------- tekst i szukanie ----------

/** Małe litery bez polskich znaków. „ł” nie rozkłada się w Unicode, więc jest zamieniane osobno. */
export const plain = (text) =>
  text.toLowerCase().replaceAll("ł", "l").normalize("NFD").replace(/\p{M}/gu, "");

const words = (text) => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Słowa tekstu; „8 mm” daje też „8mm”, a „8mm” i „B3” także swoje części. */
function indexWords(text) {
  const all = words(text);
  const extra = [];
  all.forEach((word, i) => {
    const next = all[i + 1];
    if (next && /\p{N}$/u.test(word) && /^\p{L}/u.test(next)) extra.push(word + next);
    const parts = word.match(/\p{N}+|\p{L}+/gu);
    if (parts.length > 1) extra.push(...parts);
  });
  return [...all, ...extra];
}

/** Każde słowo zapytania musi być początkiem któregoś słowa tekstu. */
export function matches(query, text) {
  const index = indexWords(text);
  return words(query).every((q) => index.some((w) => w.startsWith(q)));
}

/** Klucz sortowania: bez polskich znaków i z B2 przed B10. */
export const sortKey = (text) => plain(text).replace(/\d+/g, (d) => d.padStart(6, "0"));
export function compareText(a, b) {
  const x = sortKey(a);
  const y = sortKey(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export const boxLabel = (box) => [box.code, box.name].filter(Boolean).join(" · ");

// ---------- gdzie leży rzecz: w skrzyni albo luzem w miejscu ----------

/** Istniejąca skrzynia i miejsce rzeczy. Miejsce rzeczy w skrzyni wynika ze skrzyni. */
export function whereIs(item, boxes, locations) {
  const box = item.boxId ? boxes.find((b) => b.id === item.boxId && !b.deleted) : undefined;
  const placeId = box ? box.locationId : item.locationId;
  return { box, place: locations.find((l) => l.id === placeId && !l.deleted) };
}

export const whereLabel = ({ box, place }) => {
  if (box) return [boxLabel(box), place?.name].filter(Boolean).join(", ");
  return place ? `${place.name} (luzem)` : "Bez miejsca";
};

/** Gdzie leży rzecz, jako tekst: "b:id" – skrzynia, "l:id" – luzem w miejscu, "" – nigdzie. */
export const spotKey = ({ box, place }) => (box ? `b:${box.id}` : place ? `l:${place.id}` : "");
export const spotFrom = (key) => ({
  boxId: key.startsWith("b:") ? key.slice(2) : "",
  locationId: key.startsWith("l:") ? key.slice(2) : "",
});

/** Lista „Miejsce”: id i nazwa. */
export const placeOptions = (locations) => [
  ["", "Bez miejsca"],
  ...locations.filter((l) => !l.deleted).sort((a, b) => compareText(a.name, b.name)).map((l) => [l.id, l.name]),
];

/** Lista „Skrzynia” dla wybranego miejsca: najpierw luzem, potem jego skrzynie. Klucze jak w spotKey. */
export function boxOptions(boxes, locations, placeId) {
  const inside = boxes.filter((b) => !b.deleted && (whereIs({ boxId: b.id }, boxes, locations).place?.id ?? "") === placeId);
  return [
    [placeId ? `l:${placeId}` : "", "Bez skrzyni (luzem)"],
    ...inside.sort((a, b) => compareText(boxLabel(a), boxLabel(b))).map((b) => [`b:${b.id}`, boxLabel(b)]),
  ];
}

/** Podyktowany tekst dopisany do pola; pierwsza litera pustego pola jest wielka. */
export function dictated(before, spoken) {
  const text = spoken.trim();
  if (!text) return before;
  return before.trim() ? `${before.trimEnd()} ${text}` : text[0].toUpperCase() + text.slice(1);
}

/** Istniejące miejsce o tej samej nazwie. */
export const placeNamed = (locations, name) =>
  locations.find((l) => !l.deleted && plain(l.name.trim()) === plain(name.trim()));

const spotOf = (x) => ({ boxId: x.boxId, locationId: x.boxId ? "" : x.locationId });
const sameSpot = (a, b) => a.boxId === b.boxId && spotOf(a).locationId === spotOf(b).locationId;
const from = (x) => ({ fromBox: x.boxId, fromLocation: spotOf(x).locationId });
const to = (x) => ({ toBox: x.boxId, toLocation: spotOf(x).locationId });

/** Nieusunięte rzeczy pasujące do zapytania; najpierw te, w których pasuje sama nazwa. */
export function searchItems(items, boxes, locations, query) {
  const found = [];
  for (const item of items) {
    if (item.deleted) continue;
    const { box, place } = whereIs(item, boxes, locations);
    const all = [
      item.name, item.category, item.brand, item.model, ...item.tags, item.notes,
      box?.code ?? "", box?.name ?? "", place?.name ?? "",
    ].join(" ");
    if (matches(query, all)) found.push({ item, rank: matches(query, item.name) ? 0 : 1 });
  }
  return found.sort((a, b) => a.rank - b.rank || compareText(a.item.name, b.item.name)).map((x) => x.item);
}

/** Inna nieusunięta skrzynia z tym samym kodem. */
export function boxWithCode(boxes, code, ownId) {
  const wanted = plain(code.trim());
  return wanted ? boxes.find((b) => !b.deleted && b.id !== ownId && plain(b.code.trim()) === wanted) : undefined;
}

// ---------- liczby i formularze ----------

const round = (n) => Math.round(n * 1000) / 1000;
export const formatNumber = (n) => String(round(n)).replace(".", ",");

/** Liczba nieujemna z przecinkiem lub kropką; `null`, gdy to nie jest liczba. */
export function parseNumber(text) {
  const t = text.replace(/\s/g, "").replace(",", ".");
  return /^\d{1,9}(\.\d+)?$/.test(t) ? round(Number(t)) : null;
}

const parseTags = (text) => [...new Set(text.split(",").map((t) => t.trim()).filter(Boolean))];

/** Teksty z formularza → { form } gotowy do zapisu albo { error }. */
export function readItemForm(raw) {
  const quantity = parseNumber(raw.quantity);
  const price = raw.price.trim() ? parseNumber(raw.price) : null;
  if (!raw.name.trim()) return { error: "Wpisz nazwę rzeczy" };
  if (quantity === null) return { error: `Ilość „${raw.quantity}” nie jest liczbą` };
  if (raw.price.trim() && price === null) return { error: `Cena „${raw.price}” nie jest liczbą` };
  return {
    form: {
      boxId: raw.boxId, locationId: raw.locationId, name: raw.name.trim(), category: raw.category.trim(), quantity, unit: raw.unit,
      tags: parseTags(raw.tags), brand: raw.brand.trim(), model: raw.model.trim(),
      boughtDate: raw.boughtDate, price, notes: raw.notes.trim(),
    },
  };
}

/** Powód, dla którego adresu nie można dodać, albo `null`. */
export function memberError(email, members) {
  const e = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return "To nie jest pełny adres e-mail";
  if (members.includes(e)) return "Ten adres ma już dostęp";
  if (members.length >= MAX_MEMBERS) return `Magazyn może mieć najwyżej ${MAX_MEMBERS} osób`;
  return null;
}

// ---------- operacje: lista zapisów do jednej paczki ----------
// Zapis to { op: "set" | "update" | "delete", col, id, data }. ctx = { by: adres osoby, newId: () => id }.

/** Znacznik „czas serwera”. */
export const NOW = Object.freeze({ now: true });
/** Znacznik „dodaj do wartości w bazie”: zmiany ilości z dwóch urządzeń się sumują. */
export const inc = (by) => ({ inc: by });
/** Miniatura JPEG zapisana w base64. */
export const jpeg = (base64) => ({ jpeg: base64 });

const set = (col, id, data) => ({ op: "set", col, id, data });
const update = (col, id, data) => ({ op: "update", col, id, data });
const touch = (ctx) => ({ updatedAt: NOW, updatedBy: ctx.by });

const history = (ctx, item, type, extra = {}) => set(COLLECTIONS.HISTORY, ctx.newId(), {
  itemId: item.id, itemName: item.name, type, fromBox: "", toBox: "", fromLocation: "", toLocation: "", qty: item.quantity, ...extra,
  by: ctx.by, date: NOW,
});

/** Tylko zmienione pola, żeby nie nadpisać tego, co w tym czasie zmienił ktoś inny. */
const diff = (before, after) =>
  Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(before[k]) !== JSON.stringify(v)));

/**
 * photo: undefined – bez zmian, null – usuń, tekst base64 – nowa miniatura.
 * Każda miniatura ma własne, niezmienne id, a po podziale rzeczy mogą ją współdzielić dwa wpisy.
 */
function photoChange(before, photo, ctx, items) {
  if (photo === undefined || (photo === null && !before?.photo)) return { fields: {}, writes: [] };
  const writes = [];
  const id = photo === null ? "" : ctx.newId();
  if (id) writes.push(set(COLLECTIONS.THUMBS, id, { data: jpeg(photo), createdAt: NOW }));
  const old = before?.photo;
  if (old && !items.some((i) => i.id !== before.id && i.photo === old)) {
    writes.push({ op: "delete", col: COLLECTIONS.THUMBS, id: old });
  }
  return { fields: { photo: id }, writes };
}

/** Nowe miejsce lub skrzynia (before = null) albo zmiana istniejących. */
export function saveContainer(col, before, form, photo, ctx) {
  const { fields, writes } = photoChange(before, photo, ctx, []);
  if (!before) {
    return [...writes, set(col, ctx.newId(), { ...form, ...fields, deleted: false, createdAt: NOW, ...touch(ctx) })];
  }
  const changes = { ...diff(before, form), ...fields };
  return Object.keys(changes).length ? [...writes, update(col, before.id, { ...changes, ...touch(ctx) })] : [];
}

/** Nowa rzecz (before = null) albo zmiana. `before` to stan z chwili otwarcia formularza. */
export function saveItem(before, form, photo, ctx, items) {
  const { fields, writes } = photoChange(before, photo, ctx, items);
  if (!before) {
    const id = ctx.newId();
    return [
      ...writes,
      set(COLLECTIONS.ITEMS, id, { photo: "", ...form, ...fields, deleted: false, createdAt: NOW, ...touch(ctx) }),
      history(ctx, { ...form, id }, MOVES.ADDED, to(form)),
    ];
  }
  const changes = { ...diff(before, form), ...fields };
  if (!Object.keys(changes).length) return [];
  const now = { ...form, id: before.id };
  if (!sameSpot(before, form)) {
    writes.push(history(ctx, now, MOVES.MOVED, { ...from(before), ...to(form) }));
  }
  if ("quantity" in changes) {
    const delta = round(form.quantity - before.quantity);
    changes.quantity = inc(delta);
    writes.push(history(ctx, now, MOVES.QUANTITY, { qty: delta }));
  }
  return [...writes, update(COLLECTIONS.ITEMS, before.id, { ...changes, ...touch(ctx) })];
}

/** Przyciski + i −; ilość nie schodzi poniżej zera. */
export function changeQuantity(item, by, ctx) {
  const delta = round(Math.max(by, -item.quantity));
  if (delta === 0 || Math.sign(delta) !== Math.sign(by)) return [];
  return [
    update(COLLECTIONS.ITEMS, item.id, { quantity: inc(delta), ...touch(ctx) }),
    history(ctx, item, MOVES.QUANTITY, { qty: delta }),
  ];
}

/** spot = { boxId, locationId } z funkcji spotFrom. */
export const moveItems = (items, spot, ctx) => items.filter((i) => !sameSpot(i, spot)).flatMap((item) => [
  update(COLLECTIONS.ITEMS, item.id, { ...spotOf(spot), ...touch(ctx) }),
  history(ctx, item, MOVES.MOVED, { ...from(item), ...to(spot) }),
]);

const sameThing = (a, b) =>
  ["name", "category", "unit", "brand", "model"].every((k) => plain(a[k].trim()) === plain(b[k].trim()));

/** Część sztuk: dolicza do takiej samej rzeczy w miejscu docelowym albo zakłada tam nowy wpis. */
export function movePart(item, qty, spot, ctx, items) {
  if (sameSpot(item, spot) || qty <= 0) return [];
  if (qty >= item.quantity) return moveItems([item], spot, ctx);
  const twin = items.find((i) => !i.deleted && i.id !== item.id && sameSpot(i, spot) && sameThing(i, item));
  const target = twin?.id ?? ctx.newId();
  const moved = { ...from(item), ...to(spot), qty };
  const copy = Object.fromEntries(ITEM_FIELDS.map((k) => [k, item[k]]));
  return [
    update(COLLECTIONS.ITEMS, item.id, { quantity: inc(-qty), ...touch(ctx) }),
    twin
      ? update(COLLECTIONS.ITEMS, target, { quantity: inc(qty), ...touch(ctx) })
      : set(COLLECTIONS.ITEMS, target, {
        ...copy, photo: item.photo, ...spotOf(spot), quantity: qty, deleted: false, createdAt: NOW, ...touch(ctx),
      }),
    history(ctx, item, MOVES.MOVED, moved),
    history(ctx, { ...item, id: target }, MOVES.MOVED, moved),
  ];
}

export const trashItems = (items, ctx) => items.flatMap((item) => [
  update(COLLECTIONS.ITEMS, item.id, { deleted: true, ...touch(ctx) }),
  history(ctx, item, MOVES.DELETED, from(item)),
]);

/** Rzecz wraca do swojej skrzyni lub miejsca, a gdy już ich nie ma – „Bez miejsca”. */
export function restoreItem(item, boxes, locations, ctx) {
  const spot = spotFrom(spotKey(whereIs(item, boxes, locations)));
  return [
    update(COLLECTIONS.ITEMS, item.id, { deleted: false, ...spot, ...touch(ctx) }),
    history(ctx, item, MOVES.RESTORED, to(spot)),
  ];
}

export const itemsIn = (items, boxId) => items.filter((i) => !i.deleted && i.boxId === boxId);

export function trashBox(box, items, ctx) {
  const count = itemsIn(items, box.id).length;
  if (count) throw new Error(`Skrzynia nie jest pusta (wpisów: ${count}). Najpierw przenieś zawartość.`);
  return [update(COLLECTIONS.BOXES, box.id, { deleted: true, ...touch(ctx) })];
}

export function trashLocation(location, boxes, items, ctx) {
  const inside = boxes.filter((b) => !b.deleted && b.locationId === location.id).length;
  const loose = items.filter((i) => !i.deleted && !i.boxId && i.locationId === location.id).length;
  if (inside || loose) {
    throw new Error(`To miejsce nie jest puste (skrzynie: ${inside}, rzeczy luzem: ${loose}). Najpierw je przenieś.`);
  }
  return [update(COLLECTIONS.LOCATIONS, location.id, { deleted: true, ...touch(ctx) })];
}

export function restoreBox(box, locations, ctx) {
  const locationId = locations.some((l) => l.id === box.locationId && !l.deleted) ? box.locationId : "";
  return [update(COLLECTIONS.BOXES, box.id, { deleted: false, locationId, ...touch(ctx) })];
}

export const restoreLocation = (location, ctx) =>
  [update(COLLECTIONS.LOCATIONS, location.id, { deleted: false, ...touch(ctx) })];

/** Opis wpisu historii dla człowieka. */
export function historyText(entry, boxes, locations) {
  const label = (boxId, locationId) => {
    const box = boxes.find((b) => b.id === boxId);
    return box ? boxLabel(box) : whereLabel({ place: locations.find((l) => l.id === locationId) });
  };
  const target = label(entry.toBox, entry.toLocation);
  const qty = formatNumber(Math.abs(entry.qty));
  switch (entry.type) {
    case MOVES.ADDED: return `Dodano ${qty} → ${target}`;
    case MOVES.MOVED: return `Przeniesiono ${qty}: ${label(entry.fromBox, entry.fromLocation)} → ${target}`;
    case MOVES.QUANTITY: return `Ilość ${entry.qty < 0 ? "−" : "+"}${qty}`;
    case MOVES.DELETED: return "Do kosza";
    case MOVES.RESTORED: return `Przywrócono → ${target}`;
    default: return entry.type;
  }
}
