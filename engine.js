// The small engine of the browser version. It offers the game code the parts of GDevelop that the code uses, under the same names,
// so that golf-source/*.js runs unchanged in GDevelop and here. Drawing: three.js for the course, a flat canvas above it for the interface.
{
const T = THREE, RAD = Math.PI / 180, DATA = globalThis.golfObjects;      // DATA: objects, lights and camera of the scene TestHole3D, written by build.js
const file = {}, models = {}, images = {}, textures = {};
let gameW = 1280, gameH = 720, elapsed = 0, clock = 0, order = 0;

// ------------------------------------------------------------------ things that can be drawn
const list = [];                                 // everything in the scene
class Thing {
  constructor(name, d) { this.name = name; this.d = d; this.x = this.y = this.z = this.angle = 0; this.layer = ""; this.zOrder = d.zOrder || 0; this.order = order++; this.hidden = false; }
  getX() { return this.x; } getY() { return this.y; } setPosition(x, y) { this.x = x; this.y = y; }
  getZOrder() { return this.zOrder; } setZOrder(z) { this.zOrder = z; } getLayer() { return this.layer; } setLayer(l) { this.layer = l; }
  hide(h) { this.hidden = h === undefined ? true : !!h; } isHidden() { return this.hidden; }
  deleteFromScene() { const i = list.indexOf(this); if (i >= 0) list.splice(i, 1); }
}
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return a >= 255 ? hex : `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a / 255})`; };

// flat shapes. A painter that keeps its picture (the maps) is drawn once into a canvas of its own
class Painter extends Thing {
  constructor(name, d) { super(name, d); this.ops = []; this.fill = "#ffffff"; this.alpha = 255; this.keep = !d.clearBetweenFrames; }
  setFillColor(c) { this.fill = c; } setFillOpacity(a) { this.alpha = a; } setOutlineOpacity() {}
  add(op) { op.color = rgba(this.fill, this.alpha); this.ops.push(op); this.picture = null; }
  drawRectangle(x, y, x2, y2) { this.add({ r: [x, y, x2 - x, y2 - y] }); }
  drawCircle(x, y, r) { this.add({ e: [x, y, r, r] }); }
  drawEllipse(x, y, w, h) { this.add({ e: [x, y, w / 2, h / 2] }); }
  beginFillPath(x, y) { this.path = [[x, y]]; } drawPathLineTo(x, y) { this.path.push([x, y]); } endFillPath() { this.add({ p: this.path }); }
  // big sharp pixels: every shape becomes rows of whole pixels. k: pixels for a unit, ox and oy: where the picture starts
  paint(g, k, ox, oy) {
    for (const o of this.ops) {
      g.fillStyle = o.color; const X = v => Math.round(v * k + ox), Y = v => Math.round(v * k + oy);
      if (o.r) { const x = X(o.r[0]), y = Y(o.r[1]); g.fillRect(x, y, Math.max(1, X(o.r[0] + o.r[2]) - x), Math.max(1, Y(o.r[1] + o.r[3]) - y)); continue; }
      if (o.e) {
        const cx = o.e[0] * k + ox, cy = o.e[1] * k + oy, rx = Math.abs(o.e[2]) * k, ry = Math.abs(o.e[3]) * k;
        for (let y = Math.ceil(cy - ry - .5); y + .5 <= cy + ry; y++) { const t = (y + .5 - cy) / ry, w = rx * Math.sqrt(Math.max(0, 1 - t * t)), x0 = Math.round(cx - w), x1 = Math.round(cx + w); if (x1 > x0) g.fillRect(x0, y, x1 - x0, 1); } continue;
      }
      const P = o.p.map(q => [q[0] * k + ox, q[1] * k + oy]); let y0 = Infinity, y1 = -Infinity; for (const q of P) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
      let any = false;
      for (let y = Math.max(-4, Math.ceil(y0 - .5)); y + .5 < y1 && y < 4000; y++) {
        const c = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], h = y + .5; if (a[1] <= h !== b[1] <= h) c.push(a[0] + (h - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
        c.sort((a, b) => a - b); for (let i = 0; i + 1 < c.length; i += 2) { const x0 = Math.round(c[i]), x1 = Math.max(x0 + 1, Math.round(c[i + 1])); g.fillRect(x0, y, x1 - x0, 1); any = true; }
      }
      if (!any) { let x0 = Infinity, x1 = -Infinity; for (const q of P) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); } g.fillRect(Math.round(x0), Math.floor((y0 + y1) / 2), Math.max(1, Math.round(x1 - x0)), 1); }      // thinner than a pixel
    }
  }
  draw(g, k, ox, oy) {
    if (!this.keep) return this.paint(g, k, ox + this.x * k, oy + this.y * k);
    if (!this.picture || this.picture.k !== k) {
      const box = [1e9, 1e9, -1e9, -1e9], see = (x, y) => { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); };
      for (const o of this.ops) if (o.r) { see(o.r[0], o.r[1]); see(o.r[0] + o.r[2], o.r[1] + o.r[3]); } else if (o.e) { see(o.e[0] - o.e[2], o.e[1] - o.e[3]); see(o.e[0] + o.e[2], o.e[1] + o.e[3]); } else for (const q of o.p) see(...q);
      if (box[2] < box[0]) return;
      const x = Math.floor(box[0] * k), y = Math.floor(box[1] * k), c = document.createElement("canvas"); c.width = Math.ceil(box[2] * k) - x + 1; c.height = Math.ceil(box[3] * k) - y + 1; this.paint(c.getContext("2d"), k, -x, -y); this.picture = { c, x, y, k };
    }
    const p = this.picture; g.drawImage(p.c, Math.round(this.x * k + ox) + p.x, Math.round(this.y * k + oy) + p.y);
  }
}

// ------------------------------------------------------------------ lettering: strokes from art/font.json, turned into whole pixels
let PIXEL = 1 / 1.5;                             // pixels of the interface for one unit, set by draw()
const FONT = DATA.font, words = new Map(), plain = t => t.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function shape(size) { const h = Math.max(7, Math.round(size * .72 * PIXEL)), t = h < 9 ? 1 : h < 15 ? 2 : h < 22 ? 3 : Math.round(h / 7); return { h, t, w: h < 9 ? 5 : Math.round(h * .66), gap: h < 15 ? 1 : 2, slant: h >= 17 ? 4 : 0 }; }
function glyph(ch, f) {                          // list of brush positions, and the width
  const d = FONT[ch]; if (ch === " ") return { w: Math.ceil(f.w * .5), at: [] };
  if (!d || ch.length > 1) {                     // a sign we did not draw: the letter of the device, in pixels
    const c = document.createElement("canvas"), n = f.h + 6; c.width = c.height = n * 2; const x = c.getContext("2d", { willReadFrequently: true }); x.font = `bold ${Math.round(f.h * 1.3)}px sans-serif`; x.fillText(ch, 1, f.h); const w = Math.min(n * 2, Math.ceil(x.measureText(ch).width) + 1), p = x.getImageData(0, 0, w, n).data, at = [];
    for (let i = 0; i < w * n; i++) if (p[i * 4 + 3] > 110) at.push([i % w, Math.floor(i / w), 1]); return { w, at };
  }
  const S = d.split("|").map(s => s.split(" ").map(q => [+q[0], +q[1]])), most = Math.max(...S.flat().map(q => q[0])), ux = (f.w - f.t) / 4, uy = (f.h - f.t) / 6, at = [], px = v => Math.round(v * ux), py = v => v > 3 ? f.h - f.t - Math.round((6 - v) * uy) : Math.round(v * uy);
  for (const s of S) for (let i = 0; i < Math.max(1, s.length - 1); i++) { const a = s[i], b = s[i + 1] || a, x0 = px(a[0]), y0 = py(a[1]), dx = px(b[0]) - x0, dy = py(b[1]) - y0, n = Math.max(Math.abs(dx), Math.abs(dy), 1); for (let j = 0; j <= n; j++) at.push([Math.round(x0 + dx * j / n), Math.round(y0 + dy * j / n), f.t]); }
  return { w: px(most) + f.t, at };
}
const alphabet = new Map();
function letters(text, size) {                   // the letters of a line with their places, in pixels
  const f = shape(size), key = f.h + "/" + f.t; let A = alphabet.get(key); if (!A) alphabet.set(key, A = {}); let x = 0; const out = [];
  for (const ch of plain(text)) { const g = A[ch] = A[ch] || glyph(ch, f); out.push([g, x]); x += g.w + f.gap; }
  return { f, out, w: Math.max(0, x - f.gap) + (f.slant ? Math.floor(f.h / f.slant) : 0) };
}
const mix = (a, b, t) => a.map((v, i) => Math.round((v + (b[i] - v) * t) / 8 - .5) * 8 + 4).map(v => Math.max(4, Math.min(252, v)));
// one line of text as a picture: light above, darker below, with a dark edge. Large words lean forward and have a thick shadow
function word(text, size, color, alpha) {
  const key = PIXEL.toFixed(4) + size + color + "|" + text; let c = words.get(key); if (c) return c; if (words.size > 700) words.clear();
  const { f, out, w } = letters(text, size), deep = f.h >= 17 ? 2 : 0, W = w + 2 + deep, H = f.h + 2 + deep, on = new Uint8Array(W * H); c = document.createElement("canvas"); c.width = Math.max(1, W); c.height = H;
  for (const [g, x0] of out) for (const [x, y, t] of g.at) for (let j = 0; j < t; j++) for (let i = 0; i < t; i++) { const Y = y + j, X = x0 + x + i + (f.slant ? Math.floor((f.h - 1 - Y) / f.slant) : 0); if (Y >= 0 && Y < f.h && X >= 0 && X < w) on[(Y + 1) * W + X + 1] = 1; }
  const g = c.getContext("2d"), im = g.createImageData(W, H), rgb = color.split(",").map(Number), white = [252, 252, 252], navy = [4, 12, 52], rows = Array.from({ length: f.h }, (_, y) => { const t = y / (f.h - 1); return f.h < 9 ? rgb : t < .45 ? mix(rgb, white, .55 - t) : mix(rgb, [20, 28, 116], (t - .45) * .55); });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let col = on[y * W + x] ? rows[Math.min(f.h - 1, y - 1)] : null; if (!col) { find: for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (let d = 0; d <= deep; d++) { const X = x + i - d, Y = y + j - d; if (X >= 0 && Y >= 0 && X < W && Y < H && on[Y * W + X]) { col = navy; break find; } } }
    if (col) { const p = (y * W + x) * 4; im.data[p] = col[0]; im.data[p + 1] = col[1]; im.data[p + 2] = col[2]; im.data[p + 3] = 255; }
  }
  g.putImageData(im, 0, 0); words.set(key, c); return c;
}
globalThis.golfWord = (text, size, color) => { const k = PIXEL; PIXEL = 1; const c = word(text, size, color); PIXEL = k; return c; };      // for name tags in the 3D view
class Text extends Thing {
  constructor(name, d) { super(name, d); const c = d.content; this.text = c.text || ""; this.size = c.characterSize; this.color = c.color.replace(/;/g, ","); this.align = "left"; }
  getString() { return this.text; } setString(t) { this.text = t; this.box = null; }
  getCharacterSize() { return this.size; } setCharacterSize(s) { this.size = s; this.box = null; }
  setColor(c) { this.color = c.replace(/;/g, ","); } setTextAlignment(a) { this.align = a; }
  measure() {
    if (this.box && this.box.k === PIXEL) return this.box;
    const lines = this.text.split("\n"), wide = lines.map(l => letters(l, this.size).w / PIXEL), line = Math.round(this.size * 1.2);
    return this.box = { k: PIXEL, lines, wide, line, w: Math.max(...wide), h: line * lines.length };
  }
  getWidth() { return this.measure().w; } getHeight() { return this.measure().h; }
  draw(g, k, ox, oy) {
    if (!this.text) return; const b = this.measure(), h = shape(this.size).h;
    b.lines.forEach((l, i) => { if (l) g.drawImage(word(l, this.size, this.color), Math.round((this.x + (this.align === "center" ? (b.w - b.wide[i]) / 2 : 0)) * k + ox) - 1, Math.round((this.y + i * b.line + b.line / 2) * k + oy - h / 2) - 1); });
  }
}

// a 3D model, placed as GDevelop does it: turned upright, mirrored in y like the whole scene, scaled to the size set in the object
class Model extends Thing {
  constructor(name, d) {
    super(name, d); const c = d.content, src = models[c.modelResourceName], inner = this.inner = new T.Group(), body = THREE_ADDONS.SkeletonUtils.clone(src.scene);
    inner.rotation.order = "ZYX"; inner.rotation.set(c.rotationX * RAD, c.rotationY * RAD, c.rotationZ * RAD); inner.add(body); inner.updateMatrixWorld(true);
    const size = new T.Box3().setFromObject(inner, true).expandByPoint(new T.Vector3()).getSize(new T.Vector3()), fit = Math.min(...[[c.width, size.x], [c.height, size.y], [c.depth, size.z]].map(([a, b]) => b < 1e-5 ? Infinity : a / b));
    this.fit = Number.isFinite(fit) ? fit : 1; inner.applyMatrix4(new T.Matrix4().makeScale(1, -1, 1));
    this.group = new T.Group(); this.group.rotation.order = "ZYX"; this.group.add(inner); this.setScale(1); threeScene.add(this.group);
    this.clips = src.animations.length || !c.clipsFrom ? src.animations : models[c.clipsFrom].animations; this.anims = c.animations || []; this.mixer = new T.AnimationMixer(body); this.anim = -1; if (this.anims.length) this.play(0);
  }
  play(i) { if (i === this.anim) return; const a = this.anims[i], clip = T.AnimationClip.findByName(this.clips, a.source); if (this.action) this.action.stop(); this.anim = i; this.action = this.mixer.clipAction(clip); this.action.reset(); this.action.setLoop(a.loop ? T.LoopRepeat : T.LoopOnce, Infinity); this.action.clampWhenFinished = true; this.action.play(); this.action.paused = true; }
  setPosition(x, y) { super.setPosition(x, y); this.group.position.x = x; this.group.position.y = y; } setZ(z) { this.z = z; this.group.position.z = z; } getZ() { return this.z; }
  setAngle(a) { this.angle = a; this.group.rotation.z = a * RAD; } getAngle() { return this.angle; }
  setScale(s) { this.group.scale.setScalar(s * this.fit); } hide(h) { super.hide(h); this.group.visible = !this.hidden; }
  getAnimationName() { return this.anim < 0 ? "" : this.anims[this.anim].name; } setAnimationName(n) { const i = this.anims.findIndex(a => a.name === n); if (i >= 0) this.play(i); }
  pauseAnimation() {} setAnimationElapsedTime(t) { if (this.action) this.action.time = t; } getAnimationDuration() { return this.action ? this.action.getClip().duration : 0; }
  get3DRendererObject() { return this.group; } deleteFromScene() { super.deleteFromScene(); threeScene.remove(this.group); }
  draw() { if (this.action) this.mixer.update(0); }
}
const KIND = { "PrimitiveDrawing::Drawer": Painter, "TextObject::Text": Text, "Scene3D::Model3DObject": Model };
function create(name) { const d = DATA.objects[name]; const o = new KIND[d.type](name, d); list.push(o); return o; }

// ------------------------------------------------------------------ layers and camera
const threeScene = new T.Scene(), camera = new T.PerspectiveCamera(45, 1, DATA.near, DATA.far); threeScene.scale.set(1, -1, 1); camera.rotation.order = "ZYX";
const [hemi, sun] = [DATA.hemisphere, DATA.sun], color = s => new T.Color(`rgb(${s.replace(/;/g, ",")})`), towards = o => new T.Vector3(Math.cos(o.rotation * RAD) * Math.cos(o.elevation * RAD), Math.sin(o.rotation * RAD) * Math.cos(o.elevation * RAD), Math.sin(o.elevation * RAD));
{ const h = new T.HemisphereLight(color(hemi.skyColor), color(hemi.groundColor), hemi.intensity * Math.PI); h.position.copy(towards(hemi)); const s = new T.DirectionalLight(color(sun.color), sun.intensity * Math.PI); s.position.copy(towards(sun)); threeScene.add(h, s, s.target); }
const main = {
  getRenderer: () => ({ add3DRendererObject: o => threeScene.add(o), remove3DRendererObject: o => threeScene.remove(o), getThreeCamera: () => camera, getThreeScene: () => threeScene, setCameraRotationX(a) { camera.rotation.x = a * RAD; } }),
  setCameraX(x) { camera.position.x = x; }, setCameraY(y) { camera.position.y = -y; }, setCameraZ(z) { camera.position.z = z; }, setCameraRotation(a) { camera.rotation.z = -a * RAD; }, setCameraZoom() {}, getCameraZoom: () => 1
};
const hud = { zoom: 1, x: 0, y: 0, getCameraZoom() { return this.zoom; }, setCameraZoom(z) { this.zoom = z; }, setCameraX(x) { this.x = x; }, setCameraY(y) { this.y = y; } };

// ------------------------------------------------------------------ input: the names of the keys are GDevelop's
const CODES = { Space: [32], Return: [13], Left: [37], Up: [38], Right: [39], Down: [40], F10: [121] }, down = new Set(), fresh = new Set(), late = new Set(), touches = new Map(); let wheel = 0;
const code = k => CODES[k] || [k.toUpperCase().charCodeAt(0)], typing = e => /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
const input = {
  getAllTouchIdentifiers: () => [...touches.keys()], getTouchX: id => touches.get(id).x, getTouchY: id => touches.get(id).y, hasTouchEnded: id => touches.get(id).ended, getMouseWheelDelta: () => wheel,
  onKeyPressed(c) { down.add(c); }, onKeyReleased(c) { down.delete(c); }      // also used by the tests
};
addEventListener("keydown", e => { if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return; down.add(e.keyCode); if (!e.repeat) fresh.add(e.keyCode); late.delete(e.keyCode); if ([32, 37, 38, 39, 40].includes(e.keyCode) && e.target.tagName !== "BUTTON") e.preventDefault(); });
addEventListener("keyup", e => fresh.has(e.keyCode) ? late.add(e.keyCode) : down.delete(e.keyCode));      // a tap shorter than one picture still counts
const letGo = () => { down.clear(); fresh.clear(); late.clear(); for (const t of touches.values()) t.ended = true; }; addEventListener("blur", letGo); document.addEventListener("visibilitychange", () => document.hidden && letGo());
function listen(el) {
  const at = e => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * gameW, (e.clientY - r.top) / r.height * gameH]; }, id = e => e.pointerType === "mouse" ? gdjs.InputManager.MOUSE_TOUCH_ID : e.pointerId + 10;
  el.addEventListener("pointerdown", e => { if (e.button > 0) return; e.preventDefault(); if (document.activeElement) document.activeElement.blur(); try { el.setPointerCapture(e.pointerId); } catch (_) {} const [x, y] = at(e); touches.set(id(e), { x, y, ended: false }); });
  el.addEventListener("pointermove", e => { const t = touches.get(id(e)); if (t && !t.ended) [t.x, t.y] = at(e); });
  for (const n of ["pointerup", "pointercancel"]) el.addEventListener(n, e => { const t = touches.get(id(e)); if (t) t.ended = true; });
  el.addEventListener("wheel", e => { wheel -= e.deltaY; e.preventDefault(); }, { passive: false }); el.addEventListener("contextmenu", e => e.preventDefault());
}

// ------------------------------------------------------------------ the names the game code asks for
globalThis.gdjs = {
  InputManager: { MOUSE_TOUCH_ID: 1 },
  evtTools: { input: { isKeyPressed: (s, k) => code(k).some(c => down.has(c)) }, runtimeScene: { stopGame() {} } }
};
// sounds. Browsers allow them only after the first touch or key; until then they are skipped
const sounds = {}; let air = null;
const wake = () => { try { if (!air) { air = new (globalThis.AudioContext || globalThis.webkitAudioContext)(); for (const f in sounds) hear(f); } if (air.state !== "running") air.resume().catch(() => {}); } catch (e) {} };
const hear = f => air.decodeAudioData(sounds[f].slice(0), b => { sounds[f] = b; }, () => { delete sounds[f]; });
for (const n of ["pointerdown", "pointerup", "keydown", "touchend"]) addEventListener(n, wake, true);
const soundManager = { playSound(f, loop, volume, pitch) {
  if (globalThis.golfHeard) globalThis.golfHeard.push([f, volume, pitch]);      // used by the tests
  const b = sounds[f]; if (!air || air.state !== "running" || !b || !b.duration || document.hidden) return;
  const s = air.createBufferSource(), g = air.createGain(); s.buffer = b; s.playbackRate.value = pitch || 1; g.gain.value = volume / 100 * .8; s.connect(g); g.connect(air.destination); s.start();
} };
const game = {
  getSoundManager: () => soundManager,
  getInputManager: () => input, getJsonManager: () => ({ getLoadedJson: n => file[n], loadJson(n, done) { done(file[n] ? null : new Error(n), file[n]); } }),
  getImageManager: () => ({ loadResource: () => Promise.resolve(), getPIXITexture: n => ({ baseTexture: { resource: { source: images[n] } } }),
    getThreeTexture(n) { if (!textures[n]) { const t = textures[n] = new T.Texture(images[n]); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; } return textures[n]; } }),
  setGameResolutionResizeMode() {}, setGameResolutionSize(w, h) { gameW = w; gameH = h; resized = true; }, getGameResolutionWidth: () => gameW, getGameResolutionHeight: () => gameH
};
const scene = globalThis.golfScene = {
  getGame: () => game, getLayer: n => n === "HUD" ? hud : main, getObjects: n => list.filter(o => o.name === n), createObject: create, getTimeManager: () => ({ getElapsedTime: () => elapsed, getTimeFromStart: () => clock })
};

// ------------------------------------------------------------------ picture
let renderer, flat, pencil, resized = true, last = 0;
function draw() {
  const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (resized) { resized = false; renderer.setSize(gameW, gameH, false); camera.aspect = gameW / gameH; camera.updateProjectionMatrix(); }
  // the interface has its own large pixels, always a whole number of real ones, so that all are the same size: about 640 x 480 of them, as in the sharp mode of the console
  const unit = h / gameH * hud.zoom, big = Math.max(1, Math.round(unit * 1.5)), fw = Math.ceil(w / big), fh = Math.ceil(h / big), k = PIXEL = unit / big;
  if (flat.width !== fw || flat.height !== fh || flat.big !== big) { flat.width = fw; flat.height = fh; flat.big = big; flat.style.width = fw * big / dpr + "px"; flat.style.height = fh * big / dpr + "px"; }
  for (const o of list) if (o instanceof Model && !o.hidden) o.draw();
  renderer.render(threeScene, camera);
  pencil.clearRect(0, 0, fw, fh); const ox = fw / 2 - hud.x * k, oy = fh / 2 - hud.y * k;
  for (const o of list.filter(o => !(o instanceof Model) && !o.hidden).sort((a, b) => a.zOrder - b.zOrder || a.order - b.order)) o.draw(pencil, k, ox, oy);
}
function step(ms, blind) {                       // blind: without a picture (used by the tests)
  elapsed = Math.min(ms, 50); clock += elapsed;      // never slower than 20 pictures per second, as in GDevelop
  for (const o of list) if (o instanceof Painter && !o.keep) o.ops.length = 0;
  for (const run of globalThis.golfFrame) run(scene);
  if (!blind) draw();
  for (const [id, t] of touches) if (t.ended) touches.delete(id); wheel = 0; for (const c of late) down.delete(c); late.clear(); fresh.clear();
}

// ------------------------------------------------------------------ loading. Everything is read before the first picture
async function load(progress) {
  const jobs = [], get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ": " + r.status); return r; }, loader = new THREE_ADDONS.GLTFLoader();
  for (const f of DATA.files) jobs.push(f.endsWith(".json") ? get(f).then(r => r.json()).then(j => { file[f] = j; })
    : f.endsWith(".glb") ? get(f).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => loader.parse(b, "", ok, no))).then(m => { models[f] = m; })
    : new Promise((ok, no) => { const i = new Image(); i.onload = ok; i.onerror = () => no(new Error(f)); i.src = f; images[f] = i; }));
  let n = 0; for (const j of jobs) j.then(() => progress(++n / jobs.length), () => {});
  await Promise.all(jobs);
  for (const f of DATA.sounds || []) get(f).then(r => r.arrayBuffer()).then(b => { sounds[f] = b; if (air) hear(f); }).catch(() => {});      // the game does not wait for them
}
globalThis.golfEngine = {
  input, step, scene, load,
  async start(solid, above, progress) {
    await load(progress); flat = above; pencil = flat.getContext("2d");
    renderer = new T.WebGLRenderer({ canvas: solid, antialias: !matchMedia("(pointer: coarse)").matches, powerPreference: "high-performance" }); renderer.setPixelRatio(1); renderer.setClearColor(new T.Color(`rgb(${DATA.background.join(",")})`));
    for (const n of DATA.instances) { const o = create(n); o.layer = "HUD"; }
    listen(flat);
  },
  run() { const loop = now => { requestAnimationFrame(loop); const ms = last ? now - last : 16.7; last = now; step(ms); }; requestAnimationFrame(loop); }
};
}
