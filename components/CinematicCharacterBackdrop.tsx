"use client";

import { useEffect, useRef, useState } from "react";

interface AmbientParticle {
  side: "left" | "right";
  x: string;
  y: string;
  size: number;
  tone: "mint" | "emerald" | "gold";
  curve: "a" | "b" | "c";
  delay: string;
  duration: string;
  blur?: number;
  desktopOnly?: boolean;
}

const LEFT_PARTICLES: AmbientParticle[] = [
  // Left edge & upper margin around heading (never directly over headline letters)
  { side: "left", x: "2.5%", y: "18%", size: 3, tone: "mint", curve: "a", delay: "0s", duration: "11s", blur: 0.5 },
  { side: "left", x: "5.2%", y: "34%", size: 2, tone: "emerald", curve: "b", delay: "1.6s", duration: "13s" },
  { side: "left", x: "1.8%", y: "52%", size: 4, tone: "mint", curve: "c", delay: "0.8s", duration: "12.5s", blur: 1 },
  { side: "left", x: "7.5%", y: "66%", size: 2.5, tone: "gold", curve: "a", delay: "2.4s", duration: "10.8s" },
  { side: "left", x: "4.0%", y: "82%", size: 3.5, tone: "emerald", curve: "b", delay: "3.2s", duration: "14s", blur: 0.8 },
  // Negative space surrounding upload zone & lower-left deck
  { side: "left", x: "11.5%", y: "12%", size: 2, tone: "gold", curve: "c", delay: "4.1s", duration: "11.6s", desktopOnly: true },
  { side: "left", x: "14.2%", y: "44%", size: 2.2, tone: "emerald", curve: "a", delay: "1.1s", duration: "12.2s", desktopOnly: true },
  { side: "left", x: "9.8%", y: "74%", size: 3, tone: "mint", curve: "b", delay: "2.9s", duration: "13.4s", blur: 0.6 },
  { side: "left", x: "18.5%", y: "88%", size: 2.5, tone: "emerald", curve: "c", delay: "0.4s", duration: "11.2s", desktopOnly: true },
  { side: "left", x: "23.0%", y: "15%", size: 2.2, tone: "mint", curve: "b", delay: "3.7s", duration: "12.8s", desktopOnly: true },
  { side: "left", x: "28.5%", y: "78%", size: 2, tone: "gold", curve: "a", delay: "5.0s", duration: "10.6s", desktopOnly: true },
  { side: "left", x: "35.5%", y: "90%", size: 3, tone: "emerald", curve: "c", delay: "1.9s", duration: "13.8s", blur: 0.8, desktopOnly: true },
  // Bridge drift between character aura & left atmosphere
  { side: "left", x: "44.0%", y: "24%", size: 2, tone: "mint", curve: "b", delay: "2.1s", duration: "14.5s", desktopOnly: true },
  { side: "left", x: "47.5%", y: "62%", size: 2.5, tone: "emerald", curve: "a", delay: "4.4s", duration: "12.9s", desktopOnly: true },
];

const RIGHT_PARTICLES: AmbientParticle[] = [
  { side: "right", x: "7%", y: "20%", size: 2.5, tone: "mint", curve: "a", delay: "0s", duration: "9.5s" },
  { side: "right", x: "16%", y: "58%", size: 2, tone: "emerald", curve: "b", delay: "1.8s", duration: "11s" },
  { side: "right", x: "24%", y: "32%", size: 3, tone: "mint", curve: "c", delay: "0.9s", duration: "10.2s", blur: 0.6 },
  { side: "right", x: "11%", y: "74%", size: 2, tone: "gold", curve: "a", delay: "3.1s", duration: "12s" },
  { side: "right", x: "31%", y: "48%", size: 2.5, tone: "emerald", curve: "b", delay: "2.2s", duration: "9.8s", desktopOnly: true },
  { side: "right", x: "5%", y: "44%", size: 2, tone: "mint", curve: "c", delay: "4.0s", duration: "10.8s", desktopOnly: true },
  { side: "right", x: "20%", y: "14%", size: 2, tone: "emerald", curve: "a", delay: "1.4s", duration: "11.4s", desktopOnly: true },
  { side: "right", x: "38%", y: "68%", size: 2, tone: "mint", curve: "b", delay: "2.9s", duration: "10.5s", desktopOnly: true },
];

const ALL_PARTICLES = [...LEFT_PARTICLES, ...RIGHT_PARTICLES];

export function CinematicCharacterBackdrop() {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const figureWrapRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [ctaBoost, setCtaBoost] = useState(false);
  const [charHover, setCharHover] = useState(false);

  useEffect(() => {
    if (imgRef.current?.complete) {
      queueMicrotask(() => setLoaded(true));
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    const onPointerOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".flow-btn-primary")) {
        setCtaBoost(true);
      }
    };
    const onPointerOut = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".flow-btn-primary")) {
        setCtaBoost(false);
      }
    };

    document.addEventListener("pointerover", onPointerOver, { passive: true });
    document.addEventListener("pointerout", onPointerOut, { passive: true });

    if (reduced || !finePointer) {
      return () => {
        document.removeEventListener("pointerover", onPointerOver);
        document.removeEventListener("pointerout", onPointerOut);
      };
    }

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let rafId = 0;
    let hoveringCharacter = false;

    const tick = () => {
      currentX += (targetX - currentX) * 0.065;
      currentY += (targetY - currentY) * 0.065;
      const el = layerRef.current;
      if (el) {
        el.style.setProperty("--px", `${currentX.toFixed(2)}px`);
        el.style.setProperty("--py", `${currentY.toFixed(2)}px`);
      }
      if (
        Math.abs(targetX - currentX) > 0.05 ||
        Math.abs(targetY - currentY) > 0.05
      ) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      targetX = nx * 20;
      targetY = ny * 13;
      if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }

      const figRect = figureWrapRef.current?.getBoundingClientRect();
      if (figRect) {
        const inside =
          e.clientX >= figRect.left + figRect.width * 0.22 &&
          e.clientX <= figRect.right &&
          e.clientY >= figRect.top &&
          e.clientY <= figRect.bottom;
        if (inside !== hoveringCharacter) {
          hoveringCharacter = inside;
          setCharHover(inside);
        }
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerout", onPointerOut);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const auraIntensified = ctaBoost || charHover;

  return (
    <div
      ref={layerRef}
      aria-hidden="true"
      className={`flow-character-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden select-none transition-opacity duration-700 ${
        loaded ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* Subtle left-edge emerald energy mist linking atmosphere to the character */}
      <div className="flow-left-energy-haze absolute inset-y-0 left-0 w-[46%]" />

      {/* Left-Side Flowing Emerald Topographic Particle-Cloud Nebula */}
      <div
        className={`flow-nebula-wrap ${
          auraIntensified ? "flow-nebula-wrap--boost" : ""
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/emerald-nebula-left.jpg"
          alt=""
          loading="eager"
          decoding="async"
          className="flow-nebula-img h-full w-full object-cover object-left"
        />
      </div>

      {/* Layer 1: Deep emerald pulsing energy aura behind the armored figure */}
      <div
        className={`flow-char-aura absolute -right-[8%] top-[2%] h-[88vh] w-[88vh] max-w-[920px] rounded-full transition-all duration-500 ${
          auraIntensified ? "flow-char-aura--boost" : ""
        }`}
      />

      {/* Layer 2: Faint eclipse-like emerald halo behind upper silhouette */}
      <div
        className={`flow-char-eclipse hidden md:block ${
          charHover ? "flow-char-eclipse--hover" : ""
        }`}
      />

      {/* Layer 3: Soft moving diagonal emerald light rays */}
      <div className="flow-char-rays absolute right-0 top-0 h-full w-full md:w-[72%]" />

      {/* Layer 4: Thin rotating circular energy ring behind silhouette */}
      <div className="flow-char-ring-wrap hidden md:block">
        <svg
          viewBox="0 0 420 420"
          className="flow-char-ring h-full w-full"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <circle
            cx="210"
            cy="210"
            r="198"
            stroke="rgba(39, 217, 154, 0.24)"
            strokeWidth="1"
            strokeDasharray="6 12"
          />
          <circle
            cx="210"
            cy="210"
            r="168"
            stroke="rgba(101, 230, 181, 0.16)"
            strokeWidth="1"
            strokeDasharray="28 16 4 16"
          />
          <circle cx="210" cy="12" r="2.5" fill="rgba(101, 230, 181, 0.72)" />
        </svg>
      </div>

      {/* Layer 4b: Faint occasional emerald lightning energy arcs around character */}
      <svg
        viewBox="0 0 420 560"
        className="flow-char-lightning hidden lg:block"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M340 42 L318 96 L332 118 L296 178 L310 198 L282 252"
          stroke="#65E6B5"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.7"
        />
        <path
          d="M112 220 L142 262 L126 284 L162 336"
          stroke="#27D99A"
          strokeWidth="1"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.55"
        />
      </svg>

      {/* Layer 5: Dominant armored character artwork */}
      <div
        ref={figureWrapRef}
        className={`flow-char-figure-wrap ${
          charHover ? "flow-char-figure-wrap--hover" : ""
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imgRef}
          src="/images/armored-sentinel.jpg"
          alt=""
          loading="eager"
          decoding="async"
          onLoad={() => setLoaded(true)}
          className="flow-char-figure h-full w-full object-cover object-top"
        />
      </div>

      {/* Layer 6: Atmospheric green fog along lower right */}
      <div className="flow-char-fog absolute inset-x-0 bottom-0 h-[36vh]" />

      {/* Layer 7: Living organic emerald particle system (left atmosphere + right aura) */}
      <div>
        {ALL_PARTICLES.map((p, idx) => (
          <span
            key={idx}
            className={`flow-env-particle flow-env-particle--${p.tone} flow-env-curve-${p.curve} ${
              p.desktopOnly ? "hidden lg:block" : ""
            }`}
            style={{
              ...(p.side === "left" ? { left: p.x } : { right: p.x }),
              top: p.y,
              width: `${p.size}px`,
              height: `${p.size}px`,
              animationDelay: p.delay,
              animationDuration: p.duration,
              filter: p.blur ? `blur(${p.blur}px)` : undefined,
            }}
          />
        ))}
      </div>

      {/* Layer 8: Left-side readability scrim */}
      <div className="flow-char-scrim absolute inset-0" />
    </div>
  );
}
