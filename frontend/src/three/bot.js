import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/*
  Echo: a clean, glossy chibi robot built from a few smooth shapes.
  Feet stand on y = 0. Every moving part sits in a pivot group:
  head, body, L/R arm (sh -> el -> hand), L/R leg (hip).
*/
export const PALETTE = {
  shell: "#f5f3fb",
  accent: "#7c5cff",
  dark: "#16141d",
  glass: "#06050b",
  eye: "#7dffd8",
};

function glowTex() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,0.9)");
  r.addColorStop(0.35, "rgba(255,255,255,0.25)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createBot(opts = {}) {
  const C = { ...PALETTE, ...opts };
  const mat = {
    shell: new THREE.MeshPhysicalMaterial({ color: C.shell, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06 }),
    accent: new THREE.MeshPhysicalMaterial({ color: C.accent, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 }),
    dark: new THREE.MeshPhysicalMaterial({ color: C.dark, roughness: 0.35, metalness: 0.25, clearcoat: 0.6 }),
    glass: new THREE.MeshPhysicalMaterial({ color: C.glass, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 }),
    eye: new THREE.MeshBasicMaterial({ color: C.eye, toneMapped: false }),
    glow: new THREE.MeshBasicMaterial({ color: C.eye, map: glowTex(), transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }),
  };
  const add = (parent, geo, m, pos = [0, 0, 0], rot) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(...pos);
    if (rot) o.rotation.set(...rot);
    parent.add(o);
    return o;
  };
  const group = (parent, pos = [0, 0, 0]) => {
    const g = new THREE.Group();
    g.position.set(...pos);
    parent.add(g);
    return g;
  };

  const root = new THREE.Group();
  const hover = group(root);

  // body
  const body = group(hover, [0, 0.6, 0]);
  add(body, new RoundedBoxGeometry(1.15, 1.0, 0.86, 6, 0.38), mat.shell, [0, 0.45, 0]);
  const chest = add(body, new THREE.TorusGeometry(0.15, 0.035, 16, 48), mat.eye, [0, 0.5, 0.44]);
  add(body, new THREE.CircleGeometry(0.15, 40), mat.glass, [0, 0.5, 0.435]);
  add(body, new THREE.CylinderGeometry(0.2, 0.24, 0.22, 32), mat.dark, [0, 1.0, 0]);
  // soft light: a cheap fake bloom (no post-processing, so it stays fast on laptop GPUs)
  add(body, new THREE.PlaneGeometry(0.8, 0.8), mat.glow, [0, 0.5, 0.45]);

  // head
  const head = group(body, [0, 1.12, 0]);
  add(head, new RoundedBoxGeometry(1.72, 1.34, 1.34, 8, 0.46), mat.shell, [0, 0.6, 0]);
  add(head, new RoundedBoxGeometry(1.34, 0.9, 0.3, 6, 0.14), mat.glass, [0, 0.6, 0.56]);
  const eyes = [-1, 1].map((s) => {
    const e = add(head, new THREE.CapsuleGeometry(0.085, 0.16, 6, 16), mat.eye, [s * 0.27, 0.66, 0.72]);
    add(e, new THREE.PlaneGeometry(0.5, 0.6), mat.glow, [0, 0, -0.005]);
    return e;
  });
  const smile = add(head, new THREE.TorusGeometry(0.08, 0.02, 10, 32, Math.PI), mat.eye, [0, 0.43, 0.72], [0, 0, Math.PI]);
  [-1, 1].forEach((s) => {
    add(head, new THREE.CylinderGeometry(0.27, 0.27, 0.16, 40), mat.accent, [s * 0.88, 0.6, 0], [0, 0, Math.PI / 2]);
    add(head, new THREE.TorusGeometry(0.15, 0.025, 12, 40), mat.eye, [s * 0.965, 0.6, 0], [0, Math.PI / 2, 0]);
  });
  // a little leaf-shaped tuft on top instead of an antenna
  const tuft = group(head, [0, 1.27, 0]);
  add(tuft, new THREE.CylinderGeometry(0.035, 0.05, 0.16, 16), mat.dark, [0, 0.06, 0]);
  const bulb = add(tuft, new THREE.SphereGeometry(0.1, 24, 16), mat.accent, [0, 0.19, 0]);
  bulb.scale.set(1, 1.25, 0.6);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: mat.glow.map, color: C.accent, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(0.6, 0.6, 1);
  halo.position.set(0, 0.19, 0);
  tuft.add(halo);

  // arms: shoulder -> elbow -> hand
  const arm = (s) => {
    const sh = group(body, [s * 0.68, 0.78, 0]);
    add(sh, new THREE.SphereGeometry(0.14, 24, 16), mat.dark);
    add(sh, new THREE.CapsuleGeometry(0.13, 0.22, 8, 20), mat.shell, [0, -0.22, 0]);
    const el = group(sh, [0, -0.44, 0]);
    add(el, new THREE.SphereGeometry(0.1, 20, 14), mat.dark);
    add(el, new THREE.CapsuleGeometry(0.12, 0.16, 8, 20), mat.shell, [0, -0.17, 0]);
    const hand = group(el, [0, -0.38, 0]);
    const palm = add(hand, new THREE.SphereGeometry(0.15, 24, 18), mat.accent);
    palm.scale.set(1, 1.1, 0.85);
    add(hand, new THREE.CapsuleGeometry(0.05, 0.08, 6, 12), mat.accent, [s * -0.13, 0.03, 0.04], [0, 0, s * 0.6]);
    return { sh, el, hand, sgn: s };
  };
  const L = arm(1);
  const R = arm(-1);

  // legs
  const leg = (s) => {
    const hip = group(hover, [s * 0.3, 0.64, 0]);
    add(hip, new THREE.SphereGeometry(0.12, 20, 14), mat.dark);
    add(hip, new THREE.CapsuleGeometry(0.14, 0.14, 8, 20), mat.shell, [0, -0.2, 0]);
    add(hip, new RoundedBoxGeometry(0.44, 0.22, 0.58, 5, 0.1), mat.accent, [0, -0.53, 0.06]);
    return { hip };
  };
  const LL = leg(1);
  const RL = leg(-1);

  root.traverse((o) => o.isMesh && (o.castShadow = false));

  return {
    root, hover, body, head, eyes, smile, chest, tuft, L, R, LL, RL, mat,
    setEyeColor(hex) {
      mat.eye.color.set(hex);
      mat.glow.color.set(hex);
    },
    dispose() {
      root.traverse((o) => o.isMesh && o.geometry.dispose());
      Object.values(mat).forEach((m) => m.dispose());
    },
  };
}
