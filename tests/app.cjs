// The page of the app in Chrome: simulated, then connected to the daemon in mock mode, then as the app itself. No robot moves.
//   NODE_PATH=<dir with playwright-core>/node_modules node tests/app.cjs [<dir for screenshots>]
const { chromium } = require("playwright-core"), { spawn } = require("child_process"), path = require("path"), assert = require("assert");
const ROOT = path.join(__dirname, ".."), PY = process.env.PYTHON ?? path.join(ROOT, ".venv/bin/python"), shots = process.argv[2], DAEMON = 18771;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), procs = [];
const run = (...args) => { const p = spawn(PY, args, { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, PYTHONPATH: path.join(ROOT, "app/src") } }); procs.push(p); return p; };
const up = async (url) => { for (let i = 0; i < 120; i++) { try { if ((await fetch(url)).ok) return; } catch {} await wait(250); } throw Error(`${url} does not answer`); };

async function check(browser, port, real) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }), errors = [], states = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("websocket", (w) => w.on("framereceived", (f) => { const m = JSON.parse(f.payload); if (!m.hello) states.push(m); }));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForSelector("#moves button");
  const target = async () => JSON.stringify((await (await fetch(`http://127.0.0.1:${DAEMON}/api/state/full?with_target_head_pose=true`)).json()).target_head_pose);
  if (real) {
    await page.fill("#host", "127.0.0.1"); const before = await target();
    states.length = 0;
    await page.click("#connect"); await page.waitForSelector("#host[hidden]", { state: "attached", timeout: 30000 }); await wait(300);
    assert.equal(await page.textContent("#message"), "Moving gently to the center"); await wait(2500);
    assert.equal(states.at(-1).on, true, "it starts by itself"); assert.notEqual(await target(), before);
    const eased = states.filter((s) => s.on && s.easing), step = Math.max(...eased.slice(1).map((s, i) => Math.max(...s.sentPose.map((v, a) => Math.abs(v - eased[i].sentPose[a])))));
    console.log("  gently to the center:", eased.length, "states, largest step", step.toFixed(2)); assert(eased.length > 30 && step < 2.5, "no jump");
  }
  await wait(1500);
  assert.equal(await page.textContent("#message"), "Sent as asked");
  const n = states.length; await wait(2000);
  const rate = (states.length - n) / 2; assert(rate > 35, `${rate} states a second`);

  const b = await page.locator("#pad").boundingBox(), at = (x, y) => page.mouse.move(b.x + b.width * x, b.y + b.height * y, { steps: 6 });
  const lows = () => ({ asked: Math.min(...states.map((s) => s.original.headMm)), sent: Math.min(...states.map((s) => s.safeshell.headMm)) });
  states.length = 0;
  await at(0.5, 0.5); await page.mouse.down(); await at(0.97, 0.03); await wait(700);
  assert.equal(await page.textContent("#message"), "SafeShell corrects the head");
  if (shots) await page.screenshot({ path: path.join(shots, `demo-${real ? "robot" : "sim"}.png`) });
  await at(0.03, 0.03); await wait(300); await at(0.5, 0.97); await wait(500); await page.mouse.up();
  console.log(real ? "robot path" : "simulated", `${rate} Hz, drag, smallest head gap:`, lows());
  assert(lows().asked < 0 && lows().sent > 0, "the drag hits, what is sent does not");

  // The camera is the user's: placed once, then only a drag on the scene moves it.
  const camera = () => page.evaluate(() => stage.camera.position.toArray().map((v) => Math.round(v * 10) / 10).join());
  await page.mouse.move(300, 400); await page.mouse.down(); await page.mouse.move(380, 430, { steps: 5 }); await page.mouse.up(); await wait(4000);
  const mine = await camera();
  // The body turns, and carries the head.
  const slide = (v, n = 0) => page.locator("#sliders input").nth(n).evaluate((i, x) => { i.value = x; i.dispatchEvent(new Event("input")); }, v);
  await page.click("#center"); await wait(800); await slide(90); await wait(2500);
  const turned = states.at(-1); console.log("  body 90:", turned.sentPose);
  assert(Math.abs(turned.sentPose[6] - 90) < 1 && Math.abs(turned.sentPose[5]) < 1 && Math.abs(turned.safeshell.yaw - Math.PI / 2) < 0.05, "the body turns, and carries the head");
  if (shots) await page.screenshot({ path: path.join(shots, `demo-body-${real ? "robot" : "sim"}.png`) });
  await page.click("#center"); await wait(2500); assert(Math.abs(states.at(-1).sentPose[6]) < 1, "Center turns the body back");
  await page.click('#view [data-inside="0"]'); await wait(200); await page.click('#view [data-inside="1"]');
  assert.equal(await camera(), mine, "the camera stays where the user put it");
  // Off: the request is sent as it is. On again, from inside the shell: the head comes out.
  await page.click('#filter [data-on="0"]');
  if (real) {
    assert.equal(states.at(-1).filter, true); await page.click('#warning [value="cancel"]'); await wait(200);
    assert.equal(states.at(-1).filter, true, "Cancel keeps SafeShell on");
    await page.click('#filter [data-on="0"]'); await page.click('#warning [value="off"]');
  }
  await wait(100); states.length = 0;
  await at(0.5, 0.5); await page.mouse.down(); await at(0.5, 0.97); await wait(900); await page.mouse.up();
  assert.equal(await page.textContent("#message"), "SafeShell is off");
  console.log("  off:", lows()); assert(lows().sent < 0, "without SafeShell, the head hits");
  if (shots) await page.screenshot({ path: path.join(shots, `demo-off-${real ? "robot" : "sim"}.png`) });
  if (real) { // held still, the mock robot is where it is asked to be
    const s = states.at(-1); console.log("  asked / measured, held still:", s.original.headMm, s.safeshell.headMm, s.original.rodsMm, s.safeshell.rodsMm);
    assert(Math.abs(s.original.headMm - s.safeshell.headMm) < 0.3 && Math.abs(s.original.rodsMm - s.safeshell.rodsMm) < 0.3, "asked is the request, not a prediction");
  }
  // Off, one slider reaches the rods, and the head goes down as far as in the robot's sleep.
  await page.click("#center"); await wait(1500); states.length = 0; await slide(-25, 3); await wait(1200);
  const rods = Math.min(...states.map((s) => s.safeshell.rodsMm ?? 99)); console.log("  back 25, off, rods:", rods); assert(rods < 0, "a slider brings a rod into the rim");
  await page.click("#center"); await wait(1500); await slide(-45, 2); await wait(1500);
  console.log("  down 45, off:", states.at(-1).sentPose[2]); assert(Math.abs(states.at(-1).sentPose[2] + 45) < 1, "the head goes all the way down");
  await page.click("#center"); await wait(1500);
  await at(0.5, 0.5); await page.mouse.down(); await at(0.5, 0.97); await wait(900); await page.mouse.up();
  await page.click('#filter [data-on="1"]'); await wait(1500);
  console.log("  on again:", states.at(-1).safeshell.headMm, await page.textContent("#message"));
  assert(states.at(-1).safeshell.headMm > 0 || states.at(-1).rests, "on again, held still: clear, or a slow contact");
  await page.click("#center"); await wait(1200); states.length = 0;
  await at(0.5, 0.5); await page.mouse.down(); await at(0.5, 0.97); await wait(700); await page.mouse.up();
  console.log("  same drag, on:", lows()); assert(lows().asked < 0 && lows().sent > 0, "on again, the same drag stays clear");

  await page.click("#center"); await wait(1200); await slide(-45, 2); await wait(5000);
  console.log("  down 45, on, after 5 s:", states.at(-1).sentPose[2], states.at(-1).rests);
  await page.click("#center"); await wait(3000); assert(Math.abs(states.at(-1).sentPose[2]) < 1, "and comes back up");
  states.length = 0;
  await page.click('[data-id="headbanger_combo"]'); await wait(6000);
  assert(states.some((s) => s.move === "headbanger_combo"));
  console.log("  headbang:", lows());
  if (real) { await page.click('#filter [data-on="0"]'); await page.click('#warning [value="off"]'); await wait(100); assert.equal(states.at(-1).filter, false); }
  await page.keyboard.press("Escape"); await wait(300);
  assert.equal(states.at(-1).filter, true, "Stop turns SafeShell on again");
  const s = states.at(-1); assert.equal(s.move, null); assert.equal(s.on, !real);
  const held = JSON.stringify(s.sentPose); await wait(400);
  if (!real) assert(states.at(-1).sentPose.every((v, i) => Math.abs(v - JSON.parse(held)[i]) < 0.5), "Stop holds");
  else {
    const t = await target(); await page.mouse.click(b.x + 10, b.y + 10); await wait(400);
    assert.equal(await target(), t, "Stop stops sending");
    await page.click("#start"); await wait(3500); assert.equal(states.at(-1).on, true); assert(Math.max(...states.at(-1).sentPose.map(Math.abs)) < 1, "Resume goes back to the center");
    await page.click("#connect"); await page.waitForSelector("#host:not([hidden])"); await wait(500);
    assert.equal(await page.textContent("#source"), "Simulated"); assert.equal(states.at(-1).on, true);
  }
  assert.deepEqual(errors, []);
  await page.close();
}

/** 700 px wide: the card is under the robot. It must not cover the Shell switch or the readouts, and these not the moves. */
async function medium(browser, port) {
  const page = await browser.newPage({ viewport: { width: 700, height: 900 } });
  await page.goto(`http://127.0.0.1:${port}/`); await page.waitForSelector("#moves button"); await wait(1000);
  const bad = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect(), all = (q) => [...document.querySelectorAll(q)], bad = [];
    const cross = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (const a of all("#view, #gapHead, #gapRods")) for (const b of all("main, #moves button, #view, .credits")) if (a !== b && cross(box(a), box(b))) bad.push(`${a.id} / ${b.id || b.textContent || b.tagName}`);
    for (const b of all("#view button, #stop")) { const r = box(b); if (document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== b) bad.push(`${b.textContent} is covered`); }
    return bad;
  });
  if (shots) await page.screenshot({ path: path.join(shots, "medium.png") });
  assert.deepEqual(bad, [], "700 px wide"); await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    run("-m", "reachy_mini_safeshell_live.local", "--no-browser", "--port", "18772"); await up("http://127.0.0.1:18772/");
    await check(browser, 18772, false);
    await medium(browser, 18772);
    run("-m", "reachy_mini.daemon.app.main", "--mockup-sim", "--no-media", "--no-wake-up-on-start", "--no-goto-sleep-on-stop",
      "--no-preload-datasets", "--fastapi-host", "127.0.0.1", "--fastapi-port", `${DAEMON}`);
    await up(`http://127.0.0.1:${DAEMON}/api/daemon/status`); await wait(2000);
    run("-m", "reachy_mini_safeshell_live.local", "--no-browser", "--port", "18773", "--robot-port", `${DAEMON}`); await up("http://127.0.0.1:18773/");
    await check(browser, 18773, true);
    console.log("ok");
  } finally { await browser.close(); procs.forEach((p) => p.kill()); }
})().catch((e) => { console.error(e); process.exit(1); });
