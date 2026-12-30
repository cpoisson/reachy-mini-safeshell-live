// The 3D robot, from reachy-mini-safeshell-explained (robot.js and main.js), posed from the predicted frames.
import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";
import { GLTFLoader } from "three/addons/GLTFLoader.js";
import { toCreasedNormals } from "./vendor/utils/BufferGeometryUtils.js";

export const TEAL = 0x2fd6c3, AMBER = 0xffb03a, RED = 0xff5a4d;
const RATE = 50, WATCH = 4; // frames per second; mm under which a gap turns amber
const FAR = [720, -330, 340], SIDE = [70, 355, 205], BACK = [-110, -350, 215], FRONT = [360, 50, 185];
const VIEWS = { side_to_side_sway: FRONT, simple_nod: FRONT, amazed1: FRONT, lonely1: [360, 40, 190], fear1: SIDE, waiting: SIDE };
const LOOK = [470, -250, 260]; // with `look`: one view, then the camera belongs to the user
const row12 = (a) => new THREE.Matrix4().set(...a, 0, 0, 0, 1);
const still = (o) => { o.matrixAutoUpdate = false; return o; };
const Y = new THREE.Vector3(0, 1, 0), va = new THREE.Vector3(), vb = new THREE.Vector3();
const lerp = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);

/** The pose of a sequence at `t` seconds, for the head or the rods. */
function frameAt(F, part, t) {
  const x = Math.min(Math.max(t * RATE, 0), F.yaw.length - 1.001), i = Math.floor(x), f = { rod: F.rod[i], at: F[part === "head" ? "atHead" : "atRods"][i] };
  for (const k of ["head", "low", "top", "motors", "ant"]) f[k] = lerp(F[k][i], F[k][i + 1], x - i);
  f.yaw = F.yaw[i] + (F.yaw[i + 1] - F.yaw[i]) * (x - i);
  return f;
}

/** `above`: the robot stays above the card, also on a wide screen. `look`: another colour for the ghost, drawn as one clean surface behind the robot (the local demo). */
export async function createStage(canvas, card, look = null, above = false) {
  const [robot, gltf] = await Promise.all([fetch("data/robot.json").then((r) => r.json()), new GLTFLoader().loadAsync("data/robot.glb")]);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }), scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 10, 4000);
  camera.up.set(0, 0, 1); camera.position.fromArray(FAR);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 180, maxDistance: 1500 });
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a3c44, 1.9));
  const key = new THREE.DirectionalLight(0xfff2df, 2.2); key.position.set(400, -300, 700);
  const rim = new THREE.DirectionalLight(0x7fe9ff, 1.1); rim.position.set(-400, 300, 200);
  scene.add(key, rim);

  const geo = {};
  gltf.scene.traverse((o) => { if (o.isMesh) geo[o.name] = toCreasedNormals(o.geometry, 0.6); });
  const MAT = {
    light: new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2c3338, roughness: 0.45 }),
    shell: new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.6, transparent: true, side: THREE.DoubleSide }),
  };
  const body = new THREE.Group(), foot = new THREE.Group(); // the body turns on the foot
  scene.add(body, foot);
  const mesh = (name, mat, parent) => { if (geo[name]) { const m = new THREE.Mesh(geo[name], mat); parent.add(m); return m; } };
  for (const n of ["base", "inner"]) for (const k of ["light", "dark"]) mesh(`${n}_${k}`, MAT[k], n === "base" ? foot : body);
  mesh("shell_light", MAT.shell, body).renderOrder = 2;

  // A posed robot. The ghost, the original behind SafeShell, has a see-through head and rods only.
  function createRig(ghost) {
    const group = new THREE.Group(), head = still(new THREE.Group()); body.add(group); group.add(head);
    const g = ghost && (look ? new THREE.MeshStandardMaterial({ color: look, emissive: look, emissiveIntensity: 0.35, roughness: 0.7, transparent: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })
      : new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.16, depthWrite: false }));
    if (ghost && look) { // its depth first, so that only the nearest surface shows
      const depth = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
      for (const k of ["light", "dark"]) { const m = mesh(`head_${k}`, depth, head); if (m) m.renderOrder = -1; }
    }
    for (const k of ["light", "dark"]) mesh(`head_${k}`, g || MAT[k], head);
    const ants = ["right", "left"].map((s) => {
      const p = still(new THREE.Group()), a = new THREE.Group();
      p.matrix.copy(row12(robot.antennas[s])); p.add(a); head.add(p);
      for (const k of ["light", "dark"]) mesh(`${s}antenna_${k}`, g || MAT[k], a);
      return a;
    });
    const rods = Array.from({ length: 6 }, () => {
      const mat = ghost ? new THREE.MeshBasicMaterial({ color: look ?? RED, transparent: true, opacity: 0.45 }) : new THREE.MeshStandardMaterial({ color: 0xc9d2d4, roughness: 0.35, metalness: 0.3 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 1, 14), mat); group.add(m); return m;
    });
    const balls = ghost ? [] : Array.from({ length: 12 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 10), MAT.dark); group.add(m); return m; });
    const horns = ghost ? [] : robot.horns.map((T) => { const p = still(new THREE.Group()), h = new THREE.Group(); p.matrix.copy(row12(T)); p.add(h); group.add(p); mesh("horn_dark", MAT.dark, h); return h; });
    const fade = (a) => { // 0 to 1, with `look` only
      group.visible = a > 0.02; g.opacity = 0.3 * a;
      for (const m of rods) m.material.opacity = 0.35 * a;
    };
    return { group, fade, pose(f, colour = null) { // colour: of the rod nearest the rim, or null
      head.matrix.copy(row12(f.head)); head.matrix.elements[14] += robot.headZ; head.matrixWorldNeedsUpdate = true;
      ants.forEach((a, i) => (a.rotation.z = -f.ant[i])); // the robot turns opposite to the URDF joint
      rods.forEach((m, i) => {
        va.fromArray(f.low, 3 * i); vb.fromArray(f.top, 3 * i);
        m.position.copy(va).add(vb).multiplyScalar(0.5); m.scale.y = va.distanceTo(vb);
        m.quaternion.setFromUnitVectors(Y, vb.clone().sub(va).normalize());
        if (ghost) return;
        balls[2 * i].position.copy(va); balls[2 * i + 1].position.copy(vb);
        const c = i === f.rod ? colour : null;
        m.material.color.setHex(c ?? 0xc9d2d4); m.material.emissive.setHex(c ?? 0); m.material.emissiveIntensity = 0.6;
      });
      horns.forEach((h, i) => (h.rotation.z = f.motors[i]));
    } };
  }
  const rig = createRig(false), ghost = createRig(true);
  const spark = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: RED, transparent: true, depthTest: false }));
  spark.renderOrder = 9; body.add(spark);

  // The robot is centred in what the card leaves free: beside it on a wide screen, above it otherwise.
  const side = matchMedia("(min-width:900px),(orientation:landscape) and (max-height:500px)");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, pos = new THREE.Vector3(), aim = new THREE.Vector3();
  let fly = true, own = false, covered = 0, shell = 1, turn = 1, shown = "";
  function resize() {
    const wide = !above && side.matches, now = wide ? 0 : card.offsetHeight / innerHeight, size = `${innerWidth} ${innerHeight}`;
    if (look && size === screen && Math.abs(now - covered) < 0.08) return; // a longer message must not move the view
    screen = size;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; covered = now;
    camera.setViewOffset(innerWidth, innerHeight, wide ? (innerWidth - card.offsetLeft) / 2 : 0, wide ? -20 : innerHeight * Math.max(0, covered / 2 - 0.03), innerWidth, innerHeight);
    fly = !own;
  }
  let screen = "";
  addEventListener("resize", resize); new ResizeObserver(resize).observe(card);
  controls.addEventListener("start", () => { fly = false; own = !!look; });

  /** Draw one moment. `gap`: mm of the part shown, now. Returns its colour. */
  function draw({ id, frames, version, part, close, t, gap, dt, apart = 1 }) {
    const k = calm ? 1 : 1 - Math.exp(-dt * 3.2), f = frameAt(frames[version], part, t), view = `${id} ${part} ${close}`;
    if (view !== shown) { if (!look) fly = true; shown = view; }
    const colour = gap < 0 ? RED : gap < WATCH ? AMBER : TEAL;
    turn += ((close && !look ? 0 : 1) - turn) * k; body.rotation.z = f.yaw * turn; // close up, the view stays with the body
    rig.pose(f, close && part === "rods" && gap < 7 ? colour : null);
    ghost.group.visible = (close || !!look) && version === "safeshell";
    if (look && ghost.group.visible) ghost.fade(apart);
    if (ghost.group.visible) ghost.pose(frameAt(frames.original, part, t + (frames.start.original - frames.start.safeshell) / RATE));
    spark.visible = close && gap < WATCH; spark.position.fromArray(f.at); spark.scale.setScalar(gap < 0 ? 5 : 2.2); spark.material.color.setHex(colour);
    shell += ((close ? 0.18 : 1) - shell) * k; MAT.shell.opacity = shell; MAT.shell.depthWrite = shell > 0.9;
    if (fly && look) { // placed at once
      const tall = innerHeight > innerWidth; fly = false;
      controls.target.set(0, 0, 165); camera.position.fromArray(LOOK).sub(controls.target).multiplyScalar(Math.max(tall ? 1.5 : 1.1, 0.72 / (1 - covered))).add(controls.target);
    }
    if (fly) {
      const tall = innerHeight > innerWidth, zoom = close ? Math.max(tall ? 1.75 : 1.25, 0.72 / (1 - covered)) : Math.max(tall ? 1.6 : 1.05, 0.72 / (1 - covered));
      aim.set(0, 0, close ? 150 : 172); pos.fromArray(close ? VIEWS[id] ?? BACK : FAR).sub(aim).multiplyScalar(zoom).add(aim);
      camera.position.lerp(pos, k); controls.target.lerp(aim, k);
      if (camera.position.distanceTo(pos) < 0.5) fly = false;
    }
    controls.update(); renderer.render(scene, camera);
    return colour;
  }
  return { draw, camera };
}
