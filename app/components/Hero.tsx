"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import {
  MotionConfig,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
  type Variants,
} from "framer-motion";

/* ─────────────────────────────────────────
   Palette (project palette — do not add hues)
───────────────────────────────────────── */
const C = {
  bg: "#000000",
  red: "#cc0000",
  deepRed: "#a80000",
  cyan: "#00cccc",
  gold: "#d4a843",
  text: "#ffffff",
  muted: "rgba(170,170,170,0.85)",
  muted2: "rgba(120,120,120,0.95)",
} as const;

/* ─────────────────────────────────────────
   Slideshow content  →  put the 6 files in /public/hero/
   ORDER MATTERS: index 0 → 1 → 2 → loops.
   If a file ends up on the wrong slide, just swap the filenames below.
───────────────────────────────────────── */
interface Slide {
  id: string;
  desktop: string; // landscape 16:9
  mobile: string; // portrait
  alt: string;
}

const SLIDES: readonly Slide[] = [
  {
    id: "red-black",
    desktop: "/hero/hero-desktop1.png",
    mobile: "/hero/hero-mobile1.png",
    alt: "Two artists on stage under red stage lights: one rapping into a microphone, one in sunglasses and a chain",
  },
  {
    id: "electric-blue-red",
    desktop: "/hero/hero-desktop2.png",
    mobile: "/hero/hero-mobile2.png",
    alt: "Two artists in blue and red smoke: one in a dark sweatshirt looking down, one rapping in a white star jersey",
  },
  {
    id: "dark-blue-red",
    desktop: "/hero/hero-desktop3.png",
    mobile: "/hero/hero-mobile3.png",
    alt: "Two artists in blue and red smoke: one smiling with arms crossed, one rapping in a white star jersey",
  },
] as const;

/* Timing */
const HOLD_MS = 2700; // time an image rests before the next transition starts
const HOLD_MS_REDUCED = 4500;
const TRANSITION_S = 1.4;
const TRANSITION_S_REDUCED = 0.9;
const EASE_IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1];

/* Desktop composition: how far the artist image is pushed past the right edge of its panel
   (as a % of panel width). Larger = more space between headline and artists (n)
   and less empty space on the right (m). The photos have empty dark margin on their
   right side, so this is cropped dead space, not the artists. */
const DESKTOP_IMAGE_SHIFT = "-15%";

/* ─────────────────────────────────────────
   Ambient themes — one per slide (same order as SLIDES).
   Each is a stack of soft radial gradients on a solid dark base.
   Only OPACITY is animated between them (GPU-friendly, no repaint).
───────────────────────────────────────── */
interface Theme {
  base: string;
  gradients: string;
}

const THEMES: readonly Theme[] = [
  // 1 · deep red / black
  {
    base: "#060000",
    gradients: [
      "radial-gradient(ellipse 55% 60% at 74% 28%, rgba(204,0,0,0.50) 0%, rgba(120,0,0,0.26) 42%, transparent 72%)",
      "radial-gradient(ellipse 50% 55% at 22% 82%, rgba(110,0,0,0.38) 0%, transparent 70%)",
      "radial-gradient(ellipse 70% 50% at 50% 100%, rgba(168,0,0,0.22) 0%, transparent 75%)",
    ].join(","),
  },
  // 2 · electric blue / red
  {
    base: "#02030a",
    gradients: [
      "radial-gradient(ellipse 48% 62% at 26% 42%, rgba(20,90,255,0.48) 0%, rgba(10,50,170,0.24) 44%, transparent 72%)",
      "radial-gradient(ellipse 48% 62% at 80% 40%, rgba(214,10,20,0.46) 0%, rgba(130,0,10,0.22) 44%, transparent 72%)",
      "radial-gradient(ellipse 60% 40% at 50% 0%, rgba(60,40,160,0.18) 0%, transparent 75%)",
    ].join(","),
  },
  // 3 · dark blue / red
  {
    base: "#01020a",
    gradients: [
      "radial-gradient(ellipse 52% 66% at 22% 38%, rgba(12,48,170,0.42) 0%, rgba(6,24,100,0.24) 46%, transparent 74%)",
      "radial-gradient(ellipse 46% 60% at 82% 46%, rgba(160,0,24,0.40) 0%, rgba(90,0,12,0.20) 46%, transparent 74%)",
      "radial-gradient(ellipse 70% 46% at 50% 100%, rgba(8,30,120,0.26) 0%, transparent 76%)",
    ].join(","),
  },
] as const;

/* ─────────────────────────────────────────
   Fonts
───────────────────────────────────────── */
const CONDENSED_FONT = "'Barlow Condensed', Oswald, sans-serif";
const LABEL_FONT = "Oswald, Impact, sans-serif";
const NUMBER_FONT = "Impact, Oswald, sans-serif";

/* ─────────────────────────────────────────
   Slideshow engine
   One MotionValue ("progress") drives everything:
   integer part = current slide, fractional part = transition position.
   Because it's a MotionValue, advancing slides never re-renders React.
───────────────────────────────────────── */
interface Phase {
  role: "in" | "out" | "idle";
  t: number;
}

function phaseOf(v: number, i: number, n: number): Phase {
  const base = Math.floor(v + 1e-9);
  const t = Math.min(1, Math.max(0, v - base));
  const cur = ((base % n) + n) % n;
  const nxt = (cur + 1) % n;
  if (i === nxt) return { role: "in", t };
  if (i === cur) return { role: "out", t };
  return { role: "idle", t };
}

/** Opacity / z-order / transform for one layer. Incoming sits on top and fades in;
 *  outgoing stays underneath and fades late, so the frame never dips to black. */
function useLayerMotion(
  progress: MotionValue<number>,
  index: number,
  count: number,
  travel: number,
  zoom: number
) {
  const opacity = useTransform(progress, (v) => {
    const { role, t } = phaseOf(v, index, count);
    return role === "in" ? t : role === "out" ? 1 - t * t * t : 0;
  });
  const zIndex = useTransform(progress, (v) => {
    const { role } = phaseOf(v, index, count);
    return role === "in" ? 2 : role === "out" ? 1 : 0;
  });
  const x = useTransform(progress, (v) => {
    const { role, t } = phaseOf(v, index, count);
    return role === "in" ? travel * (1 - t) : role === "out" ? -travel * 0.6 * t : travel;
  });
  const scale = useTransform(progress, (v) => {
    const { role, t } = phaseOf(v, index, count);
    return role === "in" ? 1 + zoom * (1 - t) : role === "out" ? 1 - 0.015 * t : 1 + zoom;
  });
  return { opacity, zIndex, x, scale };
}

/** Auto-advance loop. Pauses while the tab is hidden, cleans up everything on unmount. */
function useSlideshow(progress: MotionValue<number>, count: number, reduce: boolean): void {
  useEffect(() => {
    const hold = reduce ? HOLD_MS_REDUCED : HOLD_MS;
    const duration = reduce ? TRANSITION_S_REDUCED : TRANSITION_S;
    let timer: number | undefined;
    let controls: ReturnType<typeof animate> | undefined;
    let target = Math.round(progress.get());

    const schedule = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(advance, hold);
    };

    function advance(): void {
      if (document.hidden) return; // resumed by visibilitychange
      target += 1;
      controls = animate(progress, target, {
        duration,
        ease: EASE_IN_OUT,
        onComplete: schedule,
      });
    }

    const onVisibility = (): void => {
      if (document.hidden) {
        window.clearTimeout(timer);
        controls?.stop();
        return;
      }
      const t = Math.ceil(progress.get() - 1e-6);
      target = t;
      if (Math.abs(progress.get() - t) > 1e-6) {
        controls = animate(progress, t, { duration: 0.6, ease: EASE_IN_OUT, onComplete: schedule });
      } else {
        schedule();
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      controls?.stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [progress, count, reduce]);
}

/** Tiny media-query hook (null until mounted, so SSR never guesses wrong).
 *  Used so only ONE image set is ever requested. */
function useMediaQuery(query: string): boolean | null {
  const [matches, setMatches] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const sync = (): void => setMatches(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [query]);
  return matches;
}

/* ─────────────────────────────────────────
   Ambient background layer (one per theme)
───────────────────────────────────────── */
function AmbientLayer({
  progress,
  index,
  theme,
}: {
  progress: MotionValue<number>;
  index: number;
  theme: Theme;
}): JSX.Element {
  const { opacity, zIndex } = useLayerMotion(progress, index, THEMES.length, 0, 0);
  return (
    <motion.div
      className="absolute inset-0"
      style={{
        opacity,
        zIndex,
        background: `${theme.gradients}, ${theme.base}`,
        willChange: "opacity",
      }}
    />
  );
}

/* ─────────────────────────────────────────
   One artist image layer
───────────────────────────────────────── */
function SlideLayer({
  progress,
  index,
  src,
  sizes,
  fit,
  objectPosition,
  travel,
  reduce,
}: {
  progress: MotionValue<number>;
  index: number;
  src: string;
  sizes: string;
  fit: "cover" | "contain";
  objectPosition: string;
  travel: number;
  reduce: boolean;
}): JSX.Element {
  const { opacity, zIndex, x, scale } = useLayerMotion(
    progress,
    index,
    SLIDES.length,
    reduce ? 0 : travel,
    reduce ? 0 : 0.04
  );
  const first = index === 0;

  return (
    <motion.div
      className="absolute inset-0"
      style={{
        opacity,
        zIndex,
        x,
        scale,
        willChange: "transform, opacity",
        backfaceVisibility: "hidden",
      }}
    >
      {/* All three are requested up-front (first one with priority) so the next slide is always decoded and ready */}
      <Image
        src={src}
        alt=""
        fill
        sizes={sizes}
        quality={90}
        priority={first}
        loading="eager"
        draggable={false}
        style={{
          objectFit: fit,
          objectPosition,
        }}
      />
    </motion.div>
  );
}

/* ─────────────────────────────────────────
   Desktop artist stack (landscape assets, 16:9 box → never cropped)
───────────────────────────────────────── */
function DesktopArtistStack({
  progress,
  reduce,
}: {
  progress: MotionValue<number>;
  reduce: boolean;
}): JSX.Element | null {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  if (!isDesktop) return null;

  return (
    /* top-edge fade (hugs the image, so no hard edge on tall screens) */
    <div
      role="img"
      aria-label="Lil Rome Praba and guest performing live on stage in coloured smoke"
      className="absolute bottom-0"
      style={{
        right: DESKTOP_IMAGE_SHIFT,
        aspectRatio: "16 / 9",
        width: "min(100%, calc(100svh * 16 / 9))",
        maskImage: "linear-gradient(to bottom, transparent 0%, #000 16%)",
        WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, #000 16%)",
      }}
    >
      {/* left-edge fade towards the headline */}
      <div
        className="absolute inset-0 overflow-hidden"
        style={{
          maskImage: "linear-gradient(to right, transparent 0%, #000 24%)",
          WebkitMaskImage: "linear-gradient(to right, transparent 0%, #000 24%)",
        }}
      >
        {SLIDES.map((s, i) => (
          <SlideLayer
            key={s.id}
            progress={progress}
            index={i}
            src={s.desktop}
            sizes="78vw"
            fit="cover" /* box is exactly 16:9, so this equals contain: nothing is cropped */
            objectPosition="50% 50%"
            travel={40}
            reduce={reduce}
          />
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────
   Mobile / tablet artist stack (portrait assets)
───────────────────────────────────────── */
function MobileArtistStack({
  progress,
  reduce,
}: {
  progress: MotionValue<number>;
  reduce: boolean;
}): JSX.Element | null {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  if (isDesktop !== false) return null;

  return (
    <div
      className="absolute inset-0"
      style={{
        maskImage: "linear-gradient(to bottom, #000 0%, #000 58%, transparent 100%)",
        WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 58%, transparent 100%)",
      }}
    >
      <div
        role="img"
        aria-label="Lil Rome Praba and guest performing live on stage in coloured smoke"
        className="hero-mobile-mask absolute inset-0 overflow-hidden"
      >
        {SLIDES.map((s, i) => (
          <SlideLayer
            key={s.id}
            progress={progress}
            index={i}
            src={s.mobile}
            sizes="(min-width: 768px) 560px, 100vw"
            fit="cover" /* anchored to the top so faces / upper bodies are always in frame */
            objectPosition="50% 6%"
            travel={24}
            reduce={reduce}
          />
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────
   Hook: normalised pointer position [-1, 1]
   Only listens on desktop-class pointers and
   when the user has not asked for reduced motion.
───────────────────────────────────────── */
function usePointer(): { x: MotionValue<number>; y: MotionValue<number> } {
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  useEffect(() => {
    const mq = window.matchMedia(
      "(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)"
    );

    const onMove = (e: PointerEvent): void => {
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      x.set((e.clientX - cx) / cx);
      y.set((e.clientY - cy) / cy);
    };

    const sync = (): void => {
      window.removeEventListener("pointermove", onMove);
      if (mq.matches) {
        window.addEventListener("pointermove", onMove, { passive: true });
      } else {
        x.set(0);
        y.set(0);
      }
    };

    sync();
    mq.addEventListener("change", sync);
    return () => {
      mq.removeEventListener("change", sync);
      window.removeEventListener("pointermove", onMove);
    };
  }, [x, y]);

  return { x, y };
}

/* ─────────────────────────────────────────
   Animated number counter
───────────────────────────────────────── */
interface CounterProps {
  target: number;
  decimals?: number;
}

function Counter({ target, decimals = 0 }: CounterProps): JSX.Element {
  const [val, setVal] = useState<string>(() => (0).toFixed(decimals));
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const format = (v: number): string =>
      decimals > 0 ? v.toFixed(decimals) : String(Math.round(v));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let controls: ReturnType<typeof animate> | undefined;

    const obs = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      obs.disconnect();
      if (reduce) {
        setVal(format(target));
        return;
      }
      controls = animate(0, target, {
        duration: 1.6,
        delay: 0.15,
        ease: "easeOut",
        onUpdate: (v: number) => setVal(format(v)),
      });
    });

    obs.observe(el);
    return () => {
      obs.disconnect();
      controls?.stop();
    };
  }, [target, decimals]);

  return <span ref={ref}>{val}</span>;
}

/* ─────────────────────────────────────────
   Kinetic per-letter typography reveal
   (reduced-motion is handled by <MotionConfig reducedMotion="user">)
───────────────────────────────────────── */
function KineticText({
  text,
  baseDelay = 0,
  letterDelay = 0.035,
}: {
  text: string;
  baseDelay?: number;
  letterDelay?: number;
}): JSX.Element {
  return (
    <>
      {Array.from(text).map((ch, i) => (
        <motion.span
          key={i}
          style={{ display: "inline-block", whiteSpace: "pre" }}
          initial={{ opacity: 0, y: 100, scaleY: 1.25, filter: "blur(10px)" }}
          animate={{ opacity: 1, y: 0, scaleY: 1, filter: "blur(0px)" }}
          transition={{
            duration: 0.75,
            delay: baseDelay + i * letterDelay,
            ease: [0.16, 1, 0.3, 1],
          }}
        >
          {ch}
        </motion.span>
      ))}
    </>
  );
}

/* ─────────────────────────────────────────
   Title: LIL ROME + outlined PRABA
   (own component so the glitch timer never re-renders the whole hero)
───────────────────────────────────────── */
function HeroTitle(): JSX.Element {
  const [burst, setBurst] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const on = window.setTimeout(() => setBurst(true), 1050);
    const off = window.setTimeout(() => setBurst(false), 1300);
    return () => {
      window.clearTimeout(on);
      window.clearTimeout(off);
    };
  }, []);

  return (
    <h1 aria-label="Lil Rome Praba" className="m-0">
      <span aria-hidden="true" className="hero-title-line hero-title-main">
        <span
          data-text="LIL ROME"
          className={`glitch${burst ? " glitch-active" : ""}`}
        >
          <KineticText text="LIL ROME" baseDelay={0.55} />
        </span>
      </span>
      <span aria-hidden="true" className="hero-title-line hero-title-outline">
        <span style={{ display: "inline-block" }}>
          <KineticText text="PRABA" baseDelay={0.75} />
        </span>
      </span>
    </h1>
  );
}

/* ─────────────────────────────────────────
   Listen Now CTA (hover equaliser lives in its own component)
───────────────────────────────────────── */
function ListenButton(): JSX.Element {
  const [hover, setHover] = useState(false);

  return (
    <motion.a
      href="#music"
      className="hero-btn-primary"
      aria-label="Listen now — jump to the music section"
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.96 }}
    >
      <span aria-hidden="true">▶</span>
      Listen Now
      <span
        aria-hidden="true"
        style={{ display: "inline-flex", alignItems: "flex-end", gap: 2, height: 14 }}
      >
        {[4, 10, 6, 12, 5].map((h, i) => (
          <motion.span
            key={i}
            style={{ width: 2, borderRadius: 1, background: "#ffffff" }}
            animate={{ height: hover ? [h, h + 6, h] : h }}
            transition={{
              duration: 0.5,
              repeat: hover ? Infinity : 0,
              repeatType: "mirror",
              delay: i * 0.06,
            }}
          />
        ))}
      </span>
    </motion.a>
  );
}

/* ─────────────────────────────────────────
   Stats (unchanged values)
───────────────────────────────────────── */
interface StatItem {
  target: number;
  decimals: number;
  suffix: string;
  label: string;
}

const STATS: StatItem[] = [
  { target: 2.4, decimals: 1, suffix: "M", label: "Monthly Listeners" },
  { target: 18, decimals: 0, suffix: "+", label: "Shows This Year" },
  { target: 3, decimals: 0, suffix: "", label: "Albums Dropped" },
];

/* ─────────────────────────────────────────
   Particles — kept minimal
───────────────────────────────────────── */
type ParticleKind = "dot" | "streak" | "square";
interface ParticleDef {
  kind: ParticleKind;
  color: string;
  left: string;
  top: string;
  size: number;
  duration: number;
  delay: number;
}

const PARTICLES: ParticleDef[] = [
  { kind: "dot", color: C.red, left: "8%", top: "24%", size: 3, duration: 3.4, delay: 0 },
  { kind: "square", color: C.deepRed, left: "22%", top: "70%", size: 4, duration: 4.2, delay: 0.3 },
  { kind: "streak", color: C.cyan, left: "41%", top: "36%", size: 14, duration: 3.8, delay: 0.6 },
  { kind: "dot", color: C.gold, left: "55%", top: "78%", size: 2, duration: 3.0, delay: 0.2 },
  { kind: "dot", color: C.red, left: "68%", top: "18%", size: 3, duration: 4.0, delay: 0.5 },
  { kind: "square", color: C.deepRed, left: "82%", top: "62%", size: 3, duration: 3.5, delay: 0.8 },
];

/* ─────────────────────────────────────────
   Framer Motion variants
───────────────────────────────────────── */
const containerVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.09, delayChildren: 0.55 } },
};

const slideUp: Variants = {
  hidden: { y: 60, opacity: 0 },
  show: { y: 0, opacity: 1, transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] } },
};

const fadeIn: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.9, ease: "easeOut" } },
};

const SPRING = { stiffness: 60, damping: 20 };

/* ─────────────────────────────────────────
   Styles that Tailwind can't express cleanly
───────────────────────────────────────── */
const HERO_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@500;700&family=Barlow+Condensed:wght@400;600;700&display=swap');

  /* ── headline ── */
  .hero-title-line {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    font-family: Impact, Oswald, 'Arial Black', sans-serif;
    font-weight: 700;
    font-synthesis: none;
    text-transform: uppercase;
    line-height: 0.9;
    letter-spacing: -0.02em;
    padding: 0.05em 0.05em 0.02em 0;
  }
  .hero-title-main    { font-size: clamp(54px, 21vw, 118px); color: ${C.text}; }
  .hero-title-outline {
    font-size: clamp(44px, 17.5vw, 98px);
    color: transparent;
    -webkit-text-stroke: 2px ${C.red};
    text-shadow: 3px 3px 0 rgba(168,0,0,0.28);
    margin-bottom: 1.25rem;
  }
  @media (min-width: 1024px) {
    .hero-title-main    { font-size: clamp(96px, 10vw, 168px); }
    .hero-title-outline { font-size: clamp(80px, 8.4vw, 142px); margin-bottom: 1.5rem; }
  }

  /* ── buttons ── */
  .hero-btn-primary {
    display: inline-flex; align-items: center; justify-content: center; gap: 10px;
    min-height: 48px; padding: 0 28px;
    background: linear-gradient(120deg, ${C.red} 0%, ${C.deepRed} 100%);
    color: #ffffff;
    font-family: ${LABEL_FONT};
    font-size: 12px; font-weight: 700;
    letter-spacing: 0.18em; text-transform: uppercase;
    text-decoration: none; border: none; cursor: pointer;
    position: relative; overflow: hidden;
    clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%);
    box-shadow: 0 0 22px rgba(204,0,0,0.28);
    transition: box-shadow 0.25s;
  }
  .hero-btn-primary::before {
    content: ''; position: absolute; inset: 0;
    background: linear-gradient(120deg, rgba(255,255,255,0.35) 0%, transparent 60%);
    transform: translateX(-120%);
    transition: transform 0.6s ease;
  }
  .hero-btn-primary:hover { box-shadow: 0 0 34px rgba(168,0,0,0.45); }
  .hero-btn-primary:hover::before { transform: translateX(120%); }

  .hero-btn-outline {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    min-height: 48px; padding: 0 28px;
    background: rgba(0,0,0,0.35); color: ${C.text};
    font-family: ${LABEL_FONT};
    font-size: 12px; font-weight: 700;
    letter-spacing: 0.18em; text-transform: uppercase;
    text-decoration: none; cursor: pointer;
    border: 1px solid rgba(204,0,0,0.45);
    clip-path: polygon(10px 0, 100% 0, 100% 100%, 0 100%, 0 10px);
    transition: border-color 0.25s, color 0.25s, box-shadow 0.25s;
  }
  .hero-btn-outline:hover {
    border-color: ${C.red};
    color: ${C.cyan};
    box-shadow: 0 0 20px rgba(0,204,204,0.22);
  }
  .hero-btn-primary:focus-visible,
  .hero-btn-outline:focus-visible { outline: 2px solid #ffffff; outline-offset: 3px; }
  @media (min-width: 640px) {
    .hero-btn-primary, .hero-btn-outline { padding: 0 36px; }
  }

  /* ── textures ── */
  .hero-scanlines {
    background-image: repeating-linear-gradient(
      0deg, transparent, transparent 2px,
      rgba(255,255,255,0.014) 2px, rgba(255,255,255,0.014) 4px
    );
  }
  .hero-grain {
    background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
    opacity: 0.07;
    mix-blend-mode: overlay;
  }

  /* ── glitch (headline, hover + one-shot burst) ── */
  .glitch { position: relative; display: inline-block; }
  .glitch:hover::before, .glitch.glitch-active::before,
  .glitch:hover::after,  .glitch.glitch-active::after {
    content: attr(data-text);
    position: absolute; top: 0; left: 0;
    font-family: inherit; font-size: inherit; font-weight: inherit;
    letter-spacing: inherit; text-transform: inherit; line-height: inherit;
  }
  .glitch:hover::before, .glitch.glitch-active::before {
    color: ${C.red};
    clip-path: polygon(0 20%, 100% 20%, 100% 40%, 0 40%);
    animation: glitch-a 0.25s steps(2) infinite;
  }
  .glitch:hover::after, .glitch.glitch-active::after {
    color: ${C.cyan};
    clip-path: polygon(0 60%, 100% 60%, 100% 80%, 0 80%);
    animation: glitch-b 0.25s steps(2) infinite;
  }
  @keyframes glitch-a { 0%,100% { transform: translateX(-3px); } 50% { transform: translateX(3px); } }
  @keyframes glitch-b { 0%,100% { transform: translateX(3px); }  50% { transform: translateX(-3px); } }

  /* ── misc decoration ── */
  .chain-line {
    width: 1px; height: 60px;
    background: linear-gradient(to bottom, ${C.gold}, transparent);
    margin: 0 auto;
  }
  @keyframes pulse-vline { 0%,100% { opacity: 0.25; } 50% { opacity: 0.6; } }
  .vline-pulse { animation: pulse-vline 3s ease-in-out infinite; }

  @keyframes shimmer {
    0%   { background-position: -200% center; }
    100% { background-position:  200% center; }
  }
  .hero-shimmer {
    background: linear-gradient(120deg, transparent 30%, rgba(255,255,255,0.05) 50%, transparent 70%);
    background-size: 200% 100%;
    animation: shimmer 8s linear infinite;
  }

  @keyframes ambient-float {
    0%,100% { transform: translateY(0); opacity: 0.55; }
    50%     { transform: translateY(-18px); opacity: 0.95; }
  }
  @keyframes dot-pulse {
    0%,100% { box-shadow: 0 0 0 0 rgba(212,168,67,0.45); }
    50%     { box-shadow: 0 0 0 6px rgba(212,168,67,0); }
  }
  @keyframes scroll-pulse {
    0%,100% { transform: scaleY(1); opacity: 0.5; }
    50%     { transform: scaleY(0.4); opacity: 1; }
  }

  /* tablet: soften the side edges of the centred portrait stack */
  @media (min-width: 768px) and (max-width: 1023px) {
    .hero-mobile-mask {
      -webkit-mask-image: linear-gradient(to right, transparent 0%, #000 12%, #000 88%, transparent 100%);
      mask-image: linear-gradient(to right, transparent 0%, #000 12%, #000 88%, transparent 100%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .vline-pulse, .hero-shimmer, .hero-particle, .hero-scroll-line, .hero-live-dot {
      animation: none !important;
    }
    .hero-particle { opacity: 0.5 !important; }
    .glitch::before, .glitch::after { display: none !important; }
  }
`;

/* ─────────────────────────────────────────
   Hero
───────────────────────────────────────── */
export default function Hero(): JSX.Element {
  const { x: px, y: py } = usePointer();

  // slideshow clock: a MotionValue, so slide changes never re-render React
  const progress = useMotionValue(0);
  const reduce = !!useReducedMotion();
  useSlideshow(progress, SLIDES.length, reduce);

  // very subtle parallax (only ever non-zero on desktop pointers)
  const bgX = useSpring(useTransform(px, [-1, 1], [6, -6]), SPRING);
  const bgY = useSpring(useTransform(py, [-1, 1], [4, -4]), SPRING);
  const artistX = useSpring(useTransform(px, [-1, 1], [-12, 12]), SPRING);
  const artistY = useSpring(useTransform(py, [-1, 1], [-6, 6]), SPRING);
  const fgX = useSpring(useTransform(px, [-1, 1], [-4, 4]), SPRING);
  const particleX = useSpring(useTransform(px, [-1, 1], [4, -4]), SPRING);

  return (
    <MotionConfig reducedMotion="user">
      <section
        id="home"
        className="relative isolate flex min-h-[100svh] flex-col overflow-hidden lg:flex-row lg:items-end"
        style={{ background: C.bg }}
      >
        <style>{HERO_CSS}</style>

        {/* ── L0 · ambient lighting: one themed gradient layer per slide, cross-faded by the slideshow clock ── */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[-12px] z-0 isolate"
          style={{ x: bgX, y: bgY, background: C.bg }}
        >
          {THEMES.map((theme, i) => (
            <AmbientLayer key={i} progress={progress} index={i} theme={theme} />
          ))}
        </motion.div>

        {/* ── L1 · dark cinematic vignette, scanlines, grain ── */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{
            background:
              "radial-gradient(ellipse 85% 80% at 50% 45%, transparent 40%, rgba(0,0,0,0.65) 100%)",
          }}
        />
        <div aria-hidden="true" className="hero-scanlines pointer-events-none absolute inset-0 z-[2]" />
        <div aria-hidden="true" className="hero-grain pointer-events-none absolute inset-0 z-[2]" />

        {/* energy pulse on load */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[3] motion-reduce:hidden"
          style={{
            background:
              "radial-gradient(ellipse 55% 55% at 70% 55%, rgba(204,0,0,0.35) 0%, rgba(168,0,0,0.2) 40%, transparent 70%)",
          }}
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: [0, 0.9, 0], scale: [0.5, 1.3, 1.5] }}
          transition={{ delay: 0.3, duration: 0.7, ease: "easeOut" }}
        />

        {/* pulsing vertical accent line (desktop) */}
        <div
          aria-hidden="true"
          className="vline-pulse pointer-events-none absolute bottom-0 left-[3.5%] top-0 z-[4] hidden w-px lg:block"
          style={{ background: "linear-gradient(to bottom, transparent, rgba(204,0,0,0.5), transparent)" }}
        />

        {/* ── L2a · DESKTOP artist slideshow ── */}
        <motion.div
          className="pointer-events-none absolute inset-y-0 right-0 z-[5] hidden w-[78%] lg:block"
          style={{ x: artistX, y: artistY }}
        >
          <motion.div
            className="absolute inset-0"
            initial={{ opacity: 0, scale: 1.04, x: 40 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            transition={{ delay: 0.45, duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
          >
            <DesktopArtistStack progress={progress} reduce={reduce} />

            {/* text-side fade and bottom fade */}
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background: `linear-gradient(to right, ${C.bg} 0%, rgba(0,0,0,0.45) 10%, transparent 26%)`,
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background: `linear-gradient(to top, ${C.bg} 0%, rgba(0,0,0,0.55) 12%, transparent 32%)`,
              }}
            />
            <div aria-hidden="true" className="hero-shimmer absolute inset-0" />

            {/* one-shot light sweep on reveal */}
            <motion.div
              aria-hidden="true"
              className="absolute inset-y-0 motion-reduce:hidden"
              style={{
                width: "35%",
                background: `linear-gradient(100deg, transparent, rgba(204,0,0,0.45) 40%, rgba(168,0,0,0.5) 60%, rgba(0,204,204,0.25) 75%, transparent)`,
                filter: "blur(2px)",
                mixBlendMode: "screen",
              }}
              initial={{ left: "-45%", opacity: 0 }}
              animate={{ left: "115%", opacity: [0, 1, 1, 0] }}
              transition={{ delay: 0.75, duration: 1.0, ease: "easeInOut" }}
            />

            {/* animated corner frame */}
            <svg
              aria-hidden="true"
              className="absolute inset-0 h-full w-full"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <polyline
                points="88,4 96,4 96,96 55,96"
                fill="none"
                stroke={C.red}
                strokeOpacity="0.4"
                strokeWidth="0.3"
                vectorEffect="non-scaling-stroke"
              />
              <circle r="1.1" fill={C.gold} className="motion-reduce:hidden">
                <animateMotion
                  dur="4.5s"
                  repeatCount="indefinite"
                  path="M88,4 L96,4 L96,96 L55,96"
                />
              </circle>
            </svg>

            {/* floating LIVE badge */}
            <motion.div
              className="absolute right-[1.5%] top-[40%] z-10 flex flex-col items-center"
              initial={{ opacity: 0, scale: 0.6, rotate: -8, y: 20 }}
              animate={{ opacity: 1, scale: 1, rotate: 0, y: 0 }}
              transition={{ delay: 1.4, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            >
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: "50%",
                  border: `2px solid ${C.gold}`,
                  background: "rgba(0,0,0,0.75)",
                  backdropFilter: "blur(4px)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 0 24px rgba(212,168,67,0.35)",
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 3 }}>
                  <span
                    className="hero-live-dot"
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: "50%",
                      background: C.gold,
                      animation: "dot-pulse 1.6s ease-in-out infinite",
                    }}
                  />
                  <span
                    style={{
                      fontFamily: NUMBER_FONT,
                      fontSize: 11,
                      color: C.gold,
                      letterSpacing: "0.1em",
                    }}
                  >
                    LIVE
                  </span>
                </span>
                <span
                  style={{ fontFamily: NUMBER_FONT, fontSize: 18, color: C.text, lineHeight: 1 }}
                >
                  2026
                </span>
              </div>
              <div className="chain-line" />
            </motion.div>
          </motion.div>
        </motion.div>

        {/* ── L2b · MOBILE / TABLET artist slideshow (in normal flow, above the text) ── */}
        <motion.div
          className="pointer-events-none relative z-[5] mx-auto h-[60svh] max-h-[700px] min-h-[420px] w-full shrink-0 md:max-w-[560px] lg:hidden"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        >
          <MobileArtistStack progress={progress} reduce={reduce} />

          {/* top fade (under the nav) and bottom fade into the text block */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 z-10 h-20"
            style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0.65), transparent)" }}
          />
        </motion.div>

        {/* ── L3 · scrims that keep text readable ── */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-[6] hidden w-[50%] lg:block"
          style={{
            background:
              "linear-gradient(to right, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.5) 55%, transparent 100%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[7] h-[45%] lg:h-[22%]"
          style={{
            background: `linear-gradient(to top, ${C.bg} 0%, rgba(0,0,0,0.82) 40%, transparent 100%)`,
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-[6] hidden h-28 lg:block"
          style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0.7), transparent)" }}
        />

        {/* hairlines */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 right-0 top-0 z-30 h-px"
          style={{ background: `linear-gradient(to right, transparent, ${C.red}, transparent)` }}
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: 1, ease: "easeOut" }}
        />
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 h-px"
          style={{ background: `linear-gradient(to right, transparent, ${C.deepRed}, transparent)` }}
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: 1, delay: 0.2, ease: "easeOut" }}
        />

        {/* ── L4 · content ── */}
        <motion.div
          className="relative z-20 mx-auto -mt-10 w-full max-w-[600px] px-5 pb-12 sm:px-8 lg:mt-0 lg:max-w-[1600px] lg:px-14 lg:pb-20 lg:pt-28"
          style={{ x: fgX }}
        >
          <motion.div
            className="max-w-2xl"
            variants={containerVariants}
            initial="hidden"
            animate="show"
          >
            {/* label row */}
            <motion.div className="mb-3 flex items-center gap-3" variants={fadeIn}>
              <motion.div
                style={{ width: 32, height: 2, background: C.red, originX: 0 }}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ delay: 0.2, duration: 0.5 }}
              />
              <span
                className="font-bold"
                style={{
                  fontFamily: LABEL_FONT,
                  fontSize: 10,
                  letterSpacing: "0.32em",
                  color: C.red,
                  textTransform: "uppercase",
                }}
              >
                Official Artist Page · Est. 2026
              </span>
            </motion.div>

            {/* headline */}
            <HeroTitle />

            {/* tagline */}
            <motion.p
              variants={slideUp}
              className="max-w-xs sm:max-w-sm"
              style={{
                fontFamily: CONDENSED_FONT,
                fontSize: "clamp(14px, 2vw, 17px)",
                fontWeight: 600,
                color: C.text,
                textTransform: "uppercase",
                letterSpacing: "0.1em",
                lineHeight: 1.65,
                margin: "0 0 1.75rem",
              }}
            >
              Straight from the underground. Every bar unfiltered,{" "}
              <span style={{ color: C.red }} className="font-bold">
                no filter, raw energy
              </span>
              .
            </motion.p>

            {/* CTAs */}
            <motion.div
              className="mb-8 flex flex-wrap items-center gap-3 sm:mb-10 sm:gap-4"
              variants={slideUp}
            >
              <ListenButton />
              <motion.a
                href="#shows"
                className="hero-btn-outline"
                aria-label="Tour dates — jump to the shows section"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
              >
                Tour Dates
              </motion.a>
            </motion.div>

            {/* stats */}
            <motion.dl
              className="m-0 grid max-w-md grid-cols-3 gap-3 border-t border-white/10 pt-5 sm:gap-8 lg:flex lg:max-w-none lg:gap-14 lg:border-t-0 lg:pt-0"
              variants={fadeIn}
            >
              {STATS.map(({ target, decimals, suffix, label }) => (
                <motion.div
                  key={label}
                  whileHover={{ y: -4 }}
                  transition={{ type: "spring", stiffness: 300, damping: 20 }}
                >
                  <dd
                    className="m-0"
                    style={{
                      fontFamily: NUMBER_FONT,
                      fontSize: "clamp(26px, 7vw, 42px)",
                      color: C.gold,
                      lineHeight: 1,
                      textShadow: "0 0 18px rgba(212,168,67,0.3)",
                    }}
                  >
                    <Counter target={target} decimals={decimals} />
                    {suffix}
                  </dd>
                  <dt
                    style={{
                      fontFamily: LABEL_FONT,
                      fontSize: 9,
                      textTransform: "uppercase",
                      letterSpacing: "0.2em",
                      color: C.muted2,
                      marginTop: 6,
                      lineHeight: 1.4,
                    }}
                  >
                    {label}
                  </dt>
                </motion.div>
              ))}
            </motion.dl>
          </motion.div>
        </motion.div>

        {/* floating graphic label (desktop) */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute right-10 top-10 z-20 hidden lg:block"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.6, duration: 0.8 }}
          style={{
            fontFamily: LABEL_FONT,
            fontSize: 10,
            letterSpacing: "0.28em",
            color: C.muted2,
            textTransform: "uppercase",
            writingMode: "vertical-rl",
          }}
        >
          Sound / Culture
        </motion.div>

        {/* scroll indicator (desktop) */}
        <motion.div
          aria-hidden="true"
          className="absolute bottom-8 right-8 z-20 hidden flex-col items-center gap-2 lg:flex"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.8, duration: 0.8 }}
        >
          <span
            style={{
              fontFamily: LABEL_FONT,
              fontSize: 9,
              letterSpacing: "0.3em",
              color: C.muted,
              textTransform: "uppercase",
              writingMode: "vertical-rl",
            }}
          >
            Scroll
          </span>
          <div
            className="hero-scroll-line"
            style={{
              width: 1,
              height: 48,
              background: `linear-gradient(to bottom, ${C.red}, transparent)`,
              transformOrigin: "top",
              animation: "scroll-pulse 2s ease-in-out infinite",
            }}
          />
        </motion.div>

        {/* floating particles */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[8]"
          style={{ x: particleX }}
        >
          {PARTICLES.map((p, i) => {
            const shape: CSSProperties =
              p.kind === "streak"
                ? { width: p.size, height: 2, borderRadius: 1 }
                : p.kind === "square"
                  ? { width: p.size, height: p.size, borderRadius: 2 }
                  : { width: p.size, height: p.size, borderRadius: "50%" };

            return (
              <span
                key={i}
                className="hero-particle absolute"
                style={{
                  ...shape,
                  background: p.color,
                  left: p.left,
                  top: p.top,
                  boxShadow: `0 0 8px ${p.color}`,
                  opacity: 0,
                  animation: `ambient-float ${p.duration}s ease-in-out ${1.7 + p.delay}s infinite`,
                }}
              />
            );
          })}
        </motion.div>
      </section>
    </MotionConfig>
  );
}