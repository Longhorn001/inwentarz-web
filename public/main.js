import { start } from "./app.js";
import { h } from "./dom.js";

const root = document.getElementById("root");
try {
  // Import dynamiczny: błąd konfiguracji albo brak sieci ma być widoczny na stronie, a nie tylko w konsoli.
  start(await import("./firebase.js"), root, localStorage);
} catch (e) {
  root.replaceChildren(h("main", { class: "center" }, h("div", { class: "box" },
    h("h1", {}, "Inwentarz nie wystartował"),
    h("p", { class: "error", role: "alert" }, e?.message || String(e)))));
}
