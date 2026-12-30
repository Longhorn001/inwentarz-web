// Te same przypadki sprawdza Android: ModelsTest.kt.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseScreen, DEFAULT_HOUSEHOLD_NAME, householdFrom, normalizeEmail } from "../public/model.js";

const dom = { id: "a", name: "Dom", ownerUid: "u1", memberEmails: ["jan@example.com"] };
const altana = { id: "b", name: "Altana", ownerUid: "u2", memberEmails: ["jan@example.com"] };
const screen = (households, { fromCache = false, chosen = null } = {}) =>
  chooseScreen({ households, fromCache }, chosen, null);

test("przed odpowiedzią bazy pokazuje ładowanie", () =>
  assert.equal(chooseScreen(null, null, null).view, "loading"));
test("pusta lista offline nie proponuje nowego magazynu", () =>
  assert.equal(screen([], { fromCache: true }).view, "waiting"));
test("pusta lista z serwera proponuje utworzenie", () =>
  assert.equal(screen([]).view, "create"));
test("jedyny magazyn otwiera się sam, także offline", () =>
  assert.deepEqual(screen([dom], { fromCache: true }), { view: "home", household: dom }));
test("kilka magazynów wymaga wyboru, w kolejności nazw", () =>
  assert.deepEqual(screen([dom, altana]), { view: "choose", households: [altana, dom] }));
test("zapamiętany wybór otwiera magazyn", () =>
  assert.deepEqual(screen([dom, altana], { chosen: "b" }), { view: "home", household: altana }));
test("utracony dostęp do wybranego magazynu wraca do wyboru", () =>
  assert.equal(screen([dom, altana], { chosen: "x" }).view, "choose"));
test("błąd jest pokazany z przyczyną", () =>
  assert.deepEqual(chooseScreen(null, null, "permission-denied"), { view: "failed", message: "permission-denied" }));
test("brakujące pola dostają wartości domyślne", () =>
  assert.deepEqual(householdFrom("a", {}), { id: "a", name: DEFAULT_HOUSEHOLD_NAME, ownerUid: "", memberEmails: [] }));
test("adres jest porównywany bez wielkości liter i spacji", () =>
  assert.equal(normalizeEmail(" Jan@Example.com "), "jan@example.com"));
