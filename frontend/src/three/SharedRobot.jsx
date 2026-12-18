import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

// three.js is most of the download: load it in its own file so the page shows first.
const Robot3D = lazy(() => import("./Robot3D.jsx"));

/*
  One Echo for the whole app. Each page puts a <RobotSlot …/> where the robot
  should stand; the single robot glides from slot to slot when you change page,
  so it is never rebuilt (faster) and feels like one companion.
*/
const Ctx = createContext(null);

export function RobotProvider({ children }) {
  const [slot, setSlot] = useState(null); // { el, sig }
  const latest = useRef({});
  const update = useCallback((el, props) => {
    latest.current = props;
    const sig = JSON.stringify(props);
    setSlot((s) => (s && s.el === el && s.sig === sig ? s : { el, sig }));
  }, []);
  const clear = useCallback((el) => setSlot((s) => (s && s.el === el ? null : s)), []);
  const api = useMemo(() => ({ update, clear }), [update, clear]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <Floating slot={slot} props={latest.current} />
    </Ctx.Provider>
  );
}

export function RobotSlot({ className = "", ...props }) {
  const c = useContext(Ctx);
  const ref = useRef(null);
  useLayoutEffect(() => {
    c.update(ref.current, props);
  });
  useEffect(() => {
    const el = ref.current;
    return () => c.clear(el);
  }, [c]);
  return <div ref={ref} className={`robot3d robot-slot ${className}`} />;
}

import { walkBus } from "./walkBus.js";

// Echo walks (not slides) between pages: ~1.1s, with steps, facing the way it goes
const WALK_MS = 1100;
const CURVE = "cubic-bezier(.45,0,.25,1)";
const MOVE = `transform ${WALK_MS}ms ${CURVE}, opacity 0.3s`;
// how Robot3D frames Echo inside its box: Echo is FIT_H of the box height, feet FEET of the way down
const FIT_H = 0.6, FEET = 0.88, ASPECT = 1.07;
const homeBox = (h) => {
  const H = h.h / FIT_H, W = H * ASPECT;
  return { top: h.feet - H * FEET, left: h.cx - W / 2, width: W, height: H };
};
const put = (b, r) => {
  b.style.top = `${r.top}px`;
  b.style.left = `${r.left}px`;
  b.style.width = `${r.width}px`;
  b.style.height = `${r.height}px`;
};
const rectOf = (b) => ({ top: parseFloat(b.style.top || 0), left: parseFloat(b.style.left || 0), width: parseFloat(b.style.width || 0), height: parseFloat(b.style.height || 0) });
// FLIP: size the box for where Echo is going (so its canvas never resizes mid-walk),
// start it scaled/moved to where Echo is now, then let the transform run back to none
function flip(b, from, to) {
  const s = from.height && to.height ? from.height / to.height : 1;
  const dx = from.left + from.width / 2 - to.left - (to.width * s) / 2;
  const dy = from.top + from.height - to.top - to.height * s;
  b.style.transition = "none";
  b.style.transformOrigin = "0 0";
  put(b, to);
  b.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
  void b.offsetWidth;
  b.style.transition = MOVE;
  b.style.transform = "none";
  return Math.sign(to.left + to.width / 2 - (from.left + from.width / 2));
}

function Floating({ slot, props }) {
  const box = useRef(null);
  const lastEl = useRef(null);
  useEffect(() => {
    let raf;
    const walkTo = (b, dir) => {
      walkBus.dir = dir || 1;
      b.style.pointerEvents = "none";
      clearTimeout(b._t);
      b._t = setTimeout(() => {
        b.style.transition = "opacity 0.3s";
        walkBus.dir = 0;
      }, WALK_MS + 60);
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const b = box.current;
      const el = slot?.el;
      if (!b) return;
      const now = performance.now();
      if (!el || !el.isConnected) {
        b._gone = b._gone || now;
        if (b._homing) return;
        // going back to Incidents: walk into the galaxy, then hand over to the galaxy's Echo
        if (lastEl.current && b.style.display !== "none" && walkBus.homeMounted && walkBus.home && now - b._gone < 500) {
          b._homing = true;
          walkBus.incoming = true;
          walkTo(b, flip(b, rectOf(b), homeBox(walkBus.home)));
          b._h = setTimeout(() => {
            b.style.transition = "none";
            b.style.opacity = "0";
            b.style.display = "none";
            walkBus.incoming = false;
            walkBus.dir = 0;
            lastEl.current = null;
            b._homing = false;
          }, WALK_MS + 120);
          return;
        }
        // a page change briefly has no slot: wait a moment before hiding
        if (now - b._gone > 500) {
          b.style.opacity = "0";
          b.style.pointerEvents = "none";
          // fully hidden, so its render loop pauses (pages like Incidents draw their own Echo)
          if (now - b._gone > 800) {
            b.style.display = "none";
            lastEl.current = null;
          }
        }
        return;
      }
      if (b._homing) {
        // changed page again mid-walk: carry on to the new page from here
        clearTimeout(b._h);
        b.style.transform = "none";
        b._homing = false;
        walkBus.incoming = false;
      }
      b._gone = 0;
      if (b.style.display === "none") b.style.display = "";
      const r = el.getBoundingClientRect();
      if (el !== lastEl.current) {
        const to = { top: r.top, left: r.left, width: r.width, height: r.height };
        if (!lastEl.current && walkBus.home && now - walkBus.leftHomeAt < 1500) {
          // leaving Incidents: start exactly where the galaxy's Echo stood, then walk here
          b.style.opacity = "1";
          walkTo(b, flip(b, homeBox(walkBus.home), to));
        } else if (lastEl.current) {
          walkTo(b, flip(b, rectOf(b), to));
        } else {
          b.style.transition = "none";
          b.style.transform = "none";
        }
        lastEl.current = el;
      }
      b.style.opacity = "1";
      if (!walkBus.dir) b.style.pointerEvents = "auto";
      put(b, r);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [slot]);
  return (
    <div ref={box} className="robot-float" style={{ opacity: 0 }}>
      <Suspense fallback={null}><Robot3D floor {...props} className="robot-shared" /></Suspense>
    </div>
  );
}
