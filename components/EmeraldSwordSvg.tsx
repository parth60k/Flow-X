"use client";

import { useId } from "react";

interface EmeraldSwordSvgProps {
  size?: number;
  className?: string;
  bladeSweep?: boolean;
}

/**
 * Original futuristic emerald rune-blade sword SVG:
 * long razor-sharp luminous emerald blade, intricate geometric spine lattice,
 * dark metallic silver crossguard with emerald core, and wrapped gunmetal hilt.
 */
export function EmeraldSwordSvg({
  size = 132,
  className = "",
  bladeSweep = false,
}: EmeraldSwordSvgProps) {
  const uid = useId().replace(/:/g, "");
  const bladeGradId = `es-blade-${uid}`;
  const edgeGradId = `es-edge-${uid}`;
  const guardGradId = `es-guard-${uid}`;
  const coreGradId = `es-core-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={bladeGradId}
          x1="28"
          y1="92"
          x2="108"
          y2="12"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#103C2C" />
          <stop offset="45%" stopColor="#27D99A" />
          <stop offset="85%" stopColor="#65E6B5" />
          <stop offset="100%" stopColor="#D8FFF0" />
        </linearGradient>

        <linearGradient
          id={edgeGradId}
          x1="34"
          y1="86"
          x2="110"
          y2="10"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#27D99A" />
          <stop offset="55%" stopColor="#8FF7CE" />
          <stop offset="100%" stopColor="#F2FFF9" />
        </linearGradient>

        <linearGradient
          id={guardGradId}
          x1="20"
          y1="72"
          x2="48"
          y2="100"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#E2ECE7" />
          <stop offset="50%" stopColor="#7A8F85" />
          <stop offset="100%" stopColor="#1F2E27" />
        </linearGradient>

        <radialGradient id={coreGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#E8FFF6" />
          <stop offset="50%" stopColor="#65E6B5" />
          <stop offset="100%" stopColor="#27D99A" />
        </radialGradient>
      </defs>

      {/* Soft ambient emerald blade aura */}
      <path
        d="M39 75 L102 12 L111 9 L108 18 L45 81 Z"
        fill="#27D99A"
        opacity="0.24"
        filter="blur(3px)"
      />

      {/* Main long sharp blade body */}
      <path
        d="M40 74 L101 13 L110 10 L107 19 L46 80 Z"
        fill={`url(#${bladeGradId})`}
        stroke={`url(#${edgeGradId})`}
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />

      {/* Inner dark emerald conduit channel */}
      <path
        d="M45 73 L100 18 L104 16 L102 20 L47 75 Z"
        fill="#071811"
        fillOpacity="0.62"
      />

      {/* Intricate geometric / rune-like lattice along the blade spine */}
      <g
        stroke="#8FF7CE"
        strokeWidth="1.05"
        strokeLinecap="square"
        className={bladeSweep ? "flow-sword-runes" : undefined}
      >
        <path d="M47 73 L101 19" stroke="#D2FFEC" strokeWidth="1.2" />
        <path d="M53 62 L58 67 M61 54 L66 59 M69 46 L74 51 M77 38 L82 43 M85 30 L90 35 M93 22 L97 26" />
        <path d="M56 59 L62 59 M64 51 L70 51 M72 43 L78 43 M80 35 L86 35 M88 27 L93 27" opacity="0.8" />
      </g>

      {/* Wrapped dark gunmetal hilt grip */}
      <path
        d="M17 97 L34 80 L40 86 L23 103 Z"
        fill="#16221C"
        stroke="#6E8278"
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />
      <path
        d="M21 94 L26 99 M25 90 L30 95 M29 86 L34 91"
        stroke="#27D99A"
        strokeWidth="1.1"
        opacity="0.7"
      />

      {/* Sharp geometric pommel */}
      <polygon
        points="12,108 15,99 21,105"
        fill={`url(#${guardGradId})`}
        stroke="#65E6B5"
        strokeWidth="1"
      />

      {/* Dark metallic silver angular crossguard */}
      <path
        d="M28 66 L36 70 L46 80 L54 92 L48 92 L41 84 L36 79 L28 72 Z"
        fill={`url(#${guardGradId})`}
        stroke="#070D0A"
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />

      {/* Glowing emerald crossguard energy core */}
      <polygon
        points="40,74 44.5,78.5 40,83 35.5,78.5"
        fill={`url(#${coreGradId})`}
        stroke="#E8FFF6"
        strokeWidth="0.8"
      />
    </svg>
  );
}
