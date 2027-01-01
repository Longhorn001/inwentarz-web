// Te same przypadki sprawdza Android: LogicTest.kt i OperationsTest.kt.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as L from "../public/logika.js";
import { boxFrom, itemFrom } from "../public/model.js";

const boxes = [
  boxFrom("b3", { code: "B3", name: "Wiertła", locationId: "piwnica" }),
  boxFrom("g1", { code: "G1", name: "Garaż", locationId: "garaz" }),
];
const locations = [{ id: "piwnica", name: "Piwnica" }, { id: "garaz", name: "Garaż" }];
const drill = itemFrom("w", { name: "Wiertło 8 mm", boxId: "b3", quantity: 5, tags: ["beton"], photo: "foto" });
const paint = itemFrom("f", { name: "Farba biała", boxId: "g1", quantity: 2.5, unit: "l", notes: "do ściany" });
const items = [drill, paint];
const board = itemFrom("d", { name: "Deska do prasowania", locationId: "piwnica" });
const inBox = (boxId) => ({ boxId, locationId: "" });
const loose = (locationId) => ({ boxId: "", locationId });

let counter;
const ctx = { by: "jan@example.com", newId: () => `n${++counter}` };
const run = (work) => { counter = 0; return work(); };
const names = (query, list = items) => L.searchItems(list, boxes, locations, query).map((i) => i.name);
const of = (writes, col) => writes.filter((w) => w.col === col);
const { NOW, inc } = L;
const touch = { updatedAt: NOW, updatedBy: ctx.by };

test("szuka po początkach słów i bez polskich znaków", () => {
  for (const q of ["wiert 8", "WIERTLO", "8mm", "8 mm", "b3", "piwn", "beton"]) assert.deepEqual(names(q), ["Wiertło 8 mm"], q);
  assert.deepEqual(names("sciany"), ["Farba biała"]);
  assert.deepEqual(names("iertło"), []);
  assert.deepEqual(names("wiertło 10"), []);
});
test("„8 mm” znajduje też nazwę zapisaną jako „8mm”", () =>
  assert.equal(L.matches("wiert 8 mm", "Wiertło 8mm"), true));
test("puste zapytanie daje wszystko poza koszem", () => {
  assert.deepEqual(names(""), ["Farba biała", "Wiertło 8 mm"]);
  assert.deepEqual(names("", [{ ...drill, deleted: true }]), []);
});
test("trafienie w nazwie jest przed trafieniem w skrzyni", () => {
  const other = itemFrom("a", { name: "Adapter", boxId: "b3" });
  assert.deepEqual(names("wiert", [other, drill]), ["Wiertło 8 mm", "Adapter"]);
});
test("B2 jest przed B10", () =>
  assert.deepEqual(["B10", "B2", "Ącki"].sort(L.compareText), ["Ącki", "B2", "B10"]));
test("powtórzony kod skrzyni jest wykrywany", () => {
  assert.equal(L.boxWithCode(boxes, " b3 ", "nowa")?.id, "b3");
  assert.equal(L.boxWithCode(boxes, "B3", "b3"), undefined);
  assert.equal(L.boxWithCode(boxes, "", "nowa"), undefined);
});

test("liczby z polskim przecinkiem", () => {
  assert.equal(L.parseNumber("2,5"), 2.5);
  assert.equal(L.parseNumber(" 1 200.50 "), 1200.5);
  for (const bad of ["", "-1", "2 szt", "1,2,3", "1e5"]) assert.equal(L.parseNumber(bad), null, bad);
  assert.equal(L.formatNumber(0.1 + 0.2), "0,3");
  assert.equal(L.formatNumber(3), "3");
});

const raw = {
  boxId: "b3", locationId: "", name: " Wiertło 8 mm ", category: "", quantity: "5", unit: "szt.", tags: "beton, beton ,",
  brand: "", model: "", boughtDate: "", price: "", notes: "",
};
test("formularz podaje przyczynę błędu", () => {
  assert.match(L.readItemForm({ ...raw, name: " " }).error, /nazwę/);
  assert.match(L.readItemForm({ ...raw, quantity: "dużo" }).error, /„dużo”/);
  assert.match(L.readItemForm({ ...raw, price: "tanio" }).error, /„tanio”/);
  const { form } = L.readItemForm(raw);
  assert.equal(form.name, "Wiertło 8 mm");
  assert.deepEqual(form.tags, ["beton"]);
  assert.equal(form.price, null);
});
test("adres domownika jest sprawdzany", () => {
  assert.equal(L.memberError(" Ola@Example.com ", ["jan@example.com"]), null);
  assert.match(L.memberError("ola", []), /pełny adres/);
  assert.match(L.memberError("JAN@example.com", ["jan@example.com"]), /już dostęp/);
  assert.match(L.memberError("ola@example.com", Array(10).fill("x")), /najwyżej 10/);
});

const form = L.readItemForm(raw).form;
test("nowa rzecz ze zdjęciem: miniatura, wpis i historia w jednej paczce", () => {
  const writes = run(() => L.saveItem(null, form, "AAAA", ctx, items));
  assert.deepEqual(writes.map((w) => [w.op, w.col, w.id]), [["set", "thumbs", "n1"], ["set", "items", "n2"], ["set", "history", "n3"]]);
  assert.equal(writes[1].data.photo, "n1");
  assert.equal(writes[1].data.quantity, 5);
  assert.deepEqual(writes[2].data, {
    itemId: "n2", itemName: "Wiertło 8 mm", type: "added", fromBox: "", toBox: "b3",
    fromLocation: "", toLocation: "", qty: 5, by: ctx.by, date: NOW,
  });
});
test("zapis bez zmian niczego nie wysyła", () =>
  assert.deepEqual(run(() => L.saveItem(drill, form, undefined, ctx, items)), []));
test("edycja wysyła tylko zmienione pola, a ilość jako różnicę", () => {
  const writes = run(() => L.saveItem(drill, { ...form, quantity: 3, boxId: "g1" }, undefined, ctx, items));
  assert.deepEqual(of(writes, "items"), [{ op: "update", col: "items", id: "w", data: { boxId: "g1", quantity: inc(-2), ...touch } }]);
  assert.deepEqual(of(writes, "history").map((w) => [w.data.type, w.data.qty]), [["moved", 3], ["quantity", -2]]);
});
test("nowe zdjęcie kasuje stare, chyba że używa go inny wpis", () => {
  const alone = run(() => L.saveItem(drill, form, "BBBB", ctx, items));
  assert.deepEqual(of(alone, "thumbs").map((w) => [w.op, w.id]), [["set", "n1"], ["delete", "foto"]]);
  const shared = run(() => L.saveItem(drill, form, null, ctx, [...items, { ...drill, id: "w2" }]));
  assert.deepEqual(of(shared, "thumbs"), []);
  assert.equal(of(shared, "items")[0].data.photo, "");
});

test("plus i minus dodają różnicę i nie schodzą poniżej zera", () => {
  assert.deepEqual(run(() => L.changeQuantity(drill, 1, ctx))[0].data, { quantity: inc(1), ...touch });
  assert.deepEqual(run(() => L.changeQuantity({ ...paint, quantity: 0.5 }, -1, ctx))[0].data.quantity, inc(-0.5));
  assert.deepEqual(L.changeQuantity({ ...drill, quantity: 0 }, -1, ctx), []);
  assert.deepEqual(L.changeQuantity({ ...drill, quantity: -1 }, -1, ctx), []);
});
test("przeniesienie pomija rzeczy, które już tam są", () => {
  const writes = run(() => L.moveItems(items, inBox("g1"), ctx));
  assert.deepEqual(writes.map((w) => [w.op, w.col]), [["update", "items"], ["set", "history"]]);
  assert.equal(writes[0].id, "w");
  assert.equal(writes[1].data.fromBox, "b3");
});
test("część sztuk zakłada nowy wpis i zachowuje sumę", () => {
  const writes = of(run(() => L.movePart(drill, 2, inBox("g1"), ctx, items)), "items");
  assert.deepEqual(writes[0].data.quantity, inc(-2));
  assert.equal(writes[1].op, "set");
  assert.equal(writes[1].data.quantity, 2);
  assert.equal(writes[1].data.boxId, "g1");
  assert.equal(writes[1].data.photo, "foto");
});
test("część sztuk dolicza się do takiej samej rzeczy w skrzyni docelowej", () => {
  const twin = { ...drill, id: "w2", boxId: "g1", name: "wiertlo 8 MM" };
  const writes = of(run(() => L.movePart(drill, 2, inBox("g1"), ctx, [...items, twin])), "items");
  assert.deepEqual(writes.map((w) => [w.op, w.id, w.data.quantity]), [["update", "w", inc(-2)], ["update", "w2", inc(2)]]);
});
test("wszystkie sztuki przenoszą cały wpis, a zero nic nie robi", () => {
  assert.deepEqual(of(run(() => L.movePart(drill, 9, inBox("g1"), ctx, items)), "items")[0].data, { ...inBox("g1"), ...touch });
  assert.deepEqual(L.movePart(drill, 0, inBox("g1"), ctx, items), []);
  assert.deepEqual(L.movePart(drill, 1, inBox("b3"), ctx, items), []);
});

test("niepustej skrzyni i miejsca ze skrzyniami nie da się usunąć", () => {
  assert.throws(() => L.trashBox(boxes[0], items, ctx), /nie jest pusta \(wpisów: 1\)/);
  assert.throws(() => L.trashLocation(locations[0], boxes, [board], ctx), /skrzynie: 1, rzeczy luzem: 1/);
  assert.equal(L.trashBox(boxes[0], [{ ...drill, deleted: true }], ctx)[0].data.deleted, true);
});
test("przywrócona rzecz nie wraca do usuniętej skrzyni", () => {
  assert.equal(run(() => L.restoreItem(drill, boxes, locations, ctx))[0].data.boxId, "b3");
  assert.equal(run(() => L.restoreItem(drill, [{ ...boxes[0], deleted: true }], locations, ctx))[0].data.boxId, "");
  assert.equal(run(() => L.restoreBox(boxes[0], [], ctx))[0].data.locationId, "");
});
test("zmiana skrzyni zapisuje tylko zmienione pola", () => {
  const same = { locationId: "piwnica", code: "B3", name: "Wiertła", notes: "" };
  assert.deepEqual(L.saveContainer("boxes", boxes[0], same, undefined, ctx), []);
  assert.deepEqual(L.saveContainer("boxes", boxes[0], { ...same, code: "B4" }, undefined, ctx)[0].data, { code: "B4", ...touch });
});
test("opis historii", () => {
  const text = (e) => L.historyText({ fromBox: "", toBox: "", fromLocation: "", toLocation: "", qty: 0, ...e }, boxes, locations);
  assert.equal(text({ type: "moved", qty: 2, fromBox: "b3", toBox: "g1" }), "Przeniesiono 2: B3 · Wiertła → G1 · Garaż");
  assert.equal(text({ type: "quantity", qty: -0.5 }), "Ilość −0,5");
  assert.equal(text({ type: "added", qty: 1 }), "Dodano 1 → Bez miejsca");
  assert.equal(text({ type: "moved", qty: 1, fromLocation: "piwnica", toBox: "g1" }), "Przeniesiono 1: Piwnica (luzem) → G1 · Garaż");
});
test("rzecz luzem jest znajdowana po miejscu, a skrzynia ma pierwszeństwo", () => {
  assert.deepEqual(names("piwn", [board, paint]), ["Deska do prasowania"]);
  const at = (item) => L.whereLabel(L.whereIs(item, boxes, locations));
  assert.equal(at(board), "Piwnica (luzem)");
  assert.equal(at({ ...drill, locationId: "garaz" }), "B3 · Wiertła, Piwnica");
  assert.equal(at({ ...board, locationId: "nie-ma" }), "Bez miejsca");
});
test("skrzynie do wyboru zależą od miejsca", () => {
  const extra = [...boxes, boxFrom("x", { code: "X" }), boxFrom("y", { code: "Y", locationId: "piwnica", deleted: true })];
  assert.deepEqual(L.placeOptions(locations).map(([, label]) => label), ["Bez miejsca", "Garaż", "Piwnica"]);
  assert.deepEqual(L.boxOptions(extra, locations, "piwnica"), [["l:piwnica", "Bez skrzyni (luzem)"], ["b:b3", "B3 · Wiertła"]]);
  assert.deepEqual(L.boxOptions(extra, locations, ""), [["", "Bez skrzyni (luzem)"], ["b:x", "X"]]);
  assert.deepEqual(L.spotFrom("l:piwnica"), loose("piwnica"));
  assert.deepEqual(L.spotFrom("b:b3"), inBox("b3"));
  assert.equal(L.spotKey(L.whereIs(board, boxes, locations)), "l:piwnica");
});
test("podyktowany tekst dopisuje się do pola", () => {
  assert.equal(L.dictated("", " wiertło do betonu "), "Wiertło do betonu");
  assert.equal(L.dictated("Wiertło ", "8 mm"), "Wiertło 8 mm");
  assert.equal(L.dictated("Wiertło", " "), "Wiertło");
});
test("przenoszenie luzem zapisuje miejsce i czyści skrzynię", () => {
  const writes = run(() => L.moveItems([drill, board], loose("piwnica"), ctx));
  assert.deepEqual(of(writes, "items"), [{ op: "update", col: "items", id: "w", data: { ...loose("piwnica"), ...touch } }]);
  const { fromBox, toBox, fromLocation, toLocation } = of(writes, "history")[0].data;
  assert.deepEqual([fromBox, toBox, fromLocation, toLocation], ["b3", "", "", "piwnica"]);
});
test("część sztuk luzem dolicza się tylko w tym samym miejscu", () => {
  const many = { ...board, quantity: 3 };
  const twin = { ...board, id: "d2", locationId: "garaz" };
  const move = (list) => of(run(() => L.movePart(many, 1, loose("garaz"), ctx, list)), "items").map((w) => w.op);
  assert.deepEqual(move([many, twin]), ["update", "update"]);
  assert.deepEqual(move([many]), ["update", "set"]);
});
test("zmiana miejsca w formularzu trafia do historii", () => {
  const { id, photo, deleted, updatedAt, updatedBy, ...data } = board;
  const writes = run(() => L.saveItem(board, { ...data, locationId: "garaz" }, undefined, ctx, items));
  assert.deepEqual(of(writes, "items")[0].data, { locationId: "garaz", ...touch });
  assert.equal(of(writes, "history")[0].data.type, "moved");
});
test("miejsce o tej samej nazwie nie powstaje drugi raz", () => {
  assert.equal(L.placeNamed(locations, " PIWNICA ")?.id, "piwnica");
  assert.equal(L.placeNamed(locations, "Strych"), undefined);
});
test("brakujące pola rzeczy dostają wartości domyślne", () => {
  const item = itemFrom("x", {});
  assert.deepEqual([item.name, item.quantity, item.unit, item.tags, item.price, item.deleted], ["", 1, "szt.", [], null, false]);
});
