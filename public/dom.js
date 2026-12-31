/** Tworzy element DOM; tekst zawsze jako węzeł tekstowy (bez wstrzykiwania HTML), puste dzieci pomija. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** Podmienia zawartość i oddaje fokus elementowi z tym samym `data-key`. */
export function fill(container, ...children) {
  const key = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  container.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  if (key) [...container.querySelectorAll("[data-key]")].find((el) => el.dataset.key === key)?.focus();
}
