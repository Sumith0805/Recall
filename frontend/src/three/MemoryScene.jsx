import { walkBus } from "./walkBus.js";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createBot } from "./bot.js";
import { webglAvailable } from "./useScene.js";

/*
  The memory galaxy: every past incident is a star, grouped by topic, with Echo
  standing in front. One canvas for everything (Echo + galaxy), capped at 30 fps,
  paused when hidden or off-screen, and dropped to 1x resolution if frames get slow.

  The page drives it through onReady(api):
    api.alert()          Echo turns to a new alert, red "!" face
    api.scan()           memory dust flows into Echo while it searches
    api.match(ids, text) beams to the matching stars, happy face, cheer
    api.noMatch()        "?" face, small shrug
    api.highlight(ids)   keep these stars lit (the selected alert)
    api.idle()
    api.headScreen()     {x, y} of Echo's head on screen (for confetti)
*/

const ECHO_PRO = { shell: "#2c2e35", accent: "#c6f432", eye: "#c6f432", dark: "#121317", glass: "#050506" };
// where topic clusters sit, as fractions of the visible area (most frequent topic first)
const SPOTS = [
  [0.3, 0.55], [0.7, 0.8], [0.06, 0.3], [0.95, 0.5], [0.5, 0.18], [0.15, 0.88],
  [0.78, 0.2], [0.98, 0.92], [0.42, 0.96], [0.6, 0.45], [0.02, 0.66], [0.86, 0.68],
];
const DEPTH = -6; // galaxy plane
const DIST = 12; // camera distance
const FOV = 35;

function glowTex() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.2, "rgba(255,255,255,.6)");
  r.addColorStop(0.5, "rgba(255,255,255,.12)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const bez = (a, c, b, t, out) => out.copy(a).multiplyScalar((1 - t) ** 2).addScaledVector(c, 2 * (1 - t) * t).addScaledVector(b, t * t);
const lerp = (a, b, k) => a + (b - a) * k;

export default function MemoryScene({ incidents, onReady, onTopic, reserveLeft = 0, reserveBottom = 0, className = "" }) {
  const wrap = useRef(null);
  const labelsEl = useRef(null);
  const live = useRef(null); // the running scene, so incidents can change without a rebuild
  const onTopicRef = useRef(onTopic);
  onTopicRef.current = onTopic;
  // pixels covered by panels on the left / at the bottom: stars stay out of there
  const reserve = useRef({ left: reserveLeft, bottom: reserveBottom });
  reserve.current = { left: reserveLeft, bottom: reserveBottom };

  useEffect(() => {
    const el = wrap.current;
    if (!el || !webglAvailable()) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = window.devicePixelRatio || 1;
    let PR = Math.min(dpr, 1.25);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(PR);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.style.display = "block";
    el.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.8;
    const key = new THREE.DirectionalLight("#ffffff", 1.2);
    key.position.set(3, 6, 6);
    const rim = new THREE.DirectionalLight("#c6f432", 2.4);
    rim.position.set(-4, 3, -5);
    const rim2 = new THREE.DirectionalLight("#ffffff", 0.9);
    rim2.position.set(5, 2, -4);
    scene.add(key, rim, rim2);
    const cam = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
    cam.position.set(0, 2.2, DIST);
    cam.lookAt(0, 2.2, 0);
    const GLOW = glowTex();
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

    /* ---------- Echo ---------- */
    const bot = createBot(ECHO_PRO);
    bot.root.rotation.y = -0.35;
    scene.add(bot.root);
    bot.eyes.forEach((e) => (e.visible = false));
    bot.smile.visible = false;
    const floorRing = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.14, 96), new THREE.MeshBasicMaterial({ color: "#c6f432", transparent: true, opacity: 0.35, toneMapped: false }));
    floorRing.rotation.x = -Math.PI / 2;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 48), new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.4 }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(floorRing, shadow);

    // face screen
    const fc = document.createElement("canvas");
    fc.width = 512;
    fc.height = 320;
    const fg = fc.getContext("2d");
    const faceTex = new THREE.CanvasTexture(fc);
    faceTex.colorSpace = THREE.SRGBColorSpace;
    faceTex.anisotropy = 4;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.75), new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    face.position.set(0, 0.6, 0.715);
    bot.head.add(face);
    const st = { face: "idle", text: "", pose: "idle", jump: -1, dust: -1, beam: -1, lookX: 0, lookY: 0 };
    const drawFace = (t) => {
      fg.clearRect(0, 0, 512, 320);
      const col = st.face === "alert" ? "#ff6b6b" : "#c6f432";
      fg.shadowColor = col;
      fg.shadowBlur = 6;
      fg.fillStyle = col;
      fg.strokeStyle = col;
      fg.lineCap = "round";
      const blink = t % 3.4 < 0.12 && st.face === "idle" ? 0.15 : 1;
      const ex = st.face === "idle" ? st.lookX * 22 : 0, ey = st.face === "idle" ? st.lookY * 14 : 0;
      const pill = (x, y, w, h) => {
        fg.beginPath();
        fg.roundRect(x - w / 2 + ex, y - (h * blink) / 2 + ey, w, h * blink, w / 2);
        fg.fill();
      };
      fg.textAlign = "center";
      if (st.face === "happy") {
        fg.lineWidth = 18;
        [176, 336].forEach((x) => {
          fg.beginPath();
          fg.arc(x, 150, 34, Math.PI * 1.1, Math.PI * 1.9);
          fg.stroke();
        });
        fg.font = "600 40px 'Geist Mono', monospace";
        fg.fillText(st.text, 256, 238);
      } else if (st.face === "scan") {
        const dx = Math.sin(t * 6) * 26;
        pill(176 + dx, 135, 46, 92);
        pill(336 + dx, 135, 46, 92);
        fg.globalAlpha = 0.5;
        fg.fillRect(70, 60 + ((t * 220) % 200), 372, 4);
        fg.globalAlpha = 1;
        fg.font = "500 26px 'Geist Mono', monospace";
        fg.fillText("searching memory…", 256, 252);
      } else if (st.face === "alert") {
        pill(176, 128, 60, 60);
        pill(336, 128, 60, 60);
        fg.font = "700 44px 'Geist Mono', monospace";
        fg.fillText("!", 256, 240);
      } else if (st.face === "unsure") {
        pill(176, 140, 46, 60);
        pill(336, 124, 46, 92);
        fg.font = "700 40px 'Geist Mono', monospace";
        fg.fillText("?", 256, 240);
      } else {
        pill(176, 130, 46, 92);
        pill(336, 130, 46, 92);
        fg.lineWidth = 10;
        fg.beginPath();
        fg.arc(256 + ex, 196 + ey, 22, 0.15 * Math.PI, 0.85 * Math.PI);
        fg.stroke();
      }
      // heartbeat along the bottom of the screen
      fg.shadowBlur = 0;
      fg.lineWidth = 4;
      fg.globalAlpha = 0.55;
      fg.beginPath();
      for (let x = 60; x <= 452; x += 4) {
        const p = ((x - 60) / 392 + t * 0.5) % 1;
        const beat = p > 0.46 && p < 0.54 ? Math.sin(((p - 0.46) / 0.08) * Math.PI * 2) * (st.face === "alert" ? 26 : 16) : 0;
        x === 60 ? fg.moveTo(x, 290 - beat) : fg.lineTo(x, 290 - beat);
      }
      fg.stroke();
      fg.globalAlpha = 1;
      faceTex.needsUpdate = true;
    };

    /* ---------- galaxy ---------- */
    const galaxy = new THREE.Group();
    galaxy.position.z = DEPTH;
    scene.add(galaxy);
    let stars = []; // { s, id, topic, ph, hot, local }
    let topics = []; // { name, ids, center, line, label }
    {
      const n = 900;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 34;
        pos[i * 3 + 1] = Math.random() * 16 - 4;
        pos[i * 3 + 2] = -Math.random() * 10;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      galaxy.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.06, color: "#a3a7b1", transparent: true, opacity: 0.7, depthWrite: false })));
    }
    let view = { hw0: 4, hh0: 2, hwg: 6, hhg: 3, bottom: 0 };
    const layoutStars = () => {
      topics.forEach((tp, i) => {
        const [fx, fy] = SPOTS[i % SPOTS.length];
        const jitter = i >= SPOTS.length ? 0.6 : 0;
        const w = el.clientWidth || 1, h = el.clientHeight || 1;
        const L = -1 + (2 * (reserve.current.left + 24)) / w, R = w < 640 ? 0.3 : 0.42; // Echo stands on the right
        const B = Math.min(0.6, (reserve.current.bottom + 30) / h) + 0.06, T = 1 - 90 / h;
        const u = L + fx * (R - L), v = B + fy * (T - B);
        tp.center.set(u * view.hwg + jitter, view.bottomG + v * view.hhg * 2, 0);
        tp.ids.forEach((id, k) => {
          const s = stars.find((x) => x.id === id);
          const a = (k / tp.ids.length) * Math.PI * 2 + i;
          const r = tp.ids.length > 1 ? 0.55 + tp.ids.length * 0.08 : 0;
          s.s.position.set(tp.center.x + Math.cos(a) * r, tp.center.y + Math.sin(a) * r * 0.7, Math.sin(a) * 0.4);
        });
        tp.glow?.position.set(tp.center.x, tp.center.y, -0.3);
        if (tp.line) {
          const pts = tp.ids.map((id) => stars.find((x) => x.id === id).s.position);
          tp.line.geometry.setFromPoints([...pts, pts[0]]);
        }
      });
    };
    const setIncidents = (list) => {
      // rebuild stars only (cheap): a handful of sprites
      stars.forEach((x) => {
        galaxy.remove(x.s);
        x.s.material.dispose();
      });
      topics.forEach((tp) => {
        if (tp.glow) {
          galaxy.remove(tp.glow);
          tp.glow.material.dispose();
        }
        if (tp.line) {
          galaxy.remove(tp.line);
          tp.line.geometry.dispose();
          tp.line.material.dispose();
        }
        tp.label?.remove();
      });
      const by = {};
      list.forEach((m) => (by[m.topic || "Other"] = by[m.topic || "Other"] || []).push(m.memory_id));
      topics = Object.entries(by)
        .sort((a, b) => b[1].length - a[1].length)
        .map(([name, ids]) => ({ name, ids, center: new THREE.Vector3() }));
      stars = [];
      topics.forEach((tp) => {
        tp.ids.forEach((id) => {
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: "#dfe8c8", transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
          s.scale.setScalar(0.8);
          galaxy.add(s);
          stars.push({ s, id, topic: tp.name, ph: Math.random() * 6, hot: false });
        });
        if (tp.ids.length > 1) {
          tp.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: "#c6f432", transparent: true, opacity: 0.07 + tp.ids.length * 0.02, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
          tp.glow.scale.setScalar(3 + tp.ids.length * 0.6);
          galaxy.add(tp.glow);
          tp.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: "#c6f432", transparent: true, opacity: 0.3, toneMapped: false }));
          galaxy.add(tp.line);
        }
        const lb = document.createElement(tp.ids.length > 1 ? "button" : "div");
        lb.className = `gx-label ${tp.ids.length > 1 ? "rec" : ""}`;
        lb.innerHTML = `${tp.name}${tp.ids.length > 1 ? `<em>${tp.ids.length}×</em>` : ""}`;
        if (tp.ids.length > 1) {
          lb.type = "button";
          lb.title = `${tp.name}: ${tp.ids.join(", ")}`;
          lb.onclick = () => onTopicRef.current?.(tp.name, tp.ids);
        }
        labelsEl.current?.appendChild(lb);
        tp.label = lb;
      });
      layoutStars();
    };

    /* ---------- memory dust: alert -> Echo ---------- */
    const DUST = reduce ? 0 : 80;
    const dPos = new Float32Array(Math.max(1, DUST) * 3);
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute("position", new THREE.BufferAttribute(dPos, 3));
    const dust = new THREE.Points(dGeo, new THREE.PointsMaterial({ size: 0.16, map: GLOW, color: "#c6f432", transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    dust.visible = false;
    dust.frustumCulled = false;
    scene.add(dust);
    const dSeed = Array.from({ length: DUST }, () => ({
      d: Math.random() * 0.9,
      s: new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.6),
      c: new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2),
    }));

    /* ---------- beams: Echo -> matched stars ---------- */
    const beams = Array.from({ length: 4 }, () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(41 * 3), 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#c6f432", transparent: true, opacity: 0.9, toneMapped: false, blending: THREE.AdditiveBlending }));
      const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: "#eaff9c", transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
      spark.scale.setScalar(0.5);
      line.visible = spark.visible = false;
      line.frustumCulled = false;
      scene.add(line, spark);
      return { line, spark, target: null };
    });

    /* ---------- size: frame Echo and the galaxy for this canvas ---------- */
    const resize = () => {
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      const hh0 = tan * DIST, hw0 = hh0 * cam.aspect;
      const hhg = tan * (DIST - DEPTH), hwg = hhg * cam.aspect;
      view = { hw0, hh0, hwg, hhg, bottomG: 2.2 - hhg };
      const narrow = w < 640;
      const scale = Math.min((hh0 * 2 * (narrow ? 0.5 : 0.4)) / 3.3, (hw0 * 2 * 0.24) / 3.3); // Echo fills ~60% of the height
      bot.root.scale.setScalar(scale);
      const x = narrow ? hw0 * 0.5 : hw0 * 0.7;
      const y = 2.2 - hh0 + 0.25;
      bot.root.position.set(x, y, 0.6);
      floorRing.position.set(x, y + 0.01, 0.6);
      shadow.position.set(x, y + 0.005, 0.6);
      floorRing.scale.setScalar(scale);
      shadow.scale.setScalar(scale);
      layoutStars();
      publishHome();
    };
    // tell the walking Echo where this Echo stands, so it can walk in and out of the galaxy
    const pv = new THREE.Vector3();
    const publishHome = () => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const p = bot.root.position, sc = bot.root.scale.y;
      pv.set(p.x, p.y, p.z).project(cam);
      const fx = r.left + ((pv.x + 1) / 2) * r.width, fy = r.top + ((1 - pv.y) / 2) * r.height;
      pv.set(p.x, p.y + 3.3 * sc, p.z).project(cam);
      const ty = r.top + ((1 - pv.y) / 2) * r.height;
      walkBus.home = { cx: fx, feet: fy, h: fy - ty };
    };
    walkBus.homeMounted = true;
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let pointer = { x: 0, y: 0 };
    const onMove = (e) => {
      const r = el.getBoundingClientRect();
      pointer = { x: Math.max(-1, Math.min(1, ((e.clientX - r.right + r.width * 0.15) / r.width) * 2)), y: Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1)) };
    };
    window.addEventListener("pointermove", onMove);

    /* ---------- API for the page ---------- */
    const timers = [];
    const later = (ms, f) => timers.push(setTimeout(f, ms));
    const v = new THREE.Vector3(), v2 = new THREE.Vector3();
    const setHot = (ids) => {
      const set = new Set(ids || []);
      stars.forEach((x) => (x.hot = set.has(x.id)));
      const hotTopics = new Set(stars.filter((x) => x.hot).map((x) => x.topic));
      topics.forEach((tp) => tp.label?.classList.toggle("hot", hotTopics.has(tp.name)));
    };
    const api = {
      alert() {
        st.face = "alert";
        st.pose = "look";
      },
      scan() {
        st.face = "scan";
        st.pose = "look";
        st.dust = 0;
        dust.visible = DUST > 0;
      },
      match(ids, text) {
        st.dust = -1;
        dust.visible = false;
        st.pose = "idle";
        const targets = stars.filter((x) => ids.includes(x.id));
        beams.forEach((b, i) => (b.target = targets[i] || null));
        st.beam = targets.length ? 0 : -1;
        setHot(ids);
        later(targets.length ? 900 : 0, () => {
          st.face = "happy";
          st.text = text || "";
          st.pose = "cheer";
          st.jump = reduce ? -1 : 0;
        });
        later(3600, () => {
          st.pose = "idle";
          st.face = "idle";
        });
      },
      noMatch() {
        st.dust = -1;
        dust.visible = false;
        st.face = "unsure";
        st.pose = "shrug";
        setHot([]);
        later(3200, () => {
          st.pose = "idle";
          st.face = "idle";
        });
      },
      highlight: setHot,
      idle() {
        st.face = "idle";
        st.pose = "idle";
        st.dust = -1;
        dust.visible = false;
      },
      headScreen() {
        bot.head.getWorldPosition(v).add(v2.set(0, 0.9 * bot.root.scale.x, 0)).project(cam);
        const r = el.getBoundingClientRect();
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
    };
    live.current = { setIncidents, relayout: () => layoutStars() };
    setIncidents(incidentsRef.current);
    resize();
    onReady?.(api);

    /* ---------- loop ---------- */
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);
    const clock = new THREE.Clock();
    const chest = new THREE.Vector3(), start = new THREE.Vector3(), antenna = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), ctl = new THREE.Vector3(), end = new THREE.Vector3();
    let raf, chk = 0, last = performance.now(), acc = 0, faceTick = 0, cost = 0, n = 0, costAt = performance.now();
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      acc += dt;
      // the observer can miss the first layout (lazy load); re-check our own position now and then
      if (!visible && (chk = (chk + 1) % 15) === 0) {
        const r = el.getBoundingClientRect();
        visible = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
      }
      if (!visible || document.hidden || acc < 1 / 30 - 0.002) return;
      const step = acc;
      acc = 0;
      // while the walking Echo is on its way back, this one stays hidden (never two Echos)
      const away = walkBus.incoming;
      if (bot.root.visible === away) {
        bot.root.visible = floorRing.visible = shadow.visible = !away;
        if (!away) publishHome();
      }
      const t0 = performance.now();
      const t = clock.getElapsedTime();

      // Echo
      bot.hover.position.y = Math.sin(t * 2) * 0.04 + (st.jump >= 0 ? Math.max(0, Math.sin(Math.min(st.jump, 1) * Math.PI)) * 0.7 : 0);
      if (st.jump >= 0 && (st.jump += step * 1.6) > 1.4) st.jump = -1;
      const look = st.pose === "look";
      st.lookX = lerp(st.lookX, pointer.x, 0.1);
      st.lookY = lerp(st.lookY, pointer.y, 0.1);
      bot.head.rotation.y = lerp(bot.head.rotation.y, look ? -0.6 : st.pose === "shrug" ? 0 : st.lookX * 0.4 + Math.sin(t * 0.7) * 0.08, 0.12);
      bot.head.rotation.x = lerp(bot.head.rotation.x, st.pose === "idle" ? st.lookY * 0.12 : 0, 0.1);
      bot.head.rotation.z = lerp(bot.head.rotation.z, st.pose === "shrug" ? 0.22 : look ? 0.08 : 0.04, 0.1);
      const up = st.pose === "cheer" ? 2.5 : st.pose === "shrug" ? 0.9 : 0.12;
      bot.L.sh.rotation.z = lerp(bot.L.sh.rotation.z, up, 0.18);
      bot.R.sh.rotation.z = lerp(bot.R.sh.rotation.z, -up, 0.18);
      const wave = st.pose === "cheer" ? Math.sin(t * 14) * 0.25 : 0;
      bot.L.el.rotation.z = lerp(bot.L.el.rotation.z, st.pose === "cheer" ? 0.4 + wave : st.pose === "shrug" ? 1.4 : 0, 0.2);
      bot.R.el.rotation.z = lerp(bot.R.el.rotation.z, st.pose === "cheer" ? -0.4 - wave : st.pose === "shrug" ? -1.4 : 0, 0.2);
      floorRing.material.opacity = 0.22 + 0.13 * Math.sin(t * 2);
      if ((faceTick = (faceTick + 1) % 2) === 0) drawFace(t);

      // galaxy
      galaxy.rotation.y = Math.sin(t * 0.05) * 0.05;
      stars.forEach((x) => {
        const k = x.hot ? 1.7 + Math.sin(t * 5 + x.ph) * 0.22 : 0.8 + Math.sin(t * 1.5 + x.ph) * 0.08;
        x.s.scale.setScalar(lerp(x.s.scale.x, k, 0.15));
        x.s.material.color.set(x.hot ? "#c6f432" : "#eef4dc");
      });
      topics.forEach((tp) => tp.line && (tp.line.material.opacity = tp.label?.classList.contains("hot") ? 0.75 : 0.3));

      // dust (loops while Echo searches)
      if (st.dust >= 0 && DUST) {
        st.dust += step;
        bot.chest.getWorldPosition(chest);
        start.set(-view.hw0 * 1.05, 2.2 + view.hh0 * 0.7, 1);
        for (let i = 0; i < DUST; i++) {
          const sd = dSeed[i];
          const k = (((st.dust - sd.d) / 1.0) % 1.3 + 1.3) % 1.3;
          const kk = Math.min(1, k);
          const e = kk * kk * (3 - 2 * kk);
          tmp.copy(start).add(sd.s);
          tmp2.set(-view.hw0 * 0.2, 2.2 + view.hh0 * 0.9, 2).add(sd.c);
          bez(tmp, tmp2, chest, e, tmp);
          dPos[i * 3] = tmp.x;
          dPos[i * 3 + 1] = tmp.y;
          dPos[i * 3 + 2] = k >= 1 || st.dust < sd.d ? -50 : tmp.z;
        }
        dGeo.attributes.position.needsUpdate = true;
      }

      // beams from Echo's antenna to the matched stars
      if (st.beam >= 0) {
        st.beam += step;
        bot.tuft.getWorldPosition(antenna);
        antenna.y += 0.25 * bot.root.scale.x;
        beams.forEach((b, i) => {
          if (!b.target) return (b.line.visible = b.spark.visible = false);
          end.copy(b.target.s.position).applyMatrix4(galaxy.matrixWorld);
          ctl.copy(antenna).lerp(end, 0.5).add(tmp.set(0, 2.2, 1));
          const arr = b.line.geometry.attributes.position.array;
          for (let j = 0; j <= 40; j++) {
            bez(antenna, ctl, end, j / 40, tmp);
            arr[j * 3] = tmp.x;
            arr[j * 3 + 1] = tmp.y;
            arr[j * 3 + 2] = tmp.z;
          }
          b.line.geometry.attributes.position.needsUpdate = true;
          const grow = Math.min(1, Math.max(0, (st.beam - i * 0.15) / 0.7));
          b.line.geometry.setDrawRange(0, Math.floor(grow * 41));
          b.line.visible = true;
          b.spark.visible = st.beam < 3;
          bez(antenna, ctl, end, grow < 1 ? grow : (st.beam * 0.8) % 1, b.spark.position);
          b.line.material.opacity = st.beam > 3 ? Math.max(0, 0.9 - (st.beam - 3)) : 0.9;
        });
        if (st.beam > 4) {
          st.beam = -1;
          beams.forEach((b) => (b.line.visible = b.spark.visible = false));
        }
      }

      renderer.render(scene, cam);

      // topic labels follow their stars
      const w = el.clientWidth, h = el.clientHeight;
      topics.forEach((tp) => {
        if (!tp.label) return;
        tmp.copy(tp.center).add(tmp2.set(0, tp.ids.length > 1 ? 0.95 : 0.5, 0)).applyMatrix4(galaxy.matrixWorld).project(cam);
        const lx = ((tmp.x + 1) / 2) * w, ly = ((1 - tmp.y) / 2) * h;
        const hide = lx < 60 || lx > w - 60 || ly < 54 || ly > h - 10 || (w < 640 && tp.ids.length < 2);
        tp.label.style.opacity = hide ? "0" : "1";
        tp.label.style.pointerEvents = hide ? "none" : "";
        tp.label.style.transform = `translate(${lx}px, ${ly}px) translate(-50%, -100%)`;
      });

      // drop to 1x resolution if frames are slow on this machine
      cost += performance.now() - t0;
      n++;
      if (now - costAt > 2000) {
        if (cost / n > 22 && PR > 1) {
          PR = 1;
          renderer.setPixelRatio(1);
          resize();
        }
        cost = n = 0;
        costAt = now;
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      walkBus.homeMounted = false;
      walkBus.leftHomeAt = performance.now();
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      topics.forEach((tp) => tp.label?.remove());
      live.current = null;
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((m) => {
          m.map?.dispose?.();
          m.dispose?.();
        });
      });
      GLOW.dispose();
      faceTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      bot.dispose?.();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    live.current?.relayout?.();
  }, [reserveLeft, reserveBottom]);

  // new or forgotten incidents: rebuild the stars without restarting the scene
  const incidentsRef = useRef(incidents);
  const sig = incidents.map((m) => m.memory_id + m.topic).join("|");
  useEffect(() => {
    incidentsRef.current = incidents;
    live.current?.setIncidents(incidents);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return (
    <div ref={wrap} className={`gx ${className}`} aria-label={`Memory galaxy: ${incidents.length} past incidents grouped by topic, with Echo`}>
      <div ref={labelsEl} className="gx-labels" />
    </div>
  );
}
