import { credits } from "./credits.js";
import { Player } from "./player.js";

const $ = (id) => document.getElementById(id), $$ = (s) => [...document.querySelectorAll(s)];
const json = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};
const NAMES = { safeshell: "SafeShell", original: "Original" }, COLOURS = { original: "#ff5a4d", safeshell: "#2fd6c3" };
const PHASES = { sending: "Sending the move…", starting: "Going to the start position…", stopping: "Stopping…" };
const LOW = -8, HIGH = 20; // mm shown on the curve

/** Show the page for a connected robot. Returns its player. */
export async function start(reachy) {
  const { rate, moves } = await json("data/moves.json"), motions = {}, frames = {};
  const S = { move: moves[0], version: "safeshell", part: "head", close: false, t: 0 };
  let stage = null, last = performance.now();
  const player = new Player(reachy, (message) => { update(); if (!player.busy) { S.t = 0; $("message").textContent = message; } });

  for (const m of moves) {
    const b = document.createElement("button");
    b.textContent = m.title;
    b.dataset.id = m.id;
    b.onclick = () => choose(m);
    $("moves").append(b);
  }

  const hits = (part, version = "original") => S.move.versions[version][`${part}Min`] < 0 && !(part === "head" && S.move.rests);
  function title() {
    const who = [hits("head") && "head", hits("rods") && "rods"].filter(Boolean).join(" and ");
    if (S.move.rests) return S.move.note.replace(/\.$/, "");
    if (!who) return S.move.changed ? "SafeShell changes this move a little" : "SafeShell does not change this move";
    const many = who !== "head";
    return S.version === "original" ? `The ${who} ${many ? "hit" : "hits"} the shell` : `The ${who} ${many ? "do" : "does"} not hit the shell`;
  }

  function choose(m) {
    Object.assign(S, { move: m, t: 0 });
    S.part = hits("rods") && !hits("head") ? "rods" : "head";
    $("message").textContent = "";
    json(`data/${m.id}.frames.json`).then((f) => {
      frames[m.id] = { ...f, start: { original: m.versions.original.start, safeshell: m.versions.safeshell.start } };
    }).catch(console.error);
    update();
  }

  function update() {
    const { busy, phase } = player;
    for (const b of $("moves").children) { b.setAttribute("aria-pressed", b.dataset.id === S.move.id); b.disabled = busy; }
    for (const b of $$("[data-version]")) { b.setAttribute("aria-pressed", b.dataset.version === S.version); b.disabled = busy; }
    for (const b of $$("[data-part]")) b.setAttribute("aria-pressed", b.dataset.part === S.part);
    for (const b of $$("[data-close]")) b.setAttribute("aria-pressed", !!+b.dataset.close === S.close);
    $("title").textContent = title();
    $("play").textContent = S.version === "original" ? "Play original" : "Play with SafeShell";
    $("play").classList.toggle("original", S.version === "original");
    $("play").disabled = busy;
    $("stop").disabled = !busy;
    $("gap").hidden = !S.close;
    $("part").textContent = S.part === "head" ? "head to shell" : "rod margin";
    $("chart").setAttribute("aria-label", Object.entries(S.move.versions).map(([n, v]) => `${NAMES[n]}: ${v[`${S.part}Min`]} mm at the closest`).join(". "));
    if (busy) $("message").textContent = PHASES[phase] ?? `Playing on the robot: ${NAMES[S.version]}`;
  }

  function chart() {
    const c = $("chart").getContext("2d"), w = $("chart").clientWidth, h = $("chart").clientHeight, r = devicePixelRatio || 1;
    if ($("chart").width !== Math.round(w * r) || $("chart").height !== Math.round(h * r)) { $("chart").width = Math.round(w * r); $("chart").height = Math.round(h * r); }
    c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, w, h);
    // The versions can differ by a few frames before and after the move: align them on its first frame.
    const V = S.move.versions, a = V[S.version], y = (g) => h - 3 - ((Math.min(Math.max(g, LOW), HIGH) - LOW) / (HIGH - LOW)) * (h - 6);
    const from = Math.min(...Object.values(V).map((v) => -v.start)), to = Math.max(...Object.values(V).map((v) => v.head.length - 1 - v.start));
    const x = (v, k) => ((k - v.start - from) / (to - from)) * w;
    c.fillStyle = "#ff5a4d38"; c.fillRect(0, y(0), w, h - y(0));
    for (const n of S.version === "original" ? ["safeshell", "original"] : ["original", "safeshell"]) {
      const on = n === S.version;
      c.beginPath(); V[n][S.part].forEach((g, k) => c.lineTo(x(V[n], k), y(g)));
      c.strokeStyle = COLOURS[n]; c.globalAlpha = on ? 1 : 0.55; c.lineWidth = on ? 2.5 : 1.5; c.stroke();
    }
    c.globalAlpha = 1; c.fillStyle = "#fff"; c.fillRect(x(a, S.t * rate) - 1, 0, 2, h);
  }

  // Visuals only: the robot plays on its own clock, and this follows it.
  function tick(now) {
    const dt = Math.min((now - last) / 1000, 0.1), G = S.move.versions[S.version][S.part], end = (G.length - 1) / rate;
    last = now;
    if (player.phase === "playing") S.t = Math.min(player.time, end);
    else if (player.busy) S.t = player.phase === "stopping" ? S.t : 0;
    else S.t = S.t >= end ? 0 : S.t + dt * (!S.close ? 1 : G[Math.round(S.t * rate)] < 4 ? 0.13 : 0.45);
    const gap = G[Math.min(Math.round(S.t * rate), G.length - 1)];
    chart();
    if (stage && frames[S.move.id]) {
      const colour = stage.draw({ id: S.move.id, frames: frames[S.move.id], version: S.version, part: S.part, close: S.close, t: S.t, gap, dt });
      $("mm").style.color = `#${colour.toString(16).padStart(6, "0")}`;
    }
    $("mm").textContent = `${Math.max(gap, 0).toFixed(1)} mm`;
    requestAnimationFrame(tick);
  }

  async function play() {
    const { move: { id }, version } = S;
    try {
      motions[id] ??= await json(`data/${id}.json`);
    } catch {
      $("message").textContent = "The move could not be loaded.";
      return;
    }
    if (player.busy || S.move.id !== id || S.version !== version) return;
    await player.play(motions[id][version]);
  }

  $("play").onclick = () => {
    const { warning } = S.move.versions[S.version];
    if (!warning) return play();
    $("warning-text").textContent = warning;
    $("warning").returnValue = "cancel";
    $("warning").showModal();
  };
  $("warning").onclose = () => { if ($("warning").returnValue === "play") play(); };
  $("stop").onclick = () => player.stop();
  for (const b of $$("[data-version]")) b.onclick = () => { S.version = b.dataset.version; S.t = 0; $("message").textContent = ""; update(); };
  for (const b of $$("[data-part]")) b.onclick = () => { S.part = b.dataset.part; update(); };
  for (const b of $$("[data-close]")) b.onclick = () => { S.close = !!+b.dataset.close; update(); };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("warning").open) player.stop(); });

  credits(document.querySelector(".credits"));
  choose(S.move);
  $("app").hidden = false;
  requestAnimationFrame(tick);
  // Without 3D (no WebGL), the page still plays and stops the moves.
  import("./stage.js").then(({ createStage }) => createStage($("stage"), document.querySelector("main"))).then((s) => { stage = s; window.stageReady = true; }).catch(console.error);
  return player;
}
