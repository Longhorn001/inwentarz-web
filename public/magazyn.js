// Ekran magazynu: rzeczy, skrzynie, kosz i ustawienia. Zapisy przygotowuje logika.js, wysyła firebase.js.
import { fill, h } from "./dom.js";
import * as L from "./logika.js";
import { CATEGORIES, COLLECTIONS, UNITS } from "./model.js";
import { VERSIONS } from "./nowosci.js";
import { thumbnail } from "./zdjecia.js";

const TABS = [["items", "Rzeczy"], ["boxes", "Skrzynie"], ["trash", "Kosz"], ["more", "Magazyn"]];
const reason = (e) => e?.message || String(e);
const active = (list) => list.filter((x) => !x.deleted);
const when = (ms) => (ms ? new Date(ms).toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short" }) : "");
const amount = (item) => `${L.formatNumber(item.quantity)} ${item.unit}`;
const byLabel = (a, b) => L.compareText(L.boxLabel(a), L.boxLabel(b));
const byName = (a, b) => L.compareText(a.name, b.name);

const button = (label, onclick, kind = "", attrs = {}) =>
  h("button", { type: "button", class: kind, onclick, ...attrs }, label);
const field = (label, control, hint, kind = "") => h("label", { class: `field ${kind}` }, h("span", {}, label), control, hint);
const select = (options, value, attrs = {}) => {
  const el = h("select", attrs, options.map(([id, label]) => h("option", { value: id }, label)));
  el.value = value;
  return el;
};

const placeTag = (place) => h("span", { class: "tag is-place" }, place.name);
const boxTag = (box) => h("span", { class: "tag is-box" }, L.boxLabel(box));
/** To samo co L.whereLabel, ale z kolorami: miejsce, a po nim skrzynia. */
const whereTags = ({ box, place }) => {
  if (box) return [place && [placeTag(place), " › "], boxTag(box)];
  return place ? [placeTag(place), " (luzem)"] : "Bez miejsca";
};

const SPEECH_ERRORS = {
  "not-allowed": "Przeglądarka nie ma dostępu do mikrofonu. Zezwól na niego w ustawieniach strony.",
  "no-speech": "Nic nie usłyszałem. Spróbuj jeszcze raz.",
  network: "Dyktowanie wymaga internetu.",
};
/** Pole z przyciskiem dyktowania; w przeglądarce bez rozpoznawania mowy zostaje samo pole. */
function dictation(label, control) {
  const Speech = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
  if (!Speech) return field(label, control);
  const problem = h("span", { class: "error", role: "alert" });
  let listening = null;
  const show = () => {
    mic.textContent = listening ? "Słucham…" : "🎤";
    mic.setAttribute("aria-pressed", String(Boolean(listening)));
  };
  const mic = button("", () => {
    if (listening) { listening.stop(); return; }
    problem.textContent = "";
    const speech = new Speech();
    speech.lang = "pl-PL";
    speech.onresult = (e) => {
      control.value = L.dictated(control.value, e.results[0][0].transcript);
      control.dispatchEvent(new Event("input", { bubbles: true }));
    };
    speech.onerror = (e) => { if (e.error !== "aborted") problem.textContent = SPEECH_ERRORS[e.error] ?? `Dyktowanie nie powiodło się: ${e.error}`; };
    speech.onend = () => { listening = null; show(); };
    try {
      speech.start();
      listening = speech;
    } catch (e) {
      problem.textContent = `Dyktowanie nie powiodło się: ${reason(e)}`;
    }
    show();
  }, "", { "aria-label": `Dyktuj: ${label}`, title: "Dyktuj" });
  show();
  return h("div", { class: "dictate" }, field(label, control), mic, problem);
}

/** data – firebase.js albo atrapa. Zwraca { el, update(info), destroy() }. */
export function createStorage({ data, householdId, user, onSignOut }) {
  const ctx = { by: user.email, newId: data.newId };
  const thumbs = new Map();
  let info = null; // { household, fromCache, busy, error }
  let storage = null;
  let listenError = null;
  let message = null;
  let stop = null;
  let dialog = null;
  let tab = "items";
  let spotFilter = null; // null – wszystko, poza tym klucz z L.spotKey
  let sort = null; // null – kolejność wyszukiwarki
  const selected = new Set();

  const where = (item) => L.whereIs(item, storage.boxes, storage.locations);
  const placeOf = (box) => storage.locations.find((l) => l.id === box.locationId && !l.deleted);

  const notice = (text) => { message = text; render(); };
  /** Przygotowuje i wysyła zapis. Nie czeka na serwer: bez sieci zapis stoi w kolejce, a ekran już go widzi. */
  function save(prepare) {
    try {
      const writes = prepare();
      if (writes.length) data.commit(householdId, writes).catch((e) => notice(`Nie udało się zapisać: ${reason(e)}`));
      return true;
    } catch (e) {
      notice(reason(e));
      return false;
    }
  }

  function listen() {
    stop?.();
    listenError = null;
    stop = data.listenStorage(
      householdId,
      (s) => { storage = s; render(); dialog?.refresh?.(); },
      (e) => { listenError = reason(e); render(); },
    );
  }

  // ---------- zdjęcia ----------

  function showThumb(img, photoId) {
    if (!thumbs.has(photoId)) {
      const loading = data.loadThumb(householdId, photoId);
      thumbs.set(photoId, loading);
      loading.catch(() => thumbs.delete(photoId));
    }
    thumbs.get(photoId).then((url) => { if (url) img.src = url; }, () => { img.title = "Zdjęcie jest niedostępne bez internetu"; });
  }
  /** Miniatury na liście wczytują się dopiero, gdy wiersz jest widoczny. */
  const seen = globalThis.IntersectionObserver && new IntersectionObserver((entries) => {
    for (const e of entries.filter((x) => x.isIntersecting)) {
      seen.unobserve(e.target);
      showThumb(e.target, e.target.dataset.photo);
    }
  }, { rootMargin: "200px" });
  function photo(photoId, kind) {
    if (!photoId) return kind === "small" ? h("span", { class: "thumb small" }) : null;
    const img = h("img", { class: `thumb ${kind}`, alt: "", "data-photo": photoId });
    if (seen && kind === "small") seen.observe(img);
    else showThumb(img, photoId);
    return img;
  }

  /** Pole zdjęcia: plik, przeciągnięcie albo Ctrl+V w całym oknie formularza. */
  function photoField(photoId) {
    let value; // undefined – bez zmian, null – usunięte, base64 – nowe
    let working = null;
    const view = h("div", { class: "photo-view" });
    const status = h("p", { class: "error", role: "alert" });
    const input = h("input", { type: "file", accept: "image/*", hidden: true, onchange: () => { take(input.files[0]); input.value = ""; } });
    const draw = () => {
      const has = value === undefined ? photoId : value;
      const img = value ? h("img", { class: "thumb big", alt: "Nowe zdjęcie", src: `data:image/jpeg;base64,${value}` })
        : value === undefined && photo(photoId, "big");
      fill(view, img, h("div", { class: "row" },
        button(has ? "Zmień zdjęcie" : "Dodaj zdjęcie", () => input.click()),
        has && button("Usuń zdjęcie", () => { value = null; draw(); }, "link")),
      h("p", { class: "muted" }, "Możesz też wkleić zdjęcie (Ctrl+V) albo je tu przeciągnąć."));
    };
    async function take(file) {
      if (!file) return;
      status.textContent = "";
      working = thumbnail(file);
      try {
        value = await working;
        draw();
      } catch (e) {
        status.textContent = reason(e);
      } finally {
        working = null;
      }
    }
    const image = (list) => [...(list ?? [])].find((f) => f.type.startsWith("image/"));
    draw();
    return {
      el: h("div", { class: "photo-field" }, view, input, status),
      value: async () => { if (working) await working.catch(() => {}); return value; },
      attach(form) {
        form.addEventListener("paste", (e) => {
          const file = image(e.clipboardData?.files);
          if (file) { e.preventDefault(); take(file); }
        });
        form.addEventListener("dragover", (e) => e.preventDefault());
        form.addEventListener("drop", (e) => { e.preventDefault(); take(image(e.dataTransfer?.files)); });
      },
    };
  }

  // ---------- okna ----------

  /** draw() zwraca zawartość; live – odśwież przy zmianie danych (nie dla formularzy, bo skasowałoby wpisany tekst). */
  function open(title, draw, { live = false, onClose, dirty = () => false } = {}) {
    dialog?.close();
    const body = h("div", { class: "dialog-body" });
    const el = h("dialog", { "aria-label": title },
      h("div", { class: "dialog-head" }, h("h2", {}, title), button("Zamknij", () => ask(), "link")), body);
    const close = () => {
      if (dialog !== me) return;
      dialog = null;
      onClose?.();
      if (el.open) el.close?.();
      el.remove();
    };
    const ask = () => { if (!dirty() || confirm("Zamknąć bez zapisywania zmian?")) close(); };
    const me = { close, refresh: live ? () => fill(body, draw(close)) : null };
    el.addEventListener("cancel", (e) => { e.preventDefault(); ask(); });
    dialog = me;
    fill(body, draw(close));
    document.body.append(el);
    if (el.showModal) el.showModal(); else el.setAttribute("open", "");
  }

  /** build() zwraca { nodes, submit, photo? }; submit zwraca tekst błędu albo null. */
  function openForm(title, build) {
    let changed = false;
    let sending = false;
    open(title, (close) => {
      const { nodes, submit, photo: photoPart, remove } = build();
      const error = h("p", { class: "error", role: "alert" });
      const form = h("form", {
        novalidate: true,
        oninput: () => { changed = true; },
        onsubmit: async (e) => {
          e.preventDefault();
          if (sending) return; // dwa szybkie kliknięcia nie dodadzą rzeczy dwa razy
          sending = true;
          const problem = await submit();
          sending = false;
          if (problem) error.textContent = problem;
          else close();
        },
      }, nodes, error, h("div", { class: "row end" },
        remove && button("Do kosza", () => { if (remove()) close(); else { error.textContent = message; } }, "link bad"),
        h("button", { type: "submit", class: "primary" }, "Zapisz")));
      photoPart?.attach(form);
      return form;
    }, { dirty: () => changed });
  }

  /** Dwie listy: miejsce, a pod nim skrzynie z tego miejsca. value – klucz z L.spotKey albo null, gdy nic nie wybrano. */
  function spotField(value) {
    const at = value === null ? null : L.whereIs(L.spotFrom(value), storage.boxes, storage.locations);
    const places = select([...(at ? [] : [["-", "Wybierz miejsce…"]]), ...L.placeOptions(storage.locations)], at ? at.place?.id ?? "" : "-");
    const boxes = select([], "");
    const boxField = field("Skrzynia", boxes, null, "is-box");
    const noBoxes = h("p", { class: "muted" }, "W tym miejscu nie ma skrzyń, rzecz będzie leżeć luzem.");
    const showBoxes = (key) => {
      const options = places.value === "-" ? [] : L.boxOptions(storage.boxes, storage.locations, places.value);
      fill(boxes, options.map(([id, label]) => h("option", { value: id }, label)));
      if (options.length) boxes.value = key ?? options[0][0];
      boxField.hidden = options.length < 2;
      noBoxes.hidden = options.length !== 1 || !places.value;
    };
    places.addEventListener("change", () => showBoxes());
    showBoxes(at && L.spotKey(at));

    const name = h("input", { type: "text", placeholder: "np. Strych", "aria-label": "Nazwa nowego miejsca" });
    const problem = h("span", { class: "error", role: "alert" });
    const add = () => {
      problem.textContent = "";
      if (!name.value.trim()) { problem.textContent = "Wpisz nazwę miejsca"; return; }
      let id = L.placeNamed(storage.locations, name.value)?.id;
      if (!id) {
        const form = { name: name.value.trim(), notes: "" };
        const saved = save(() => {
          const writes = L.saveContainer(COLLECTIONS.LOCATIONS, null, form, undefined, ctx);
          id = writes[0].id;
          return writes;
        });
        if (!saved) { problem.textContent = message; return; }
      }
      if (![...places.options].some((o) => o.value === id)) places.append(h("option", { value: id }, name.value.trim()));
      places.value = id;
      showBoxes();
      name.value = "";
      extra.hidden = true;
    };
    name.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    const extra = h("div", { hidden: true }, h("div", { class: "row" }, h("div", { class: "grow" }, name), button("Dodaj miejsce", add)), problem);
    const more = button("+ Nowe miejsce", () => { extra.hidden = !extra.hidden; if (!extra.hidden) name.focus(); }, "link");
    return {
      value: () => (places.value === "-" ? null : boxes.value),
      nodes: [field("Miejsce", places, null, "is-place"), h("div", {}, more, extra), boxField, noBoxes],
    };
  }

  function openItemForm(item, spot = "") {
    const start = item ?? {
      ...L.spotFrom(spot), name: "", category: "", quantity: 1, unit: UNITS[0], tags: [], brand: "", model: "", boughtDate: "",
      price: null, notes: "", photo: "",
    };
    openForm(item ? "Edytuj rzecz" : "Nowa rzecz", () => {
      const input = (value, attrs = {}) => { const el = h("input", { type: "text", ...attrs }); el.value = value; return el; };
      const categories = [...new Set([...CATEGORIES, ...storage.items.map((i) => i.category).filter(Boolean)])].sort(L.compareText);
      const units = [...new Set([...UNITS, start.unit])];
      const f = {
        name: input(start.name, { required: true, autofocus: true, autocomplete: "off" }),
        quantity: input(L.formatNumber(start.quantity), { inputmode: "decimal" }),
        unit: select(units.map((u) => [u, u]), start.unit),
        category: input(start.category, { list: "categories" }),
        brand: input(start.brand),
        model: input(start.model),
        boughtDate: input(start.boughtDate, { type: "date" }),
        price: input(start.price === null ? "" : L.formatNumber(start.price), { inputmode: "decimal" }),
        tags: input(start.tags.join(", ")),
        notes: h("textarea", { rows: "3" }, start.notes),
      };
      const place = spotField(L.spotKey(where(start)));
      const picture = photoField(start.photo);
      const extra = start.brand || start.model || start.boughtDate || start.price !== null || start.tags.length || start.notes;
      return {
        photo: picture,
        nodes: [
          dictation("Nazwa", f.name),
          place.nodes,
          h("div", { class: "pair" }, field("Ilość", f.quantity), field("Jednostka", f.unit)),
          field("Kategoria", f.category),
          h("datalist", { id: "categories" }, categories.map((c) => h("option", { value: c }))),
          picture.el,
          h("details", { open: Boolean(extra) }, h("summary", {}, "Więcej"),
            h("div", { class: "pair" }, field("Marka", f.brand), field("Model", f.model)),
            h("div", { class: "pair" }, field("Data zakupu", f.boughtDate), field("Cena (zł)", f.price)),
            field("Tagi (po przecinku)", f.tags),
            dictation("Notatki", f.notes)),
        ],
        submit: async () => {
          const raw = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
          const { form, error } = L.readItemForm({ ...raw, ...L.spotFrom(place.value()) });
          if (error) return error;
          const newPhoto = await picture.value();
          return save(() => L.saveItem(item, form, newPhoto, ctx, storage.items)) ? null : message;
        },
      };
    });
  }

  function openBoxForm(box, locationId = "") {
    const start = box ?? { locationId, code: "", name: "", notes: "", photo: "" };
    openForm(box ? "Edytuj skrzynię" : "Nowa skrzynia", () => {
      const warning = h("span", { class: "warn", role: "status" });
      const check = () => {
        const other = L.boxWithCode(storage.boxes, code.value, box?.id);
        warning.textContent = other ? `Kod ${other.code} ma już skrzynia „${L.boxLabel(other)}”` : "";
      };
      const code = h("input", { type: "text", autofocus: true, autocomplete: "off", placeholder: "np. B3", oninput: check });
      code.value = start.code;
      const name = h("input", { type: "text", placeholder: "np. Elektronarzędzia" });
      name.value = start.name;
      const place = select(
        [["", "Bez miejsca"], ...active(storage.locations).sort(byName).map((l) => [l.id, l.name])],
        storage.locations.some((l) => l.id === start.locationId && !l.deleted) ? start.locationId : "",
      );
      const notes = h("textarea", { rows: "2" }, start.notes);
      const picture = photoField(start.photo);
      return {
        photo: picture,
        nodes: [field("Kod", code, warning), field("Nazwa", name), field("Miejsce", place, null, "is-place"), field("Notatki", notes), picture.el],
        submit: async () => {
          const form = { locationId: place.value, code: code.value.trim(), name: name.value.trim(), notes: notes.value.trim() };
          if (!form.code && !form.name) return "Wpisz kod albo nazwę skrzyni";
          const newPhoto = await picture.value();
          return save(() => L.saveContainer(COLLECTIONS.BOXES, box, form, newPhoto, ctx)) ? null : message;
        },
        remove: box && (() => save(() => L.trashBox(box, storage.items, ctx))),
      };
    });
  }

  function openLocationForm(location) {
    openForm(location ? "Edytuj miejsce" : "Nowe miejsce", () => {
      const name = h("input", { type: "text", autofocus: true, placeholder: "np. Piwnica" });
      name.value = location?.name ?? "";
      const notes = h("textarea", { rows: "2" }, location?.notes ?? "");
      return {
        nodes: [field("Nazwa", name), field("Notatki", notes)],
        submit: async () => {
          const form = { name: name.value.trim(), notes: notes.value.trim() };
          if (!form.name) return "Wpisz nazwę miejsca";
          return save(() => L.saveContainer(COLLECTIONS.LOCATIONS, location, form, undefined, ctx)) ? null : message;
        },
        remove: location && (() => save(() => L.trashLocation(location, storage.boxes, storage.items, ctx))),
      };
    });
  }

  function openMove(items) {
    const single = items.length === 1 ? items[0] : null;
    openForm(single ? `Przenieś: ${single.name}` : `Przenieś rzeczy (${items.length})`, () => {
      const target = spotField(null);
      const qty = h("input", { type: "text", inputmode: "decimal" });
      if (single) qty.value = L.formatNumber(single.quantity);
      return {
        nodes: [single && h("p", {}, "Teraz: ", whereTags(where(single))), target.nodes, single && field(`Ile (z ${amount(single)})`, qty)],
        submit: async () => {
          const key = target.value();
          if (key === null) return "Wybierz miejsce";
          const spot = L.spotFrom(key);
          const now = storage.items.filter((i) => !i.deleted && items.some((x) => x.id === i.id));
          if (!single) return save(() => L.moveItems(now, spot, ctx)) ? null : message;
          const count = L.parseNumber(qty.value);
          if (!count) return `Ilość „${qty.value}” nie jest liczbą większą od zera`;
          if (!now.length) return "Tej rzeczy już nie ma w magazynie";
          if (key === L.spotKey(where(now[0]))) return "Rzecz już tam leży. Wybierz inne miejsce albo skrzynię";
          return save(() => L.movePart(now[0], count, spot, ctx, storage.items)) ? null : message;
        },
      };
    });
  }

  function openItem(id) {
    let entries = null;
    let historyError = null;
    let unlisten = null;
    open("Szczegóły", (close) => {
      const item = storage.items.find((i) => i.id === id && !i.deleted);
      if (!item) return h("p", {}, "Tej rzeczy już nie ma w magazynie.");
      const detail = (label, value) => value && [h("dt", {}, label), h("dd", {}, value)];
      return [
        photo(item.photo, "big"),
        h("h1", {}, item.name),
        h("p", { class: "place" }, whereTags(where(item))),
        h("div", { class: "row counter" },
          button("−", () => save(() => L.changeQuantity(item, -1, ctx)), "", { "aria-label": "Zmniejsz ilość", "data-key": "minus", disabled: item.quantity <= 0 }),
          h("strong", {}, amount(item)),
          button("+", () => save(() => L.changeQuantity(item, 1, ctx)), "", { "aria-label": "Zwiększ ilość", "data-key": "plus" })),
        h("div", { class: "row" },
          button("Edytuj", () => openItemForm(item), "", { "data-key": "edit" }),
          button("Przenieś", () => openMove([item]), "", { "data-key": "move" }),
          button("Do kosza", () => { if (save(() => L.trashItems([item], ctx))) close(); }, "link bad", { "data-key": "trash" })),
        h("dl", {},
          detail("Kategoria", item.category), detail("Marka", item.brand), detail("Model", item.model),
          detail("Data zakupu", item.boughtDate), detail("Cena", item.price !== null && `${L.formatNumber(item.price)} zł`),
          detail("Tagi", item.tags.join(", ")), detail("Notatki", item.notes)),
        h("h2", {}, "Historia"),
        historyError ? h("p", { class: "error" }, `Nie udało się odczytać historii: ${historyError}`)
          : !entries ? h("p", { class: "muted" }, "Wczytuję…")
            : h("ul", { class: "history" }, entries.map((e) =>
              h("li", {}, L.historyText(e, storage.boxes, storage.locations), h("span", { class: "muted" }, ` ${when(e.date)}, ${e.by}`)))),
      ];
    }, { live: true, onClose: () => unlisten?.() });
    const mine = dialog;
    const refresh = () => { if (dialog === mine) mine.refresh(); };
    unlisten = data.listenHistory(
      householdId, id,
      (list) => { entries = list.sort((a, b) => (b.date ?? 0) - (a.date ?? 0)); refresh(); },
      (e) => { historyError = reason(e); refresh(); },
    );
  }

  // ---------- zakładki ----------

  const COLUMNS = [
    ["name", "Nazwa", (i) => i.name],
    ["quantity", "Ilość", (i) => i.quantity],
    ["box", "Gdzie", (i) => { const at = where(i); return at.box ? L.boxLabel(at.box) : L.whereLabel(at); }],
    ["place", "Miejsce", (i) => where(i).place?.name ?? ""],
    ["category", "Kategoria", (i) => i.category],
  ];

  function visibleItems() {
    let list = L.searchItems(storage.items, storage.boxes, storage.locations, search.value);
    if (spotFilter !== null) list = list.filter((i) => L.spotKey(where(i)) === spotFilter);
    if (sort) {
      const value = COLUMNS.find(([key]) => key === sort.key)[2];
      const compare = (a, b) => (typeof a === "number" ? a - b : L.compareText(a, b));
      list.sort((a, b) => compare(value(a), value(b)) * sort.dir);
    }
    return list;
  }

  const search = h("input", {
    type: "search", placeholder: "Czy już to mam? np. wiert 8", "aria-label": "Szukaj rzeczy", oninput: () => render(),
  });
  const openContents = (key) => { spotFilter = key; search.value = ""; tab = "items"; render(); };

  function itemsView() {
    const list = visibleItems();
    const chosen = list.filter((i) => selected.has(i.id));
    const toggleAll = () => { const all = chosen.length === list.length; list.forEach((i) => (all ? selected.delete(i.id) : selected.add(i.id))); render(); };
    const sortBy = (key) => { sort = sort?.key !== key ? { key, dir: 1 } : sort.dir === 1 ? { key, dir: -1 } : null; render(); };
    const empty = !active(storage.items).length
      ? h("section", {}, h("h2", {}, "Magazyn jest pusty"),
        h("p", {}, "Zacznij od miejsca i skrzyni w zakładce „Skrzynie” albo od razu dodaj pierwszą rzecz."))
      : h("section", {}, h("h2", {}, "Nic nie pasuje"), h("p", {}, "Tej rzeczy nie ma w magazynie."));
    return [
      spotFilter !== null && h("div", { class: "row" },
        h("strong", {}, whereTags(where(L.spotFrom(spotFilter)))),
        button("Pokaż wszystkie", () => { spotFilter = null; render(); }, "link", { "data-key": "all" })),
      chosen.length > 0 && h("div", { class: "row bar" },
        h("strong", {}, `Zaznaczone: ${chosen.length}`),
        button("Przenieś do…", () => openMove(chosen), "primary", { "data-key": "bulk-move" }),
        button("Do kosza", () => {
          if (confirm(`Przenieść do kosza zaznaczone rzeczy (${chosen.length})?`)) save(() => L.trashItems(chosen, ctx));
        }, "", { "data-key": "bulk-trash" }),
        button("Odznacz", () => { selected.clear(); render(); }, "link", { "data-key": "bulk-clear" })),
      !list.length ? empty : h("table", {},
        h("thead", {}, h("tr", {},
          h("th", {}, checkbox("Zaznacz wszystkie", "check-all", chosen.length === list.length, toggleAll)),
          h("th", {}),
          COLUMNS.map(([key, label]) => h("th", { class: `col-${key}`, "aria-sort": sort?.key === key ? (sort.dir > 0 ? "ascending" : "descending") : "none" },
            button(`${label}${sort?.key === key ? (sort.dir > 0 ? " ▲" : " ▼") : ""}`, () => sortBy(key), "head", { "data-key": `sort-${key}` }))))),
        h("tbody", {}, list.map((item) => h("tr", { class: selected.has(item.id) ? "chosen" : null },
          h("td", {}, checkbox(`Zaznacz: ${item.name}`, `check-${item.id}`, selected.has(item.id), () => {
            if (!selected.delete(item.id)) selected.add(item.id);
            render();
          })),
          h("td", {}, photo(item.photo, "small")),
          COLUMNS.map(([key, , value]) => h("td", { class: `col-${key}` },
            key === "name" ? button(item.name, () => openItem(item.id), "name", { "data-key": `item-${item.id}` })
              : key === "quantity" ? amount(item)
                : key === "box" ? whereTags({ ...where(item), ...(where(item).box && { place: null }) })
                  : key === "place" ? where(item).place && placeTag(where(item).place) : value(item))))))),
      list.length > 0 && h("p", { class: "muted" }, `Pozycji: ${list.length}`),
    ];
  }

  function checkbox(label, key, checked, onchange) {
    const el = h("input", { type: "checkbox", "aria-label": label, "data-key": key, onchange });
    el.checked = checked;
    return el;
  }

  function boxesView() {
    const counts = new Map();
    for (const i of active(storage.items)) {
      const key = L.spotKey(where(i));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const boxes = active(storage.boxes).sort(byLabel);
    const card = (box) => h("div", { class: "card" },
      photo(box.photo, "small"),
      h("div", { class: "grow" },
        button(L.boxLabel(box), () => openContents(`b:${box.id}`), "name is-box", { "data-key": `box-${box.id}` }),
        h("p", { class: "muted" }, `Pozycji: ${counts.get(`b:${box.id}`) ?? 0}${box.notes ? ` · ${box.notes}` : ""}`)),
      button("Edytuj", () => openBoxForm(box), "link", { "aria-label": `Edytuj skrzynię ${L.boxLabel(box)}`, "data-key": `edit-${box.id}` }));
    const group = (title, list, location) => h("section", {},
      h("div", { class: "row" }, h("h2", { class: location ? "grow is-place" : "grow" }, title),
        location && button("Edytuj", () => openLocationForm(location), "link", { "aria-label": `Edytuj miejsce ${title}`, "data-key": `edit-${location.id}` })),
      location?.notes && h("p", { class: "muted" }, location.notes),
      location && counts.has(`l:${location.id}`) && h("div", { class: "row" },
        h("span", { class: "grow" }, `Rzeczy luzem: ${counts.get(`l:${location.id}`)}`),
        button("Pokaż", () => openContents(`l:${location.id}`), "", { "aria-label": `Pokaż rzeczy luzem: ${title}`, "data-key": `loose-${location.id}` })),
      list.length ? h("div", { class: "cards" }, list.map(card)) : h("p", { class: "muted" }, "Nie ma tu jeszcze skrzyń."));
    const orphans = boxes.filter((b) => !placeOf(b));
    return [
      h("div", { class: "row" },
        button("Dodaj skrzynię", () => openBoxForm(null), "primary", { "data-key": "add-box" }),
        button("Dodaj miejsce", () => openLocationForm(null), "", { "data-key": "add-place" })),
      active(storage.locations).sort(byName).map((l) => group(l.name, boxes.filter((b) => b.locationId === l.id), l)),
      orphans.length > 0 && group("Bez miejsca", orphans),
      counts.has("") && h("section", {}, h("div", { class: "row" },
        h("span", { class: "grow" }, `Rzeczy bez miejsca: ${counts.get("")}`),
        button("Pokaż", () => openContents(""), "", { "data-key": "loose" }))),
      !boxes.length && !active(storage.locations).length && h("section", {}, h("h2", {}, "Nie masz jeszcze skrzyń"),
        h("p", {}, "Dodaj miejsce, np. „Piwnica”, a w nim skrzynię z kodem, np. B3.")),
    ];
  }

  function trashView() {
    const group = (title, list, label, restore) => {
      const deleted = list.filter((x) => x.deleted);
      return deleted.length > 0 && h("section", {}, h("h2", {}, title), h("ul", { class: "plain" }, deleted.map((x) =>
        h("li", { class: "row" }, h("span", { class: "grow" }, label(x)),
          button("Przywróć", () => save(() => restore(x)), "", { "aria-label": `Przywróć: ${label(x)}`, "data-key": `restore-${x.id}` })))));
    };
    const groups = [
      group("Rzeczy", [...storage.items].sort(byName), (i) => `${i.name}, ${amount(i)}`, (i) => L.restoreItem(i, storage.boxes, storage.locations, ctx)),
      group("Skrzynie", [...storage.boxes].sort(byLabel), L.boxLabel, (b) => L.restoreBox(b, storage.locations, ctx)),
      group("Miejsca", [...storage.locations].sort(byName), (l) => l.name, (l) => L.restoreLocation(l, ctx)),
    ];
    return groups.some(Boolean) ? groups : h("section", {}, h("h2", {}, "Kosz jest pusty"));
  }

  const memberInput = h("input", { type: "email", placeholder: "adres@gmail.com", "aria-label": "Adres Google domownika", "data-key": "member" });
  const memberProblem = h("p", { class: "error", role: "alert" });
  function moreView() {
    const { household } = info;
    const owner = household.ownerUid === user.uid;
    const members = (work) => work.catch((e) => notice(`Nie udało się zmienić dostępu: ${reason(e)}`));
    const add = (e) => {
      e.preventDefault();
      memberProblem.textContent = L.memberError(memberInput.value, household.memberEmails) ?? "";
      if (memberProblem.textContent) return;
      members(data.addMember(householdId, memberInput.value));
      memberInput.value = "";
    };
    return [
      h("section", {},
        h("h2", {}, "Dostęp mają"),
        h("ul", { class: "plain" }, household.memberEmails.map((e) => h("li", { class: "row" }, h("span", { class: "grow" }, e),
          owner && e !== user.email.toLowerCase() && button("Usuń dostęp", () => {
            if (confirm(`Odebrać dostęp: ${e}?`)) members(data.removeMember(householdId, e));
          }, "link bad", { "aria-label": `Usuń dostęp: ${e}`, "data-key": `member-${e}` })))),
        owner ? h("form", { novalidate: true, onsubmit: add },
          h("div", { class: "row" }, memberInput, h("button", { type: "submit" }, "Dodaj domownika")), memberProblem,
          h("p", { class: "muted" }, "Domownik loguje się tym kontem Google i widzi ten sam magazyn."))
          : h("p", { class: "muted" }, "Domowników dodaje właściciel magazynu.")),
      h("section", {},
        h("h2", {}, `Co nowego w ${VERSIONS[0].version}`),
        h("ul", {}, VERSIONS[0].changes.map((c) => h("li", {}, c)))),
      h("p", { class: "muted" }, `Wersja ${VERSIONS[0].version}`),
    ];
  }

  // ---------- całość ----------

  const header = h("header");
  const notices = h("div", { class: "notices" });
  const tools = h("div", { class: "row" }, h("div", { class: "grow" }, search),
    button("Dodaj rzecz", () => storage && openItemForm(null, spotFilter ?? ""), "primary"));
  const content = h("div", { class: "content" });
  const el = h("div", {}, header, h("main", { class: "page" }, notices, tools, content));
  const views = { items: itemsView, boxes: boxesView, trash: trashView, more: moreView };

  function render() {
    if (!info) return;
    fill(header, h("strong", {}, info.household.name),
      h("nav", {}, TABS.map(([id, label]) => button(label, () => { tab = id; render(); }, "tab", {
        "data-key": `tab-${id}`, "aria-current": tab === id ? "page" : null,
      }))),
      button(`Wyloguj ${user.email}`, onSignOut, "link", { "data-key": "signout", disabled: info.busy }));
    fill(notices,
      message && h("p", { class: "error row", role: "alert" }, h("span", { class: "grow" }, message),
        button("OK", () => { message = null; render(); }, "", { "data-key": "ok" })),
      info.error && h("p", { class: "error", role: "alert" }, `Nie udało się: ${info.error}`),
      listenError && h("div", { class: "row" },
        h("p", { class: "error grow", role: "alert" }, `Nie udało się odczytać rzeczy: ${listenError}`),
        button("Spróbuj ponownie", () => { listen(); render(); }, "", { "data-key": "retry" })),
      storage?.fromCache && h("p", { class: "muted" }, "Offline – dane z pamięci przeglądarki"),
      storage?.pending && h("p", { class: "muted" }, "Zmiany czekają na wysłanie. Wyślą się same po powrocie sieci."));
    tools.hidden = tab !== "items";
    fill(content, storage ? views[tab]() : !listenError && h("p", {}, "Wczytuję rzeczy…"));
  }

  listen();
  return {
    el,
    update(next) { info = next; render(); },
    destroy() { stop?.(); seen?.disconnect(); dialog?.close(); },
  };
}
