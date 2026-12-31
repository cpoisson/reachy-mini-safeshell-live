// The app as a robot runs it: built like the Space, installed, started by its module, beside a daemon in mock mode. No robot moves.
//   PYTHON=<python with reachy_mini and reachy_mini_safeshell> NODE_PATH=<dir with playwright-core>/node_modules node tests/installed.cjs [<dir for screenshots>]
const { chromium } = require("playwright-core"), { spawn, execFileSync } = require("child_process"), path = require("path"), assert = require("assert"), fs = require("fs"), os = require("os");
const ROOT = path.join(__dirname, ".."), PY = process.env.PYTHON ?? path.join(ROOT, ".venv/bin/python"), shots = process.argv[2], DAEMON = 18774, PAGE = 18775;
// Not ports 8000 and 8042: Reachy Mini Control forwards them to the real robot. The app is started as its module does it, on other ports,
// and only beside a daemon in mock mode.
const START = `import sys, json, urllib.request
s = json.load(urllib.request.urlopen("http://127.0.0.1:${DAEMON}/api/daemon/status"))
assert s["mockup_sim_enabled"], "not a mock robot"
from reachy_mini_safeshell_live.main import SafeShellLive
SafeShellLive.custom_app_url = "http://127.0.0.1:${PAGE}"
live = SafeShellLive()
try:
    live.wrapped_run(host="127.0.0.1", port=${DAEMON})
except KeyboardInterrupt:
    live.stop()
`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "live-")), procs = [];
const up = async (url) => { for (let i = 0; i < 160; i++) { try { if ((await fetch(url)).ok) return; } catch {} await wait(250); } throw Error(`${url} does not answer`); };
const state = async () => (await (await fetch(`http://127.0.0.1:${DAEMON}/api/state/full?with_target_head_pose=true`)).json());

(async () => {
  execFileSync(path.join(ROOT, "tools/build_space.sh"), [ROOT, path.join(tmp, "space")]);
  execFileSync("uv", ["pip", "install", "-q", "--no-deps", "--python", PY, "--target", path.join(tmp, "site"), path.join(tmp, "space")]);
  const env = { ...process.env, PYTHONPATH: path.join(tmp, "site") }, run = (...a) => { const p = spawn(PY, a, { cwd: tmp, env, stdio: ["ignore", "pipe", "pipe"] }); p.log = ""; for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (p.log += d)); procs.push(p); return p; };
  const entry = execFileSync(PY, ["-c", "from importlib.metadata import entry_points as e; print(*[x.value for x in e(group='reachy_mini_apps') if x.name == 'reachy_mini_safeshell_live'])"], { env }).toString().trim();
  assert.equal(entry, "reachy_mini_safeshell_live.main:SafeShellLive");
  for (const f of ["data/LICENSE.md", "vendor/THREE-LICENSE", "credits.js"]) assert(fs.existsSync(path.join(tmp, "site/reachy_mini_safeshell_live/static", f)), `${f} is in the package`);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    run("-m", "reachy_mini.daemon.app.main", "--mockup-sim", "--no-media", "--no-wake-up-on-start", "--no-goto-sleep-on-stop", "--no-preload-datasets", "--fastapi-host", "127.0.0.1", "--fastapi-port", `${DAEMON}`);
    await up(`http://127.0.0.1:${DAEMON}/api/daemon/status`); await wait(2000);
    const app = run("-u", "-c", START); let code; app.on("exit", (c) => (code = c));
    await up(`http://127.0.0.1:${PAGE}/`); await wait(2500);
    const before = JSON.stringify((await state()).target_head_pose);
    // The panel of Reachy Mini Control: the page in a frame, with its parameters.
    const page = await browser.newPage({ viewport: { width: 450, height: 630 } }), errors = [], states = [];
    page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("websocket", (w) => w.on("framereceived", (f) => { const m = JSON.parse(f.payload); if (!m.hello) states.push(m); }));
    assert.equal(JSON.stringify((await state()).target_head_pose), before, "nothing moves before a page opens");
    await page.goto(`http://127.0.0.1:${PAGE}/?embedded=1&theme=dark`); await page.waitForSelector("#moves button");
    for (let i = 0; i < 60 && !states.at(-1)?.on; i++) await wait(200);
    assert.equal(states.at(-1).on, true, "the page starts the robot"); assert.equal(await page.isVisible("#link"), false, "no robot to choose");
    await wait(4500); assert.equal(await page.textContent("#message"), "Sent as asked");
    const fits = await page.evaluate(() => { const m = document.querySelector("main"); return m.scrollHeight <= m.clientHeight + 1 && m.getBoundingClientRect().bottom <= innerHeight; }); assert(fits, "the panel fits");
    assert.equal(await page.isVisible(".credits p"), false); await page.click(".credits summary"); assert.match(await page.innerText(".credits p"), /Pollen Robotics, CC BY-NC-SA/);
    if (shots) await page.screenshot({ path: path.join(shots, "credits.png") });
    await page.click(".credits summary");
    // The readouts keep their place, whatever they say.
    const places = await page.evaluate(() => { const o = document.querySelector("#gapHead output"), was = o.textContent, x = ["3.0 mm", "-19.9 mm", "< -20 mm"].map((t) => { o.textContent = t; const g = document.querySelector("#gap"), r = g.getBoundingClientRect(); return [r.left, r.height, o.scrollWidth <= o.clientWidth].join(); }); o.textContent = was; return x; });
    assert(places.every((x) => x === places[0] && x.endsWith("true")), `no jump: ${places.join(" / ")}`);
    const b = await page.locator("#pad").boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.97, { steps: 6 }); await wait(1500); await page.mouse.up();
    if (shots) await page.screenshot({ path: path.join(shots, "installed.png") });
    assert(states.at(-1).original.headMm < 0 && states.at(-1).safeshell.headMm > 0, "SafeShell corrects");
    // Stop, then a reload: the head must not start again by itself.
    await page.click("#stop"); await wait(300); await page.reload(); await page.waitForSelector("#moves button"); await wait(2500); assert.equal(states.at(-1).on, false, "Stop outlives a reload");
    await page.click("#start"); await wait(4000); assert.equal(states.at(-1).on, true);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.97, { steps: 6 }); await wait(1200); await page.mouse.up();
    assert.deepEqual(errors, []);
    // The robot stops the app: the head goes back to the center.
    const t = Date.now(); app.kill("SIGINT"); while (code === undefined && Date.now() - t < 20000) await wait(50);
    console.log(`stopped in ${Date.now() - t} ms, exit code ${code}`); assert(code !== undefined && Date.now() - t < 8000, "the app stops in time");
    const h = (await state()).target_head_pose; assert(Math.abs(h.pitch) < 0.02 && Math.abs(h.z) < 0.002, `the head is left at the center: ${JSON.stringify(h)}`);
    console.log("installed: ok");
  } catch (e) { console.error(procs.at(-1)?.log.split("\n").slice(-25).join("\n")); throw e; } finally { await browser.close(); procs.forEach((p) => p.kill("SIGKILL")); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
