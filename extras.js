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

  // Open on the middle of the sheet, with the empty band behind the headline.
  // A barely-there drift as the sheet moves. Every drawing gets its own tiny
  // amount and its own direction, picked once from a fixed list of random
  // numbers, so no two neighbours move alike and it looks the same on every
  // visit. The headline does not take part.
  // DRIFT sets the strength: 1 is subtle, 2 doubles it, 0 switches it off.
  const DRIFT = 1;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let seed = 20261221;
  const rand = () => {            // small repeatable random-number maker
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const movers = [];
  function collect() {
    movers.length = 0;
    seed = 20261221;
    const pick = () => {
      const amount = 0.01 + rand() * 0.022;   // 1 to 3 pixels per 100 moved
      const angle = rand() * Math.PI * 2;     // any direction
      return [Math.cos(angle) * amount, Math.sin(angle) * amount];
    };
    home.querySelectorAll(".scatter .bit").forEach((el) => movers.push([el, pick()]));
    let tryVector = null;
    home.querySelectorAll(".scatter .tile").forEach((el) => {
      const v = pick();
      if (el.classList.contains("t-try")) tryVector = v;
      movers.push([el, v]);
    });
    // the QR code travels with the shoes drawing beside it
    home.querySelectorAll(".scatter .qr").forEach((el) => movers.push([el, tryVector || pick()]));
  }
  let origin = { left: 0, top: 0 };
  let queued = false;
  function drift() {
    queued = false;
    const on = DRIFT && !calm && isBig();
    const dx = on ? (origin.left - pan.scrollLeft) * DRIFT : 0;
    const dy = on ? (origin.top - pan.scrollTop) * DRIFT : 0;
    for (const [el, [cx, cy]] of movers) {
      // turn the sheet's movement by this drawing's own angle
      el.style.translate = on ? `${(dx * cx - dy * cy).toFixed(2)}px ${(dx * cy + dy * cx).toFixed(2)}px` : "";
    }
  }

  function centre() {
    if (!isBig() || home.hidden) return;
    pan.scrollLeft = (pan.scrollWidth - pan.clientWidth) / 2;
    pan.scrollTop = Math.min(pan.scrollHeight - pan.clientHeight, 80);   // 80 spare pixels above, 80 below
    // on a short window, open a little lower so the button is not cut off
    const button = home.querySelector(".try-btn");
    if (button) {
      const over = button.getBoundingClientRect().bottom - (window.innerHeight - 14);
      if (over > 0) pan.scrollTop += over;
    }
    origin = { left: pan.scrollLeft, top: pan.scrollTop };
    collect();
    drift();
  }
  centre();
  window.addEventListener("load", centre);
  window.addEventListener("hashchange", () => setTimeout(centre, 0));
  window.addEventListener("resize", centre);

  pan.addEventListener("scroll", () => {
    if (!queued) { queued = true; requestAnimationFrame(drift); }
    const far = Math.hypot(pan.scrollLeft - origin.left, pan.scrollTop - origin.top);
    if (hint && far > 40) hint.classList.add("is-gone");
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
