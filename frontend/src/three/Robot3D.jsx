import { walkBus } from "./walkBus.js";
import { useRef } from "react";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { blobShadow, useScene, webglAvailable } from "./useScene.js";
import { createBot } from "./bot.js";

/*
  Echo, the robot (built in ./bot.js from smooth glossy shapes).

  mood:    idle · listening · scanning · thinking · typing · happy · unsure · alert
  pose:    "home" (by the window) · "stand" (centre stage) · "orb" (holds the memory orb)
  twin:    the grey "forgetful twin" with no memory, used in Compare
  level:   memory count; it earns a badge (10), glowing ears (25) and a cap (50)
  screen:  optional face-screen override, e.g. { kind: "flashback", text: "MAR 12" }
  Its face is a little screen: eyes change with the mood, it blushes when petted
  (hover over its head), dozes off when left alone, and follows the cursor.
*/

const EYE = {
  idle: "#c6f432",
  listening: "#c6f432",
  scanning: "#9ef0ff",
  thinking: "#ffe27a",
  typing: "#c6f432",
  happy: "#c6f432",
  unsure: "#ffd27a",
  alert: "#ff7a9a",
};
const TWIN_EYE = "#d9d6e2";
// Echo in the "Pro" look: graphite shell, lime accents and eyes
const ECHO_PRO = { shell: "#2c2e35", accent: "#c6f432", eye: "#c6f432", dark: "#121317", glass: "#050506" };

/* ---------- the face screen ---------- */
function star(g, x, y, r, rot) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}
function heart(g, x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.9);
  g.bezierCurveTo(x - s * 1.4, y - s * 0.1, x - s * 0.7, y - s * 1.1, x, y - s * 0.35);
  g.bezierCurveTo(x + s * 0.7, y - s * 1.1, x + s * 1.4, y - s * 0.1, x, y + s * 0.9);
  g.fill();
}

function drawFace(g, W, H, s) {
  g.clearRect(0, 0, W, H);
  g.save();
  g.translate(W / 2, H / 2);
  g.scale(1.3, 1.3);
  g.translate(-W / 2, -H / 2);
  drawFaceInner(g, W, H, s);
  g.restore();
}
function drawFaceInner(g, W, H, s) {
  const col = s.twin ? TWIN_EYE : EYE[s.mood] || EYE.idle;
  const lx = s.look.x * 22;
  const ly = s.look.y * 12;
  const ex = [W * 0.34 + lx, W * 0.66 + lx];
  const ey = H * 0.44 + ly;
  const open = 1 - s.blink;
  g.save();
  g.fillStyle = col;
  g.strokeStyle = col;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.shadowColor = col;
  g.shadowBlur = 8;

  // face-screen modes take over the whole face
  if (s.screen?.kind === "flashback") {
    g.font = "700 46px system-ui, sans-serif";
    g.textAlign = "center";
    const x0 = W / 2 - 70;
    for (let i = 0; i < 2; i++) {
      g.beginPath();
      g.moveTo(x0 + i * 60 + 50, H * 0.3);
      g.lineTo(x0 + i * 60, H * 0.42);
      g.lineTo(x0 + i * 60 + 50, H * 0.54);
      g.fill();
    }
    g.fillText(s.screen.text || "FLASHBACK", W / 2, H * 0.78);
    g.restore();
    return;
  }

  const m = s.mood;
  const pill = (x, y, w, h) => {
    g.beginPath();
    g.roundRect(x - w / 2, y - h / 2, w, h, w / 2);
    g.fill();
  };
  const arcEye = (x, y, r, up = true) => {
    g.lineWidth = 18;
    g.beginPath();
    if (up) g.arc(x, y + r * 0.55, r, Math.PI * 1.15, Math.PI * 1.85);
    else g.arc(x, y - r * 0.55, r, Math.PI * 0.15, Math.PI * 0.85);
    g.stroke();
  };

  ex.forEach((x, i) => {
    if (s.sleep) {
      g.lineWidth = 14;
      g.beginPath();
      g.moveTo(x - 30, ey + 10);
      g.lineTo(x + 30, ey + 10);
      g.stroke();
    } else if (s.twin) {
      g.font = "800 104px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("?", x, ey + 4 + Math.sin(s.t * 3 + i) * 4);
    } else if (s.hearts) {
      heart(g, x, ey, 34 + Math.sin(s.t * 8) * 3);
    } else if (s.stars) {
      star(g, x, ey, 46, s.t * 2);
    } else if (s.pet || m === "happy") {
      arcEye(x, ey, 38);
    } else if (m === "unsure") {
      // dizzy swirls
      g.lineWidth = 9;
      g.beginPath();
      for (let a = 0; a < Math.PI * 5; a += 0.2) {
        const r = 3 + a * 2.4;
        g.lineTo(x + Math.cos(a + s.t * 4) * r, ey + Math.sin(a + s.t * 4) * r);
      }
      g.stroke();
    } else if (m === "alert") {
      g.beginPath();
      g.ellipse(x, ey, 38, 44 * Math.max(0.12, open), 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#06050b";
      g.beginPath();
      g.arc(x + lx * 0.3, ey, 13, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = col;
    } else if (m === "thinking") {
      pill(x + 10, ey - 14, 44, 70 * Math.max(0.1, open)); // looking up, pondering
    } else if (m === "typing") {
      pill(x, ey + 14, 56, 30 * Math.max(0.3, open)); // focused, looking down
    } else if (m === "scanning") {
      pill(x + Math.sin(s.t * 3.4) * 26, ey, 46, 78 * Math.max(0.1, open));
    } else {
      const big = m === "listening" ? 1.12 : 1;
      pill(x, ey, 50 * big, 86 * big * Math.max(0.1, open));
      // little shine on each eye
      g.save();
      g.shadowBlur = 0;
      g.fillStyle = "rgba(255,255,255,0.85)";
      g.beginPath();
      g.arc(x - 9 * big, ey - 22 * big * open, 7, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  });

  // mouth / screen extras
  const mx = W / 2 + lx * 0.6;
  const my = H * 0.76 + ly * 0.6;
  g.lineWidth = 12;
  if (s.talk > 0.05) {
    g.beginPath();
    g.ellipse(mx, my, 24, 6 + s.talk * 18, 0, 0, Math.PI * 2);
    g.fill();
  } else if (s.sleep) {
    g.beginPath();
    g.ellipse(mx, my, 9, 7 + Math.sin(s.t * 2) * 2, 0, 0, Math.PI * 2);
    g.fill();
  } else if (m === "listening" && !s.twin) {
    // a tiny equaliser: it's hearing you
    for (let i = -2; i <= 2; i++) {
      const h = 8 + Math.abs(Math.sin(s.t * 9 + i * 1.3)) * 26;
      pill(mx + i * 18, my, 10, h);
    }
  } else if (m === "thinking" && !s.twin) {
    for (let i = -1; i <= 1; i++) {
      g.beginPath();
      g.arc(mx + i * 26, my - Math.max(0, Math.sin(s.t * 6 - i)) * 12, 8, 0, Math.PI * 2);
      g.fill();
    }
  } else if (m === "typing" && !s.twin) {
    // a progress bar
    g.globalAlpha = 0.3;
    g.beginPath();
    g.roundRect(W * 0.3, my - 7, W * 0.4, 14, 7);
    g.fill();
    g.globalAlpha = 1;
    g.beginPath();
    g.roundRect(W * 0.3, my - 7, W * 0.4 * ((s.t * 0.35) % 1), 14, 7);
    g.fill();
  } else if (m === "unsure" || s.twin) {
    g.beginPath();
    g.moveTo(mx - 26, my);
    g.bezierCurveTo(mx - 10, my - 12, mx + 8, my + 12, mx + 26, my - 2);
    g.stroke();
  } else if (m === "alert") {
    g.beginPath();
    g.arc(mx, my, 11, 0, Math.PI * 2);
    g.stroke();
  } else {
    const w = m === "happy" || s.pet ? 34 : 24;
    g.beginPath();
    g.arc(mx, my - w * 0.6, w, Math.PI * 0.2, Math.PI * 0.8);
    g.stroke();
  }
  g.restore();

  // blush
  if (s.blush > 0.02) {
    g.save();
    g.globalAlpha = s.blush;
    g.fillStyle = "#ff8fb8";
    g.shadowColor = "#ff8fb8";
    g.shadowBlur = 20;
    [W * 0.15, W * 0.85].forEach((x) => {
      g.beginPath();
      g.ellipse(x + lx * 0.4, H * 0.66 + ly * 0.4, 30, 13, 0, 0, Math.PI * 2);
      g.fill();
    });
    g.restore();
  }
}

/* little floating icons (hearts, Zzz, sparkles) drawn once on a canvas */
function iconTex(THREE, kind) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.scale(2, 2);
  g.shadowBlur = 8;
  if (kind === "heart") {
    g.fillStyle = g.shadowColor = "#ff8fb8";
    heart(g, 32, 34, 18);
  } else if (kind === "z") {
    g.fillStyle = g.shadowColor = "#c9b6ff";
    g.font = "800 46px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("z", 32, 34);
  } else {
    g.fillStyle = g.shadowColor = kind;
    star(g, 32, 32, 24, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function Robot3D({
  mood = "idle",
  talking = false,
  pose = "stand",
  orb = [],
  orbFocus = -1,
  twin = false,
  level = 0,
  screen = null,
  floor = false,
  className = "",
  onPoke,
  label = "Echo, the robot assistant",
}) {
  const props = useRef({});
  props.current = { mood, talking, pose, orb, orbFocus, twin, level, screen };
  const poke = useRef(-10);

  const wrap = useScene(({ THREE, scene, camera, renderer, pointer, reduce }) => {
    const isTwin = props.current.twin;
    const withFloor = floor;
    const bot = createBot(isTwin ? { shell: "#d4d1dc", accent: "#9a96a6", eye: TWIN_EYE } : ECHO_PRO);
    scene.add(bot.root);
    const { hover, body, head, tuft } = bot;
    // Robot3D's "L" is the robot's arm on the viewer's left (sgn −1)
    const L = bot.R;
    const R = bot.L;
    const LL = bot.LL;
    const RL = bot.RL;

    const add = (parent, geo, m, pos = [0, 0, 0]) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(...pos);
      parent.add(mesh);
      return mesh;
    };
    const group = (parent, pos = [0, 0, 0]) => {
      const g = new THREE.Group();
      g.position.set(...pos);
      parent.add(g);
      return g;
    };
    const glow = (color, opacity = 1) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

    // lighting: studio reflections + a cool rim light so the gloss reads
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.8;
    const key = new THREE.DirectionalLight("#ffffff", 1.2);
    key.position.set(3, 6, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight(isTwin ? "#a998ff" : "#c6f432", isTwin ? 3.0 : 2.4);
    rim.position.set(-4, 3, -5);
    scene.add(rim);
    const rim2 = new THREE.DirectionalLight("#ffffff", 0.9);
    rim2.position.set(5, 2, -4);
    scene.add(rim2);

    // face screen: the mesh eyes are replaced by a drawn, expressive face
    bot.eyes.forEach((e) => (e.visible = false));
    bot.smile.visible = false;
    const faceCanvas = document.createElement("canvas");
    faceCanvas.width = 1024; // drawn at 2x so the eyes stay sharp
    faceCanvas.height = 640;
    const fg = faceCanvas.getContext("2d");
    const faceTex = new THREE.CanvasTexture(faceCanvas);
    faceTex.colorSpace = THREE.SRGBColorSpace;
    faceTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const face = add(head, new THREE.PlaneGeometry(1.2, 0.75), new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }), [0, 0.6, 0.715]);
    face.renderOrder = 5;

    // growth: badge (10 memories), glowing ears (25), graduation cap (50)
    // a painted gold medal: lights can't tint it pink or wash it out
    const medal = document.createElement("canvas");
    medal.width = medal.height = 128;
    {
      const g = medal.getContext("2d");
      const rg = g.createRadialGradient(48, 40, 6, 64, 64, 62);
      rg.addColorStop(0, "#fff3b0"); rg.addColorStop(0.45, "#f5b52a"); rg.addColorStop(1, "#a86a08");
      g.fillStyle = rg; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#8a5306"; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#8a5306"; g.beginPath();
      for (let k = 0; k < 10; k++) { const r = k % 2 ? 14 : 32, a = -Math.PI / 2 + (k * Math.PI) / 5; g.lineTo(64 + r * Math.cos(a), 64 + r * Math.sin(a)); }
      g.closePath(); g.fill();
    }
    const medalTex = new THREE.CanvasTexture(medal);
    medalTex.colorSpace = THREE.SRGBColorSpace;
    const badge = add(body, new THREE.CylinderGeometry(0.11, 0.11, 0.03, 32), new THREE.MeshBasicMaterial({ color: "#9a6208", toneMapped: false }), [0.3, 0.74, 0.41]);
    badge.rotation.x = Math.PI / 2 - 0.25;
    add(badge, new THREE.CircleGeometry(0.11, 40), new THREE.MeshBasicMaterial({ map: medalTex, toneMapped: false }), [0, 0.0155, 0]).rotation.x = -Math.PI / 2;
    const earHalo = [-1, 1].map((s) => {
      const h = add(head, new THREE.TorusGeometry(0.2, 0.05, 12, 40), glow("#c6f432", 0.5), [s * 0.98, 0.6, 0]);
      h.rotation.y = Math.PI / 2;
      return h;
    });
    const cap = group(head, [0, 1.3, 0]);
    const capMat = new THREE.MeshPhysicalMaterial({ color: "#2a2240", roughness: 0.4, clearcoat: 0.6 });
    add(cap, new THREE.CylinderGeometry(0.3, 0.34, 0.18, 32), capMat);
    const board = add(cap, new THREE.BoxGeometry(0.9, 0.05, 0.9), capMat, [0, 0.11, 0]);
    board.rotation.y = Math.PI / 4;
    const tassel = add(cap, new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8), new THREE.MeshPhysicalMaterial({ color: "#ffcf5a", roughness: 0.4 }), [0.3, -0.04, 0.3]);
    cap.rotation.z = -0.12;

    // scan rings (scanning)
    const rings = [0, 1].map((i) => {
      const r = add(hover, new THREE.TorusGeometry(1.25 + i * 0.12, 0.012, 8, 96), glow(i ? "#c9b6ff" : "#8be9ff", 0.7), [0, 1.5, 0]);
      r.rotation.x = Math.PI / 2;
      r.visible = false;
      return r;
    });

    // floating icons: hearts when petted, z's when asleep, confetti stars when a fix is found
    const texHeart = iconTex(THREE, "heart");
    const texZ = iconTex(THREE, "z");
    const texStars = ["#7dffd8", "#c9b6ff", "#ffcf5a", "#ff8fb8"].map((c) => iconTex(THREE, c));
    const icons = Array.from({ length: 14 }, (_, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texHeart, transparent: true, depthWrite: false, toneMapped: false }));
      sp.visible = false;
      sp.userData = { a: (i / 14) * Math.PI * 2, r: 0.9 + (i % 3) * 0.35, off: (i * 0.37) % 1 };
      hover.add(sp);
      return sp;
    });

    /* ---------- the memory orb (pose "orb"): every memory is a light inside ---------- */
    const KIND_COL = { incident: "#ff6b8b", feedback: "#ffc94d", teaching: "#4cc9ff" };
    const orbG = group(hover, [0, 1.12, 0.95]);
    const ORB_R = 0.46;
    const inner = add(orbG, new THREE.SphereGeometry(ORB_R * 0.99, 48, 36), new THREE.MeshBasicMaterial({ color: "#0c0726", transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    inner.renderOrder = 1;
    const shellFront = add(orbG, new THREE.SphereGeometry(ORB_R, 64, 48), new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.02, transmission: 0, transparent: true, opacity: 0.18, clearcoat: 1, depthWrite: false }));
    shellFront.renderOrder = 4;
    add(orbG, new THREE.SphereGeometry(ORB_R * 1.04, 48, 36), new THREE.MeshBasicMaterial({ color: "#d8ff6a", transparent: true, opacity: 0.35, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const orbHalo = add(orbG, new THREE.SphereGeometry(ORB_R * 1.7, 32, 24), new THREE.MeshBasicMaterial({ color: "#c6f432", transparent: true, opacity: 0.12, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const orbCore = add(orbG, new THREE.SphereGeometry(0.06, 20, 16), glow("#ffffff", 0.9));
    const orbCoreHalo = add(orbG, new THREE.SphereGeometry(0.14, 24, 18), glow("#c9b6ff", 0.22));
    const threads = [];
    for (let i = 0; i < 7; i++) {
      const pts = [];
      const a0 = (i / 7) * Math.PI * 2;
      const tiltA = (i % 3) * 0.7 - 0.7;
      for (let j = 0; j <= 40; j++) {
        const u = j / 40;
        const r = 0.08 + u * (ORB_R * 0.86);
        const a = a0 + u * 3.2 + Math.sin(u * 7 + i) * 0.25;
        pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(u * 5 + i) * 0.16 * u + tiltA * u * 0.35, Math.sin(a) * r));
      }
      const tube = add(orbG, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.007, 6, false), glow(["#9cf6ff", "#c9b6ff", "#ff9ad5"][i % 3], 0.55));
      tube.renderOrder = 2;
      threads.push(tube);
    }
    const MAXP = 80;
    const sprite = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(255,255,255,1)");
      gr.addColorStop(0.25, "rgba(255,255,255,0.85)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(MAXP * 3);
    const pCol = new Float32Array(MAXP * 3);
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute("color", new THREE.BufferAttribute(pCol, 3));
    const pts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.3, map: sprite, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    orbG.add(pts);
    pts.renderOrder = 3;
    pts.frustumCulled = false;
    orbCore.renderOrder = 3;
    orbCoreHalo.renderOrder = 3;
    const focusMark = add(orbG, new THREE.TorusGeometry(0.07, 0.012, 8, 32), glow("#ffffff", 0.9));
    const seeds = Array.from({ length: MAXP }, (_, i) => ({ r: 0.15 + ((i * 0.618) % 1) * (ORB_R * 0.75), a: i * 2.399, y: ((i * 0.381) % 1) * 2 - 1, sp: 0.25 + ((i * 0.27) % 1) * 0.5 }));
    let orbSig = "";
    const tmpC = new THREE.Color();
    orbG.visible = false;

    // glossy studio floor: a mirror under a dark veil that fades into the page
    let mirror = null;
    let floorRing = null;
    if (withFloor) {
      mirror = new Reflector(new THREE.CircleGeometry(2.6, 64), { textureWidth: 1024, textureHeight: 1024, color: 0x6f6b85 });
      mirror.rotation.x = -Math.PI / 2;
      scene.add(mirror);
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d");
      const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
      gr.addColorStop(0, "rgba(10,9,16,0.6)");
      gr.addColorStop(0.45, "rgba(10,9,16,0.82)");
      gr.addColorStop(0.85, "rgba(10,9,16,1)");
      gr.addColorStop(1, "rgba(10,9,16,1)");
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 256);
      const vt = new THREE.CanvasTexture(c);
      vt.colorSpace = THREE.SRGBColorSpace;
      const veil = add(scene, new THREE.CircleGeometry(2.62, 64), new THREE.MeshBasicMaterial({ map: vt, transparent: true, depthWrite: false, toneMapped: false }), [0, 0.002, 0]);
      veil.rotation.x = -Math.PI / 2;
      floorRing = add(scene, new THREE.RingGeometry(1.15, 1.18, 96), new THREE.MeshBasicMaterial({ color: "#c6f432", transparent: true, opacity: 0.4, toneMapped: false }), [0, 0.004, 0]);
      floorRing.rotation.x = -Math.PI / 2;
    }

    const shadow = add(scene, new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: blobShadow(THREE, 256, 0.45, "40,20,110"), transparent: true, depthWrite: false }), [0, 0.01, 0]);
    shadow.rotation.x = -Math.PI / 2;

    /* ---------- motion ---------- */
    const lerp = (a, b, k) => a + (b - a) * k;
    const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
    // arm pose: [shoulder x (forward −), shoulder out (away from body +), elbow x (bend −), elbow twist]
    const A = (shX, shOut, elX, elZ = 0) => ({ shX, shOut, elX, elZ });
    const REST = A(0.05, 0.12, -0.15);
    const setArm = (S, p, k) => {
      S.sh.rotation.x = lerp(S.sh.rotation.x, p.shX, k);
      S.sh.rotation.z = lerp(S.sh.rotation.z, p.shOut * S.sgn, k);
      S.el.rotation.x = lerp(S.el.rotation.x, p.elX, k);
      S.el.rotation.z = lerp(S.el.rotation.z, p.elZ * S.sgn, k);
    };

    const cur = { look: { x: 0, y: 0 }, talk: 0, headY: 0, headX: 0, spin: 0, blush: 0, tuftV: 0, tuft: 0, prevHeadY: 0 };
    let blink = 0;
    let nextBlink = 2;
    let lastFace = 0;
    let lastMood = null;
    let moodAt = 0;
    let micro = null;
    let nextMicro = 5;
    let lastPx = 0;
    let lastPy = 0;
    let stillFor = 0;
    let petFor = 0;
    const born = performance.now() / 1000;
    const camLook = new THREE.Vector3(0, 1.55, 0);
    let camInit = false;

    return {
      update(dt, t) {
        const P = props.current;
        const home = P.pose === "home" || P.pose === "sit";
        const holding = P.pose === "orb";
        const m = P.mood;
        if (m !== lastMood) {
          lastMood = m;
          moodAt = t;
        }
        const since = t - moodAt;
        const k = Math.min(1, dt * 7);
        const age = t - born;

        // is the cursor resting on its head (petting)? has nobody moved for a while (sleep)?
        const fx = Math.max(-1, Math.min(1, pointer.x));
        const fy = Math.max(-1, Math.min(1, pointer.y));
        const moved = Math.abs(pointer.x - lastPx) + Math.abs(pointer.y - lastPy) > 0.002;
        lastPx = pointer.x;
        lastPy = pointer.y;
        stillFor = moved || m !== "idle" ? 0 : stillFor + dt;
        const overHead = Math.abs(pointer.x) < 0.45 && pointer.y > -0.95 && pointer.y < -0.05;
        petFor = overHead && !P.twin ? petFor + dt : 0;
        const pet = petFor > 0.35;
        const sleep = !P.twin && m === "idle" && stillFor > 25 && !holding && !reduce;
        const stars = !P.twin && m === "happy" && since < 2.6;
        const hearts = pet && petFor > 1.6;

        // ---- arm poses ----
        let lp = REST;
        let rp = REST;
        let lean = 0;
        let tilt = 0;
        let turn = null;
        let lift = 0;
        let scanning = false;
        const waving = !P.twin && (t - poke.current < 2.4 || (age > 0.8 && age < 3.2));
        const HOLD = A(-1.15, -0.42, -0.5, 0); // hands cupped around the orb

        if (m === "listening") {
          lp = A(-0.5, 0.05, -1.0);
          rp = A(-0.5, 0.05, -1.0);
          lean = 0.12;
          tilt = 0.16;
        } else if (m === "scanning") {
          rp = A(-1.6, -0.25, -1.5); // hand shading its eyes, looking far
          turn = Math.sin(t * 1.6) * 0.55;
          scanning = true;
        } else if (m === "thinking") {
          rp = A(-1.45, -0.45, -1.9); // hand on chin
          lp = A(-0.4, -0.1, -1.2);
          tilt = 0.16;
          turn = Math.sin(t * 0.7) * 0.15;
        } else if (m === "typing") {
          const tap = (o) => Math.sin(t * 15 + o) * 0.12;
          lp = A(-0.9 + tap(0), -0.1, -0.8);
          rp = A(-0.9 + tap(1.7), -0.1, -0.8);
          lean = 0.1;
        } else if (m === "happy") {
          if (since < 2.6) {
            rp = A(0, 2.6, -0.2); // both arms up, cheering
            lp = A(0, 2.6, -0.2);
            lift = since < 0.9 ? Math.sin((since / 0.9) * Math.PI) * 0.5 : 0;
            cur.spin = !P.twin && since < 0.9 ? ease(since / 0.9) * Math.PI * 2 : 0;
          } else {
            rp = A(0, 2.4 + Math.sin(t * 8) * 0.2, -0.3, 0.4 * Math.sin(t * 8));
          }
        } else if (m === "unsure") {
          const s = Math.min(1, since * 2.5);
          lp = A(-0.3, 0.9 * s, -1.3 * s, -0.7 * s); // shrug
          rp = A(-0.3, 0.9 * s, -1.3 * s, -0.7 * s);
          tilt = 0.28 * s;
        } else if (m === "alert") {
          lp = A(-0.7, 0.9, -1.4);
          rp = A(-0.7, 0.9, -1.4);
          turn = since < 1.2 ? Math.sin(t * 22) * 0.25 * (1 - since / 1.2) : 0;
        } else if (m === "idle" && !sleep) {
          if (!micro && t > nextMicro && !reduce) {
            const opts = ["look", "stretch", "nod", "bounce"];
            micro = { kind: opts[Math.floor(Math.random() * opts.length)], at: t };
          }
          if (micro) {
            const p = t - micro.at;
            const dur = { look: 3.2, stretch: 2.2, nod: 1.4, bounce: 1.2 }[micro.kind];
            if (p > dur) {
              micro = null;
              nextMicro = t + 5 + Math.random() * 5;
            } else if (micro.kind === "look") {
              turn = p < 1.4 ? -0.6 : p < 2.6 ? 0.55 : 0;
            } else if (micro.kind === "stretch") {
              lp = A(0, 2.7, -0.2);
              rp = A(0, 2.7, -0.2);
              lift = Math.sin(Math.min(1, p / dur) * Math.PI) * 0.15;
              tilt = -0.12;
            } else if (micro.kind === "nod") {
              tilt = Math.sin(p * 9) * 0.12;
            } else if (micro.kind === "bounce") {
              lift = Math.abs(Math.sin(p * Math.PI * 2.5)) * 0.18 * (1 - p / dur);
            }
          }
        }
        if (pet) {
          tilt = 0.22 + Math.sin(t * 3) * 0.06; // leans into the pat
          lp = A(-0.3, -0.2, -1.4);
          rp = A(-0.3, -0.2, -1.4);
        }
        if (sleep) {
          tilt = 0.1;
          lean = 0.16;
        }
        if (holding && m !== "alert") {
          lp = HOLD;
          rp = HOLD;
          if (m === "idle" && !micro) tilt = 0.06;
        }
        if (waving && !holding && m !== "typing" && m !== "thinking") {
          const wv = Math.sin(t * 11);
          rp = A(-0.2, 2.4 + wv * 0.15, -0.4, 0.5 * wv);
        }

        // ---- walk in, hover, spin ----
        const intro = P.twin ? 1 : ease(Math.min(1, age / 1.4));
        const bob = reduce || sleep ? 0 : Math.sin(t * 1.7) * 0.06;
        hover.position.x = lerp(-4.2, 0, intro);
        hover.position.y = Math.abs(bob) * 0.4 + lift + (intro < 1 ? Math.abs(Math.sin(t * 9)) * 0.06 : 0);
        hover.rotation.y = (1 - ease(Math.min(1, age / 1.5))) * (Math.PI / 2) * (P.twin ? 0 : 1) + cur.spin;
        // walking between pages (only the shared Echo, which has a floor)
        const wd = floor && !P.twin && !reduce ? walkBus.dir : 0;
        cur.walk = lerp(cur.walk || 0, wd ? 1 : 0, Math.min(1, dt * 8));
        const walking = cur.walk > 0.05;
        const stride = intro < 1 ? Math.sin(t * 9) * 0.55 * (1 - intro * 0.6) : walking ? Math.sin(t * 11) * 0.6 * cur.walk : 0;
        if (walking) hover.position.y += Math.abs(Math.cos(t * 11)) * 0.1 * cur.walk;
        LL.hip.rotation.x = lerp(LL.hip.rotation.x, stride - (lift > 0.05 ? 0.4 : 0), Math.min(1, dt * 12));
        RL.hip.rotation.x = lerp(RL.hip.rotation.x, -stride - (lift > 0.05 ? 0.4 : 0), Math.min(1, dt * 12));
        if (intro < 1 || walking) {
          lp = A(-stride * 0.6, 0.1, -0.3);
          rp = A(stride * 0.6, 0.1, -0.3);
        }
        setArm(L, lp, intro < 1 ? 0.3 : k);
        setArm(R, rp, intro < 1 ? 0.3 : k);

        body.rotation.x = lerp(body.rotation.x, lean + fy * 0.03, k * 0.6);
        body.rotation.y = lerp(body.rotation.y, sleep ? 0 : fx * 0.16, k * 0.5);
        body.rotation.z = lerp(body.rotation.z, reduce ? 0 : Math.sin(t * 0.9) * 0.02, k);
        bot.root.rotation.y = lerp(bot.root.rotation.y, walking ? (walkBus.dir || Math.sign(bot.root.rotation.y)) * 1.05 * cur.walk : home && !floor ? -0.3 : 0, walking ? Math.min(1, dt * 7) : k);
        if (walking) body.rotation.x += 0.1 * cur.walk;

        cur.headY = lerp(cur.headY, sleep ? 0 : turn !== null ? turn : fx * 0.45, k * 0.7);
        cur.headX = lerp(cur.headX, sleep ? 0.3 : (holding ? 0.2 : 0) + fy * 0.16 + (m === "typing" ? 0.12 : 0) + (m === "listening" ? 0.08 : 0), k * (sleep ? 0.15 : 0.7));
        head.rotation.y = cur.headY;
        head.rotation.x = cur.headX;
        head.rotation.z = lerp(head.rotation.z, tilt, k * 0.7);

        // springy bulb on its head: wobbles when the head moves
        const headVel = (cur.headY - cur.prevHeadY) / Math.max(dt, 1e-3);
        cur.prevHeadY = cur.headY;
        cur.tuftV += (-cur.tuft * 90 - cur.tuftV * 7 - headVel * 2.5 - lift * 4) * dt;
        cur.tuft += cur.tuftV * dt;
        tuft.rotation.z = cur.tuft;
        tuft.rotation.x = cur.tuft * 0.4;

        // ---- growth ----
        badge.visible = !P.twin && P.level >= 10;
        earHalo.forEach((h) => {
          h.visible = !P.twin && P.level >= 25;
          h.material.opacity = 0.35 + 0.25 * Math.sin(t * 2.4);
        });
        cap.visible = !P.twin && P.level >= 50;
        tassel.rotation.z = Math.sin(t * 2) * 0.15;

        // ---- glows follow the mood ----
        const col = P.twin ? TWIN_EYE : EYE[m] || EYE.idle;
        bot.mat.eye.color.setStyle(col);
        bot.chest.scale.setScalar(m === "scanning" || m === "typing" ? 1 + 0.12 * Math.sin(t * 8) : 1);

        // scanning rings
        rings.forEach((r, i) => {
          r.visible = scanning;
          if (scanning) {
            r.position.y = 1.5 + Math.sin(t * 1.8 + i * 2.1) * 1.1;
            r.material.opacity = 0.3 + 0.4 * Math.abs(Math.sin(t * 1.8 + i * 2.1));
          }
        });

        // floating icons
        const iconMode = hearts || pet ? "heart" : sleep ? "z" : stars ? "star" : null;
        icons.forEach((sp, i) => {
          const u = sp.userData;
          const n = iconMode === "star" ? 14 : 4;
          sp.visible = !!iconMode && i < n;
          if (!sp.visible) return;
          if (iconMode === "star") {
            const p = since / 2.6;
            sp.material.map = texStars[i % 4];
            sp.position.set(Math.cos(u.a + t) * u.r * (0.7 + p), 1.4 + (i % 5) * 0.35 + p * 0.8, Math.sin(u.a + t) * u.r * 0.5);
            sp.scale.setScalar(0.28 * (1 - p));
          } else {
            const p = (t * 0.45 + u.off + i * 0.25) % 1;
            sp.material.map = iconMode === "heart" ? texHeart : texZ;
            sp.position.set((iconMode === "z" ? 0.6 : (i - 1.5) * 0.35) + p * 0.3, 3.2 + p * 0.9, 0.3);
            sp.scale.setScalar(0.22 + p * 0.18);
            sp.material.opacity = Math.sin(p * Math.PI);
          }
        });

        // ---- the memory orb ----
        orbG.visible = holding;
        if (holding) {
          const kinds = P.orb || [];
          const n = Math.min(MAXP, kinds.length);
          const sig = kinds.join(",");
          if (sig !== orbSig) {
            orbSig = sig;
            for (let i = 0; i < MAXP; i++) {
              tmpC.setStyle(KIND_COL[kinds[i]] || "#ffffff");
              pCol.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
            }
            pGeo.attributes.color.needsUpdate = true;
            pGeo.setDrawRange(0, n);
          }
          for (let i = 0; i < n; i++) {
            const sd = seeds[i];
            const a = sd.a + t * sd.sp;
            const yy = sd.y * Math.sqrt(Math.max(0, ORB_R * ORB_R * 0.7 - sd.r * sd.r * 0.5)) * 0.8;
            pPos[i * 3] = Math.cos(a) * sd.r;
            pPos[i * 3 + 1] = yy + Math.sin(t * 0.8 + i) * 0.03;
            pPos[i * 3 + 2] = Math.sin(a) * sd.r;
          }
          pGeo.attributes.position.needsUpdate = true;
          const fi = P.orbFocus;
          focusMark.visible = fi >= 0 && fi < n;
          if (focusMark.visible) {
            focusMark.position.set(pPos[fi * 3], pPos[fi * 3 + 1], pPos[fi * 3 + 2]);
            focusMark.lookAt(camera.position);
            focusMark.scale.setScalar(1 + 0.3 * Math.sin(t * 8));
          }
          const busy = m === "scanning" || m === "thinking";
          threads.forEach((th, i) => {
            th.rotation.y = t * (busy ? 0.9 : 0.25) * (i % 2 ? 1 : -1);
            th.material.opacity = 0.35 + 0.3 * Math.sin(t * 1.7 + i);
          });
          orbG.rotation.y = t * 0.15;
          const op = 0.5 + 0.5 * Math.sin(t * (busy ? 6 : 2));
          orbCoreHalo.scale.setScalar(1 + 0.35 * op);
          orbHalo.material.opacity = 0.08 + 0.08 * op + (busy ? 0.08 : 0);
          orbCore.scale.setScalar(0.9 + 0.2 * op);
        }

        if (floorRing) floorRing.material.opacity = 0.25 + 0.15 * Math.sin(t * 2);
        // shadow
        const h = hover.position.y;
        shadow.position.x = hover.position.x;
        shadow.scale.setScalar(Math.max(0.4, 1 - h * 0.3));
        shadow.material.opacity = Math.max(0.2, 1 - h * 0.35);

        // ---- face ----
        nextBlink -= dt;
        if (nextBlink < 0) {
          blink = 1;
          nextBlink = 2.4 + Math.random() * 3;
        }
        blink = Math.max(0, blink - dt * 8);
        cur.look.x = lerp(cur.look.x, sleep ? 0 : turn !== null ? turn * 0.8 : fx, k);
        cur.look.y = lerp(cur.look.y, m === "typing" ? 0.7 : fy, k);
        cur.talk = P.talking ? 0.5 + 0.5 * Math.sin(t * 17) * Math.sin(t * 6.3) : lerp(cur.talk, 0, k);
        cur.blush = lerp(cur.blush, pet || stars || sleep || (m === "happy" && !P.twin) ? 0.85 : 0, Math.min(1, dt * 4));
        if (t - lastFace > 1 / 20) {
          lastFace = t;
          fg.setTransform(2, 0, 0, 2, 0, 0);
          fg.clearRect(0, 0, 512, 320);
          drawFace(fg, 512, 320, {
            mood: m,
            blink: blink > 0.5 ? 1 : 0,
            look: cur.look,
            talk: Math.abs(cur.talk),
            t,
            pet,
            hearts,
            stars,
            sleep,
            twin: P.twin,
            blush: cur.blush,
            screen: P.screen,
          });
          faceTex.needsUpdate = true;
        }

        // camera eases between poses (the shared robot changes pose between pages)
        const [cp, cl] = holding ? [[0, 2.1, 10.2], [0, 1.55, 0]] : home ? [[0.5, 2.4, 10.4], [0, 1.5, 0]] : [[0, 2.2, 11], [0, 1.6, 0]];
        const ck = camInit ? Math.min(1, dt * 4) : 1;
        camInit = true;
        camera.position.x = lerp(camera.position.x, cp[0], ck);
        camera.position.y = lerp(camera.position.y, cp[1], ck);
        camera.position.z = lerp(camera.position.z, cp[2], ck);
        camLook.x = lerp(camLook.x, cl[0], ck);
        camLook.y = lerp(camLook.y, cl[1], ck);
        camera.lookAt(camLook);
      },
      dispose() {
        envTex.dispose();
        pmrem.dispose();
        faceTex.dispose();
        sprite.dispose();
        texHeart.dispose();
        texZ.dispose();
        texStars.forEach((x) => x.dispose());
        bot.dispose();
        mirror?.dispose();
      },
    };
  });

  if (!webglAvailable())
    return (
      <div className={`robot3d fallback ${className}`} role="img" aria-label={label}>
        <span>🤖</span>
      </div>
    );
  return (
    <div
      ref={wrap}
      className={`robot3d ${className}`}
      role="img"
      aria-label={label}
      onClick={() => {
        poke.current = performance.now() / 1000;
        onPoke?.();
      }}
    />
  );
}
