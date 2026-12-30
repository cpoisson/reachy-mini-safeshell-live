// The credits, with the same words on the first screen, in Compare moves and in the robot app.
const a = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const TEXT = `By Charles Poisson. Code: ${a("https://github.com/cpoisson/reachy-mini-safeshell", "SafeShell")} and
  ${a("https://github.com/cpoisson/reachy-mini-safeshell-live", "this app")}, Apache-2.0.
  Robot model © ${a("https://github.com/pollen-robotics/reachy_mini", "Pollen Robotics")},
  ${a("https://creativecommons.org/licenses/by-nc-sa/4.0/", "CC BY-NC-SA")}, simplified.
  Moves: Pollen Robotics' emotions and dances libraries, Apache-2.0. 3D: three.js, MIT.
  Community project, not affiliated with or endorsed by Pollen Robotics.`;

/** Fill a `<details class="credits">`: closed, only the word "Credits" shows. */
export function credits(details) { details.innerHTML = `<summary>Credits</summary><p>${TEXT}</p>`; }
