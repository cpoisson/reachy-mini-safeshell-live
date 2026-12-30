// Standalone: a first screen, then Pollen's host shell signs in and connects to a robot. Embedded by it: the app.
// One exact SDK version everywhere: the SDK, the host shell and the robot share a protocol.
const SDK = "https://cdn.jsdelivr.net/npm/@pollen-robotics/reachy-mini-sdk@1.16.0";

const params = new URLSearchParams(location.search), embedded = params.get("embedded") === "1" || params.get("embed") === "1";
// Back from the sign-in, or once chosen in this tab, the first screen does not come again.
const chosen = () => { try { return sessionStorage.compare === "1"; } catch { return false; } };
if (!embedded && !["code", "state", "error"].some((k) => params.has(k)) && !chosen()) {
  await (await import("./welcome.js")).welcome();
  try { sessionStorage.compare = "1"; } catch { /* private window */ }
}

const { ReachyMini } = await import(`${SDK}/+esm`);
window.ReachyMini = ReachyMini; // the host shell and the embed wait for it
window.dispatchEvent(new Event("reachymini:ready"));

if (embedded) {
  try {
    const [{ connectToHost }, { safelyReturnToPose }, { start }] = await Promise.all([
      import(`${SDK}/host/dist/entry/embed.js`), import(`${SDK}/animation/+esm`), import("./app.js")]);
    const handle = await connectToHost();
    const player = await start(handle.reachy);
    handle.onLeave(async () => {
      await player.leave();
      safelyReturnToPose(handle.reachy);
    });
  } catch (error) {
    console.error(error);
    const p = document.getElementById("boot-error");
    p.textContent = `Could not start: ${error?.message ?? error}`;
    p.hidden = false;
    parent.postMessage({ source: "reachy-mini", type: "embed:error", version: 1, message: String(error), fatal: true },
      location.origin);
  }
} else {
  const { mountHost } = await import(`${SDK}/host/dist/entry/auto.js`);
  // The host shell follows the system's theme, or ?theme=. Ask for the dark one, like the app, then clean the address:
  // the sign-in returns to it.
  const address = (change) => { const u = new URL(location.href); change(u.searchParams); history.replaceState(history.state, "", u); };
  if (!params.has("theme")) {
    address((q) => q.set("theme", "dark"));
    new MutationObserver((_, o) => { o.disconnect(); address((q) => q.delete("theme")); })
      .observe(document.documentElement, { attributeFilter: ["data-theme"] });
  }
  mountHost({ appName: "SafeShell Live", appIconUrl: "public/icon.svg", appEmoji: "🛡️", enableMicrophone: false });
}
