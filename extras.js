// Extras for What I Stand On: the dot cursor and the explore canvas.
// Both are optional. Set either switch to false to turn it off.

const DOT_CURSOR = true;    // a small dot in place of the arrow (computers with a mouse only)
const EXPLORE_HOME = true;  // home screen is a big sheet you drag around (not on phones)

// ---------- Dot cursor ----------
(function () {
  if (!DOT_CURSOR) return;
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

  const dot = document.createElement("div");
  dot.className = "dot-cursor";
  dot.setAttribute("aria-hidden", "true");
  document.body.appendChild(dot);
  document.documentElement.classList.add("has-dot");

  const CLICKABLE = "a, button:not(:disabled), label, select, summary, input, [role='button']";
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType && e.pointerType !== "mouse") return;
    dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    dot.classList.add("is-in");
    dot.classList.toggle("is-on", Boolean(e.target.closest && e.target.closest(CLICKABLE)));
  }, { passive: true });
  window.addEventListener("pointerdown", () => dot.classList.add("is-down"));
  window.addEventListener("pointerup", () => dot.classList.remove("is-down"));
  document.documentElement.addEventListener("mouseleave", () => dot.classList.remove("is-in"));
})();

// ---------- Explore canvas ----------
(function () {
  const home = document.getElementById("screen-home");
  const pan = document.getElementById("homePan");
  if (!home || !pan) return;

  // ?explore or ?classic in the address overrides the switch, for comparing.
  const query = new URLSearchParams(location.search);
  const on = query.has("classic") ? false : query.has("explore") ? true : EXPLORE_HOME;
  if (!on) return;
  home.classList.add("explore");

  const hint = document.getElementById("panHint");
  const isBig = () => window.matchMedia("(min-width: 861px)").matches;

  // Open on the middle of the sheet, where the four clickable drawings are.
  function centre() {
    if (!isBig() || home.hidden) return;
    pan.scrollLeft = (pan.scrollWidth - pan.clientWidth) / 2;
    pan.scrollTop = Math.max(0, Math.min(pan.scrollHeight - pan.clientHeight, 750 - pan.clientHeight / 2));
  }
  centre();
  window.addEventListener("load", centre);
  window.addEventListener("hashchange", () => setTimeout(centre, 0));
  window.addEventListener("resize", centre);

  let moved = 0;
  pan.addEventListener("scroll", () => {
    moved += 1;
    if (hint && moved > 3) hint.classList.add("is-gone");
  }, { passive: true });

  // Drag with the mouse. Fingers and trackpads already scroll it.
  let start = null;
  let dragged = false;
  pan.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !isBig()) return;
    start = { x: e.clientX, y: e.clientY, left: pan.scrollLeft, top: pan.scrollTop };
    dragged = false;
  });
  window.addEventListener("pointermove", (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;
    dragged = true;
    pan.classList.add("is-dragging");
    pan.scrollLeft = start.left - dx;
    pan.scrollTop = start.top - dy;
  });
  window.addEventListener("pointerup", () => {
    start = null;
    // leave is-dragging on until the click that follows has been swallowed
    setTimeout(() => pan.classList.remove("is-dragging"), 0);
  });
  // A drag that ends on a drawing must not count as a click on it.
  pan.addEventListener("click", (e) => {
    if (dragged) { e.preventDefault(); e.stopPropagation(); dragged = false; }
  }, true);
  pan.addEventListener("dragstart", (e) => e.preventDefault());
})();
