// Test dymny całej strony w jsdom z atrapą Firebase.
import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { start } from "../public/app.js";
import * as data from "./atrapa-firebase.js";

const { fake } = data;
const { window } = new JSDOM('<div id="root"></div>', { url: "https://example.test/" });
globalThis.document = window.document;
const root = window.document.getElementById("root");
const text = () => root.textContent;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
async function click(label) {
  const button = [...root.querySelectorAll("button")].find((b) => b.textContent.startsWith(label));
  assert.ok(button, `brak przycisku „${label}”, na ekranie: ${text()}`);
  button.click();
  await settle();
}

test("od logowania do pustego magazynu i z powrotem", async () => {
  start(data, root, window.localStorage);
  await settle();

  fake.failNext = "auth/popup-blocked";
  await click("Zaloguj");
  assert.match(text(), /Logowanie nie powiodło się: auth\/popup-blocked/);

  await click("Zaloguj");
  assert.match(text(), /Nie masz jeszcze magazynu/);

  fake.failNext = "permission-denied";
  await click("Utwórz");
  assert.match(text(), /Nie udało się utworzyć magazynu: permission-denied/);

  await click("Utwórz");
  assert.match(text(), /Magazyn jest pusty/);
  assert.match(text(), /Wersja 0\.1/);

  fake.emit([], true);
  assert.match(text(), /Czekam na internet/);

  fake.deny("Missing or insufficient permissions.");
  assert.match(text(), /Nie udało się odczytać magazynu: Missing or insufficient permissions\./);
  fake.emit([
    { id: "a", name: "Dom", memberEmails: [] },
    { id: "b", name: "<b>Altana</b>", memberEmails: [] },
  ]);
  await click("Spróbuj ponownie");
  assert.match(text(), /Wybierz magazyn/);
  await click("<b>Altana</b>");
  assert.equal(root.querySelector("h1").textContent, "<b>Altana</b>");

  assert.doesNotMatch(text(), /null|undefined|false/);
  await click("Wyloguj");
  assert.match(text(), /Zaloguj przez Google/);
  assert.equal(fake.listening, false);
  assert.equal(window.localStorage.getItem("householdId"), null);
});
