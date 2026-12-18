import { useEffect, useRef } from "react";
import * as THREE from "three";

/*
  Shared three.js setup: a transparent renderer that fills its wrapper,
  soft studio reflections (so glossy materials look like toys), resizing,
  pausing while off-screen, and full cleanup on unmount.

  build(ctx) creates the scene and returns { update(dt, t), dispose? }.
*/
let _gl;
export function webglAvailable() {
  if (_gl !== undefined) return _gl;
  try {
    const c = document.createElement("canvas");
    const g = window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"));
    _gl = !!g;
    g?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    _gl = false;
  }
  return _gl;
}

export function useScene(build, deps = []) {
  const wrap = useRef(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el || !webglAvailable()) return;
    // Start when the browser is idle, so two scenes don't freeze the page in the same frame.
    let stop = null;
    let cancelled = false;
    const start = () => {
      if (!cancelled) stop = init();
    };
    const id = window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 700 }) : setTimeout(start, 60);
    return () => {
      cancelled = true;
      if (window.cancelIdleCallback) window.cancelIdleCallback(id);
      clearTimeout(id);
      stop?.();
    };

    function init() {
    // Always smooth edges, and render a bit above screen resolution (max 2x) so the
    // glossy robot stays crisp. Only very slow machines fall back to screen resolution.
    const dpr = window.devicePixelRatio || 1;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(2, Math.max(dpr, 1.5)));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const pointer = { x: 0, y: 0 }; // -1..1 relative to this canvas
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const api = build({ THREE, scene, camera, renderer, pointer, reduce, el });

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const onMove = (e) => {
      const r = el.getBoundingClientRect();
      pointer.x = Math.max(-1.5, Math.min(1.5, ((e.clientX - r.left) / r.width) * 2 - 1));
      pointer.y = Math.max(-1.5, Math.min(1.5, ((e.clientY - r.top) / r.height) * 2 - 1));
    };
    window.addEventListener("pointermove", onMove);

    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);

    // Adaptive frame budget: on slow machines (no GPU) rendering can take longer
    // than a frame. Then drop the pixel ratio and leave the main thread idle at
    // least as long as each render took, so the page stays responsive.
    let raf;
    let last = performance.now();
    let cost = 0; // smoothed ms per render
    let nextAt = 0;
    let lowered = false;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden || now < nextAt) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      api.update(dt, now / 1000);
      const t0 = performance.now();
      renderer.render(scene, camera);
      const spent = performance.now() - t0;
      cost = cost ? cost * 0.85 + spent * 0.15 : spent;
      if (cost > 30 && !lowered) {
        lowered = true;
        renderer.setPixelRatio(Math.min(dpr, 1.5));
        resize();
      }
      nextAt = now + Math.max(1000 / 30 - 4, cost > 12 ? cost * 2 : 0); // at most ~30 fps
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      api.dispose?.();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((m) => {
          m.map?.dispose?.();
          m.dispose?.();
        });
      });
      renderer.dispose();
      renderer.forceContextLoss(); // free the GPU context right away (views remount)
      renderer.domElement.remove();
    };
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return wrap;
}

/* A soft round shadow texture for "blob" shadows under floating things. */
export function blobShadow(THREE, size = 128, alpha = 0.35, color = "40,20,90") {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, `rgba(${color},${alpha})`);
  grd.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* Glossy toy material. Phong instead of PBR + environment map: it looks just as
   shiny on a cartoon robot, but compiles and draws many times faster, which keeps
   laptops with integrated graphics smooth. Takes PBR-style options for convenience. */
export function glossy(THREE, color, { roughness = 0.3, metalness, envMapIntensity, clearcoat, clearcoatRoughness, ...o } = {}) {
  const r = Math.min(1, Math.max(0, roughness));
  return new THREE.MeshPhongMaterial({
    color,
    shininess: Math.round(4 + (1 - r) * (1 - r) * 110),
    specular: new THREE.Color(1, 1, 1).multiplyScalar(0.08 + (1 - r) * 0.32),
    ...o,
  });
}
