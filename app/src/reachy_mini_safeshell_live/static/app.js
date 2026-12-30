// The page of main.py: sends what you ask for, draws what the server answers.
import { credits } from "./credits.js";
import { createStage } from "./stage.js";

const BLUE = 0x5aa9ff; // what you ask for; red is for a contact only

const $ = (id) => document.getElementById(id), hex = (c) => `#${c.toString(16).padStart(6, "0")}`;
const X = 0, Y = 1, Z = 2, ROLL = 3, PITCH = 4, YAW = 5, BODY = 6;
const SLIDERS = [["Body", BODY, "°"], ["Turn", YAW, "°"], ["Height", Z, " mm"], ["Forward", X, " mm"], ["Side", Y, " mm"]];
const goal = [0, 0, 0, 0, 0, 0, 0], ui = { part: "head", close: true };

let low, high, real, link, state, dirty = false, dragging = false;

credits(document.querySelector(".credits"));
const stage = await createStage($("stage"), document.querySelector("main"), BLUE);
globalThis.stage = stage; // for the tests
const ws = new WebSocket(`ws://${location.host}/ws`);
const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const changed = () => { dirty = true; };
setInterval(() => { if (dirty) { dirty = false; send({ type: "goal", goal }); } }, 20);

const inputs = SLIDERS.map(([name, axis, unit]) => {
  const label = document.createElement("label"), input = document.createElement("input"), out = document.createElement("output");
  Object.assign(input, { type: "range", step: 1, value: 0 });
  input.oninput = () => { goal[axis] = +input.value; out.textContent = input.value + unit; changed(); };
  // On the track: where the robot is, and the way it has left to what you ask.
  const track = document.createElement("span"), way = document.createElement("i"), mark = document.createElement("i");
  track.className = "track"; way.className = "way"; mark.className = "mark"; track.append(input, way, mark);
  label.append(name, track, out); $("sliders").append(label);
  const at = (v) => Math.max(0, Math.min(1, (v - low[axis]) / (high[axis] - low[axis])));
  const show = (asked, robot) => {
    const a = at(asked[axis]), r = at(robot[axis]);
    mark.style.setProperty("--at", r); way.style.setProperty("--at", Math.min(a, r)); way.style.setProperty("--long", Math.abs(a - r));
    way.hidden = Math.abs(asked[axis] - robot[axis]) < 3; // mm or degrees: under it, the motors' own error
  };
  return { axis, show, set(v) { input.max = high[axis]; input.min = low[axis]; input.value = v; out.textContent = Math.round(v) + unit; } };
});
const setGoal = (v) => { v.forEach((x, i) => (goal[i] = Math.max(low[i], Math.min(high[i], x)))); inputs.forEach((s) => s.set(goal[s.axis])); };

// The pad: left and right roll the head, up and down pitch it.
const place = (dot, p) => { dot.style.left = `${50 + 50 * p[ROLL] / high[ROLL]}%`; dot.style.top = `${50 + 50 * p[PITCH] / high[PITCH]}%`; };
const drag = (e) => {
  const r = $("pad").getBoundingClientRect(), at = (v) => Math.max(-1, Math.min(1, 2 * v - 1));
  goal[ROLL] = at((e.clientX - r.left) / r.width) * high[ROLL]; goal[PITCH] = at((e.clientY - r.top) / r.height) * high[PITCH];
  changed();
};
$("pad").onpointerdown = (e) => { dragging = true; $("pad").setPointerCapture(e.pointerId); drag(e); };
$("pad").onpointermove = (e) => dragging && drag(e);
$("pad").onpointerup = $("pad").onpointercancel = () => (dragging = false);

const view = (inside) => { ui.close = inside; for (const b of $("view").children) if (b.dataset.inside) b.setAttribute("aria-pressed", String(b.dataset.inside === String(+inside))); };
for (const b of $("view").querySelectorAll("button")) b.onclick = () => view(b.dataset.inside === "1");
view(true);
const stop = () => { dirty = dragging = false; send({ type: "stop" }); if (state) setGoal(state.sentPose); };
$("stop").onclick = stop;
$("center").onclick = () => { dirty = false; setGoal([0, 0, 0, 0, 0, 0, 0]); send({ type: "center" }); };
$("link").onsubmit = (e) => { e.preventDefault(); send({ type: "connect", host: real ? null : $("host").value.trim() || null }); };
const [on, off] = $("filter").children;
on.onclick = () => send({ type: "filter", on: true });
off.onclick = () => { if (!state?.filter) return; if (real) { $("warning").returnValue = ""; $("warning").showModal(); } else send({ type: "filter", on: false }); };
$("warning").onclose = () => { if ($("warning").returnValue === "off") send({ type: "filter", on: false }); };
$("start").onclick = () => { setGoal([0, 0, 0, 0, 0, 0, 0]); send({ type: "start" }); };
addEventListener("keydown", (e) => { if (e.key === "Escape") stop(); });

ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (!m.hello) { state = m; return; }
  if (m.real !== real) { state = undefined; if (m.real) view(true); } // a robot starts with the shell seen through
  ({ low, high, real } = m); link = m;
  dirty = false; setGoal([0, 0, 0, 0, 0, 0, 0]);
  $("source").textContent = real ? "Robot, measured" : "Simulated";
  $("host").hidden = real; $("hint").hidden = real; $("link").hidden = !!m.onRobot; document.body.classList.toggle("on-robot", !!m.onRobot);
  $("connect").textContent = m.busy ? "Connecting…" : real ? "Disconnect" : "Connect robot"; $("connect").disabled = m.busy;
  if ($("moves").children.length) return;
  for (const [id, title] of Object.entries(m.moves)) {
    const b = document.createElement("button");
    b.textContent = title; b.dataset.id = id;
    b.onclick = () => { dirty = false; setGoal([0, 0, 0, 0, 0, 0, 0]); send({ type: "move", id }); };
    $("moves").append(b);
  }
};
ws.onclose = () => { $("message").textContent = "Disconnected. Restart the server, then reload."; };

const KEYS = ["head", "low", "top", "motors", "ant", "yaw", "rod"];
const still = (f) => ({ ...Object.fromEntries(KEYS.map((k) => [k, [f[k], f[k]]])), atHead: [f.at, f.at], atRods: [[0, 0, -9999], [0, 0, -9999]] });
// Why SafeShell keeps the head away from the request (SafeShell.status).
const WHY = { no_slow_approach: "SafeShell keeps the head off the shell. To touch it, move away, then come back slowly.",
  depth_limit: "Slow contact: the head goes no deeper", request_unsafe: "Too close to the shell or the rods: SafeShell keeps the head away",
  blocked: "The way there is not clear: go through the center", unknown_prediction: "The head cannot leave safely: press Stop" };
const mm = (v) => (v === null ? "out of reach" : v < -20 ? "< -20 mm" : `${v.toFixed(1)} mm`);
let before = performance.now(), apart = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - before) / 1000); before = now;
  if (!state) return;
  // Follow the part that comes near the shell: the head, or the rods when they are the nearest, within 4 mm.
  const s = state, head = s.safeshell.headMm, rods = Math.min(s.safeshell.rodsMm ?? 99, s.original.rodsMm ?? 99);
  ui.part = rods < (ui.part === "rods" ? 6 : 4) && rods < Math.min(head, s.original.headMm) + (ui.part === "rods" ? 1 : 0) ? "rods" : "head";
  const key = ui.part === "head" ? "headMm" : "rodsMm", gap = s.safeshell[key];
  // The ghost appears when the head you see is not where you ask, from 1.5 mm or degrees, in full from 6.
  const a = s.original.head, b = s.safeshell.head, trace = [0, 1, 2, 4, 5, 6, 8, 9, 10].reduce((t, i) => t + a[i] * b[i], 0);
  const gone = Math.max(Math.hypot(a[3] - b[3], a[7] - b[7], a[11] - b[11]), Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180 / Math.PI);
  apart += (Math.min(1, Math.max(0, (gone - 1.5) / 4.5)) - apart) * (1 - Math.exp(-dt * 10));
  const colour = stage.draw({ id: "demo", apart, version: "safeshell", part: ui.part, close: ui.close, t: 0, gap: gap ?? 99, dt,
    frames: { original: still(s.original), safeshell: still(s.safeshell), start: { original: 0, safeshell: 0 } } });
  for (const [id, part, v] of [["gapHead", "head", head], ["gapRods", "rods", s.safeshell.rodsMm]]) {
    const near = ui.part === part, out = $(id).firstChild;
    $(id).className = near ? "" : "far"; out.textContent = mm(v); out.style.color = near ? hex(colour) : "";
  }
  $("part").textContent = ui.part === "head" ? "Head to shell" : "Rods to shell";
  $("askedMm").textContent = mm(s.original[key]); $("askedMm").style.color = s.original[key] === null || s.original[key] < 0 ? "var(--red)" : "";
  $("sentMm").textContent = mm(gap);
  const robot = s.safeshell.pose ?? s.sentPose; // what the robot measures, or where the model takes it
  place($("asked"), s.asked); place($("sent"), robot); for (const i of inputs) i.show(s.asked, robot);
  for (const b of $("moves").children) { b.setAttribute("aria-pressed", b.dataset.id === s.move); b.disabled = !s.on; }
  on.setAttribute("aria-pressed", s.filter); off.setAttribute("aria-pressed", !s.filter); off.disabled = !s.on;
  $("sentName").textContent = real || !s.filter ? "Robot" : "SafeShell";
  $("start").hidden = s.on; $("stop").hidden = !s.on; $("center").disabled = !s.on;
  if (ws.readyState === 1) $("message").textContent = link.error ?? s.error ?? (!s.on ? "Stopped: the head holds its place" : s.easing ? "Moving gently to the center" : !s.filter ? (s.held ? "Out of reach: holding" : "SafeShell is off") : WHY[s.why] ? WHY[s.why] : s.held ? "No safe pose: holding" : s.rests ? "Slow contact: the head may rest on the shell" : s.changed ? "SafeShell corrects the head" : "Sent as asked");
}
requestAnimationFrame(frame);
