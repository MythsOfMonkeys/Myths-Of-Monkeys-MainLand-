import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';

/* ==================================================================
   SECTOR 4 — "A Helpless Monkey" — 3-player WebXR co-op horror
   Three.js + PeerJS (WebRTC).  Runs on desktop and Meta Quest Browser.
   ================================================================== */

/* ---------------------------- CONFIG ---------------------------- */
const PEER_PREFIX = 'sector4-monkey-';
const CODE_ALPHABET = 'BCDFGHJKLMNPRSTVWXYZ'; // 20 unambiguous letters
const JOIN_TEXT = 'A Helpless Monkey has joined the game.';
const DEATH_TEXT = 'Monkey, no more.';
const SEND_INTERVAL = 1 / 12;   // network tick (12 Hz)
const EYE = 1.6;                // desktop eye height
const FLASH_INTENSITY = 45;
const PLAY_LIMIT = 68.5;        // playable half-size of the map (map is 140 x 140 m)

const LORE = [
  { title: 'Orientation Memo', text: `Welcome to Sector 4, Frank and Greg. Your job is simple: feed, monitor, and record the five test monkeys—Jake, Cassie, Tom, Ron, and Danny. Do not enter the enclosures after lights out.` },
  { title: "Greg's Log (Day 3)", text: `The new nutrient paste the lab sent down smells like rusted metal, but the monkeys love it. Danny finished his bowl in ten seconds flat, though Ron just stared at his reflection in the glass.` },
  { title: 'Behavioral Report', text: `Tom and Cassie have stopped playing together. They spend hours huddled in the back corner of the habitat, shivering and staring up at the security cameras.` },
  { title: "Frank's Sticky Note", text: `Greg, did you move Jake last night? His cage door was bent open from the inside, and I found black footprints leading toward the woods.` },
  { title: 'Lab Warning', text: `URGENT: Batch #09 of the synthetic fruit paste is contaminated. Quarantine all five subjects immediately. Prolonged exposure causes severe muscle mutation and extreme aggression.` },
  { title: 'Torn Journal Page', text: `Cassie and Tom are gone. I found their collars snapped in half near the old watchtower, covered in dark sludge. Danny is hiding in the vents and won't come out for anyone.` },
  { title: "Greg's Final Note", text: `Frank, if you find this, get out of the sector now. Ron broke out of containment. He isn't a normal monkey anymore—his eyes are glowing in the dark and he's hunting the others.` },
  { title: 'Emergency Broadcast Transcript', text: `All Sector 4 personnel have been evacuated. Four test subjects are unaccounted for. One surviving subject remains active in the perimeter. Do not make noise.` },
  { title: 'Scratched Warning', text: `I saw Danny by the creek, or what was left of him. Ron dragged him into the fog. Greg went toward the main gate with a flashlight to call for help, and I heard him scream.` },
  { title: "Frank's Realization", text: `There is no rescue team coming. Jake, Cassie, Tom, and Danny are gone, and Greg is missing in the dark. He's right behind me. Collect the rest of the logs and run.` },
];

// Ron's behaviour per difficulty (speeds in metres/second)
const PROFILES = {
  easy:   { label: 'Easy',            speed: 3.0, wander: 1.7, always: false, sound: false,
            desc: 'Ron wanders randomly and only chases what he can see.' },
  simple: { label: 'Simple (Medium)', speed: 3.5, wander: 2.0, always: true,  sound: false,
            desc: 'Ron always knows where you are and moves at a moderate speed.' },
  hard:   { label: 'Hard',            speed: 5.0, wander: 2.4, always: true,  sound: true,
            desc: 'Ron is very fast, always knows where you are, and hears footsteps.' },
};
const TIMES = ['day', 'dusk', 'night'];
const TIME_LABELS = { day: 'Day', dusk: 'Dusk', night: 'Night' };
const SLOT_NAMES = ['Frank', 'Helper Monkey', 'Helper Monkey'];
const SLOT_COLORS = [0x9b6a3a, 0xc29a5b, 0x7a5238];

const NOTE_POS = [
  [-20, 48], [28, 32], [-38, 16], [56, -10], [-8, -26],
  [-46, -18], [16, -34], [44, -48], [-54, -44], [0, -60],
];
// decorative dead monkeys (same model as everyone else)
const DECOR_BODIES = [
  { color: 0xd2a46a, x: -55, z: 18,  yaw: 0.6 },   // Danny, by the creek
  { color: 0xe3b8c4, x: -42, z: -16, yaw: 2.1 },   // Cassie, near the watchtower
  { color: 0x6d5a4a, x: -49, z: -17, yaw: 4.0 },   // Tom, near the watchtower
  { color: 0x5b4a3a, x: 34,  z: -30, yaw: 1.2 },   // Jake, by the woods
];
const SPAWN_Z = 62;
const spawnPos = (slot) => ({ x: -2 + slot * 2, z: SPAWN_Z });

/* ---------------------------- HELPERS --------------------------- */
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, E3 = THREE.Euler;
const _e = new E3(), _s = new V3();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function angDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
const worldRand = mulberry32(1337);

/* ----------------------- RENDERER / SCENE ----------------------- */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 330);
const dolly = new THREE.Group();          // the "player rig": move/rotate this
dolly.add(camera);
scene.add(dolly);
camera.position.set(0, EYE, 0);

const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
const sun = new THREE.DirectionalLight(0xffffff, 1);
scene.add(hemi, sun, sun.target);

const lam = (c, extra) => new THREE.MeshLambertMaterial(Object.assign({ color: c, flatShading: true }, extra));

/* ------------------------- TIME OF DAY -------------------------- */
const TOD = {
  day:   { bg: 0x9fc4e8, fog: () => new THREE.Fog(0x9fc4e8, 40, 190),
           hemi: [0xdcecff, 0x55663a, 2.6], sun: [0xfff1d6, 3.2, [30, 60, 20]] },
  dusk:  { bg: 0x3a1f12, fog: () => new THREE.Fog(0x3a1f12, 8, 95),
           hemi: [0xff9a5a, 0x2a1a10, 1.1], sun: [0xff7a30, 1.5, [-40, 10, -30]] },
  night: { bg: 0x000000, fog: () => new THREE.FogExp2(0x010102, 0.075),
           hemi: [0x0a0a18, 0x000000, 0.05], sun: [0x000000, 0, [0, 50, 0]] },
};
function applyTimeOfDay() {
  const t = TOD[settings.tod];
  scene.background = new THREE.Color(t.bg);
  scene.fog = t.fog();
  hemi.color.set(t.hemi[0]); hemi.groundColor.set(t.hemi[1]); hemi.intensity = t.hemi[2];
  sun.color.set(t.sun[0]); sun.intensity = t.sun[1]; sun.position.set(...t.sun[2]);
  audio.setMood(settings.tod);
}

/* ------------------------ MONKEY MODELS ------------------------- */
// One model for everybody: players, Ron (recoloured, red eyes, bigger) and dead bodies.
function makeHead(color, o = {}) {
  const g = new THREE.Group();
  const M = o.basic
    ? (c) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, depthWrite: false, fog: false })
    : (c) => lam(c);
  const B = (c) => new THREE.MeshBasicMaterial({ color: c, depthTest: !o.basic, depthWrite: !o.basic, fog: !o.basic });
  const skin = M(color), face = M(o.ron ? 0x4a3636 : 0xe0bd94);
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), skin));
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.085, 7, 5), face);
  muzzle.scale.set(1.1, 0.8, 1); muzzle.position.set(0, -0.05, -0.14); g.add(muzzle);
  const patch = new THREE.Mesh(new THREE.SphereGeometry(0.12, 7, 5), face);
  patch.scale.set(1.1, 0.9, 0.5); patch.position.set(0, 0.02, -0.12); g.add(patch);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 5), face);
    ear.position.set(s * 0.18, 0.02, 0); g.add(ear);
    if (o.ron) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 4), B(0xff1010));
      eye.position.set(s * 0.068, 0.04, -0.168); g.add(eye);
    } else {
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 4), B(0xffffff));
      w.position.set(s * 0.065, 0.04, -0.165); g.add(w);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.018, 5, 4), B(0x111111));
      p.position.set(s * 0.065, 0.04, -0.198); g.add(p);
    }
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.011, 4, 3), B(0x111111));
    nostril.position.set(s * 0.016, -0.04, -0.225); g.add(nostril);
  }
  if (o.ron) {
    for (let i = -2; i <= 2; i++) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 4), B(0xeeeeee));
      tooth.rotation.x = Math.PI; tooth.position.set(i * 0.022, -0.105, -0.19); g.add(tooth);
    }
  }
  if (o.basic) g.traverse((m) => { m.renderOrder = 1001; });
  return g;
}

function makeLower(color) {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.75, 0.28), lam(color));
  torso.position.y = 1.05; g.add(torso);
  const belly = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.45, 0.05), lam(0xe0bd94));
  belly.position.set(0, 1.0, -0.14); g.add(belly);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.02, 0.8, 5), lam(color));
  tail.position.set(0, 0.85, 0.35); tail.rotation.x = 0.9; g.add(tail);
  g.userData.legs = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.12, 0.72, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.16), lam(color));
    leg.position.y = -0.36; pivot.add(leg); g.add(pivot); g.userData.legs.push(pivot);
  }
  return g;
}
function makeArm(color, side) {
  const pivot = new THREE.Group(); pivot.position.set(side * 0.3, 1.38, 0);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.65, 0.12), lam(color));
  arm.position.y = -0.32; pivot.add(arm);
  return pivot;
}
function makeHand(color) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 7, 5), lam(color));
  m.userData.isHand = true; g.add(m);
  return g;
}
function setHandColor(hand, color) { hand.traverse((o) => { if (o.userData.isHand) o.material.color.set(color); }); }

function makeMonkey(color, o = {}) {
  const root = new THREE.Group();
  const head = makeHead(color, o); head.position.set(0, EYE, 0); root.add(head);
  const lower = makeLower(color); root.add(lower);
  const armL = makeArm(color, -1), armR = makeArm(color, 1);
  root.add(armL, armR);
  root.userData = { head, armL, armR, legs: lower.userData.legs };
  return root;
}

function makeFlashlight() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.2, 8).rotateX(Math.PI / 2), lam(0x2a2a2a));
  body.position.z = -0.04; group.add(body);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.034, 8), new THREE.MeshBasicMaterial({ color: 0x333333 }));
  lens.position.z = -0.141; lens.rotation.y = Math.PI; group.add(lens);
  const spot = new THREE.SpotLight(0xfff0cc, 0, 38, 0.4, 0.55, 1.6);
  spot.position.set(0, 0, -0.1); spot.target.position.set(0, 0, -6);
  group.add(spot, spot.target);
  const beamGeo = new THREE.ConeGeometry(2.6, 10, 16, 1, true); beamGeo.translate(0, -5, 0); beamGeo.rotateX(Math.PI / 2);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
    color: 0xfff2c0, transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beam.position.z = -0.15; beam.visible = false; group.add(beam);
  return { group, spot, beam, lens, on: false };
}
function setFlash(f, on) {
  f.on = on; f.spot.intensity = on ? FLASH_INTENSITY : 0; // keep light count constant (no shader recompiles)
  f.beam.visible = on; f.lens.material.color.set(on ? 0xffffcc : 0x333333);
}
const flashes = [0, 1, 2].map(() => makeFlashlight());

/* ------------------------ COLLISION DATA ------------------------ */
const circles = [];   // {x,z,r}
const boxes = [];     // {x0,z0,x1,z1,active}

function resolve(p, r) {
  for (const c of circles) {
    const dx = p.x - c.x, dz = p.z - c.z, rr = c.r + r, d2 = dx * dx + dz * dz;
    if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.0001; p.x = c.x + dx / d * rr; p.z = c.z + dz / d * rr; }
  }
  for (const b of boxes) {
    if (!b.active) continue;
    const x0 = b.x0 - r, x1 = b.x1 + r, z0 = b.z0 - r, z1 = b.z1 + r;
    if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1) {
      const l = p.x - x0, rt = x1 - p.x, t = p.z - z0, bt = z1 - p.z, m = Math.min(l, rt, t, bt);
      if (m === l) p.x = x0; else if (m === rt) p.x = x1; else if (m === t) p.z = z0; else p.z = z1;
    }
  }
  p.x = clamp(p.x, -PLAY_LIMIT, PLAY_LIMIT); p.z = clamp(p.z, -PLAY_LIMIT, PLAY_LIMIT);
}
function blockedAt(x, z, r) {
  for (const c of circles) { const rr = c.r + r; if ((x - c.x) ** 2 + (z - c.z) ** 2 < rr * rr) return true; }
  for (const b of boxes) { if (b.active && x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return true; }
  return false;
}
function lineClear(ax, az, bx, bz, r = 0.45, onlyBoxes = false) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.8));
  for (let i = 1; i < n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    if (onlyBoxes) { for (const b of boxes) if (b.active && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return false; }
    else if (blockedAt(x, z, r)) return false;
  }
  return true;
}

/* ------------------------------ WORLD --------------------------- */
// A big (140 x 140 m) Gorilla Tag-style forest: giant trees with treehouses, boulders,
// a rock arch, a canyon, a creek with bridges, gentle hills, plus the old Sector 4 buildings.
const HILLS = [
  { x: -35, z: 10,  r: 18, h: 3.5 },
  { x: 30,  z: -55, r: 16, h: 3.0 },
  { x: 50,  z: 45,  r: 14, h: 2.5 },
  { x: -26, z: -36, r: 14, h: 2.5 },
];
function groundHeight(x, z) {
  let h = 0;
  for (const k of HILLS) {
    const d = Math.hypot(x - k.x, z - k.z);
    if (d < k.r) h += k.h * 0.5 * (1 + Math.cos(Math.PI * d / k.r));
  }
  return h;
}

const noteMeshes = [];
const decorGroup = new THREE.Group(), bodiesGroup = new THREE.Group();
scene.add(decorGroup, bodiesGroup);
let barrier = null, barrierBox = null, beacon = null;
const GATE_Z = -66;

function addBuilding(cx, cz, w, d, h, color, roof) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h + 0.6, d), lam(color)); m.position.set(cx, (h - 0.6) / 2, cz); scene.add(m);
  if (roof) { const r = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.4, d + 0.6), lam(roof)); r.position.set(cx, h + 0.2, cz); scene.add(r); }
  const b = { x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, active: true };
  boxes.push(b); return b;
}

function placeBody(parent, color, x, z, yaw) {
  const y = groundHeight(x, z);
  const m = makeMonkey(color);
  m.rotation.order = 'YXZ'; m.rotation.set(-Math.PI / 2, yaw, 0); m.position.set(x, y + 0.16, z);
  m.userData.armL.rotation.z = 0.5; m.userData.armR.rotation.z = -0.4;
  parent.add(m);
  const blood = new THREE.Mesh(new THREE.CircleGeometry(0.95, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a0505 }));
  blood.position.set(x, y + 0.06, z); parent.add(blood);
}

function buildWorld() {
  // ---- terrain (hills baked into a vertex-coloured mesh) ----
  const gg = new THREE.PlaneGeometry(160, 160, 64, 64); gg.rotateX(-Math.PI / 2);
  const pos = gg.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const h = groundHeight(pos.getX(i), pos.getZ(i)); pos.setY(i, h);
    const s = 0.85 + worldRand() * 0.3, lift = h * 0.03;
    col[i * 3] = (0.2 + lift) * s; col[i * 3 + 1] = (0.5 + lift) * s; col[i * 3 + 2] = (0.18 + lift * 0.5) * s;
  }
  gg.setAttribute('color', new THREE.BufferAttribute(col, 3)); gg.computeVertexNormals();
  scene.add(new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

  // ---- main dirt road, spawn pad ----
  const road = new THREE.Mesh(new THREE.PlaneGeometry(5, 134).rotateX(-Math.PI / 2), lam(0x9a7b4f)); road.position.set(0, 0.04, -2); scene.add(road);
  const pad = new THREE.Mesh(new THREE.CircleGeometry(7, 20).rotateX(-Math.PI / 2), lam(0x8a6a3a)); pad.position.set(0, 0.06, SPAWN_Z); scene.add(pad);

  // ---- creek with two wooden bridges (walkable) ----
  const water = new THREE.Mesh(new THREE.PlaneGeometry(5, 150).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2d8be0, emissive: 0x0a2a4a }));
  water.position.set(-58, 0.05, 0); scene.add(water);
  for (const bz of [-12, 30]) { const br = new THREE.Mesh(new THREE.BoxGeometry(8, 0.25, 3.5), lam(0x9b6a3a)); br.position.set(-58, 0.14, bz); scene.add(br); }

  // ---- Sector 4 buildings ----
  addBuilding(-20, 40, 16, 11, 4.5, 0x6f8f98, 0x2f4a52);   // Lab / reception
  addBuilding(28, 22, 24, 14, 4, 0x9a8f7a, 0x4a4033);      // Test-monkey enclosures
  for (let i = 0; i < 7; i++) {                             // cage doors
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), new THREE.MeshBasicMaterial({ color: 0x0b0b0b }));
    door.position.set(18.5 + i * 3.2, 1.2, 29.02); scene.add(door);
  }
  addBuilding(-8, -18, 12, 9, 3.5, 0x7c8a8f, 0x2f3a3d);    // Ventilation building
  addBuilding(44, -40, 9, 9, 3.5, 0x8a6a4a, 0x3a2a1a);     // Storage shed
  addBuilding(-46, -24, 4, 4, 12, 0x6a4a2f, null);         // Old watchtower (legs)
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(7, 3, 7), lam(0x8a5a30)); cabin.position.set(-46, 13.5, -24); scene.add(cabin);
  const cabinRoof = new THREE.Mesh(new THREE.ConeGeometry(5.5, 2.5, 4), lam(0x3a6a8a)); cabinRoof.position.set(-46, 16.2, -24); cabinRoof.rotation.y = Math.PI / 4; scene.add(cabinRoof);
  addBuilding(-6.5, GATE_Z, 7, 6, 4.5, 0x6a6e72, 0x303338); // Gatehouse W
  addBuilding(6.5, GATE_Z, 7, 6, 4.5, 0x6a6e72, 0x303338);  // Gatehouse E

  // ---- the Great Tree hub + two treehouse huts ----
  const gt = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 30, 10).translate(0, 15, 0), lam(0x6b4423)); gt.position.set(12, 0, 2); scene.add(gt);
  [[0, 31, 0, 11], [5, 37, 2, 8], [-5, 27, -3, 8]].forEach((c) => {
    const k = new THREE.Mesh(new THREE.IcosahedronGeometry(c[3], 0), lam(0x2f9e44)); k.position.set(12 + c[0], c[1], 2 + c[2]); scene.add(k);
  });
  circles.push({ x: 12, z: 2, r: 3.7 });
  const deck = new THREE.Mesh(new THREE.RingGeometry(3.6, 9.5, 24).rotateX(-Math.PI / 2), lam(0xb07a45)); deck.position.set(12, 0.1, 2); scene.add(deck);
  addBuilding(22, -6, 7, 6, 4, 0xa0693a, 0x3a6a8a);        // treehouse hut A
  addBuilding(6.5, 13, 6, 6, 4, 0xb07a45, 0x8a3a3a);       // treehouse hut B

  // ---- canyon (two rock walls with a corridor between) ----
  addBuilding(50, -11, 4, 42, 7, 0x8a6d55, null);
  addBuilding(62, -11, 4, 42, 7, 0x7d6450, null);

  // ---- rock arch (walk through the gap) ----
  for (const px of [-45, -35]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.6, 7, 7).translate(0, 3.5, 0), lam(0x8a7d70)); p.position.set(px, groundHeight(px, -58), -58); scene.add(p);
    circles.push({ x: px, z: -58, r: 2.5 });
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(14, 1.8, 4.6), lam(0x7a6e62)); lintel.position.set(-40, 7.6, -58); scene.add(lintel);

  // ---- locked main gate (opens after the 10th note) ----
  barrier = new THREE.Mesh(new THREE.BoxGeometry(6, 1.4, 0.3), lam(0xd02a2a));
  barrier.position.set(0, 1.0, GATE_Z); scene.add(barrier);
  barrierBox = { x0: -3, x1: 3, z0: GATE_Z - 0.3, z1: GATE_Z + 0.3, active: true }; boxes.push(barrierBox);
  beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 40, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x33ff77, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beacon.position.set(0, 20, GATE_Z - 2); beacon.visible = false; scene.add(beacon);

  // ---- tall cliffs around the whole map ----
  const cliffMat = lam(0x6e6258);
  const cliff = (cx, cz, w, d) => { const f = new THREE.Mesh(new THREE.BoxGeometry(w, 9, d), cliffMat); f.position.set(cx, 4.5, cz); scene.add(f); };
  cliff(0, 70.5, 150, 4); cliff(-70.5, 0, 4, 150); cliff(70.5, 0, 4, 150);
  cliff(-37, -70.5, 68, 4); cliff(37, -70.5, 68, 4);

  // ---- trees: 12 giant trees + ~240 pines (instanced) ----
  const placed = [];
  const okTree = (x, z, gap) => {
    if (Math.abs(x) < 4.5) return false;
    if (Math.abs(x) < 10 && z > 50) return false;
    if (x < -53 && x > -63) return false;
    if (z < -58 && Math.abs(x) < 14) return false;
    if (Math.hypot(x - 12, z - 2) < 14) return false;
    if (Math.hypot(x + 40, z + 58) < 11) return false;
    for (const b of boxes) if (x > b.x0 - 3 && x < b.x1 + 3 && z > b.z0 - 3 && z < b.z1 + 3) return false;
    for (const n of NOTE_POS) if (Math.hypot(x - n[0], z - n[1]) < 3.5) return false;
    for (const d of DECOR_BODIES) if (Math.hypot(x - d.x, z - d.z) < 4) return false;
    for (const p of placed) if (Math.hypot(x - p[0], z - p[1]) < gap) return false;
    return true;
  };
  const giants = [];
  for (let tries = 0; tries < 2000 && giants.length < 12; tries++) {
    const x = (worldRand() * 2 - 1) * 62, z = (worldRand() * 2 - 1) * 62;
    if (okTree(x, z, 14)) { giants.push([x, z]); placed.push([x, z]); }
  }
  const greens = [0x2e8b3e, 0x3aa84a, 0x1f7a4a, 0x4cb85a];
  giants.forEach((g, i) => {
    const y = groundHeight(g[0], g[1]), s = 0.9 + worldRand() * 0.5;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.5 * s, 2.0 * s, 24 * s, 8).translate(0, 12 * s, 0), lam(0x6b4423));
    trunk.position.set(g[0], y, g[1]); scene.add(trunk);
    for (let k = 0; k < 3; k++) {
      const c = new THREE.Mesh(new THREE.IcosahedronGeometry((6.5 - k) * s, 0), lam(greens[(i + k) % 4]));
      c.position.set(g[0] + (k - 1) * 3 * s, y + (24 + k * 3) * s, g[1] + (k % 2 ? 2 : -2) * s); scene.add(c);
    }
    circles.push({ x: g[0], z: g[1], r: 1.9 * s });
  });

  const pines = [];
  for (let tries = 0; tries < 4000 && pines.length < 240; tries++) {
    const x = (worldRand() * 2 - 1) * 66, z = (worldRand() * 2 - 1) * 66;
    if (okTree(x, z, 3.4)) { pines.push([x, z]); placed.push([x, z]); }
  }
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.3, 2.6, 5).translate(0, 1.3, 0), lam(0x6b4423), pines.length);
  const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 4, 6).translate(0, 4.2, 0), lam(0xffffff), pines.length);
  const crowns2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1.25, 3, 6).translate(0, 6.2, 0), lam(0xffffff), pines.length);
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  pines.forEach((p, i) => {
    const s = 0.8 + worldRand() * 0.7;
    dummy.position.set(p[0], groundHeight(p[0], p[1]), p[1]); dummy.rotation.set(0, worldRand() * 6.28, 0); dummy.scale.set(s, s, s); dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix); crowns.setMatrixAt(i, dummy.matrix); crowns2.setMatrixAt(i, dummy.matrix);
    tint.setHex(greens[Math.floor(worldRand() * 4)]); crowns.setColorAt(i, tint); crowns2.setColorAt(i, tint);
    circles.push({ x: p[0], z: p[1], r: 0.5 });
  });
  scene.add(trunks, crowns, crowns2);

  // ---- boulders ----
  for (let i = 0, made = 0; i < 200 && made < 30; i++) {
    const x = (worldRand() * 2 - 1) * 64, z = (worldRand() * 2 - 1) * 64;
    if (Math.abs(x) < 5 || (x < -53 && x > -63) || blockedAt(x, z, 3)) continue;
    if (NOTE_POS.some((n) => Math.hypot(x - n[0], z - n[1]) < 4)) continue;
    if (z > 50 && Math.abs(x) < 12) continue;
    const s = 1.2 + worldRand() * 2.0;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), lam(worldRand() > 0.5 ? 0x7d8590 : 0x8a7a68));
    rock.position.set(x, groundHeight(x, z) + s * 0.45, z); rock.rotation.set(worldRand() * 3, worldRand() * 3, 0); scene.add(rock);
    circles.push({ x, z, r: s * 0.85 }); made++;
  }

  // ---- decorative bodies (same monkey model) ----
  for (const b of DECOR_BODIES) placeBody(decorGroup, b.color, b.x, b.z, b.yaw);

  // ---- collectible notes ----
  NOTE_POS.forEach((p) => {
    const g = new THREE.Group();
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.02, 0.42), new THREE.MeshBasicMaterial({ color: 0xfff4c0 }));
    paper.rotation.x = 0.5; g.add(paper);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.34, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.y = -1.05; g.add(ring);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3, 6, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    shaft.position.y = 0.4; g.add(shaft);
    g.userData.baseY = groundHeight(p[0], p[1]) + 1.1;
    g.position.set(p[0], g.userData.baseY, p[1]); scene.add(g); noteMeshes.push(g);
  });
}
/* ============================ STATE ============================= */
let phase = 'menu';        // 'menu' | 'lobby' | 'playing' | 'ended'
let screen = 'main';       // menu sub-screen: 'main' | 'join' | 'connecting'
const freshNet = () => ({ role: 'none', peer: null, conns: {}, conn: null, code: '' });
let net = freshNet();      // role: 'none' | 'solo' | 'host' | 'client'
let mySlot = 0;
const settings = { tod: 'day', diff: 'easy' };
const players = [0, 1, 2].map((slot) => ({ slot, present: false, alive: true, pose: null, speed: 0, lastX: 0, lastZ: 0, lastT: 0, hasLast: false }));
let notesGot = 0, gateOpen = false, ghost = false, endInfo = null, pitch = 0;
const noteDone = new Array(10).fill(false);
const pendingNote = new Set();
const isHost = () => net.role === 'host' || net.role === 'solo';

/* ============================= AUDIO ============================ */
// Everything is synthesised with WebAudio — no audio files needed.
const audio = (() => {
  let ctx = null, master = null, noiseBuf = null, ambient = null, mood = 'day';
  const env = (g, t, a, peak, d) => {
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  };
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain(); master.gain.value = 0.8; master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    startAmbient(); setMood(mood);
  }
  function startAmbient() {
    const g = ctx.createGain(); g.gain.value = 0; g.connect(master);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.connect(g);
    [55, 55.6, 82.4].forEach((f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); });
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 40; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    const wind = ctx.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.6;
    const wg = ctx.createGain(); wg.gain.value = 0; wind.connect(bp); bp.connect(wg); wg.connect(master); wind.start();
    const wl = ctx.createOscillator(); wl.frequency.value = 0.11; const wlg = ctx.createGain(); wlg.gain.value = 200; wl.connect(wlg); wlg.connect(bp.frequency); wl.start();
    ambient = { drone: g, wind: wg };
  }
  function setMood(m) {
    mood = m; if (!ctx || !ambient) return;
    const v = { day: [0.012, 0.05], dusk: [0.03, 0.04], night: [0.05, 0.03] }[m];
    ambient.drone.gain.setTargetAtTime(v[0], ctx.currentTime, 0.5);
    ambient.wind.gain.setTargetAtTime(v[1], ctx.currentTime, 0.5);
  }
  function tone(freq, t, dur, vol, type = 'sine') {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = freq;
    env(g, t, 0.01, vol, dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.1);
  }
  const api = {
    init, setMood,
    listener(p, f) {
      if (!ctx) return; const l = ctx.listener;
      if (l.positionX) {
        l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
        l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
      } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
    },
    click() { if (!ctx) return; tone(660, ctx.currentTime, 0.08, 0.15, 'square'); },
    chime() { if (!ctx) return; const t = ctx.currentTime; tone(880, t, 0.5, 0.25); tone(1320, t + 0.12, 0.7, 0.2); },
    roar() {
      if (!ctx) return; const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + 1.4);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const g = ctx.createGain(); env(g, t, 0.1, 0.5, 1.4); o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 1.7);
      const n = ctx.createBufferSource(); n.buffer = noiseBuf; const nb = ctx.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 300;
      const ng = ctx.createGain(); env(ng, t, 0.15, 0.25, 1.2); n.connect(nb); nb.connect(ng); ng.connect(master); n.start(t); n.stop(t + 1.6);
    },
    thump(x, y, z, vol) {
      if (!ctx) return; const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.18);
      const g = ctx.createGain(); env(g, t, 0.01, vol, 0.25);
      const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 3; p.rolloffFactor = 1.1;
      if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
      o.connect(g); g.connect(p); p.connect(master); o.start(t); o.stop(t + 0.4);
    },
    beat(vol) {
      if (!ctx) return; const t = ctx.currentTime;
      [0, 0.17].forEach((dt, i) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(62, t + dt); o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.12);
        const g = ctx.createGain(); env(g, t + dt, 0.01, vol * (i ? 0.7 : 1), 0.16); o.connect(g); g.connect(master); o.start(t + dt); o.stop(t + dt + 0.3);
      });
    },
    jumpscare() {
      if (!ctx) return; const t = ctx.currentTime;
      const n = ctx.createBufferSource(); n.buffer = noiseBuf; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 600;
      const ng = ctx.createGain(); env(ng, t, 0.01, 1.0, 1.4); n.connect(hp); hp.connect(ng); ng.connect(master); n.start(t); n.stop(t + 1.6);
      const ws = ctx.createWaveShaper(); const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) curve[i] = Math.tanh((i / 128 - 1) * 6); ws.curve = curve; ws.connect(master);
      [880, 1175, 1760].forEach((f) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.35, t + 1.3);
        const g = ctx.createGain(); env(g, t, 0.01, 0.35, 1.3); o.connect(g); g.connect(ws); o.start(t); o.stop(t + 1.5);
      });
      const b = ctx.createOscillator(); b.type = 'sine'; b.frequency.setValueAtTime(70, t); b.frequency.exponentialRampToValueAtTime(28, t + 0.7);
      const bg = ctx.createGain(); env(bg, t, 0.005, 1.0, 0.8); b.connect(bg); bg.connect(master); b.start(t); b.stop(t + 1);
    },
  };
  return api;
})();

/* ============================== HUD ============================= */
// A head-locked canvas texture (works the same on desktop and in VR).
const hud = (() => {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 512;
  const c = canvas.getContext('2d'), tex = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  mesh.position.set(0, 0, -1.5); mesh.renderOrder = 999; camera.add(mesh);
  const st = { queue: [], msg: null, msgT: 0, gap: 0, cards: [], card: null, cardT: 0, bigText: null, bigT: 0, status: '', dirty: true };

  function wrap(text, maxW) {
    const words = text.split(' '), lines = []; let line = '';
    for (const w of words) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
    if (line) lines.push(line); return lines;
  }
  function draw() {
    c.clearRect(0, 0, 1024, 512);
    c.textBaseline = 'middle';
    if (st.status) { c.font = 'bold 30px system-ui, Arial'; c.textAlign = 'left'; c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(20, 14, c.measureText(st.status).width + 28, 46); c.fillStyle = '#ffe9a8'; c.fillText(st.status, 34, 38); }
    if (st.msg) {
      c.font = 'bold 40px system-ui, Arial'; const w = c.measureText(st.msg).width + 60;
      c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(512 - w / 2, 70, w, 70);
      c.textAlign = 'center'; c.fillStyle = '#fff'; c.shadowColor = '#a00'; c.shadowBlur = 12; c.fillText(st.msg, 512, 105); c.shadowBlur = 0;
    }
    if (st.bigText) {
      c.font = 'bold 96px system-ui, Arial'; c.textAlign = 'center'; c.shadowColor = '#000'; c.shadowBlur = 18;
      c.fillStyle = '#d01818'; c.fillText(st.bigText, 512, 230); c.shadowBlur = 0;
    }
    if (st.card) {
      const k = st.card; c.fillStyle = 'rgba(8,6,6,0.88)'; c.fillRect(100, 250, 824, 236);
      c.strokeStyle = '#8a6a22'; c.lineWidth = 4; c.strokeRect(100, 250, 824, 236);
      c.textAlign = 'left'; c.font = 'bold 30px system-ui, Arial'; c.fillStyle = '#f2c14e'; c.fillText(`${k.n}/10  ·  ${k.title}`, 124, 282);
      c.font = '27px system-ui, Arial'; c.fillStyle = '#f4f0e6';
      wrap(k.text, 776).slice(0, 6).forEach((l, i) => c.fillText(l, 124, 325 + i * 34));
    }
    tex.needsUpdate = true; st.dirty = false;
  }
  return {
    say(t) { st.queue.push(t); },
    card(i, n) { st.cards.push({ title: LORE[i].title, text: LORE[i].text, n }); if (st.card) st.cardT = Math.min(st.cardT, 5); },
    big(t, d) { st.bigText = t; st.bigT = d; st.dirty = true; },
    clear() { st.queue.length = 0; st.msg = null; st.cards.length = 0; st.card = null; st.bigText = null; st.dirty = true; },
    update(dt) {
      let status = '';
      if (phase === 'playing') status = `Notes ${notesGot}/10` + (ghost ? '   ·   GHOST' : '') + (gateOpen ? '   ·   GATE OPEN' : '');
      if (status !== st.status) { st.status = status; st.dirty = true; }
      if (st.msg) { st.msgT -= dt; if (st.msgT <= 0) { st.msg = null; st.gap = 0.25; st.dirty = true; } }
      else if (st.gap > 0) st.gap -= dt;
      else if (st.queue.length) { st.msg = st.queue.shift(); st.msgT = 2.6; st.dirty = true; }
      if (st.card) { st.cardT -= dt; if (st.cardT <= 0) { st.card = null; st.dirty = true; } }
      if (!st.card && st.cards.length) { st.card = st.cards.shift(); st.cardT = 14; st.dirty = true; }
      if (st.bigText) { st.bigT -= dt; if (st.bigT <= 0) { st.bigText = null; st.dirty = true; } }
      if (st.dirty) draw();
    },
  };
})();

/* ========================== JUMPSCARE FX ========================= */
const jump = (() => {
  const group = new THREE.Group(); group.visible = false; camera.add(group);
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(6, 6),
    new THREE.MeshBasicMaterial({ color: 0xaa0000, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  flash.position.z = -0.45; flash.renderOrder = 1000; group.add(flash);
  const face = makeHead(0x2a1717, { ron: true, basic: true }); face.position.set(0, 0, -0.9); face.scale.setScalar(2.2); group.add(face);
  let t = -1;
  return {
    start() { t = 0; group.visible = true; audio.jumpscare(); hud.big(DEATH_TEXT, 3.6); },
    update(dt) {
      if (t < 0) return; t += dt;
      if (t > 2.4) { t = -1; group.visible = false; return; }
      flash.material.opacity = t < 0.7 ? (Math.sin(t * 90) > 0 ? 0.95 : 0.25) : Math.max(0, 0.7 - (t - 0.7) * 0.45);
      face.visible = t < 1.9;
      face.position.set((Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.06, -0.9 + Math.min(0.25, t * 0.5));
    },
  };
})();

/* ===================== MENU / LOBBY PANEL (3D UI) ===================== */
// One canvas UI used on desktop (mouse) AND in VR (controller ray + trigger).
const ui = { canvas: document.createElement('canvas'), buttons: [], hover: -1, hoverC: [-1, -1], code: '', msg: '' };
ui.canvas.width = 1024; ui.canvas.height = 768;
ui.c = ui.canvas.getContext('2d');
ui.tex = new THREE.CanvasTexture(ui.canvas);
const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.5),
  new THREE.MeshBasicMaterial({ map: ui.tex, transparent: true, fog: false }));
panel.renderOrder = 5; scene.add(panel);

function rrect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function txt(c, s, x, y, size, color = '#fff', align = 'center', weight = 'bold') {
  c.font = `${weight} ${size}px system-ui, Arial, sans-serif`; c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(s, x, y);
}
function setMenuMsg(t) { ui.msg = t; drawPanel(); }

function drawPanel() {
  const c = ui.c; ui.buttons = []; c.clearRect(0, 0, 1024, 768);
  rrect(c, 8, 8, 1008, 752, 28); c.fillStyle = 'rgba(8,6,8,0.93)'; c.fill(); c.lineWidth = 6; c.strokeStyle = '#8a1515'; c.stroke();
  const btn = (x, y, w, h, label, fn, o = {}) => {
    const idx = ui.buttons.length, en = o.enabled !== false;
    const hov = en && (ui.hover === idx || ui.hoverC[0] === idx || ui.hoverC[1] === idx);
    rrect(c, x, y, w, h, 16);
    c.fillStyle = !en ? '#262626' : o.selected ? '#a31818' : hov ? '#5a2a2a' : '#3a1c1c'; c.fill();
    c.lineWidth = o.selected ? 5 : 3; c.strokeStyle = o.selected ? '#ffb0b0' : hov ? '#ff8080' : '#6a3a3a'; c.stroke();
    txt(c, label, x + w / 2, y + h / 2, o.size || 36, en ? '#fff' : '#777');
    ui.buttons.push({ x, y, w, h, fn, enabled: en });
  };

  if (phase === 'menu' && screen === 'main') {
    txt(c, 'SECTOR 4', 512, 105, 100, '#d83030');
    txt(c, 'A  H E L P L E S S   M O N K E Y', 512, 185, 30, '#aaa');
    btn(162, 245, 700, 100, 'Solo / Offline', doSolo);
    btn(162, 370, 700, 100, 'Host Online Room', () => hostOnline(0));
    btn(162, 495, 700, 100, 'Join Online Room', () => { ui.code = ''; ui.msg = ''; screen = 'join'; drawPanel(); });
    txt(c, ui.msg, 512, 645, 28, '#ffcc66');
    txt(c, 'Quest: left stick move · right stick turn · trigger = flashlight · point + trigger to click', 512, 705, 20, '#888', 'center', 'normal');
    txt(c, 'Desktop: WASD move · mouse look (click) · Shift run · F flashlight', 512, 733, 20, '#888', 'center', 'normal');
  } else if (phase === 'menu' && screen === 'join') {
    txt(c, 'ENTER ROOM CODE', 512, 60, 54, '#d83030');
    txt(c, ui.code.padEnd(4, '_').split('').join('   '), 512, 140, 84, '#fff');
    const cw = 150, ch = 78, gap = 14, x0 = 109, y0 = 205;
    CODE_ALPHABET.split('').forEach((L, i) => {
      const col = i % 5, row = Math.floor(i / 5);
      btn(x0 + col * (cw + gap), y0 + row * (ch + gap), cw, ch, L, () => { if (ui.code.length < 4) { ui.code += L; drawPanel(); } }, { enabled: ui.code.length < 4 });
    });
    btn(109, 600, 250, 90, 'Back', () => { screen = 'main'; drawPanel(); });
    btn(387, 600, 250, 90, 'Delete', () => { ui.code = ui.code.slice(0, -1); drawPanel(); });
    btn(665, 600, 250, 90, 'Join', () => joinOnline(ui.code), { enabled: ui.code.length === 4 });
    txt(c, ui.msg, 512, 725, 26, '#ffcc66');
  } else if (phase === 'menu' && screen === 'connecting') {
    txt(c, 'Connecting…', 512, 320, 70, '#fff');
    txt(c, 'Talking to the matchmaking server', 512, 400, 28, '#aaa', 'center', 'normal');
    btn(312, 520, 400, 100, 'Cancel', leaveRoom);
  } else if (phase === 'lobby') {
    const online = net.role !== 'solo', host = isHost();
    txt(c, online ? `ROOM  ${net.code}` : 'SOLO  MODE', 512, 55, 56, '#d83030');
    txt(c, online ? 'Share this code with up to 2 friends (3 monkeys max)' : 'Offline test mode', 512, 105, 24, '#aaa', 'center', 'normal');
    for (let i = 0; i < 3; i++) {
      const p = players[i], y = 150 + i * 46;
      c.fillStyle = p.present ? '#' + SLOT_COLORS[i].toString(16).padStart(6, '0') : '#333';
      c.beginPath(); c.arc(130, y, 14, 0, 6.3); c.fill();
      const name = p.present ? `${SLOT_NAMES[i]}${i === mySlot ? '  (you)' : ''}${i === 0 ? '  · host' : ''}` : 'Waiting for a monkey…';
      txt(c, name, 165, y, 30, p.present ? '#fff' : '#666', 'left', p.present ? 'bold' : 'normal');
    }
    txt(c, 'TIME OF DAY' + (host ? '' : '  (host chooses)'), 512, 318, 24, '#ccc');
    TIMES.forEach((t, i) => btn(42 + i * 320, 335, 300, 70, TIME_LABELS[t], () => hostSet({ tod: t }), { selected: settings.tod === t, enabled: host }));
    txt(c, 'DIFFICULTY' + (host ? '' : '  (host chooses)'), 512, 448, 24, '#ccc');
    Object.keys(PROFILES).forEach((d, i) => btn(42 + i * 320, 465, 300, 70, PROFILES[d].label, () => hostSet({ diff: d }), { selected: settings.diff === d, enabled: host, size: d === 'simple' ? 30 : 36 }));
    txt(c, PROFILES[settings.diff].desc, 512, 570, 24, '#ddd', 'center', 'normal');
    btn(42, 625, 300, 100, 'Leave', leaveRoom);
    if (host) btn(362, 625, 620, 100, 'START ROUND', startRound, { size: 44 });
    else txt(c, 'Waiting for the host to start…', 672, 675, 32, '#aaa', 'center', 'normal');
  } else if (phase === 'ended') {
    const win = endInfo && endInfo.win;
    txt(c, win ? 'YOU ESCAPED' : DEATH_TEXT, 512, 150, win ? 90 : 100, win ? '#44dd77' : '#d01818');
    txt(c, win ? 'The gate was open and Ron was left behind… for now.' : 'Ron got everyone.', 512, 260, 30, '#ccc', 'center', 'normal');
    txt(c, `Notes found: ${notesGot}/10`, 512, 330, 34, '#f2c14e');
    if (isHost()) btn(212, 430, 600, 100, 'Back to Lobby', () => emit({ t: 'lobby' }));
    else txt(c, 'Waiting for the host…', 512, 480, 32, '#aaa', 'center', 'normal');
    btn(312, 570, 400, 90, 'Leave', leaveRoom);
  }
  ui.tex.needsUpdate = true;
}
function pickPanel(uv) {
  const x = uv.x * 1024, y = (1 - uv.y) * 768;
  for (let i = 0; i < ui.buttons.length; i++) {
    const b = ui.buttons[i];
    if (b.enabled && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return i;
  }
  return -1;
}
function setHover(m, c0, c1) {
  if (ui.hover !== m || ui.hoverC[0] !== c0 || ui.hoverC[1] !== c1) { ui.hover = m; ui.hoverC = [c0, c1]; drawPanel(); }
}
function clickButton(i) { const b = ui.buttons[i]; if (b && b.enabled) { audio.init(); audio.click(); b.fn(); } }
const panelVisible = () => phase !== 'playing';

/* ============================ AVATARS =========================== */
const avatars = [0, 1, 2].map((slot) => {
  const color = SLOT_COLORS[slot];
  const a = { slot, root: new THREE.Group(), head: makeHead(color), lower: makeLower(color), handL: makeHand(color), handR: makeHand(color),
    hp: new V3(), hq: new Q4(), lp: new V3(), lq: new Q4(), rp: new V3(), rq: new Q4(), init: false };
  a.root.add(a.head, a.lower, a.handL, a.handR); a.root.visible = false; scene.add(a.root);
  return a;
});
const _v1 = new V3(), _q1 = new Q4();
function updateAvatars(dt) {
  const k = 1 - Math.exp(-14 * dt);
  for (const a of avatars) {
    const p = players[a.slot];
    const show = a.slot !== mySlot && p.present && p.pose && (p.alive || phase !== 'playing');
    a.root.visible = !!show;
    if (!show) { a.init = false; continue; }
    const s = p.pose;
    const set = (pos, quat, o) => {
      _v1.set(s[o], s[o + 1], s[o + 2]); _q1.set(s[o + 3], s[o + 4], s[o + 5], s[o + 6]);
      if (!a.init) { pos.copy(_v1); quat.copy(_q1); } else { pos.lerp(_v1, k); quat.slerp(_q1, k); }
    };
    set(a.hp, a.hq, 0); set(a.lp, a.lq, 7); set(a.rp, a.rq, 14); a.init = true;
    a.head.position.copy(a.hp); a.head.quaternion.copy(a.hq);
    _e.setFromQuaternion(a.hq, 'YXZ');
    a.lower.position.set(a.hp.x, Math.max(-0.6, a.hp.y - EYE), a.hp.z); a.lower.rotation.y = _e.y;
    a.handL.position.copy(a.lp); a.handL.quaternion.copy(a.lq);
    a.handR.position.copy(a.rp); a.handR.quaternion.copy(a.rq);
    const wantOn = !!s[21]; if (flashes[a.slot].on !== wantOn) setFlash(flashes[a.slot], wantOn);
  }
}

/* ============================ NETWORKING ======================== */
// Host-authoritative star topology over PeerJS (WebRTC data channels).
// Host simulates Ron + notes + deaths; clients send their pose; host broadcasts the world.
function newCode() { let s = ''; for (let i = 0; i < 4; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]; return s; }
function emit(msg) {   // authoritative events: broadcast to everyone (host) + apply locally
  if (net.role === 'host') for (const c of Object.values(net.conns)) if (c.open) c.send(msg);
  handle(msg);
}
function broadcastRoster() { emit({ t: 'roster', present: players.map((p) => p.present), settings: { tod: settings.tod, diff: settings.diff }, code: net.code }); }
function hostSet(patch) { if (!isHost()) return; Object.assign(settings, patch); emit({ t: 'settings', settings: { tod: settings.tod, diff: settings.diff } }); }
function slotOf(conn) { for (const [s, c] of Object.entries(net.conns)) if (c === conn) return +s; return undefined; }

function resetPlayers() { players.forEach((p) => { p.present = false; p.alive = true; p.pose = null; p.hasLast = false; p.speed = 0; }); }

function doSolo() {
  net = freshNet(); net.role = 'solo'; mySlot = 0; resetPlayers(); players[0].present = true;
  phase = 'lobby'; ui.msg = ''; applyTimeOfDay(); attachFlashlights(); placePanel(); drawPanel();
}

function hostOnline(attempt) {
  if (!window.Peer) { setMenuMsg('Online play needs PeerJS (check your internet connection).'); return; }
  const old = net; net = freshNet(); try { old.peer && old.peer.destroy(); } catch (e) { /* ignore */ }
  net.role = 'host'; screen = 'connecting'; phase = 'menu'; drawPanel();
  const code = newCode(), peer = new Peer(PEER_PREFIX + code, { debug: 1 });
  net.peer = peer;
  peer.on('open', () => {
    net.code = code; mySlot = 0; resetPlayers(); players[0].present = true;
    phase = 'lobby'; applyTimeOfDay(); attachFlashlights(); placePanel(); broadcastRoster(); drawPanel();
  });
  peer.on('connection', onIncoming);
  peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
  peer.on('error', (err) => {
    if (err.type === 'unavailable-id' && attempt < 5) { hostOnline(attempt + 1); return; }
    leaveRoom(); setMenuMsg('Network error: ' + err.type);
  });
}

function onIncoming(conn) {
  conn.on('open', () => {
    const free = [1, 2].find((s) => !players[s].present);
    if (free === undefined || phase !== 'lobby') {
      conn.send({ t: 'full', reason: phase === 'lobby' ? 'Room is full (3 monkeys max).' : 'A round is already in progress.' });
      setTimeout(() => { try { conn.close(); } catch (e) { /* ignore */ } }, 600); return;
    }
    net.conns[free] = conn; Object.assign(players[free], { present: true, alive: true, pose: null, hasLast: false });
    conn.send({ t: 'welcome', slot: free });
    emit({ t: 'msg', text: JOIN_TEXT });
    broadcastRoster();
  });
  conn.on('data', (m) => hostOnData(conn, m));
  conn.on('close', () => onConnClosed(conn));
}
function onConnClosed(conn) {
  const slot = slotOf(conn); if (slot === undefined) return;
  delete net.conns[slot]; players[slot].present = false; players[slot].pose = null;
  if (phase === 'playing') { players[slot].alive = false; checkAllDead(); }
  broadcastRoster();
}
function hostOnData(conn, m) {
  const slot = slotOf(conn); if (slot === undefined || !m) return;
  if (m.t === 'pose' && Array.isArray(m.p) && m.p.length === 22) {
    const p = players[slot], now = performance.now();
    if (p.hasLast) { const dt = (now - p.lastT) / 1000; if (dt > 0.02) p.speed += (Math.min(Math.hypot(m.p[0] - p.lastX, m.p[2] - p.lastZ) / dt, 8) - p.speed) * 0.4; }
    p.lastX = m.p[0]; p.lastZ = m.p[2]; p.lastT = now; p.hasLast = true; p.pose = m.p;
  } else if (m.t === 'note') tryCollect(m.i, slot);
}

function joinOnline(code) {
  if (!window.Peer) { setMenuMsg('Online play needs PeerJS (check your internet connection).'); return; }
  const old = net; net = freshNet(); try { old.peer && old.peer.destroy(); } catch (e) { /* ignore */ }
  net.role = 'client'; screen = 'connecting'; phase = 'menu'; drawPanel();
  const peer = new Peer({ debug: 1 }); net.peer = peer;
  let settled = false;
  const fail = (msg) => { if (settled) return; settled = true; leaveRoom(); setMenuMsg(msg); };
  const timer = setTimeout(() => fail('Could not reach that room (timed out).'), 12000);
  peer.on('open', () => {
    const conn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
    net.conn = conn; net.code = code;
    conn.on('open', () => { clearTimeout(timer); settled = true; });
    conn.on('data', onClientData);
    conn.on('close', () => { if (net.role === 'client' && net.conn === conn) { leaveRoom(); setMenuMsg('Disconnected from the host.'); } });
    conn.on('error', () => fail('Connection error.'));
  });
  peer.on('error', (err) => { clearTimeout(timer); fail(err.type === 'peer-unavailable' ? 'No room with that code.' : 'Network error: ' + err.type); });
}
function onClientData(m) {
  if (!m) return;
  if (m.t === 'welcome') { mySlot = m.slot; phase = 'lobby'; attachFlashlights(); placePanel(); drawPanel(); }
  else if (m.t === 'full') { leaveRoom(); setMenuMsg(m.reason); }
  else if (m.t === 's') {
    m.p.forEach((pose, s) => { if (s !== mySlot && pose) players[s].pose = pose; });
    ron.tx = m.r[0]; ron.tz = m.r[1]; ron.tr = m.r[2]; ron.moving = m.r[3]; ron.speedNow = m.r[4];
  } else handle(m);
}
function leaveRoom() {
  const old = net; net = freshNet();
  try { old.conn && old.conn.close(); } catch (e) { /* ignore */ }
  Object.values(old.conns).forEach((c) => { try { c.close(); } catch (e) { /* ignore */ } });
  try { old.peer && old.peer.destroy(); } catch (e) { /* ignore */ }
  mySlot = 0; resetPlayers(); resetWorld();
  phase = 'menu'; screen = 'main'; ui.code = '';
  placeAtSpawn(); attachFlashlights(); setFlash(flashes[0], false); placePanel(); drawPanel();
}
function startRound() { if (isHost()) emit({ t: 'start', settings: { tod: settings.tod, diff: settings.diff } }); }
/* ============================== RON ============================= */
const ronObj = makeMonkey(0x2a1717, { ron: true });
ronObj.scale.setScalar(1.3); ronObj.visible = false; scene.add(ronObj);
const ron = {
  x: 0, z: -44, ry: 0, tx: 0, tz: -44, tr: 0, moving: 0, speedNow: 0, animT: 0, lastStep: 0,
  mode: 'wander', path: null, pi: 0, repathT: 0, pathGX: 0, pathGZ: 0, wanderT: 0,
  goalX: 0, goalZ: 0, hasGoal: false, loseT: 0, lastSeenX: 0, lastSeenZ: 0, hasSeen: false,
  frenzy: 0, frenzyCd: 0, stun: 0,
};

/* ----- navigation grid + A* (stands in for a NavMesh) ----- */
const GN = 70, GC = 2, HALF = 70;
let gridBlocked = new Uint8Array(GN * GN);
const cellOf = (x, z) => clamp(Math.floor((z + HALF) / GC), 0, GN - 1) * GN + clamp(Math.floor((x + HALF) / GC), 0, GN - 1);
const cellX = (i) => -HALF + ((i % GN) + 0.5) * GC;
const cellZ = (i) => -HALF + (Math.floor(i / GN) + 0.5) * GC;
function buildGrid() {
  for (let iz = 0; iz < GN; iz++) for (let ix = 0; ix < GN; ix++) {
    const x = -HALF + (ix + 0.5) * GC, z = -HALF + (iz + 0.5) * GC;
    gridBlocked[iz * GN + ix] = (blockedAt(x, z, 0.9) || Math.abs(x) > 67.5 || Math.abs(z) > 67.5) ? 1 : 0;
  }
}
function nearestFree(idx) {
  const cx = idx % GN, cz = Math.floor(idx / GN);
  for (let r = 1; r <= 5; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const nx = cx + dx, nz = cz + dz;
    if (nx >= 0 && nz >= 0 && nx < GN && nz < GN && !gridBlocked[nz * GN + nx]) return nz * GN + nx;
  }
  return -1;
}
function findPath(sx, sz, gx, gz) {
  const s = cellOf(sx, sz); let g = cellOf(gx, gz); const exact = !gridBlocked[g];
  if (gridBlocked[g]) { g = nearestFree(g); if (g < 0) return null; }
  if (s === g) return [[gx, gz]];
  const N = GN * GN, gS = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = [];
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } }
    return top;
  };
  const gx0 = g % GN, gz0 = Math.floor(g / GN);
  const hf = (i) => { const dx = Math.abs((i % GN) - gx0), dz = Math.abs(Math.floor(i / GN) - gz0); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  gS[s] = 0; push(hf(s), s);
  while (heap.length) {
    const cur = pop()[1]; if (closed[cur]) continue; closed[cur] = 1; if (cur === g) break;
    const cx = cur % GN, cz = (cur / GN) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= GN || nz >= GN) continue;
      const ni = nz * GN + nx; if (gridBlocked[ni] || closed[ni]) continue;
      if (dx && dz && (gridBlocked[cz * GN + nx] || gridBlocked[nz * GN + cx])) continue;
      const cost = gS[cur] + (dx && dz ? 1.414 : 1);
      if (cost < gS[ni]) { gS[ni] = cost; came[ni] = cur; push(cost + hf(ni), ni); }
    }
  }
  if (!closed[g]) return null;
  const pts = []; let cur = g;
  while (cur !== s && cur !== -1) { pts.push([cellX(cur), cellZ(cur)]); cur = came[cur]; }
  pts.reverse();
  if (pts.length && exact) pts[pts.length - 1] = [gx, gz];
  return pts;
}

/* ----- Ron's chase logic (runs on the host only) ----- */
function headOf(slot) {
  if (slot === mySlot) return { x: head.pos.x, y: head.pos.y, z: head.pos.z };
  const p = players[slot].pose; return p ? { x: p[0], y: p[1], z: p[2] } : null;
}
function speedOf(slot) { return slot === mySlot ? players[slot].speed : players[slot].speed; }
function flashOf(slot) { return slot === mySlot ? flashes[slot].on : !!(players[slot].pose && players[slot].pose[21]); }
function sightRange(flashOn) {
  const base = { day: 46, dusk: 30, night: 14 }[settings.tod];
  const bonus = flashOn ? { day: 0, dusk: 8, night: 20 }[settings.tod] : 0;
  return (base + bonus) * (1 + 0.06 * notesGot);
}
function resetRon() {
  ron.x = 0; ron.z = -44; ron.ry = 0; ron.tx = ron.x; ron.tz = ron.z; ron.tr = 0;
  ron.mode = 'wander'; ron.path = null; ron.hasGoal = false; ron.hasSeen = false; ron.frenzy = 0; ron.frenzyCd = 0;
  ron.stun = 6; ron.moving = 0; ron.loseT = 0;
}
function pickWanderGoal(alive) {
  const bias = Math.min(0.6, 0.08 * notesGot);
  for (let tries = 0; tries < 20; tries++) {
    let x, z;
    if (alive.length && Math.random() < bias) {
      const h = headOf(alive[Math.floor(Math.random() * alive.length)].slot); if (!h) continue;
      x = h.x + (Math.random() - 0.5) * 30; z = h.z + (Math.random() - 0.5) * 30;
    } else { x = (Math.random() * 2 - 1) * 64; z = (Math.random() * 2 - 1) * 64; }
    const i = cellOf(x, z);
    if (!gridBlocked[i] && Math.hypot(cellX(i) - ron.x, cellZ(i) - ron.z) > 12) { ron.goalX = cellX(i); ron.goalZ = cellZ(i); ron.hasGoal = true; ron.wanderT = 14; ron.path = null; return; }
  }
}
function stepRon(dt) {
  const prof = PROFILES[settings.diff], agg = 1 + 0.055 * notesGot;
  ron.moving = 0; ron.frenzy = Math.max(0, ron.frenzy - dt); ron.frenzyCd = Math.max(0, ron.frenzyCd - dt);
  if (ron.stun > 0) { ron.stun -= dt; return; }
  const alive = players.filter((p) => p.present && p.alive && headOf(p.slot));
  if (!alive.length) return;

  // --- senses ---
  const fx = -Math.sin(ron.ry), fz = -Math.cos(ron.ry);
  let seen = null, heard = null, nearest = null;
  for (const p of alive) {
    const h = headOf(p.slot), dx = h.x - ron.x, dz = h.z - ron.z, d = Math.hypot(dx, dz) || 0.001;
    if (!nearest || d < nearest.d) nearest = { p, h, d };
    const inFov = (dx * fx + dz * fz) / d > 0.3 || d < 4;
    if (d < sightRange(flashOf(p.slot)) && inFov && lineClear(ron.x, ron.z, h.x, h.z, 0.4, true)) { if (!seen || d < seen.d) seen = { p, h, d }; }
    if (prof.sound) {
      const sp = speedOf(p.slot), radius = (sp > 3 ? 20 : sp > 0.8 ? 9 : 2.5) * (1 + 0.05 * notesGot);
      if (d < radius && (!heard || d < heard.d)) heard = { p, h, d };
    }
  }
  const sensed = seen || heard;
  if (sensed) { ron.mode = 'chase'; ron.lastSeenX = sensed.h.x; ron.lastSeenZ = sensed.h.z; ron.hasSeen = true; ron.loseT = 0; }
  else if (prof.always) { ron.mode = 'chase'; ron.lastSeenX = nearest.h.x; ron.lastSeenZ = nearest.h.z; ron.hasSeen = true; }
  else if (ron.mode === 'chase') {
    ron.loseT += dt;
    if (ron.loseT > 6 + 0.3 * notesGot || (Math.hypot(ron.lastSeenX - ron.x, ron.lastSeenZ - ron.z) < 1.5 && ron.loseT > 1.5)) { ron.mode = 'wander'; ron.hasGoal = false; ron.path = null; }
  }
  if (prof.sound && sensed && ron.frenzyCd <= 0 && ron.frenzy <= 0) { ron.frenzy = 3; ron.frenzyCd = 8; }

  // --- goal ---
  let gx, gz;
  if (ron.mode === 'chase' && ron.hasSeen) { gx = ron.lastSeenX; gz = ron.lastSeenZ; }
  else {
    ron.mode = 'wander'; ron.wanderT -= dt;
    if (!ron.hasGoal || ron.wanderT <= 0 || Math.hypot(ron.goalX - ron.x, ron.goalZ - ron.z) < 2) pickWanderGoal(alive);
    gx = ron.goalX; gz = ron.goalZ;
  }
  const speed = (ron.mode === 'chase' ? prof.speed : prof.wander) * agg * (ron.frenzy > 0 ? 1.3 : 1);

  // --- path ---
  ron.repathT -= dt;
  const dGoal = Math.hypot(gx - ron.x, gz - ron.z);
  if (dGoal < 12 && lineClear(ron.x, ron.z, gx, gz)) { ron.path = [[gx, gz]]; ron.pi = 0; }
  else if (!ron.path || ron.repathT <= 0 || Math.hypot(gx - ron.pathGX, gz - ron.pathGZ) > 4) {
    ron.path = findPath(ron.x, ron.z, gx, gz) || [[gx, gz]]; ron.pi = 0; ron.repathT = 0.8; ron.pathGX = gx; ron.pathGZ = gz;
  }
  while (ron.pi < ron.path.length - 1 && lineClear(ron.x, ron.z, ron.path[ron.pi + 1][0], ron.path[ron.pi + 1][1], 0.5)) ron.pi++;
  let wp = ron.path[ron.pi];
  let dx = wp[0] - ron.x, dz = wp[1] - ron.z, d = Math.hypot(dx, dz);
  if (d < 0.7 && ron.pi < ron.path.length - 1) { ron.pi++; wp = ron.path[ron.pi]; dx = wp[0] - ron.x; dz = wp[1] - ron.z; d = Math.hypot(dx, dz); }
  if (d > 0.05) {
    const step = Math.min(d, speed * dt);
    ron.x += dx / d * step; ron.z += dz / d * step;
    const want = Math.atan2(-dx, -dz); ron.ry += clamp(angDiff(ron.ry, want), -7 * dt, 7 * dt);
    ron.moving = 1; ron.speedNow = speed;
  }
  resolve(ron, 0.5);

  // --- catch ---
  for (const p of alive) {
    const h = headOf(p.slot);
    if (Math.hypot(h.x - ron.x, h.z - ron.z) < 1.05) {
      emit({ t: 'caught', slot: p.slot, x: r3(h.x), z: r3(h.z), ry: r3(ron.ry) });
      ron.stun = 4; break;
    }
  }
}

/* ======================== GAME EVENTS / FLOW ===================== */
function handle(m) {
  switch (m.t) {
    case 'roster':
      players.forEach((p, i) => { p.present = !!m.present[i]; });
      Object.assign(settings, m.settings); if (m.code) net.code = m.code;
      if (phase !== 'playing') applyTimeOfDay();
      drawPanel(); break;
    case 'settings': Object.assign(settings, m.settings); if (phase !== 'playing') applyTimeOfDay(); drawPanel(); break;
    case 'msg': hud.say(m.text); break;
    case 'start': beginRound(m.settings); break;
    case 'noteGot':
      noteDone[m.i] = true; pendingNote.delete(m.i); noteMeshes[m.i].visible = false; notesGot = m.n;
      hud.card(m.n - 1, m.n); audio.chime(); setTimeout(() => audio.roar(), 700); break;
    case 'gate':
      gateOpen = true; barrier.visible = false; barrierBox.active = false; beacon.visible = true; buildGrid();
      hud.say('The main gate is open. RUN.'); break;
    case 'caught':
      players[m.slot].alive = false; placeBody(bodiesGroup, SLOT_COLORS[m.slot], m.x, m.z, m.ry);
      if (m.slot === mySlot) { ghost = true; jump.start(); }
      if (isHost()) { ron.stun = 4; ron.mode = 'wander'; ron.hasGoal = false; ron.hasSeen = false; ron.path = null; checkAllDead(); }
      break;
    case 'end':
      phase = 'ended'; endInfo = { win: !!m.win }; if (m.win) audio.chime();
      if (document.pointerLockElement) document.exitPointerLock();
      placePanel(); drawPanel(); break;
    case 'lobby': backToLobby(); break;
    default: break;
  }
}
function checkAllDead() {
  if (phase !== 'playing' || players.some((p) => p.present && p.alive)) return;
  setTimeout(() => { if (phase === 'playing' && isHost()) emit({ t: 'end', win: false }); }, 3800);
}
function tryCollect(i, slot) {
  if (!isHost() || noteDone[i] || phase !== 'playing' || !players[slot].alive) return;
  emit({ t: 'noteGot', i, n: notesGot + 1, slot });
  if (notesGot + 1 >= 10) emit({ t: 'gate' });
}
function resetWorld() {
  noteDone.fill(false); noteMeshes.forEach((n) => { n.visible = true; }); notesGot = 0; pendingNote.clear();
  gateOpen = false; barrier.visible = true; barrierBox.active = true; beacon.visible = false; buildGrid();
  while (bodiesGroup.children.length) bodiesGroup.remove(bodiesGroup.children[0]);
  ronObj.visible = false; ghost = false; endInfo = null; hud.clear(); jump.update(100);
  players.forEach((p) => { p.alive = true; });
}
function placeAtSpawn() {
  const sp = spawnPos(mySlot); dolly.position.set(sp.x, 0, sp.z); dolly.rotation.set(0, 0, 0);
  pitch = 0; camera.rotation.set(0, 0, 0);
}
function beginRound(s) {
  Object.assign(settings, s); resetWorld(); applyTimeOfDay();
  players.forEach((p) => { p.alive = p.present; });
  placeAtSpawn(); phase = 'playing'; ghost = false;
  if (isHost()) resetRon();
  ronObj.visible = true; ron.x = ron.tx = 0; ron.z = ron.tz = -44;
  players.forEach((p) => { if (p.present) hud.say(JOIN_TEXT); });
  audio.init(); drawPanel();
}
function backToLobby() {
  resetWorld(); phase = 'lobby'; placeAtSpawn(); setFlash(flashes[mySlot], false);
  applyTimeOfDay(); placePanel(); drawPanel();
}

/* ============================ XR / INPUT ======================== */
const head = { pos: new V3(), quat: new Q4(), yaw: 0 };
const hands = { lp: new V3(), lq: new Q4(), rp: new V3(), rq: new Q4() };
const _fwd = new V3();

function updateHead() {
  dolly.updateMatrixWorld(true);
  if (renderer.xr.isPresenting) {
    const xc = renderer.xr.getCamera();
    head.pos.copy(xc.position).applyMatrix4(dolly.matrixWorld);
    head.quat.copy(dolly.quaternion).multiply(xc.quaternion);
  } else { camera.getWorldPosition(head.pos); camera.getWorldQuaternion(head.quat); }
  _e.setFromQuaternion(head.quat, 'YXZ'); head.yaw = _e.y;
}

// desktop "hands" live under the camera
const deskL = new THREE.Group(), deskR = new THREE.Group();
deskL.position.set(-0.32, -0.38, -0.55); deskR.position.set(0.32, -0.38, -0.55);
camera.add(deskL, deskR);
deskL.userData.hand = makeHand(SLOT_COLORS[0]); deskR.userData.hand = makeHand(SLOT_COLORS[0]);
deskL.add(deskL.userData.hand); deskR.add(deskR.userData.hand);

const controllers = [0, 1].map((i) => {
  const c = renderer.xr.getController(i); dolly.add(c);
  const hand = makeHand(SLOT_COLORS[0]); c.add(hand);
  const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(0, 0, 0), new V3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xff4040 }));
  ray.visible = false; c.add(ray);
  c.userData = { i, hand, ray, src: null, handed: i === 0 ? 'left' : 'right', snapReady: true, prevA: false };
  c.addEventListener('connected', (e) => { c.userData.src = e.data; c.userData.handed = e.data.handedness || c.userData.handed; hand.visible = true; attachFlashlights(); });
  c.addEventListener('disconnected', () => { c.userData.src = null; hand.visible = false; });
  c.addEventListener('selectstart', () => onSelect(c));
  return c;
});
const leftCtrl = () => controllers.find((c) => c.userData.handed === 'left') || controllers[0];
const rightCtrl = () => controllers.find((c) => c.userData.handed === 'right') || controllers[1];
function handObj(side) { return renderer.xr.isPresenting ? (side === 'left' ? leftCtrl() : rightCtrl()) : (side === 'left' ? deskL : deskR); }
function updateHands() {
  handObj('left').matrixWorld.decompose(hands.lp, hands.lq, _s);
  handObj('right').matrixWorld.decompose(hands.rp, hands.rq, _s);
}
function packLocalPose() {
  return [head.pos.x, head.pos.y, head.pos.z, head.quat.x, head.quat.y, head.quat.z, head.quat.w,
    hands.lp.x, hands.lp.y, hands.lp.z, hands.lq.x, hands.lq.y, hands.lq.z, hands.lq.w,
    hands.rp.x, hands.rp.y, hands.rp.z, hands.rq.x, hands.rq.y, hands.rq.z, hands.rq.w,
    flashes[mySlot].on ? 1 : 0].map(r3);
}

// Flashlight lives on my right controller (VR) / right hand (desktop); other players' on their avatar's right hand.
function attachFlashlights() {
  for (let s = 0; s < 3; s++) {
    const f = flashes[s]; f.group.removeFromParent();
    if (s === mySlot) { (renderer.xr.isPresenting ? rightCtrl() : deskR).add(f.group); }
    else avatars[s].handR.add(f.group);
    f.group.position.set(0, 0, -0.02); f.group.rotation.set(0, 0, 0);
  }
  const col = SLOT_COLORS[mySlot];
  controllers.forEach((c) => setHandColor(c.userData.hand, col)); setHandColor(deskL.userData.hand, col); setHandColor(deskR.userData.hand, col);
}
function toggleFlash() { const f = flashes[mySlot]; setFlash(f, !f.on); audio.init(); audio.click(); }

function placePanel() {
  updateHead();
  panel.position.set(head.pos.x - Math.sin(head.yaw) * 1.9, dolly.position.y + 1.5, head.pos.z - Math.cos(head.yaw) * 1.9);
  panel.rotation.set(0, head.yaw, 0); panel.updateMatrixWorld();
}

const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2(), _rm = new THREE.Matrix4();
_ray.far = 8;
function updatePanelRays() {
  panel.updateMatrixWorld();
  const idx = [-1, -1];
  controllers.forEach((c, k) => {
    const ray = c.userData.ray, live = renderer.xr.isPresenting && !!c.userData.src;
    ray.visible = live; if (!live) return;
    _rm.identity().extractRotation(c.matrixWorld);
    _ray.ray.origin.setFromMatrixPosition(c.matrixWorld); _ray.ray.direction.set(0, 0, -1).applyMatrix4(_rm);
    const hit = _ray.intersectObject(panel)[0];
    if (hit) { idx[k] = pickPanel(hit.uv); ray.scale.z = hit.distance; } else ray.scale.z = 3;
  });
  if (renderer.xr.isPresenting) setHover(-1, idx[0], idx[1]);
}
function onSelect(c) {
  audio.init();
  if (panelVisible()) { const i = ui.hoverC[c.userData.i]; if (i >= 0) clickButton(i); }
  else if (phase === 'playing') toggleFlash();
}

// ----- desktop input -----
const keys = {};
const hintEl = document.getElementById('hint');
window.addEventListener('keydown', (e) => {
  keys[e.code] = true; audio.init();
  if (phase === 'menu' && screen === 'join') {
    if (/^Key[A-Z]$/.test(e.code) && CODE_ALPHABET.includes(e.code[3]) && ui.code.length < 4) { ui.code += e.code[3]; drawPanel(); }
    else if (e.code === 'Backspace') { ui.code = ui.code.slice(0, -1); drawPanel(); }
    else if (e.code === 'Enter' && ui.code.length === 4) joinOnline(ui.code);
  } else if (e.code === 'KeyF' && (phase === 'playing' || phase === 'lobby')) toggleFlash();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
function mousePick(e) {
  if (!panelVisible() || renderer.xr.isPresenting || document.pointerLockElement) return -1;
  const r = renderer.domElement.getBoundingClientRect();
  _ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  camera.updateMatrixWorld(); panel.updateMatrixWorld(); _ray.setFromCamera(_ndc, camera);
  const hit = _ray.intersectObject(panel)[0]; return hit ? pickPanel(hit.uv) : -1;
}
renderer.domElement.addEventListener('pointermove', (e) => { if (!renderer.xr.isPresenting) setHover(mousePick(e), -1, -1); });
renderer.domElement.addEventListener('pointerdown', (e) => {
  audio.init();
  if (renderer.xr.isPresenting) return;
  if (panelVisible()) { const i = mousePick(e); if (i >= 0) clickButton(i); }
  else if (!document.pointerLockElement) renderer.domElement.requestPointerLock && renderer.domElement.requestPointerLock();
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement || phase !== 'playing') return;
  dolly.rotation.y -= e.movementX * 0.0022; pitch = clamp(pitch - e.movementY * 0.0022, -1.45, 1.45); camera.rotation.x = pitch;
});

function snapTurn(angle) {
  updateHead();
  const px = head.pos.x, pz = head.pos.z, ox = dolly.position.x - px, oz = dolly.position.z - pz, c = Math.cos(angle), s = Math.sin(angle);
  dolly.position.x = px + ox * c + oz * s; dolly.position.z = pz - ox * s + oz * c; dolly.rotation.y += angle;
}
const dz = (v) => (Math.abs(v) < 0.15 ? 0 : v);
function handleInput(dt) {
  let mx = 0, mz = 0, sprint = false;
  if (renderer.xr.isPresenting) {
    for (const c of controllers) {
      const gp = c.userData.src && c.userData.src.gamepad; if (!gp) continue;
      const a = gp.axes, sx = a.length >= 4 ? a[2] : a[0], sy = a.length >= 4 ? a[3] : a[1];
      if (c.userData.handed === 'left') { mx = dz(sx); mz = dz(sy); sprint = !!(gp.buttons[3] && gp.buttons[3].pressed); }
      else {
        if (phase === 'playing') {
          if (c.userData.snapReady && Math.abs(sx) > 0.7) { snapTurn(sx > 0 ? -Math.PI / 6 : Math.PI / 6); c.userData.snapReady = false; }
          else if (Math.abs(sx) < 0.3) c.userData.snapReady = true;
        }
        const aBtn = !!(gp.buttons[4] && gp.buttons[4].pressed);
        if (aBtn && !c.userData.prevA && (phase === 'playing' || phase === 'lobby')) toggleFlash();
        c.userData.prevA = aBtn;
      }
    }
  } else {
    mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0); mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0); sprint = !!(keys.ShiftLeft || keys.ShiftRight);
  }
  if (phase !== 'playing') return;
  const len = Math.hypot(mx, mz);
  if (len > 0.001) {
    const yaw = head.yaw, m = Math.min(1, len), spd = sprint ? 4.2 : 2.4;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    dolly.position.x += (rx * mx - fx * mz) / len * m * spd * dt;
    dolly.position.z += (rz * mx - fz * mz) / len * m * spd * dt;
  }
}

/* ============================ GAMEPLAY ========================== */
function trackLocalSpeed(dt) {
  const p = players[mySlot];
  if (p.hasLast && dt > 0) p.speed += (Math.min(Math.hypot(head.pos.x - p.lastX, head.pos.z - p.lastZ) / dt, 8) - p.speed) * 0.2;
  p.lastX = head.pos.x; p.lastZ = head.pos.z; p.hasLast = true;
}
function checkNotes() {
  if (!players[mySlot].alive || ghost) return;
  for (let i = 0; i < noteMeshes.length; i++) {
    if (noteDone[i] || pendingNote.has(i)) continue;
    const n = noteMeshes[i].position;
    const near = Math.hypot(head.pos.x - n.x, head.pos.z - n.z) < 1.4
      || hands.lp.distanceTo(n) < 0.8 || hands.rp.distanceTo(n) < 0.8;
    if (!near) continue;
    pendingNote.add(i);
    if (isHost()) tryCollect(i, mySlot); else if (net.conn && net.conn.open) net.conn.send({ t: 'note', i });
  }
}
function hostSim(dt) {
  stepRon(dt);
  if (gateOpen) {
    for (const p of players) {
      if (!p.present || !p.alive) continue;
      const h = headOf(p.slot);
      if (h && h.z < GATE_Z - 1.2 && Math.abs(h.x) < 3.2) { emit({ t: 'end', win: true }); return; }
    }
  }
}
function gameplayTick(dt) {
  trackLocalSpeed(dt); checkNotes();
  if (isHost()) hostSim(dt);
}
function updateRonVisual(dt) {
  const show = phase === 'playing' || phase === 'ended'; ronObj.visible = show; if (!show) return;
  if (!isHost()) { const k = 1 - Math.exp(-10 * dt); ron.x += (ron.tx - ron.x) * k; ron.z += (ron.tz - ron.z) * k; ron.ry += angDiff(ron.ry, ron.tr) * k; }
  ronObj.position.set(ron.x, groundHeight(ron.x, ron.z), ron.z); ronObj.rotation.y = ron.ry;
  const sp = ron.moving ? ron.speedNow : 0;
  ron.animT += dt * (sp > 0 ? 3 + sp * 1.3 : 0);
  const sw = sp > 0 ? Math.sin(ron.animT) * 0.8 : 0, u = ronObj.userData;
  u.armL.rotation.x = sw - 0.3; u.armR.rotation.x = -sw - 0.3; u.legs[0].rotation.x = -sw * 0.8; u.legs[1].rotation.x = sw * 0.8;
  const step = Math.floor(ron.animT / Math.PI);
  if (step !== ron.lastStep) { ron.lastStep = step; if (sp > 0 && phase === 'playing') { const d = Math.hypot(head.pos.x - ron.x, head.pos.z - ron.z); audio.thump(ron.x, groundHeight(ron.x, ron.z) + 0.2, ron.z, clamp(0.9 - d / 60, 0.12, 0.9)); } }
}

let beatT = 0, time = 0, sendT = 0, stateT = 0, xrFrames = 0;
function networkTick(dt) {
  if (net.role === 'client' && net.conn && net.conn.open) {
    sendT += dt; if (sendT >= SEND_INTERVAL) { sendT = 0; net.conn.send({ t: 'pose', p: packLocalPose() }); }
  } else if (net.role === 'host') {
    stateT += dt;
    if (stateT >= SEND_INTERVAL) {
      stateT = 0; players[0].pose = packLocalPose();
      const msg = { t: 's', p: players.map((p) => (p.present ? p.pose : null)), r: [r3(ron.x), r3(ron.z), r3(ron.ry), ron.moving, r3(ron.speedNow)] };
      for (const c of Object.values(net.conns)) if (c.open) c.send(msg);
    }
  }
}
function audioTick(dt) {
  _fwd.set(0, 0, -1).applyQuaternion(head.quat); audio.listener(head.pos, _fwd);
  if (phase === 'playing' && players[mySlot].alive) {
    const d = Math.hypot(head.pos.x - ron.x, head.pos.z - ron.z);
    if (d < 28) { beatT -= dt; if (beatT <= 0) { const f = 1 - d / 28; audio.beat(0.15 + f * 0.6); beatT = 1.1 - 0.65 * f; } }
  }
}

function frame(dt) {
  time += dt;
  updateHead();
  handleInput(dt);
  resolve(dolly.position, 0.4); dolly.position.y = groundHeight(dolly.position.x, dolly.position.z);
  updateHead(); updateHands();
  panel.visible = panelVisible();
  if (panel.visible) {
    if (renderer.xr.isPresenting) { updatePanelRays(); if (xrFrames < 40) { xrFrames++; placePanel(); } }
  } else controllers.forEach((c) => { c.userData.ray.visible = false; });
  deskL.visible = deskR.visible = !renderer.xr.isPresenting;
  if (hintEl) hintEl.style.display = (phase === 'playing' && !renderer.xr.isPresenting && !document.pointerLockElement) ? 'block' : 'none';

  networkTick(dt);
  updateAvatars(dt);
  if (phase === 'playing') gameplayTick(dt);
  updateRonVisual(dt);
  noteMeshes.forEach((n, i) => { if (n.visible) { n.position.y = n.userData.baseY + Math.sin(time * 2 + i) * 0.08; n.rotation.y += dt * 1.2; } });
  hud.update(dt); jump.update(dt);
  audioTick(dt);
}

/* ============================== BOOT ============================ */
renderer.xr.addEventListener('sessionstart', () => {
  audio.init(); camera.position.set(0, 0, 0); xrFrames = 0; attachFlashlights(); placePanel();
});
renderer.xr.addEventListener('sessionend', () => {
  camera.position.set(0, EYE, 0); camera.rotation.set(0, 0, 0); pitch = 0; attachFlashlights(); placePanel();
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

try {
  buildWorld();
  resetWorld();
  applyTimeOfDay();
  placeAtSpawn();
  attachFlashlights();
  drawPanel();
  placePanel();
  document.body.appendChild(VRButton.createButton(renderer));
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => { frame(Math.min(clock.getDelta(), 0.1)); renderer.render(scene, camera); });
  const loading = document.getElementById('loading'); if (loading) loading.remove();
} catch (err) {
  console.error(err);
  const el = document.getElementById('loading'); if (el) el.textContent = 'Startup error: ' + err.message;
}
