"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { EmeraldSwordSvg } from "./EmeraldSwordSvg";

interface EnergyBurst {
  id: number;
  x: number;
  y: number;
  compact: boolean;
}

const BURST_RAYS = [
  { dx: "-38px", dy: "-28px" },
  { dx: "42px", dy: "-26px" },
  { dx: "-44px", dy: "18px" },
  { dx: "40px", dy: "24px" },
  { dx: "0px", dy: "-44px" },
  { dx: "6px", dy: "40px" },
  { dx: "-24px", dy: "36px" },
  { dx: "26px", dy: "-38px" },
];

export function EnergyEffectsOverlay() {
  const pathname = usePathname();
  const prevPathRef = useRef<string | null>(null);
  const nextIdRef = useRef(1);
  const [bursts, setBursts] = useState<EnergyBurst[]>([]);
  const [navStreakKey, setNavStreakKey] = useState<number>(0);

  // Subtle emerald energy streak on route navigation
  useEffect(() => {
    if (prevPathRef.current === null) {
      prevPathRef.current = pathname;
      return;
    }
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduced) {
        const id = window.setTimeout(
          () => setNavStreakKey((k) => k + 1),
          0
        );
        return () => window.clearTimeout(id);
      }
    }
  }, [pathname]);

  // Brief Emerald Sword slash + energy trail on important action buttons
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const timeouts = new Set<number>();

    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const actionBtn = target?.closest(".flow-btn-primary, .flow-btn-secondary");
      if (!actionBtn) return;

      const rect = actionBtn.getBoundingClientRect();
      const x = e.clientX || rect.left + rect.width / 2;
      const y = e.clientY || rect.top + rect.height / 2;
      const compact = window.innerWidth < 640;
      const id = nextIdRef.current++;

      setBursts((prev) => [...prev.slice(-2), { id, x, y, compact }]);

      const tid = window.setTimeout(() => {
        setBursts((prev) => prev.filter((b) => b.id !== id));
        timeouts.delete(tid);
      }, 620);
      timeouts.add(tid);
    };

    document.addEventListener("click", onClick, { passive: true });
    return () => {
      document.removeEventListener("click", onClick);
      timeouts.forEach((t) => window.clearTimeout(t));
      timeouts.clear();
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {/* Navigation emerald streak right below the 64px FlowNav bar */}
      {navStreakKey > 0 && (
        <div
          key={navStreakKey}
          className="flow-nav-streak absolute left-0 top-16 h-[2px] w-full"
        />
      )}

      {/* Action button click Emerald Sword slash + trail + energy ripple */}
      {bursts.map((burst) => (
        <div
          key={burst.id}
          className="absolute"
          style={{ left: `${burst.x}px`, top: `${burst.y}px` }}
        >
          {/* Expanding circular emerald ripple */}
          <span className="flow-click-ring" />

          {/* Curved emerald slash energy trail */}
          <svg
            width={burst.compact ? 72 : 96}
            height={burst.compact ? 72 : 96}
            viewBox="0 0 96 96"
            className="flow-click-arc"
            fill="none"
          >
            <path
              d="M14 78 Q44 26 84 14"
              stroke="url(#slash-grad)"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <defs>
              <linearGradient
                id="slash-grad"
                x1="14"
                y1="78"
                x2="84"
                y2="14"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#27D99A" stopOpacity="0" />
                <stop offset="55%" stopColor="#65E6B5" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#E8FFF6" stopOpacity="0" />
              </linearGradient>
            </defs>
          </svg>

          {/* Fast spinning/slashing Emerald Sword silhouette */}
          <span className="flow-click-sword">
            <EmeraldSwordSvg size={burst.compact ? 42 : 54} />
          </span>

          {/* Scattering glowing emerald particles */}
          {(burst.compact ? BURST_RAYS.slice(0, 4) : BURST_RAYS).map(
            (ray, idx) => (
              <span
                key={idx}
                className="flow-click-spark"
                style={
                  {
                    "--dx": ray.dx,
                    "--dy": ray.dy,
                  } as React.CSSProperties
                }
              />
            )
          )}
        </div>
      ))}
    </div>
  );
}
