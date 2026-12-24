import { Player } from "./player.js";

const $ = (id) => document.getElementById(id);
const json = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};
const NAMES = { safeshell: "SafeShell", original: "Original" }, COLOURS = { safeshell: "teal", original: "amber" };
const PHASES = { sending: "Sending the move…", starting: "Going to the start position…", stopping: "Stopping…" };
const LOW = -14, HIGH = 26; // mm shown

/** Show the page for a connected robot. Returns its player. */
export async function start(reachy) {
  const { rate, moves } = await json("data/moves.json"), motions = {};
  let current = moves[0], playing = null; // { id, version }
  const player = new Player(reachy, (message) => { update(); if (!player.busy) $("message").textContent = message; });

  document.querySelector(".key").innerHTML = Object.keys(NAMES)
    .map((v) => `<i style="background:var(--${COLOURS[v]})"></i>${NAMES[v]}`).join("");
  for (const m of moves) {
    const b = document.createElement("button"), tag = document.createElement("small");
    b.textContent = m.title;
    tag.textContent = m.label;
    tag.className = m.rests ? "rest" : m.versions.original.warning ? "hit" : "";
    b.append(tag);
    b.dataset.id = m.id;
    b.onclick = () => { current = m; $("message").textContent = ""; draw(); };
    $("moves").append(b);
  }

  // The versions can differ by a few frames before and after the move: align them on its first frame.
  const x = (v, k) => (k - v.start) / rate, y = (mm) => HIGH - Math.min(HIGH, Math.max(LOW, mm));

  function draw() {
    const V = Object.entries(current.versions);
    const from = Math.min(...V.map(([, v]) => x(v, 0))), to = Math.max(...V.map(([, v]) => x(v, v.head.length - 1)));
    for (const part of ["head", "rods"]) {
      const line = ([name, v]) => `<path class="${name}" d="M${v[part].map((mm, k) => `${x(v, k).toFixed(2)} ${y(mm).toFixed(1)}`).join("L")}"/>`;
      $(part).setAttribute("viewBox", `${from} 0 ${to - from} ${HIGH - LOW}`);
      $(part).innerHTML = `<path class="zone" d="M${from} ${HIGH}H${to}V${HIGH - LOW}H${from}Z"/>
        <line class="shell" x1="${from}" x2="${to}" y1="${HIGH}" y2="${HIGH}"/>${V.slice().reverse().map(line).join("")}<line class="now" y1="0" y2="${HIGH - LOW}"/>`;
      $(part).setAttribute("aria-label", V.map(([n, v]) => `${NAMES[n]}: ${v[`${part}Min`]} mm at the closest`).join(". "));
    }
    $("title").textContent = current.title;
    $("note").textContent = current.note ?? "";
    update();
  }

  function update() {
    const { busy, phase } = player;
    for (const b of $("moves").children) { b.setAttribute("aria-pressed", b.dataset.id === current.id); b.disabled = busy; }
    $("safe").disabled = $("original").disabled = busy;
    $("stop").disabled = !busy;
    for (const p of document.querySelectorAll("svg .original,svg .safeshell")) p.classList.toggle("off", busy && !p.classList.contains(playing.version));
    for (const now of document.querySelectorAll(".now")) now.style.display = phase === "playing" ? "" : "none";
    if (busy) $("message").textContent = PHASES[phase] ?? `Playing: ${NAMES[playing.version]}`;
    if (phase === "playing") requestAnimationFrame(follow);
  }

  function follow() {
    if (player.phase !== "playing") return;
    const v = current.versions[playing.version], at = Math.min(x(v, v.head.length - 1), player.time - v.start / rate);
    for (const now of document.querySelectorAll(".now")) for (const a of ["x1", "x2"]) now.setAttribute(a, at);
    requestAnimationFrame(follow);
  }

  async function play(version) {
    const { id } = current;
    try {
      motions[id] ??= await json(`data/${id}.json`);
    } catch {
      $("message").textContent = "The move could not be loaded.";
      return;
    }
    if (player.busy || current.id !== id) return;
    playing = { id, version };
    await player.play(motions[id][version]);
  }

  $("safe").onclick = () => play("safeshell");
  $("original").onclick = () => {
    const { warning } = current.versions.original;
    if (!warning) return play("original");
    $("warning-text").textContent = warning;
    $("warning").returnValue = "cancel";
    $("warning").showModal();
  };
  $("warning").onclose = () => { if ($("warning").returnValue === "play") play("original"); };
  $("stop").onclick = () => player.stop();
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("warning").open) player.stop(); });

  draw();
  $("app").hidden = false;
  return player;
}
