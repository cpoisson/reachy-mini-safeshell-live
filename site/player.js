// Plays a sequence on the robot. The page uploads the whole sequence and the robot plays it on its own clock, so the
// network does not change the motion. After Stop, the robot holds its measured pose; the torque stays on.
const PEAK_MM_S = 18, PEAK_RAD_S = Math.PI / 6; // from where the robot is to neutral, as in tools/moves.py
const OFFSETS_FADE_MS = 700; // the robot eases face tracking and speech wobble out
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Seconds to go from a robot state to a frame, under the peak speeds (a minimum-jerk path peaks at 1.875 x its mean). */
export function travelTime(state, frame) {
  const a = state.head, b = frame.head.flat();
  const mm = 1000 * Math.hypot(a[3] - b[3], a[7] - b[7], a[11] - b[11]);
  const trace = [0, 1, 2, 4, 5, 6, 8, 9, 10].reduce((sum, k) => sum + a[k] * b[k], 0);
  const turn = Math.max(Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))), Math.abs(state.body_yaw - frame.body_yaw));
  return Math.max(1, 1.875 * mm / PEAK_MM_S, 1.875 * turn / PEAK_RAD_S);
}

export class Player {
  phase = "idle"; // idle, sending, starting, playing, stopping
  #stop = false;
  #started = 0;

  /** `changed(message)` is called at each change of phase. */
  constructor(reachy, changed) {
    this.reachy = reachy;
    this.changed = changed;
    reachy.subscribePose();
  }

  get busy() { return this.phase !== "idle"; }
  /** Seconds since the first frame of the sequence. */
  get time() { return (performance.now() - this.#started) / 1000; }

  #set(phase, message = "") { this.phase = phase; this.changed(message); }

  /** A state newer than this call, or null after `ms`. */
  #fresh(accept = () => true, ms = 1500) {
    return new Promise((done) => {
      const end = (state) => { clearTimeout(timer); this.reachy.removeEventListener("state", on); done(state); };
      const on = (e) => { if (e.detail.head && accept(e.detail)) end(e.detail); };
      const timer = setTimeout(end, ms, null);
      this.reachy.addEventListener("state", on);
      this.reachy.requestState();
    });
  }

  async play(motion) {
    if (this.busy) return;
    this.#stop = false;
    this.#set("sending");
    let lost, message = "";
    const gone = new Promise((_, fail) => { lost = () => fail(new Error("Connection lost.")); });
    gone.catch(() => {});
    this.reachy.addEventListener("sessionStopped", lost);
    try {
      message = await Promise.race([this.#run(motion), gone]);
    } catch (error) {
      const moving = this.phase !== "sending";
      if (moving) this.stop();
      message = `${error.message}${moving ? " The robot finishes the move on its own." : ""}`;
    }
    this.reachy.removeEventListener("sessionStopped", lost);
    this.#set("idle", message);
  }

  async #run(motion) {
    const { reachy } = this;
    reachy.stopHeadTracking(); // both are added after SafeShell: the gaps would not hold
    reachy.sendRaw({ type: "set_wobbling", enabled: false });
    await sleep(OFFSETS_FADE_MS);
    const state = await this.#fresh();
    if (this.#stop) return "Stopped.";
    if (!state) return "The robot does not answer.";
    if (state.motor_mode && state.motor_mode !== "enabled") return "The motors are off. Wake the robot up first.";
    if (state.is_move_running) return "The robot is already moving.";
    const lead = travelTime(state, motion.set_target_data[0]);
    const result = await reachy.playMove(motion, {
      description: "SafeShell Live", audioLeadMs: 0, initialGotoDuration: lead,
      onStarted: () => {
        const started = this.#started = performance.now() + lead * 1000;
        this.#set(this.#stop ? "stopping" : "starting");
        if (this.#stop) reachy.stopMove(); // pressed while the move was on its way
        else setTimeout(() => { if (this.phase === "starting" && this.#started === started) this.#set("playing"); }, lead * 1000);
      },
    });
    if (result.error) return `The robot refused the move: ${result.error}`;
    if (!result.cancelled) return "";
    // The last target can be inside the shell: hold where the head is, so that the motors do not press.
    const held = await this.#fresh((s) => !s.is_move_running);
    if (!held) return "Stopped. The robot does not answer.";
    reachy.setTarget({ head: held.head, antennas: held.antennas, body_yaw: held.body_yaw });
    return "Stopped. The robot holds its position.";
  }

  stop() {
    if (!this.busy) return;
    this.#stop = true;
    this.reachy.stopMove();
    if (this.phase !== "sending") this.#set("stopping");
  }

  /** The user leaves: stop, and wait a moment for the robot to be free. */
  async leave() {
    this.stop();
    for (let k = 0; k < 10 && this.busy; k++) await sleep(100);
  }
}
