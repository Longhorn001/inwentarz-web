import { h } from "./dom.js";
import { createStorage } from "./magazyn.js";
import { chooseScreen } from "./model.js";

const KEY_CHOSEN = "householdId";

/** data – funkcje z firebase.js albo atrapa; root – element strony; storage – localStorage. */
export function start(data, root, storage) {
  const fresh = () => ({ ready: true, user: null, snapshot: null, listenError: null, busy: false, actionError: null });
  let state = { ...fresh(), ready: false };
  let unsubscribe = null;
  let home = null; // otwarty magazyn żyje między odświeżeniami, żeby nie gubić wpisywanego tekstu

  const set = (patch) => { state = { ...state, ...patch }; render(); };
  const reason = (e) => e?.message || String(e);

  function listen() {
    unsubscribe?.();
    unsubscribe = null;
    if (!state.user) return;
    unsubscribe = data.listenHouseholds(
      state.user.email,
      (snapshot) => set({ snapshot }),
      (e) => set({ listenError: reason(e) }),
    );
  }

  async function action(work) {
    if (state.busy) return;
    set({ busy: true, actionError: null });
    try {
      await work();
      set({ busy: false });
    } catch (e) {
      set({ busy: false, actionError: reason(e) });
    }
  }

  // Firestore po odmowie sam nie wznawia nasłuchu.
  const retry = () => { set({ listenError: null, snapshot: null }); listen(); };
  const choose = (id) => { storage.setItem(KEY_CHOSEN, id); render(); };
  const signOut = () => action(async () => { storage.removeItem(KEY_CHOSEN); await data.signOut(); });

  const button = (label, onclick, kind = "") =>
    h("button", { type: "button", class: kind, disabled: state.busy, onclick }, label);
  const error = (title, message) => message && h("p", { class: "error", role: "alert" }, `${title}: ${message}`);
  const signOutButton = () => button(`Wyloguj ${state.user.email}`, signOut, "link");
  const box = (...children) => h("main", { class: "center" }, h("div", { class: "box" }, children));
  const logo = () => h("img", { src: "icon.svg", alt: "", width: "96", height: "96" });

  const views = {
    loading: () => box(h("p", {}, "Wczytuję magazyn…"), signOutButton()),
    waiting: () => box(h("p", {}, "Czekam na internet, żeby sprawdzić, czy masz już magazyn."), signOutButton()),
    create: () => box(
      logo(),
      h("h1", {}, "Nie masz jeszcze magazynu"),
      h("p", {}, `Jeśli domownik ma już magazyn, nie zakładaj nowego – poproś o dodanie adresu ${state.user.email}.`),
      button(state.busy ? "Tworzę…" : "Utwórz magazyn", () => action(() => data.createHousehold(state.user)), "primary"),
      error("Nie udało się utworzyć magazynu", state.actionError),
      signOutButton(),
    ),
    choose: ({ households }) => box(
      h("h1", {}, "Wybierz magazyn"),
      households.map((x) => button(x.name, () => choose(x.id))),
      signOutButton(),
    ),
    failed: ({ message }) => box(
      error("Nie udało się odczytać magazynu", message),
      button("Spróbuj ponownie", retry, "primary"),
      signOutButton(),
    ),
  };

  function openHome(household) {
    if (home?.id !== household.id) {
      home?.view.destroy();
      const view = createStorage({ data, householdId: household.id, user: state.user, onSignOut: signOut });
      home = { id: household.id, view };
      root.replaceChildren(view.el);
    }
    home.view.update({ household, busy: state.busy, error: state.actionError });
  }

  function render() {
    let view;
    if (!state.ready) {
      view = box(h("p", {}, "Wczytuję…"));
    } else if (!state.user) {
      view = box(
        logo(),
        h("h1", {}, "Inwentarz"),
        h("p", {}, "Czy już to mam i w której skrzyni?"),
        button(state.busy ? "Loguję…" : "Zaloguj przez Google", () => action(data.signIn), "primary"),
        error("Logowanie nie powiodło się", state.actionError),
      );
    } else {
      const screen = chooseScreen(state.snapshot, storage.getItem(KEY_CHOSEN), state.listenError);
      if (screen.view === "home") {
        openHome(screen.household);
        return;
      }
      view = views[screen.view](screen);
    }
    home?.view.destroy();
    home = null;
    root.replaceChildren(view);
  }

  render();
  data.onUser((user) => { set({ ...fresh(), user }); listen(); });
}
