// The page and Pollen's SDK code against the reachy_mini daemon in mock mode, on this computer: no robot moves.
// Only the WebRTC link is replaced, by the daemon's local socket and REST API.
//   NODE_PATH=<dir with playwright-core>/node_modules node tests/page.cjs [<dir for screenshots>]
const { chromium } = require("playwright-core");
const { spawn } = require("child_process"), http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, ".."), SITE = path.join(ROOT, "site"), DAEMON = 18770, shots = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".glb": "model/gltf-binary" };

const EMBED = `export async function connectToHost() {
  const ws = new WebSocket("ws://127.0.0.1:${DAEMON}/ws/sdk"), reachy = new window.ReachyMini({ appName: "test" });
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  window.sent = [];
  let running = false;
  // The local socket does not answer get_state (WebRTC does): read the same state from the REST API.
  const state = async () => {
    const s = await (await fetch("http://127.0.0.1:${DAEMON}/api/state/full?use_pose_matrix=true")).json(), m = s.head_pose.m.flat();
    reachy._handleRobotMessage({ state: { head_pose: [0, 4, 8, 12].map((k) => m.slice(k, k + 4)), antennas: s.antennas_position,
      body_yaw: s.body_yaw, motor_mode: s.control_mode, is_move_running: running } });
  };
  reachy._dc = { readyState: "open", bufferedAmount: 0, close() {}, send(s) {
    const m = JSON.parse(s); window.sent.push(m); if (m.type === "get_state") state(); else ws.send(s); } };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type !== "play_uploaded_move") return; // the rest is for the Python SDK
    running = m.started === true;
    reachy._handleRobotMessage(m);
  };
  window.reachy = reachy;
  return { reachy, theme: "dark", onLeave(cb) { window.leave = cb; } };
}`;

(async () => {
  const daemon = spawn(path.join(ROOT, ".venv/bin/python"), ["-m", "reachy_mini.daemon.app.main", "--mockup-sim", "--no-media",
    "--no-wake-up-on-start", "--no-goto-sleep-on-stop", "--no-preload-datasets", "--fastapi-host", "127.0.0.1", "--fastapi-port", `${DAEMON}`], { stdio: "ignore" });
  const server = http.createServer((q, r) => {
    const f = path.join(SITE, q.url.split("?")[0].replace(/\/$/, "/index.html"));
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] ?? "text/plain" }); r.end(d); });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${server.address().port}/`, api = `http://127.0.0.1:${DAEMON}/api`;
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const state = async () => (await fetch(`${api}/state/full?use_pose_matrix=true&with_target_head_pose=true`)).json();
  let browser;
  try {
    for (let k = 0; ; k++) {
      try { const s = await (await fetch(`${api}/daemon/status`)).json(); if (s.state === "running") { assert(s.mockup_sim_enabled); break; } } catch (e) { if (e instanceof assert.AssertionError) throw e; }
      assert(k < 200, "the mock daemon did not start"); await sleep(300);
    }
    browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
    const errors = [], p = await browser.newPage({ viewport: { width: 1180, height: 640 } });
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await p.route("**/host/dist/entry/embed.js", (r) => r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: EMBED }));
    await p.goto(`${url}?embedded=1`); await p.waitForSelector("#app main", { timeout: 30000 });
    await p.waitForFunction(() => window.stageReady, null, { timeout: 60000 });
    const message = () => p.textContent("#message"), pick = async (id, version = "safeshell") => { await p.click(`nav [data-id="${id}"]`); await p.click(`[data-version=${version}]`); };
    const says = (t, timeout = 20000) => p.waitForFunction((t) => document.querySelector("#message").textContent.startsWith(t), t, { timeout });
    const idle = (timeout = 40000) => p.waitForFunction(() => document.querySelector("#stop").disabled, null, { timeout });
    const plays = () => p.evaluate(() => window.sent.filter((m) => m.type === "play_uploaded_move").length);
    const flat = (s) => s.head_pose.m.flat ? s.head_pose.m.flat() : s.head_pose.m;
    const near = (a, b, tol, what) => assert(a.every((v, k) => Math.abs(v - b[k]) < tol), `${what}: ${a} / ${b}`);
    const NEUTRAL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

    // Every original with a warning asks, and Cancel or Escape plays nothing.
    for (const m of JSON.parse(fs.readFileSync(path.join(SITE, "data/moves.json"))).moves) {
      if (!m.versions.original.warning) continue;
      await pick(m.id, "original"); await p.click("#play");
      assert.equal(await p.textContent("#warning-text"), m.versions.original.warning);
      if (shots && m.id === "dance2") await p.screenshot({ path: `${shots}/warning.png` });
      if (m.id === "fear1") await p.keyboard.press("Escape"); else await p.click("#warning button[value=cancel]");
    }
    await sleep(300); assert.equal(await plays(), 0);

    for (const id of ["yeah_nod", "amazed1"]) {
      await pick(id); assert.equal(await p.textContent("#title"), "SafeShell does not change this move");
      if (shots) { await sleep(1500); await p.screenshot({ path: `${shots}/${id}.png` }); }
    }

    await p.click(".credits summary"); assert.match(await p.innerText(".credits p"), /Pollen Robotics, CC BY-NC-SA/); await p.click(".credits summary");

    // A whole move, from the sleep pose; ends at neutral.
    await pick("amazed1"); await p.click("#play"); await says("Going to the start"); await says("Playing on the robot: SafeShell"); await idle();
    assert.equal(await message(), ""); near(flat(await state()), NEUTRAL, 0.01, "neutral at the end");

    // A confirmed original; Stop holds, and the target becomes the measured pose.
    await pick("side_to_side_sway", "original"); await p.click("#play"); await p.click("#warning button[value=play]");
    await says("Playing on the robot: Original"); await sleep(3300);
    if (shots) await p.screenshot({ path: `${shots}/screen.png` });
    const t = Date.now(); await p.keyboard.press("Escape"); await says("Stopped. The robot holds"); console.log("stop took", Date.now() - t, "ms");
    const a = await state(); await sleep(600); const b = await state();
    near(flat(a), flat(b), 1e-3, "still after Stop");
    assert.equal(await p.evaluate(() => window.sent.at(-1).type), "set_full_target");

    // Stop on the way to the start, and while the move is being sent.
    await pick("lonely1"); await p.click("#play"); await says("Going to the start"); await p.click("#stop"); await says("Stopped.");
    await idle(); assert.match(await message(), /holds its position/);
    let before = await plays(); await p.evaluate(() => { document.querySelector("#play").click(); document.querySelector("#stop").click(); }); // at once: on a busy computer, two clicks let the move start
    await idle(); assert.match(await message(), /^Stopped\./);
    assert.equal(await plays(), before); assert.equal((await (await fetch(`${api}/move/running`)).json()).length, 0);

    if (shots) {
      await pick("side_to_side_sway"); await p.click("[data-close='1']"); await sleep(6000); await p.screenshot({ path: `${shots}/slow.png` });
      await p.click("[data-close='0']"); await pick("lonely1");
    }

    // Motors off: refused.
    await fetch(`${api}/motors/set_mode/disabled`, { method: "POST" });
    await p.click("#play"); await idle(); assert.match(await message(), /motors are off/);
    await fetch(`${api}/motors/set_mode/enabled`, { method: "POST" });

    // The connection drops during a move: the page says so.
    await pick("yeah_nod"); await p.click("#play"); await says("Playing");
    await p.evaluate(() => window.reachy.dispatchEvent(new CustomEvent("sessionStopped", { detail: { reason: "test" } })));
    await says("Connection lost."); await sleep(500);

    // The user leaves during a move: stop, then neutral.
    await p.click("#play"); await says("Playing"); await p.evaluate(() => window.leave()); await sleep(4000);
    near(flat(await state()), NEUTRAL, 0.01, "neutral after leaving");

    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await phone.route("**/host/dist/entry/embed.js", (r) => r.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: EMBED }));
    await phone.goto(`${url}?embedded=1`); await phone.waitForSelector("#app main");
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "phone: overflow");
    if (shots) { await phone.waitForFunction(() => window.stageReady, null, { timeout: 30000 }); await phone.click('nav [data-id="dance2"]'); await sleep(4000); await phone.screenshot({ path: `${shots}/phone.png` }); }

    await phone.setViewportSize({ width: 700, height: 900 }); await phone.click("[data-close='1']");
    assert(await phone.evaluate(() => { const g = document.querySelector("#gap").getBoundingClientRect(); return g.top >= Math.max(...[...document.querySelectorAll("nav button")].map((b) => b.getBoundingClientRect().bottom)) && g.bottom <= document.querySelector("main").getBoundingClientRect().top; }), "700 px wide: the readout is clear of the moves and of the card");

    // Standalone: Pollen's host shell shows its sign-in.
    const shell = await browser.newPage({ viewport: { width: 1180, height: 760 } }); shell.on("pageerror", (e) => errors.push(`shell: ${e}`));
    await shell.goto(url); await shell.click("#compare"); await shell.waitForFunction(() => /sign in/i.test(document.querySelector("#root").innerText), null, { timeout: 30000 });
    if (shots) { await sleep(800); await shell.screenshot({ path: `${shots}/shell.png` }); }
    assert.deepEqual(errors, []);
    // A plain visit: the first screen, then the sign-in. Back from the sign-in, the first screen does not come again.
    const first = async (q) => { const v = await browser.newPage({ viewport: { width: 1200, height: 760 } }); await v.goto(url + q); return v; };
    let v = await first("?__theme=dark"); await v.waitForSelector("#first #stage.ready", { timeout: 60000 });
    if (shots) await v.screenshot({ path: path.join(shots, "first.png") });
    assert.match(await v.innerText(".credits p"), /Pollen Robotics, CC BY-NC-SA/);
    await v.click("#get"); assert(await v.isVisible("#install")); await v.click("#install button");
    await v.click("#compare"); await v.waitForSelector("#root *", { timeout: 60000 }); assert.equal(await v.$("#first"), null); await v.close();
    v = await first("?code=x&state=y"); await v.waitForSelector("#root *", { timeout: 60000 }); assert.equal(await v.$("#first"), null); await v.close();
    console.log("page: all checks passed");
  } catch (e) {
    const p = browser?.contexts()[0]?.pages()[0];
    if (p) console.error("page says:", await p.textContent("#message"), await p.evaluate(() => JSON.stringify([window.sent?.map((m) => m.type).slice(-12), window.reachy?.robotState])));
    throw e;
  } finally { await browser?.close(); server.close(); daemon.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
