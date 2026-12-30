// Rooms for the browser version, without a game server: every player is connected directly to every other one (WebRTC).
// The free meeting point of PeerJS only helps the browsers to find each other. The rules of the round are in golf-source/netround.js.
//
// Room        up to 8 players who play the same round. No page elements in here, so that the tests can use it.
// If two players cannot reach each other, a third one who reaches both passes their messages on.
// The leader ("boss") keeps the time and counts the points. If the leader is gone, the player who has been in the room longest takes over.
{
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ23456789", TIME = { boss: 8, gone: 20, alone: 35, forget: 90, answer: 14, redial: 4 }, SIZE = 8;
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b, clean = (s, most = 12) => [...String(s === undefined || s === null ? "" : s).replace(/[^\x20-\x7e\xa1-\uffff]|[\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "").trim()].slice(0, most).join("");
const STUN = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun.cloudflare.com:3478" }];
const code = () => Array.from(crypto.getRandomValues(new Uint32Array(5)), v => LETTERS[v % LETTERS.length]).join("");
const roomCode = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), goodCode = s => s.length === 5 && [...s].every(c => LETTERS.includes(c));

class Room {
  // o: { name, Peer (the class of PeerJS), changed(), config }
  constructor(o) { this.o = o; this.state = "off"; this.problem = ""; this.clear(); }
  clear() {
    this.uid = Math.floor(Math.random() * 1e9); this.slot = 0; this.age = 0; this.on = false; this.boss = null; this.links = new Map(); this.members = new Map(); this.next = {}; this.inbox = []; this.quiet = 0; this.had = false; this.lost = false; this.sentAt = -1e9; this.waited = 0; this.said = []; this.saidN = 0;
  }
  id(n) { return `palmlinks-room-${this.code}-${n}`; }
  say(state, problem) { this.state = state; this.problem = problem || ""; this.o.changed(); }

  // ---- entering and leaving
  create() { this.leave(); this.clear(); this.code = code(); this.first = true; this.say("opening"); this.take([1]); }
  join(c) { this.leave(); this.clear(); this.code = roomCode(c); if (!goodCode(this.code)) return this.say("off", "A room code has 5 letters or numbers."); this.first = false; this.say("opening"); this.take([2, 3, 4, 5, 6, 7, 8, 1]); }
  take(places) {                                 // a place in the room is a name at the meeting point; a name that is taken gives an error
    const n = places.shift(); if (!n) return this.stop("The room is full.");
    const p = this.peer = new this.o.Peer(this.id(n), { config: this.o.config || { iceServers: STUN } }); let open = false;
    p.on("open", () => {
      if (p !== this.peer) return p.destroy(); if (open) { for (const q of this.members.values()) this.next[q.s] = 0; return; }      // back at the meeting point: call everybody at once
      open = true; this.slot = n;
      if (this.first) { this.age = 1; this.boss = [1, this.uid]; this.say("room"); } else { this.say("calling"); for (let k = 1; k <= SIZE; k++) if (k !== n) this.dial(k); }
    });
    p.on("connection", c => { const k = +String(c.peer).split("-").pop(); if (p === this.peer && int(k, 1, SIZE) && k !== n && c.peer === this.id(k)) this.wire(c, k); else c.close(); });
    p.on("error", e => {
      if (p !== this.peer) return;
      if (e.type === "unavailable-id") { this.peer = null; p.destroy(); if (this.first) { this.code = code(); this.take([1]); } else this.take(places); }
      else if (!open) this.stop("The meeting point cannot be reached. Check the internet connection.");
    });
    p.on("disconnected", () => { if (p === this.peer && open) this.next.meet = 3; });
  }
  stop(problem) { const p = this.peer; this.peer = null; for (const l of this.links.values()) l.c.close(); this.links.clear(); if (p) p.destroy(); this.on = false; this.say("off", problem); }
  leave() { if (this.state === "off") return; if (this.slot) this.post({ bye: 1 }); const p = this.peer; this.peer = null; if (p) setTimeout(() => p.destroy(), 400); this.links = new Map(); this.members = new Map(); this.on = false; this.say("off"); }

  // ---- connections
  dial(k) { const p = this.peer; if (!p || p.disconnected || p.destroyed) return; const c = p.connect(this.id(k), { serialization: "json" }); if (c) this.wire(c, k); }
  wire(c, k) {
    const ok = () => { const old = this.links.get(k); if (old && old.c !== c) old.c.close(); this.links.set(k, { c }); this.had = true; this.post({ m: this.last }, k); this.o.changed(); };
    c.on("open", () => this.peer && c.provider === this.peer ? ok() : c.close());
    c.on("data", d => { if (this.links.has(k) && this.links.get(k).c === c) this.hear(d, k); });
    const shut = () => { const l = this.links.get(k); if (l && l.c === c) { this.links.delete(k); this.o.changed(); } }; c.on("close", shut); c.on("error", shut);
  }
  // the envelope: who I am and what I know of the room, with or without a message of the round
  post(extra, only) {
    const e = Object.assign({ s: this.slot, u: this.uid, a: this.age, name: this.o.name(), on: this.on, b: this.boss, l: [...this.links.keys()] }, extra); if (!e.m) delete e.m;
    const c = this.said.filter(x => this.clock - x.at < 30).map(({ i, t, r }) => t === undefined ? { i, r } : { i, t }); if (c.length) e.c = c;      // the last things I said go out again and again, so nothing is lost when a connection drops
    for (const [k, l] of this.links) if (only === undefined || only === k) this.give(l, e); this.sentAt = this.clock;
  }
  give(l, e) { try { if (l.c.open) l.c.send(e); } catch (_) {} }
  hear(e, k) {
    if (!e || typeof e !== "object" || !int(e.s, 1, SIZE) || e.s === this.slot || !int(e.u, 0, 1e9) || !int(e.a, 0, 1e6) || !Array.isArray(e.l) || e.l.length > SIZE || !e.l.every(n => int(n, 1, SIZE)) || !e.via && e.s !== k) return;
    if (e.b !== null && !(Array.isArray(e.b) && int(e.b[0], 1, 1e9) && int(e.b[1], 0, 1e9))) return;
    if (e.m !== undefined && JSON.stringify(e.m).length > 12000) return;
    let p = this.members.get(e.s);
    if (e.bye) { if (p && p.u === e.u) p.bye = true; this.o.changed(); }
    else {
      if (p && p.u === e.u && p.bye) return;
      const is = !p || p.u !== e.u; if (is) { p = { s: e.s, u: e.u, away: 0, still: 0 }; this.members.set(e.s, p); }
      const name = clean(e.name) || "PLAYER " + e.s, change = is || p.name !== name || p.on !== !!e.on || p.a !== e.a; p.name = name; p.a = e.a; p.l = e.l; p.on = !!e.on; p.away = 0; if (!e.via) p.direct = 1; this.quiet = 0; if (e.m) { p.still = 0; this.inbox.push(e.m); if (this.inbox.length > 200) this.inbox.shift(); }
      if (e.c) this.listen(p, e.c);
      if (e.b && e.a && (!this.boss || e.b[0] > this.boss[0] || e.b[0] === this.boss[0] && e.b[1] < this.boss[1] && this.boss[1] !== e.b[1])) { this.boss = e.b.slice(); }
      if (this.state === "calling" && e.a) { this.waited = Math.max(this.waited, TIME.answer - 1.5); this.state = "greeting"; }      // somebody is here: a moment for the others to answer too
      if (change) this.o.changed();
    }
    if (!e.via) {                                 // pass it on to those who do not hear this player themselves; only the first common neighbour does it
      const on = Object.assign({}, e, { via: this.slot }); for (const [j, l] of this.links) if (j !== k && !e.l.includes(j)) { const q = this.members.get(j), first = Math.min(...e.l.filter(n => q && q.l.includes(n)), this.slot); if (first === this.slot) this.give(l, on); }
    }
  }
  here(p) { return !!p && !p.bye && p.away < TIME.gone; }
  get list() { return [...this.members.values()].filter(p => this.here(p)); }
  isBoss() { return !!this.boss && this.boss[1] === this.uid; }

  // ---- chat: { t: text } or { r: number of a reaction }. Gives back false when it comes too fast
  talk(x) {
    if (this.state !== "room") return false; const now = this.clock || 0; this.said = this.said.slice(-3); if (this.said.length === 3 && now - this.said[0].at < 2.5) return false;
    const v = x.t === undefined ? { r: x.r } : { t: clean(x.t, 80) }; if (v.t === "") return false; this.said.push(Object.assign({ i: ++this.saidN, at: now }, v)); this.o.heard && this.o.heard(Object.assign({ s: this.slot, name: this.o.name(), me: true }, v)); this.post({}); return true;
  }
  listen(p, c) {                                 // what others say is checked: length, signs and how often
    if (!Array.isArray(c) || c.length > 4) return; const now = this.clock || 0;
    for (const x of c) {
      if (!x || !int(x.i, 1, 1e6) || x.i <= (p.saidN || 0)) continue; p.saidN = x.i; p.room = Math.min(6, (p.room === undefined ? 6 : p.room) + (now - (p.saidAt || now)) * .8); p.saidAt = now; if (p.room < 1) continue; p.room--;
      const v = int(x.r, 0, 7) ? { r: x.r } : typeof x.t === "string" && x.t.length < 400 && clean(x.t, 80) ? { t: clean(x.t, 80) } : null; if (v && this.o.heard) this.o.heard(Object.assign({ s: p.s, name: p.name }, v));
    }
  }

  begin() { if (this.state !== "room" || !this.isBoss()) return; this.on = true; this.post({}); this.o.changed(); }
  send(m) { this.last = m; this.post({ m }); }

  // ---- once per picture, and once per second while the page is hidden
  tick(dt) {
    if (this.state === "off") return; dt = Math.min(dt, 1); this.clock = (this.clock || 0) + dt; for (const p of this.members.values()) { p.away += dt; p.still += dt; } this.quiet += dt;
    if (this.state === "opening") return;
    if (this.state === "calling" || this.state === "greeting") {
      this.waited += dt; if (this.waited < TIME.answer) { if (this.clock - (this.sentAt || 0) > 1) this.post({}); return; }
      if (this.state === "calling") return this.stop("Nobody answers in room " + this.code + ". Check the code. Some networks also block direct connections.");
      this.age = Math.max(0, ...this.list.map(p => p.a)) + 1; this.on = this.on || this.list.some(p => p.on); this.say("room"); this.post({});
    }
    if (!this.on && this.list.some(p => p.on && p.a)) { this.on = true; this.o.changed(); }
    // the leader is gone: whoever has been here longest takes over. Somebody who hears nobody at all does not: then the own connection may be the problem
    const boss = this.isBoss() ? null : this.list.find(p => this.boss && p.u === this.boss[1]);
    if (!this.isBoss() && (!boss || boss.away > TIME.boss || this.on && boss.still > TIME.boss)) {
      this.search = (this.search || 0) + dt; const well = this.list.filter(p => p.a && p.away < TIME.boss && (!this.on || p.still < TIME.boss)), others = [...this.members.values()], all = others.length > 0 && others.every(p => p.bye);
      if ((well.length || all) && this.search > 1 && well.every(p => p.a > this.age || p.a === this.age && p.s > this.slot)) { this.boss = [(this.boss ? this.boss[0] : 0) + 1, this.uid]; this.search = 0; this.post({}); this.o.changed(); }
    } else this.search = 0;
    // nobody can be heard any more, and nobody said goodbye
    if (this.on && !this.lost && this.quiet > TIME.alone && [...this.members.values()].some(p => !p.bye)) { this.lost = true; this.stop(""); return; }
    const p = this.peer; if (p && p.disconnected && !p.destroyed) { this.next.meet = (this.next.meet || 0) - dt; if (this.next.meet <= 0) { this.next.meet = 3; try { p.reconnect(); } catch (_) {} } }
    // connections that are missing are tried again: the higher number calls
    for (const q of this.members.values()) { if (q.bye || q.away > TIME.forget) continue; if (this.links.has(q.s)) { this.next[q.s] = TIME.redial; continue; } this.next[q.s] = (this.next[q.s] === undefined ? 1 : this.next[q.s]) - dt; if (this.next[q.s] <= 0) { this.next[q.s] = q.direct ? TIME.redial : TIME.redial * 4; if (this.slot > q.s) this.dial(q.s); } }
    if (this.clock - this.sentAt > (this.on ? 3 : 1)) this.post({});
  }
}
globalThis.GolfRoom = Room; Room.goodCode = goodCode; Room.roomCode = roomCode; Room.clean = clean;

// ------------------------------------------------------------------ the window for rooms, and the link to the game (used by link() in golf-source/game.js)
globalThis.golfRooms = function (room, el) {
  let open = false, at = 0, at2 = ""; const $ = id => document.getElementById(id), show = (id, on) => { $(id).hidden = !on; };
  const keep = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) { return null; } }, address = () => location.href.split("#")[0] + "#" + room.code;
  $("name").value = clean(keep("golf-name") || ""); const name = () => clean($("name").value) || "PLAYER"; room.o.name = name;
  const asked = () => { const c = roomCode(location.hash.slice(1)); return goodCode(c) ? c : ""; };
  function draw() {
    const s = room.state, inside = s === "room", busy = s === "opening" || s === "calling" || s === "greeting"; el.hidden = !open;
    show("enter", !inside); show("inside", inside); show("problem", !!room.problem); $("problem").textContent = room.problem; for (const id of ["create", "join", "code", "name"]) $(id).disabled = busy; $("join").textContent = busy && !room.first ? "Connecting…" : "Join"; $("create").textContent = busy && room.first ? "Opening…" : "Create a room";
    if (!inside) return; const boss = room.isBoss(), all = [{ s: room.slot, name: name(), me: true, u: room.uid }, ...room.list].sort((a, b) => a.s - b.s);
    $("roomcode").textContent = room.code; $("address").textContent = address(); $("count").textContent = all.length + " of 8 players";
    $("people").replaceChildren(...all.map(p => { const li = document.createElement("li"), dot = document.createElement("i"); dot.style.background = globalThis.GolfNet.COLORS[p.s - 1]; li.append(dot, p.name + (p.me ? " (you)" : "") + (room.boss && room.boss[1] === p.u ? ", starts the round" : "")); return li; }));
    show("begin", boss); $("begin").textContent = all.length > 1 ? "Start the round" : "Start alone, others can join later"; show("waiting", !boss);
  }
  // ---- chat and quick reactions
  const FACES = ["Laugh", "Wow", "Cry", "Angry", "Thumbs up", "Clap", "Heart", "On fire"], moods = new Map(), colour = s => globalThis.GolfNet.COLORS[s - 1]; let hush = keep("golf-quiet") === "1", seen = "";
  const icon = r => { const i = document.createElement("i"); i.className = "face"; i.style.setProperty("--n", r); i.setAttribute("role", "img"); i.setAttribute("aria-label", FACES[r]); return i; };
  const line = m => { const d = document.createElement("div"), b = document.createElement("b"); d.style.borderColor = colour(m.s); b.textContent = m.name; b.style.color = colour(m.s); d.append(b, m.t === undefined ? icon(m.r) : " " + m.t); return d; };
  room.o.heard = m => {
    if (m.r !== undefined && !(hush && !m.me)) moods.set(m.s, [m.r, performance.now()]); if (hush && !m.me) return;
    const log = $("log"), low = log.scrollHeight - log.scrollTop - log.clientHeight < 30; log.append(line(m)); while (log.children.length > 60) log.firstChild.remove(); if (low) log.scrollTop = log.scrollHeight;
    if (!room.on) return; const f = line(m), feed = $("feed"); feed.append(f); while (feed.children.length > 4) feed.firstChild.remove(); setTimeout(() => f.remove(), 6000); if (!m.me && $("talk").hidden) $("chat").classList.add("new");
  };
  const say = x => { const ok = room.talk(x); if (!ok) { $("talk").classList.add("fast"); setTimeout(() => $("talk").classList.remove("fast"), 400); } return ok; };
  const openTalk = quick => { const t = $("talk"), same = !t.hidden && t.classList.contains("quick") === quick; t.classList.toggle("quick", quick); t.hidden = same; $("chat").classList.remove("new"); if (same) return document.activeElement.blur(); if (quick) document.activeElement.blur(); else { $("log").scrollTop = 1e6; $("words").focus(); } };
  const closeTalk = () => { $("talk").hidden = true; $("words").blur(); };
  $("faces").append(...FACES.map((n, r) => { const b = document.createElement("button"); b.type = "button"; b.title = n; b.append(icon(r)); b.onclick = () => { b.blur(); if (say({ r }) && room.on && $("talk").classList.contains("quick")) closeTalk(); }; return b; }));
  $("say").onsubmit = e => { e.preventDefault(); const w = $("words"); if (!w.value.trim()) return room.on && closeTalk(); if (say({ t: w.value })) { w.value = ""; if (room.on) closeTalk(); } };
  $("words").onkeydown = e => { if (e.key === "Escape" && room.on) closeTalk(); };
  $("chat").onclick = () => openTalk(false); $("react").onclick = () => { openTalk(true); $("react").blur(); }; $("shut").onclick = closeTalk;
  const quiet = () => { $("quiet").textContent = hush ? "Chat is off" : "Chat is on"; $("quiet").setAttribute("aria-pressed", String(hush)); }; $("quiet").onclick = () => { hush = !hush; keep("golf-quiet", hush ? "1" : ""); quiet(); $("quiet").blur(); }; quiet();
  function seat() {                              // in the room window before the round, over the game during the round
    const t = $("talk"), inside = room.state === "room" && !room.on, on = room.state === "room" && room.on, now = inside ? "in" : on ? "on" : ""; show("talkbar", on); $("feed").hidden = !on; if (now === seen) return; seen = now;
    if (inside) { $("inside").insertBefore(t, $("leave")); t.className = "in"; t.hidden = false; } else { document.body.append(t); t.className = ""; t.hidden = true; } if (!now) { $("log").replaceChildren(); $("feed").replaceChildren(); moods.clear(); $("words").value = ""; }
  }
  room.o.changed = () => { draw(); seat(); };
  const enter = () => { keep("golf-name", name()); const c = asked(); if (c && !$("code").value) $("code").value = c; };
  $("create").onclick = () => { enter(); room.create(); }; $("joinform").onsubmit = e => { e.preventDefault(); enter(); room.join($("code").value); };
  $("begin").onclick = () => room.begin(); $("leave").onclick = () => { room.leave(); }; $("close").onclick = () => { room.leave(); open = false; draw(); };
  $("copy").onclick = async () => { const t = address(); try { if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ title: "Palm Links Online", url: t }); await navigator.clipboard.writeText(t); $("copy").textContent = "Copied"; } catch (e) { if (e.name === "AbortError") return; const r = document.createRange(); r.selectNodeContents($("address")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); $("copy").textContent = "Selected: copy it now"; } setTimeout(() => { $("copy").textContent = "Send the link"; }, 2500); };
  addEventListener("pagehide", () => { if (room.state !== "off") room.post({ bye: 1 }); }); addEventListener("hashchange", () => { if (asked() && room.state === "off") { $("code").value = asked(); open = true; draw(); } });
  const tick = () => { const now = performance.now() / 1000, dt = now - (at || now); at = now; room.tick(dt); if (open && room.on) { open = false; draw(); } seat(); }; setInterval(() => { if (performance.now() / 1000 - at > .9) tick(); }, 1000);
  if (asked()) { $("code").value = asked(); open = true; } draw();
  return {
    join() { open = true; room.problem = ""; if (asked()) $("code").value = asked(); draw(); }, busy: () => open, running: () => { tick(); return room.state === "room" && room.on; }, number: () => room.slot, host: () => room.isBoss(), connected: n => { const p = room.members.get(n); return room.here(p) && p.a > 0; },
    talk: () => openTalk(false), react: () => openTalk(true), mood: n => { const m = moods.get(n); return m && performance.now() - m[1] < 4000 ? m[0] : -1; },
    place([x, y], L, full) {                     // in units of the interface; L.W units are the width of the window
      const u = innerWidth / L.W, key = [x, y, u, full, L.tall].join(); if (key === at2) return; at2 = key; const b = $("talkbar").style, f = $("feed").style, wide = L.buttons && !L.tall && !full; b.left = x * u + "px"; b.top = y * u + "px"; f.left = (wide ? 340 : x) * u + "px"; f.top = wide ? "8px" : y * u + 54 + "px";
    },
    name, leave() { room.leave(); open = false; draw(); }, send: m => room.send(m), receive: () => room.inbox.splice(0)
  };
};
}
