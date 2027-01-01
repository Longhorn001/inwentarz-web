// Test dymny całej strony w jsdom z atrapą Firebase.
import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { start } from "../public/app.js";
import * as data from "./atrapa-firebase.js";

const { fake } = data;
const { window } = new JSDOM('<div id="root"></div>', { url: "https://example.test/" });
globalThis.document = window.document;
globalThis.confirm = () => true;
const page = window.document.body;
const root = window.document.getElementById("root");
const text = () => page.textContent;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Najpierw szuka w otwartym oknie, bo ono zasłania stronę. */
const scope = () => page.querySelector("dialog") ?? page;
async function click(label) {
  const button = [...scope().querySelectorAll("button")].find((b) => b.textContent.startsWith(label));
  assert.ok(button, `brak przycisku „${label}”, na ekranie: ${text()}`);
  button.click();
  await settle();
}
function control(label) {
  const found = [...scope().querySelectorAll("label.field")].find((l) => l.firstChild.textContent.startsWith(label));
  assert.ok(found, `brak pola „${label}”`);
  return found.querySelector("input, select, textarea");
}
function type(el, value) {
  if (el.tagName === "SELECT") {
    const option = [...el.options].find((o) => o.textContent === value);
    assert.ok(option, `brak opcji „${value}”`);
    el.value = option.value;
  } else el.value = value;
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
  el.dispatchEvent(new window.Event("change", { bubbles: true }));
}
const names = () => [...root.querySelectorAll("tbody .col-name")].map((x) => x.textContent);
const search = (value) => type(root.querySelector("input[type=search]"), value);

test("logowanie, założenie magazynu i błędy z przyczyną", async () => {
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
});

test("miejsce, skrzynia z ostrzeżeniem o kodzie i rzecz", async () => {
  await click("Skrzynie");
  await click("Dodaj miejsce");
  type(control("Nazwa"), "Piwnica");
  await click("Zapisz");

  for (const [code, name] of [["B3", "Wiertła"], ["G1", "Zapas"]]) {
    await click("Dodaj skrzynię");
    type(control("Kod"), code);
    type(control("Nazwa"), name);
    type(control("Miejsce"), "Piwnica");
    await click("Zapisz");
  }
  await click("Dodaj skrzynię");
  type(control("Kod"), "b3");
  assert.match(text(), /Kod B3 ma już skrzynia „B3 · Wiertła”/);
  await click("Zamknij");

  await click("Rzeczy");
  await click("Dodaj rzecz");
  await click("Zapisz");
  assert.match(text(), /Wpisz nazwę rzeczy/);
  type(control("Nazwa"), "Wiertło 8 mm");
  type(control("Miejsce"), "Piwnica");
  type(control("Skrzynia"), "B3 · Wiertła");
  type(control("Ilość"), "5");
  await click("Zapisz");
  assert.equal(page.querySelector("dialog"), null);
  assert.deepEqual(names(), ["Wiertło 8 mm"]);
  assert.match(text(), /5 szt\..*B3 · Wiertła.*Piwnica/);
});

test("szukanie zachowuje pole i fokus przy zmianie danych", async () => {
  const field = root.querySelector("input[type=search]");
  field.focus();
  search("wiert 8");
  assert.deepEqual(names(), ["Wiertło 8 mm"]);
  search("młotek");
  assert.match(text(), /Tej rzeczy nie ma w magazynie/);
  fake.emitStorage();
  assert.equal(window.document.activeElement, field);
  assert.equal(field.value, "młotek");
  search("");
});

test("ilość, przeniesienie części i historia", async () => {
  await click("Wiertło 8 mm");
  await click("+");
  assert.match(scope().textContent, /6 szt\./);
  assert.match(scope().textContent, /Ilość \+1/);
  await click("Przenieś");
  await click("Zapisz");
  assert.match(text(), /Wybierz miejsce/);
  type(control("Miejsce"), "Piwnica");
  type(control("Skrzynia"), "G1 · Zapas");
  type(control("Ile"), "2");
  await click("Zapisz");
  const rows = [...root.querySelectorAll("tbody tr")].map((r) => r.textContent);
  assert.equal(rows.length, 2);
  assert.ok(rows.some((r) => /4 szt\.B3/.test(r)) && rows.some((r) => /2 szt\.G1/.test(r)), rows.join("|"));
});

test("wpisywany formularz przeżywa zmianę z drugiego urządzenia", async () => {
  await click("Dodaj rzecz");
  type(control("Nazwa"), "Farba");
  fake.emitStorage();
  assert.equal(control("Nazwa").value, "Farba");
  await click("Zamknij");
});

test("zaznaczone rzeczy przenoszą się razem, a pełnej skrzyni nie da się usunąć", async () => {
  await click("Skrzynie");
  root.querySelector('[aria-label="Edytuj skrzynię G1 · Zapas"]').click();
  await click("Do kosza");
  assert.match(scope().textContent, /Skrzynia nie jest pusta \(wpisów: 1\)/);
  await click("Zamknij");

  await click("Rzeczy");
  root.querySelector('[aria-label="Zaznacz wszystkie"]').click();
  await click("Przenieś do…");
  type(control("Miejsce"), "Piwnica");
  type(control("Skrzynia"), "B3 · Wiertła");
  await click("Zapisz");
  await click("Skrzynie");
  root.querySelector('[aria-label="Edytuj skrzynię G1 · Zapas"]').click();
  await click("Do kosza");
  assert.equal(page.querySelector("dialog"), null);
  assert.ok(![...root.querySelectorAll(".card")].some((c) => /G1/.test(c.textContent)));
});

test("kosz i przywracanie", async () => {
  await click("Rzeczy");
  await click("Wiertło 8 mm");
  await click("Do kosza");
  assert.equal(names().length, 1);
  await click("Kosz");
  assert.match(text(), /Wiertło 8 mm.*G1 · Zapas/);
  await click("Przywróć");
  await click("Rzeczy");
  assert.equal(names().length, 2);
});

test("rzecz luzem w nowym miejscu, dodanym w formularzu", async () => {
  await click("Dodaj rzecz");
  type(control("Nazwa"), "Deska do prasowania");
  await click("+ Nowe miejsce");
  await click("Dodaj miejsce");
  assert.match(text(), /Wpisz nazwę miejsca/);
  type(page.querySelector('[aria-label="Nazwa nowego miejsca"]'), "Strych");
  await click("Dodaj miejsce");
  assert.equal(control("Nazwa").value, "Deska do prasowania");
  await click("Zapisz");
  search("strych");
  assert.deepEqual(names(), ["Deska do prasowania"]);
  assert.match(text(), /Strych \(luzem\)/);
  search("");

  await click("Skrzynie");
  root.querySelector('[aria-label="Edytuj miejsce Strych"]').click();
  await click("Do kosza");
  assert.match(scope().textContent, /rzeczy luzem: 1/);
  await click("Zamknij");
  root.querySelector('[aria-label="Pokaż rzeczy luzem: Strych"]').click();
  assert.deepEqual(names(), ["Deska do prasowania"]);
  await click("Dodaj rzecz");
  assert.equal(control("Miejsce").selectedOptions[0].textContent, "Strych");
  assert.equal(control("Skrzynia").closest("label").hidden, true);
  assert.match(scope().textContent, /W tym miejscu nie ma skrzyń/);
  await click("Zamknij");
  await click("Pokaż wszystkie");
  assert.equal(names().length, 3);
});

test("edycja: zmiana miejsca wyjmuje ze skrzyni, a przeniesienie w to samo miejsce jest odrzucone", async () => {
  await click("Wiertło 8 mm");
  const before = scope().querySelector(".place").textContent;
  await click("Edytuj");
  assert.equal(control("Miejsce").selectedOptions[0].textContent, "Piwnica");
  type(control("Skrzynia"), "B3 · Wiertła");
  type(control("Miejsce"), "Strych");
  await click("Zapisz");
  const row = () => [...root.querySelectorAll("tbody tr")].map((r) => r.textContent);
  assert.ok(row().some((r) => /Wiertło 8 mm.*Strych \(luzem\)/.test(r)), `${before}: ${row().join("|")}`);
  [...root.querySelectorAll("tbody tr")].find((r) => /Wiertło.*Strych/.test(r.textContent)).querySelector("button").click();
  await click("Przenieś");
  type(control("Miejsce"), "Strych");
  await click("Zapisz");
  assert.match(scope().textContent, /Rzecz już tam leży/);
  type(control("Miejsce"), "Piwnica");
  type(control("Skrzynia"), "B3 · Wiertła");
  await click("Zapisz");
  assert.equal(page.querySelector("dialog"), null);
  assert.ok(!row().some((r) => /Wiertło.*Strych/.test(r)));
});

test("dyktowanie dopisuje tekst do nazwy i pokazuje błąd", async () => {
  let speech;
  globalThis.Event = window.Event;
  globalThis.SpeechRecognition = class {
    start() { speech = this; }
    stop() { this.onend(); }
  };
  await click("Dodaj rzecz");
  const mic = () => scope().querySelector('[aria-label="Dyktuj: Nazwa"]');
  mic().click();
  assert.equal(speech.lang, "pl-PL");
  assert.equal(mic().textContent, "Słucham…");
  speech.onresult({ results: [[{ transcript: "poduszka pneumatyczna" }]] });
  speech.onend();
  assert.equal(control("Nazwa").value, "Poduszka pneumatyczna");
  mic().click();
  speech.onerror({ error: "not-allowed" });
  speech.onend();
  assert.match(scope().textContent, /nie ma dostępu do mikrofonu/);
  assert.equal(mic().textContent, "🎤");
  await click("Zamknij");
  delete globalThis.SpeechRecognition;
});

test("bez sieci zapis jest widoczny od razu, a formularz się zamyka", async () => {
  fake.offline = true;
  await click("Dodaj rzecz");
  type(control("Nazwa"), "Latarka");
  await click("Zapisz");
  assert.equal(page.querySelector("dialog"), null);
  assert.ok(names().includes("Latarka"));
  assert.match(text(), /Zmiany czekają na wysłanie/);
  fake.offline = false;
  fake.emitStorage();
});

test("odmowa zapisu i odczytu jest widoczna z przyczyną", async () => {
  fake.failNext = "Missing or insufficient permissions.";
  await click("Dodaj rzecz");
  type(control("Nazwa"), "Młotek");
  await click("Zapisz");
  assert.match(text(), /Nie udało się zapisać: Missing or insufficient permissions\./);
  await click("OK");
  fake.denyStorage("quota");
  assert.match(text(), /Nie udało się odczytać rzeczy: quota/);
  await click("Spróbuj ponownie");
  assert.doesNotMatch(text(), /quota/);
});

test("domownicy i wersja", async () => {
  await click("Magazyn");
  assert.match(text(), /Wersja 0\.3/);
  const field = root.querySelector("input[type=email]");
  field.value = "ola";
  await click("Dodaj domownika");
  assert.match(text(), /pełny adres/);
  field.value = "Ola@Example.com";
  await click("Dodaj domownika");
  assert.match(text(), /ola@example\.com/);
  await click("Usuń dostęp");
  assert.doesNotMatch(text(), /ola@example\.com/);
  assert.doesNotMatch(text(), /null|undefined|false|NaN/);
});

test("utrata dostępu, wybór magazynu i wylogowanie", async () => {
  fake.emit([], true);
  assert.match(text(), /Czekam na internet/);
  assert.equal(fake.listeningStorage, false);

  fake.deny("Missing or insufficient permissions.");
  assert.match(text(), /Nie udało się odczytać magazynu: Missing or insufficient permissions\./);
  fake.emit([
    { id: "a", name: "Dom", memberEmails: [] },
    { id: "b", name: "<b>Altana</b>", memberEmails: [] },
  ]);
  await click("Spróbuj ponownie");
  assert.match(text(), /Wybierz magazyn/);
  await click("<b>Altana</b>");
  assert.equal(root.querySelector("header strong").textContent, "<b>Altana</b>");

  await click("Wyloguj");
  assert.match(text(), /Zaloguj przez Google/);
  assert.equal(fake.listening, false);
  assert.equal(fake.listeningStorage, false);
  assert.equal(window.localStorage.getItem("householdId"), null);
});
