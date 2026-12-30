// The first screen of the Space: compare moves here, or get the app. In the style of SafeShell in a nutshell.
import { credits } from "./credits.js";
import { createStage } from "./stage.js";

const HTML = `
<canvas id="stage" aria-hidden="true"></canvas>
<section id="welcome">
  <h1>SafeShell Live</h1>
  <p id="pitch">Reachy Mini can hit its own shell when it moves. SafeShell prevents most of these hits. Try it on your robot.</p>
  <div id="choices">
    <article>
      <small>In your browser</small>
      <h2>Compare moves</h2>
      <p>Nine recorded moves, with and without SafeShell. Nothing to install.</p>
      <button id="compare" class="go">Compare moves</button>
    </article>
    <article>
      <small>With the app</small>
      <h2>Drive the head yourself</h2>
      <p>Move the head where you want. SafeShell corrects it live, on the robot.</p>
      <button id="get" class="go">Get the app</button>
    </article>
  </div>
  <p class="fine">No robot? See <a href="https://huggingface.co/spaces/cpoisson/reachy-mini-safeshell-explained" target="_blank" rel="noopener">SafeShell in a nutshell</a>.
    The code is on <a href="https://github.com/cpoisson/reachy-mini-safeshell-live" target="_blank" rel="noopener">GitHub</a>.</p>
  <details class="credits"></details>
</section>
<dialog id="install">
  <form method="dialog">
    <h2>Get the app</h2>
    <ol>
      <li>In Reachy Mini Control, open the list of apps and find <b>SafeShell Live</b>.</li>
      <li>Install it, then start it.</li>
      <li>Its page opens. The robot wakes up and moves gently to the center: leave it some room.</li>
    </ol>
    <p class="fine">The page is also at <code>http://reachy-mini.local:8042</code> while the app runs, on the same network.</p>
    <div class="row"><button autofocus>Close</button></div>
  </form>
</dialog>`;

/** Show the first screen. Resolves when the visitor chooses to compare moves; the screen is then gone. */
export async function welcome() {
  const styles = ["style.css", "welcome.css"].map((href) => { const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href }); document.head.append(l); return l; });
  await Promise.all(styles.map((l) => new Promise((ok) => (l.onload = l.onerror = ok))));
  const root = document.createElement("div"); root.id = "first"; root.innerHTML = HTML; document.body.append(root);
  const $ = (id) => root.querySelector(`#${id}`);
  $("get").onclick = () => $("install").showModal();
  const more = root.querySelector(".credits"); credits(more);
  more.open = innerWidth > 560 && innerHeight > 700; // on a small screen, the robot and the choices keep the room
  more.ontoggle = () => more.open && more.scrollIntoView({ block: "end" });
  let open = true;
  robot($("stage"), $("welcome"), () => open).catch(console.error); // a picture only: the choices work without it
  await new Promise((ok) => ($("compare").onclick = ok));
  open = false; root.remove(); for (const l of styles) l.remove();
}

async function robot(canvas, card, open) {
  const id = "lonely1", [stage, frames, { moves }] = await Promise.all([createStage(canvas, card, null, true),
    fetch(`data/${id}.frames.json`).then((r) => r.json()), fetch("data/moves.json").then((r) => r.json())]);
  const v = moves.find((m) => m.id === id).versions, long = frames.safeshell.yaw.length / 50, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const all = { ...frames, start: { original: v.original.start, safeshell: v.safeshell.start } };
  let t = 0, before = performance.now();
  requestAnimationFrame(function draw(now) {
    if (!open()) return;
    const dt = Math.min(0.1, (now - before) / 1000); before = now;
    if (!calm) t = (t + dt) % long;
    stage.draw({ id: "welcome", frames: all, version: "safeshell", part: "head", close: false, t, gap: 99, dt });
    canvas.classList.add("ready"); requestAnimationFrame(draw);
  });
}
