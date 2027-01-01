"use client";

import { useEffect, useState } from "react";
import { EmeraldSwordSvg } from "./EmeraldSwordSvg";

const AWAKENED_SESSION_KEY = "flow_x_sword_awakened_v1";

const CONVERGE_SPARKS = [
  { tx: "-120px", ty: "-72px", delay: "0ms" },
  { tx: "126px", ty: "-64px", delay: "40ms" },
  { tx: "-132px", ty: "46px", delay: "75ms" },
  { tx: "118px", ty: "82px", delay: "105ms" },
  { tx: "16px", ty: "-124px", delay: "30ms" },
  { tx: "-24px", ty: "118px", delay: "85ms" },
  { tx: "-86px", ty: "-20px", delay: "60ms" },
  { tx: "92px", ty: "22px", delay: "115ms" },
];

const SCATTER_SPARKS = [
  { dx: "-148px", dy: "-92px" },
  { dx: "152px", dy: "-86px" },
  { dx: "-164px", dy: "48px" },
  { dx: "156px", dy: "64px" },
  { dx: "-52px", dy: "-142px" },
  { dx: "64px", dy: "136px" },
  { dx: "-110px", dy: "116px" },
  { dx: "118px", dy: "-124px" },
];

export function WeaponAwakeningIntro() {
  const [phase, setPhase] = useState<"hidden" | "active" | "fading">("hidden");

  useEffect(() => {
    if (typeof window === "undefined") return;

    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    try {
      if (window.sessionStorage.getItem(AWAKENED_SESSION_KEY) === "1") {
        return;
      }
      window.sessionStorage.setItem(AWAKENED_SESSION_KEY, "1");
    } catch {
      // Fallback: play once for this mount if sessionStorage is restricted.
    }

    // 3-phase sequence: Awakening (0-450ms) -> Summoning (450-1150ms) -> Activation (1150-1800ms)
    const startTimer = window.setTimeout(() => setPhase("active"), 0);
    const fadeTimer = window.setTimeout(() => setPhase("fading"), 1350);
    const endTimer = window.setTimeout(() => setPhase("hidden"), 1850);

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(endTimer);
    };
  }, []);

  if (phase === "hidden") return null;

  return (
    <div
      aria-hidden="true"
      className={`flow-awakening-overlay pointer-events-none fixed inset-0 z-50 flex items-center justify-center overflow-hidden transition-opacity duration-500 ${
        phase === "fading" ? "opacity-0" : "opacity-100"
      }`}
    >
      <div className="relative flex h-64 w-64 items-center justify-center sm:h-72 sm:w-72">
        {/* Phase 3: Expanding emerald activation shockwave */}
        <div className="flow-sword-shockwave absolute inset-0 rounded-full border border-[var(--accent)]/70" />

        {/* Phase 2: Dual thin rotating emerald energy rings */}
        <svg
          viewBox="0 0 240 240"
          className="flow-awaken-ring-outer absolute inset-0 h-full w-full"
          fill="none"
        >
          <circle
            cx="120"
            cy="120"
            r="106"
            stroke="rgba(39, 217, 154, 0.5)"
            strokeWidth="1.2"
            strokeDasharray="10 14"
          />
          <circle cx="120" cy="14" r="3" fill="#65E6B5" />
        </svg>

        <svg
          viewBox="0 0 240 240"
          className="flow-awaken-ring-inner absolute inset-5 h-[calc(100%-2.5rem)] w-[calc(100%-2.5rem)]"
          fill="none"
        >
          <circle
            cx="120"
            cy="120"
            r="84"
            stroke="rgba(101, 230, 181, 0.38)"
            strokeWidth="1"
            strokeDasharray="24 12 4 12"
          />
        </svg>

        {/* Phase 1: Converging green sparks */}
        {CONVERGE_SPARKS.map((spark, i) => (
          <span
            key={`c-${i}`}
            className="flow-awaken-spark"
            style={
              {
                "--tx": spark.tx,
                "--ty": spark.ty,
                animationDelay: spark.delay,
              } as React.CSSProperties
            }
          />
        ))}

        {/* Phase 3: Outward scattering particles on activation */}
        {SCATTER_SPARKS.map((spark, i) => (
          <span
            key={`s-${i}`}
            className="flow-sword-scatter"
            style={
              {
                "--dx": spark.dx,
                "--dy": spark.dy,
              } as React.CSSProperties
            }
          />
        ))}

        {/* Phase 1: Central emerald energy core */}
        <div className="flow-awaken-core absolute h-20 w-20 rounded-full" />

        {/* Phase 2 & 3: Summoned glowing Emerald Sword rotating into diagonal stance & activation slash */}
        <div className="flow-sword-summon relative z-10">
          <EmeraldSwordSvg size={144} bladeSweep />
        </div>
      </div>
    </div>
  );
}
