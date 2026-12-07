// ═══════════════════════════════════════════════════════════════════
//  WHAT I STAND ON — exhibition experience
//  Home → Instructions → Camera (or Upload → Crop) → Preview → Loading → Result → Wall / Dataset
// ═══════════════════════════════════════════════════════════════════

// ── SETTINGS: the things you will most likely want to change ───────

// Trained pix2pix model
const MODEL_PATH = "assets/shoes.pict";

// The blob the model was trained to replace. It is stretched over the whole
// square photo, so keep it a square PNG with the blob in its trained position.
const OVERLAY_PATH = "assets/overlay.png";

// 'environment' = back camera (iPad pointed at the table), 'user' = front camera.
// A laptop just uses whatever webcam it has.
const FACING_MODE = "environment";

// Flip the picture like a mirror. Only useful with the front camera.
const MIRROR = false;

// How far the corner marks sit in from the edge of the camera view (0 to 0.2).
// The photo is cropped to exactly this square. If you change it, change the
// matching `.corners { inset: 6% }` in styles.css too.
const GUIDE_INSET = 0.06;

// The loading screen stays up at least this long, so it can be read.
const LOADING_MIN_MS = 1500;

// false = show the result at the model's own 256 x 256.
// true  = scale it up to 512 x 512 with the colour dither from the class template.
const DITHER = false;

// How far a visitor can zoom into an uploaded photo when cropping it.
const MAX_ZOOM = 4;

// Wall: how many posts to keep, and how often the wall checks for new ones.
const WALL_MAX = 60;
const WALL_REFRESH_MS = 3000;
const WALL_KEY = "what-i-stand-on-wall";

// Shared wall. Leave both empty and the wall only shows posts made on this
// device. Fill them in (Supabase project URL and publishable key, see README)
// and every device shows the same wall.
const SUPABASE_URL = "https://ljgpirvdgurvunorhgzq.supabase.co";
const SUPABASE_KEY = "sb_publishable_k62eNhntbDxu8pPNLrq7Eg_P_0R3f93";
const WALL_TABLE = "wall_posts";

// ═══════════════════════════════════════════════════════════════════

const SIZE = 256; // the size the model works at

const $ = (id) => document.getElementById(id);
const screens = document.querySelectorAll("[data-screen]");

// One visitor's run through the experience.
// photo  = the plain square photo (never shown with the blob to the model twice)
// input  = photo + blob, exactly what is sent to the model
// output = data URL of the generated image
// source = "camera" or "upload" (decides where Retake goes back to)
// error  = a message to show on the preview screen after a failed generation
const session = { photo: null, input: null, output: null, source: "camera", error: null };

// The uploaded photo being cropped. cx, cy = centre of the crop, in image pixels.
const crop = { img: null, zoom: 1, cx: 0, cy: 0 };

let pix2pix = null;
let modelReady = false;
let stream = null;
let wallTimer = null;
let datasetLoaded = false;
let generating = false; // true while the model is working

const overlay = new Image();
let overlayReady = false;

// ── Routing: each screen is a #hash, so the Back button works ──────

const NEEDS = {
  crop: () => crop.img,
  preview: () => session.input,
  loading: () => generating,
  result: () => session.output,
};

function currentRoute() {
  const name = location.hash.replace("#", "") || "home";
  const exists = document.querySelector(`[data-screen="${name}"]`);
  if (!exists) return "home";
  // e.g. reloading on the result screen with nothing generated → go home
  if (NEEDS[name] && !NEEDS[name]()) return "home";
  return name;
}

function go(name) {
  if (location.hash === "#" + name) render();
  else location.hash = name;
}

function render() {
  const name = currentRoute();
  screens.forEach((s) => (s.hidden = s.dataset.screen !== name));
  document.body.classList.toggle(
    "dark-page",
    document.querySelector(`[data-screen="${name}"]`).classList.contains("dark")
  );
  window.scrollTo(0, 0);

  if (name === "camera") startCamera();
  else stopCamera();

  if (name === "crop") drawCrop();
  if (name === "preview") showPreview();
  if (name === "loading") $("loadingCanvas").getContext("2d").drawImage(session.input, 0, 0);
  if (name === "dataset") loadDataset();

  clearInterval(wallTimer);
  if (name === "wall") {
    renderWall();
    wallTimer = setInterval(renderWall, WALL_REFRESH_MS);
  }
}

window.addEventListener("hashchange", render);

// ── Model + overlay ────────────────────────────────────────────────

function loadModel() {
  pix2pix = ml5.pix2pix(MODEL_PATH, () => {
    modelReady = true;
    updateGenerateButton();
  });
}

function loadOverlay() {
  overlay.onload = () => {
    overlayReady = true;
    placeGuides();
  };
  overlay.onerror = () =>
    console.warn("Could not load " + OVERLAY_PATH + ". Check the assets folder.");
  overlay.src = OVERLAY_PATH;
}

// Reads the blob's position out of overlay.png so the dashed oval on the
// camera screen always matches the real blob, even if you swap the file.
function overlayBounds() {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d");
  ctx.drawImage(overlay, 0, 0, SIZE, SIZE);
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
  let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (px[(y * SIZE + x) * 4 + 3] > 127) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x0: x0 / SIZE, y0: y0 / SIZE, x1: (x1 + 1) / SIZE, y1: (y1 + 1) / SIZE };
}

function placeGuides() {
  const inset = GUIDE_INSET * 100;
  const side = 100 - inset * 2;
  const sq = $("guideSquare");
  sq.setAttribute("x", inset);
  sq.setAttribute("y", inset);
  sq.setAttribute("width", side);
  sq.setAttribute("height", side);

  const b = overlayReady ? overlayBounds() : null;
  // Camera: the oval sits inside the dashed square.
  // Crop screen: the whole view is the photo, so no inset.
  [[$("guideBlob"), inset, side], [$("cropBlob"), 0, 100]].forEach(([blob, off, size]) => {
    if (!b) {
      blob.style.display = "none";
      return;
    }
    blob.style.display = "";
    blob.setAttribute("cx", off + ((b.x0 + b.x1) / 2) * size);
    blob.setAttribute("cy", off + ((b.y0 + b.y1) / 2) * size);
    blob.setAttribute("rx", ((b.x1 - b.x0) / 2) * size);
    blob.setAttribute("ry", ((b.y1 - b.y0) / 2) * size);
  });
}

// ── Camera ─────────────────────────────────────────────────────────

async function startCamera() {
  const video = $("video");
  const msg = $("cameraMsg");
  $("shutterBtn").disabled = true;
  video.classList.toggle("mirrored", MIRROR);
  if (stream) return;

  msg.textContent = "Starting the camera…";
  try {
    // Needs localhost or https to work.
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: FACING_MODE }, width: { ideal: 1280 }, height: { ideal: 1280 } },
      audio: false,
    });
  } catch (err) {
    console.warn(err);
    msg.textContent =
      "The camera could not be opened. Allow camera access for this page, then go back and try again.";
    return;
  }
  // The visitor may have left this screen while the permission prompt was open.
  if (currentRoute() !== "camera") return stopCamera();

  video.srcObject = stream;
  video.onloadedmetadata = () => {
    video.play();
    msg.textContent = "";
    $("shutterBtn").disabled = false;
  };
}

function stopCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  $("video").srcObject = null;
}

// Takes the photo: the part of the video inside the dashed square, at 256 x 256.
function takePhoto() {
  const video = $("video");
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;

  // The viewfinder shows a centred square crop of the video…
  const view = Math.min(vw, vh);
  // …and the dashed square is inset inside that.
  const side = view * (1 - GUIDE_INSET * 2);
  const sx = (vw - side) / 2;
  const sy = (vh - side) / 2;

  const photo = document.createElement("canvas");
  photo.width = photo.height = SIZE;
  const ctx = photo.getContext("2d");
  if (MIRROR) {
    ctx.translate(SIZE, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, sx, sy, side, side, 0, 0, SIZE, SIZE);
  usePhoto(photo, "camera");
}

// Every photo, taken or uploaded, goes through here.
function usePhoto(photo, source) {
  // Under the hood: stamp the blob on a copy. This copy is what the model gets.
  const input = document.createElement("canvas");
  input.width = input.height = SIZE;
  const ictx = input.getContext("2d");
  ictx.drawImage(photo, 0, 0);
  if (overlayReady) ictx.drawImage(overlay, 0, 0, SIZE, SIZE);

  session.photo = photo;
  session.input = input;
  session.output = null;
  session.source = source;
  go("preview");
}

// ── Upload + crop ──────────────────────────────────────────────────

let toastTimer = null;
function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4000);
}

function openUpload(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    crop.img = img;
    crop.zoom = 1;
    crop.cx = img.naturalWidth / 2;
    crop.cy = img.naturalHeight / 2;
    $("zoomRange").max = MAX_ZOOM;
    $("zoomRange").value = 1;
    go("crop");
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    toast("That file could not be opened as a photo. Try a JPEG or PNG.");
  };
  img.src = url;
}

// The square part of the uploaded photo that is currently selected.
function cropRect() {
  const w = crop.img.naturalWidth;
  const h = crop.img.naturalHeight;
  const side = Math.min(w, h) / crop.zoom;
  // keep the square inside the photo
  crop.cx = Math.min(w - side / 2, Math.max(side / 2, crop.cx));
  crop.cy = Math.min(h - side / 2, Math.max(side / 2, crop.cy));
  return { x: crop.cx - side / 2, y: crop.cy - side / 2, side };
}

function drawCrop() {
  if (!crop.img) return;
  const c = $("cropCanvas");
  const r = cropRect();
  const ctx = c.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(crop.img, r.x, r.y, r.side, r.side, 0, 0, c.width, c.height);
}

function setZoom(z) {
  crop.zoom = Math.min(MAX_ZOOM, Math.max(1, z));
  $("zoomRange").value = crop.zoom;
  drawCrop();
}

// Moves the photo by a distance given in screen pixels.
function panBy(dx, dy) {
  const shown = $("cropCanvas").getBoundingClientRect().width;
  const perPx = cropRect().side / shown;
  crop.cx -= dx * perPx;
  crop.cy -= dy * perPx;
  drawCrop();
}

function setupCropper() {
  const c = $("cropCanvas");
  const pointers = new Map(); // one finger = drag, two fingers = pinch
  let pinchStart = null;

  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  c.addEventListener("pointerdown", (e) => {
    c.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    c.classList.add("dragging");
    if (pointers.size === 2) pinchStart = { dist: spread(), zoom: crop.zoom };
  });

  c.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev || !crop.img) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      panBy(e.clientX - prev.x, e.clientY - prev.y);
    } else if (pointers.size === 2 && pinchStart && pinchStart.dist > 0) {
      setZoom(pinchStart.zoom * (spread() / pinchStart.dist));
    }
  });

  const release = (e) => {
    pointers.delete(e.pointerId);
    pinchStart = null;
    if (pointers.size === 0) c.classList.remove("dragging");
  };
  c.addEventListener("pointerup", release);
  c.addEventListener("pointercancel", release);

  // Mouse wheel / trackpad zoom
  c.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      setZoom(crop.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08));
    },
    { passive: false }
  );

  // Arrow keys move the photo, + and - zoom
  c.addEventListener("keydown", (e) => {
    const step = 24;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      panBy(moves[e.key][0], moves[e.key][1]);
    } else if (e.key === "+" || e.key === "=") setZoom(crop.zoom * 1.1);
    else if (e.key === "-") setZoom(crop.zoom / 1.1);
  });

  $("zoomRange").addEventListener("input", (e) => setZoom(parseFloat(e.target.value)));

  $("useCropBtn").addEventListener("click", () => {
    if (!crop.img) return;
    const r = cropRect();
    const photo = document.createElement("canvas");
    photo.width = photo.height = SIZE;
    const ctx = photo.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(crop.img, r.x, r.y, r.side, r.side, 0, 0, SIZE, SIZE);
    usePhoto(photo, "upload");
  });

  // Every "Upload a photo" button opens the same file picker.
  const input = $("fileInput");
  document.querySelectorAll("[data-upload]").forEach((btn) =>
    btn.addEventListener("click", () => input.click())
  );
  input.addEventListener("change", () => {
    openUpload(input.files[0]);
    input.value = ""; // so the same file can be picked again
  });
}

// ── Preview + generate ─────────────────────────────────────────────

function updateGenerateButton() {
  const btn = $("generateBtn");
  btn.disabled = !modelReady;
  btn.textContent = modelReady ? "Generate" : "Loading model…";
}

function showPreview() {
  $("previewCanvas").getContext("2d").drawImage(session.input, 0, 0);
  $("previewButtons").hidden = false;
  // Only filled in when the last attempt failed.
  $("generateMsg").textContent = session.error || "";
  $("generateMsg").hidden = !session.error;
  session.error = null;
  // Retake goes back to wherever the photo came from.
  const uploaded = session.source === "upload" && crop.img;
  $("retakeBtn").href = uploaded ? "#crop" : "#camera";
  $("retakeBtn").textContent = uploaded ? "Cancel" : "Retake";
  updateGenerateButton();
}

function generate() {
  if (!modelReady || !session.input || generating) return;
  generating = true;
  const started = Date.now();
  // The loading screen takes the preview's place in the history, and the
  // result then takes the loading screen's place. So Back from the result
  // never lands on a loading screen that would not finish.
  location.replace("#loading");

  const fail = (err) => {
    console.error(err);
    generating = false;
    session.error = "Something went wrong. Please try again.";
    location.replace("#preview");
  };

  // Give the browser a moment to show the loading screen before the model
  // takes over (it can freeze the page for a few seconds while it works).
  setTimeout(() => {
    try {
      pix2pix.transfer(session.input, (err, result) => {
        if (err || !result || !result.src) return fail(err || "No result");
        const wait = Math.max(0, LOADING_MIN_MS - (Date.now() - started));
        setTimeout(() => finishOutput(result.src), wait);
      });
    } catch (err) {
      fail(err);
    }
  }, 300);
}

// Turns the model's result into the image we show, save and post.
function finishOutput(src) {
  const img = new Image();
  img.onload = () => {
    const out = DITHER ? 512 : SIZE;
    const c = document.createElement("canvas");
    c.width = c.height = out;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, out, out);
    if (DITHER) ditherFloydSteinbergColor(ctx, out, out);

    session.output = c.toDataURL("image/png");
    $("resultPhoto").getContext("2d").drawImage(session.photo, 0, 0);
    $("resultOutput").src = session.output;
    $("postBtn").disabled = false;
    $("postBtn").textContent = "Post to the wall";
    generating = false;
    location.replace("#result");
  };
  img.src = src;
}

// ── Result actions ─────────────────────────────────────────────────

function saveResult() {
  if (!session.output) return;
  const a = document.createElement("a");
  a.href = session.output;
  a.download = "what-i-stand-on.png";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function discardResult() {
  session.photo = session.input = session.output = null;
  go("home");
}

async function postResult() {
  if (!session.output) return;
  // Stored as a small JPEG so many posts fit.
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const img = $("resultOutput");
  c.getContext("2d").drawImage(img, 0, 0, SIZE, SIZE);

  const btn = $("postBtn");
  btn.disabled = true;
  btn.textContent = "Posting…";
  const ok = await addToWall(c.toDataURL("image/jpeg", 0.85));
  btn.disabled = false;
  if (!ok) {
    btn.textContent = "Could not post. Try again";
    return;
  }
  session.photo = session.input = session.output = null;
  wallSignature = null; // so the wall redraws with the new post
  go("wall");
}

// ── Wall ───────────────────────────────────────────────────────────
// Without the Supabase settings at the top of this file, posts are kept in
// this browser's storage, so the wall shows what was made on THIS device.

function readWall() {
  try {
    return JSON.parse(localStorage.getItem(WALL_KEY)) || [];
  } catch (err) {
    return [];
  }
}

function writeWall(posts) {
  try {
    localStorage.setItem(WALL_KEY, JSON.stringify(posts));
    return true;
  } catch (err) {
    console.warn("Could not save the wall", err);
    return false;
  }
}

// ── Shared wall (Supabase) ─────────────────────────────────────────
// Plain web requests to the project's table. No library needed.

const wallIsShared = () => Boolean(SUPABASE_URL && SUPABASE_KEY);

function wallRequest(query, options = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${WALL_TABLE}${query}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
}

// Saves one post. Returns true if it worked.
async function addToWall(img) {
  if (!wallIsShared()) {
    const posts = readWall();
    posts.unshift({ id: Date.now(), img });
    return writeWall(posts.slice(0, WALL_MAX));
  }
  try {
    const res = await wallRequest("", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ img }),
    });
    if (!res.ok) console.warn("Could not post to the wall", res.status, await res.text());
    return res.ok;
  } catch (err) {
    console.warn("Could not post to the wall", err);
    return false;
  }
}

let wallSignature = null;
let wallBusy = false;

async function renderWall() {
  if (wallBusy) return;
  wallBusy = true;
  try {
    let posts; // newest first
    if (wallIsShared()) {
      // Ask for the list of ids first. The pictures are only downloaded
      // when that list has changed, so checking every few seconds is cheap.
      const latest = `&order=id.desc&limit=${WALL_MAX}`;
      const ids = await (await wallRequest(`?select=id${latest}`)).json();
      const signature = ids.map((p) => p.id).join(",");
      if (signature === wallSignature) return;
      posts = await (await wallRequest(`?select=id,img${latest}`)).json();
      wallSignature = signature;
    } else {
      posts = readWall();
      const signature = posts.map((p) => p.id).join(",");
      if (signature === wallSignature) return;
      wallSignature = signature;
    }

    const grid = $("wallGrid");
    grid.innerHTML = "";
    posts.forEach((p) => {
      const img = document.createElement("img");
      img.src = p.img;
      img.alt = "A shoe generated for a visitor's photo of the ground";
      grid.appendChild(img);
    });
    $("wallEmpty").textContent = "Nothing has been posted yet.";
    $("wallEmpty").hidden = posts.length > 0;
    // A shared wall is cleared from the Supabase dashboard, not by visitors.
    $("clearWallBtn").hidden = wallIsShared() || posts.length === 0;
  } catch (err) {
    console.warn("Could not load the wall", err);
    if (wallSignature === null) {
      $("wallEmpty").textContent = "The wall could not be loaded. Check the internet connection.";
      $("wallEmpty").hidden = false;
      $("clearWallBtn").hidden = true;
    }
  } finally {
    wallBusy = false;
  }
}

// Two taps to clear, so it can't happen by accident.
let clearArmed = null;
function clearWall() {
  const btn = $("clearWallBtn");
  if (!clearArmed) {
    btn.textContent = "Tap again to clear";
    clearArmed = setTimeout(() => {
      clearArmed = null;
      btn.textContent = "Clear wall";
    }, 3000);
    return;
  }
  clearTimeout(clearArmed);
  clearArmed = null;
  btn.textContent = "Clear wall";
  writeWall([]);
  renderWall();
}

// ── Dataset ────────────────────────────────────────────────────────


async function loadDataset() {
  if (datasetLoaded) return;
  const list = $("datasetList");
  try {
    const pairs = await (await fetch("assets/dataset/manifest.json", { cache: "no-cache" })).json();
    const byShoe = {};
    pairs.forEach((p) => (byShoe[p.shoe] = byShoe[p.shoe] || []).push(p));

    // One square per shoe. It shows the ground the way the model sees it
    // (shoe covered); hovering or tapping uncovers the shoe.
    Object.keys(byShoe).forEach((shoe) => {
      const p = byShoe[shoe][0];
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "shoe-tile";
      [["b", "A pair of shoes on the ground"], ["a", "The same ground with the shoes covered"]].forEach(([side, alt]) => {
        const img = document.createElement("img");
        img.src = p[side];
        img.loading = "lazy";
        img.alt = alt;
        tile.appendChild(img);
      });
      tile.addEventListener("click", () => tile.classList.toggle("open"));
      list.appendChild(tile);
    });
    datasetLoaded = true;
  } catch (err) {
    console.warn(err);
    list.textContent = "The dataset samples could not be loaded.";
  }
}

// ── Floyd-Steinberg colour dither (from the class template) ────────
// Only used when DITHER is true.
function ditherFloydSteinbergColor(ctx, w, h) {
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const ch = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  for (let i = 0; i < w * h; i++) {
    for (let k = 0; k < 3; k++) ch[k][i] = px[i * 4 + k];
  }
  const step = 255 / 3; // 4 levels per channel
  const clamp = (v) => Math.min(255, Math.max(0, v));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      for (let k = 0; k < 3; k++) {
        const c = ch[k];
        const old = c[i];
        const next = Math.round(Math.round(old / step) * step);
        const e = old - next;
        c[i] = next;
        if (x + 1 < w) c[i + 1] = clamp(c[i + 1] + (e * 7) / 16);
        if (y + 1 < h) {
          if (x > 0) c[i + w - 1] = clamp(c[i + w - 1] + (e * 3) / 16);
          c[i + w] = clamp(c[i + w] + (e * 5) / 16);
          if (x + 1 < w) c[i + w + 1] = clamp(c[i + w + 1] + (e * 1) / 16);
        }
      }
    }
  }
  for (let i = 0; i < w * h; i++) {
    for (let k = 0; k < 3; k++) px[i * 4 + k] = ch[k][i];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

// ── Start ──────────────────────────────────────────────────────────

$("shutterBtn").addEventListener("click", takePhoto);
$("generateBtn").addEventListener("click", generate);
$("postBtn").addEventListener("click", postResult);
$("saveBtn").addEventListener("click", saveResult);
$("discardBtn").addEventListener("click", discardResult);
$("clearWallBtn").addEventListener("click", clearWall);

setupCropper();
placeGuides();
loadOverlay();
loadModel();
render();
