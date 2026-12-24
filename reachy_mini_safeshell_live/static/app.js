const $ = (id) => document.getElementById(id);

async function load() {
  for (;;) {
    try {
      const r = await (await fetch("api/moves")).json();
      if (r.moves.length) return r;
      $("message").textContent = r.error ?? `Preparing the moves: ${r.ready} of ${r.total}`;
    } catch { $("message").textContent = "The app is not running."; }
    await new Promise((done) => setTimeout(done, 500));
  }
}
const { rate, moves } = await load();
$("message").textContent = "";
document.body.classList.remove("loading");
const NAMES = { safeshell: "SafeShell", original: "Original" }, COLOURS = { safeshell: "teal", original: "amber" };
const PHASES = { connecting: "Connecting…", starting: "Going to the start position…", stopping: "Stopping…" };
let current = moves[0], status = { phase: "idle", connected: false }, asked = false;

document.querySelector(".key").innerHTML = Object.keys(NAMES)
  .map((v) => `<i style="background:var(--${COLOURS[v]})"></i>${NAMES[v]}`).join("");

for (const m of moves) {
  const b = document.createElement("button"), tag = document.createElement("small");
  b.textContent = m.title; tag.textContent = m.label;
  tag.className = m.rests ? "rest" : m.versions.original.warning ? "hit" : "";
  b.append(tag); b.dataset.id = m.id;
  b.onclick = () => { current = m; $("message").textContent = ""; draw(); };
  $("moves").append(b);
}

// The two versions can differ by a few frames before and after the move: align them on its first frame.
const LOW = -14, HIGH = 26;
const x = (v, k) => (k - v.start) / rate, y = (mm) => HIGH - Math.min(HIGH, Math.max(LOW, mm));

function draw() {
  const V = Object.entries(current.versions);
  const from = Math.min(...V.map(([, v]) => x(v, 0))), to = Math.max(...V.map(([, v]) => x(v, v.head.length - 1)));
  for (const part of ["head", "rods"]) {
    const line = ([name, v]) => `<path class="${name}" d="M${v[part].map((mm, k) => `${x(v, k).toFixed(2)} ${y(mm).toFixed(2)}`).join("L")}"/>`;
    $(part).setAttribute("viewBox", `${from} 0 ${to - from} ${HIGH - LOW}`);
    $(part).innerHTML = `<path class="zone" d="M${from} ${HIGH}H${to}V${HIGH - LOW}H${from}Z"/>
      <line class="shell" x1="${from}" x2="${to}" y1="${HIGH}" y2="${HIGH}"/>${V.slice().reverse().map(line).join("")}<line class="now" y1="0" y2="${HIGH - LOW}"/>`;
    const min = part + "Min";
    $(part).setAttribute("aria-label", V.map(([n, v]) => `${NAMES[n]}: ${v[min]} mm at the closest`).join(". "));
  }
  $("title").textContent = current.title;
  $("note").textContent = current.note ?? "";
  update();
}

function update() {
  const busy = status.phase !== "idle", ours = busy && status.move === current.id;
  $("robot").textContent = status.connected ? "Robot connected" : "Robot not connected";
  $("robot").classList.toggle("on", status.connected);
  for (const b of $("moves").children) { b.setAttribute("aria-pressed", b.dataset.id === current.id); b.disabled = busy; }
  $("safe").disabled = $("original").disabled = busy || asked || !status.connected;
  $("stop").disabled = !busy;
  for (const part of ["head", "rods"]) {
    for (const p of $(part).querySelectorAll(".original,.safeshell")) p.classList.toggle("off", ours && !p.classList.contains(status.version));
    const now = $(part).querySelector(".now"), on = ours && status.phase === "playing";
    now.style.display = on ? "" : "none";
    if (on) for (const a of ["x1", "x2"]) now.setAttribute(a, x(current.versions[status.version], status.frame));
  }
  if (busy) $("message").textContent = PHASES[status.phase] ?? `Playing: ${NAMES[status.version]}`;
}

const post = (path, body = {}) => fetch(`api/${path}`, { method: "POST", body: JSON.stringify(body),
  headers: { "content-type": "application/json", "x-safeshell-live": "1" } });

async function play(version, confirmed = false) {
  asked = true; update();
  try {
    const r = await post("play", { move: current.id, version, confirmed }), body = await r.json();
    if (r.ok) status = { ...status, ...body };
    else $("message").textContent = body.detail;
  } catch { $("message").textContent = "The app is not running."; }
  asked = false; update();
}

async function stop() {
  try { await post("stop"); } catch { $("message").textContent = "The app is not running."; }
}

$("safe").onclick = () => play("safeshell");
$("original").onclick = () => {
  const warning = current.versions.original.warning;
  if (!warning) return play("original");
  $("warning-text").textContent = warning;
  $("warning").returnValue = "cancel";
  $("warning").showModal();
};
$("warning").onclose = () => { if ($("warning").returnValue === "play") play("original", true); };
$("stop").onclick = stop;
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("warning").open) stop(); });

async function poll() {
  try {
    const next = await (await fetch("api/status")).json(), ended = status.phase !== "idle" && next.phase === "idle";
    status = next;
    if (ended) $("message").textContent = next.message;
    if (status.phase !== "idle" && status.move !== current.id) { current = moves.find((m) => m.id === status.move); draw(); }
  } catch {
    if (status.phase !== "idle" || status.connected) $("message").textContent = "The app is not running.";
    status = { phase: "idle", connected: false };
  }
  update();
  setTimeout(poll, status.phase === "idle" ? 500 : 100);
}
draw();
poll();
