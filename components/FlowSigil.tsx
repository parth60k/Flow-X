"use client";

interface FlowSigilProps {
  size?: number;
  className?: string;
}

/**
 * Original geometric FLOW-X sigil: sharp metallic silver hexagonal shield,
 * abstract F/X interconnecting monogram paths, and central emerald energy core.
 */
export function FlowSigil({ size = 30, className = "" }: FlowSigilProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="flowx-shield-metal"
          x1="4"
          y1="2"
          x2="32"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#DCE6E1" />
          <stop offset="48%" stopColor="#7C8E85" />
          <stop offset="100%" stopColor="#2A3C33" />
        </linearGradient>
        <linearGradient
          id="flowx-emerald-core"
          x1="10"
          y1="8"
          x2="26"
          y2="28"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#65E6B5" />
          <stop offset="100%" stopColor="#103C2C" />
        </linearGradient>
      </defs>

      {/* Outer sharp metallic hexagonal shield */}
      <polygon
        points="18,1.5 32,9.5 32,26.5 18,34.5 4,26.5 4,9.5"
        fill="#0B1410"
        stroke="url(#flowx-shield-metal)"
        strokeWidth="1.5"
      />

      {/* Inner deep emerald recessed plate */}
      <polygon
        points="18,5.5 28.5,11.5 28.5,24.5 18,30.5 7.5,24.5 7.5,11.5"
        fill="#101C16"
        stroke="#263B30"
        strokeWidth="0.9"
      />

      {/* Symmetrical interconnecting F/X angular monogram paths */}
      <path
        d="M11.5 12H20.5L15 18L24.5 24M11.5 24V12M24.5 12L19 17.8"
        stroke="#DCE6E1"
        strokeWidth="1.8"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />

      {/* Emerald accent traces */}
      <path
        d="M11.5 18H15.5M20.5 18H24.5"
        stroke="#27D99A"
        strokeWidth="1.4"
        strokeLinecap="square"
      />

      {/* Central emerald diamond energy core */}
      <polygon
        points="18,14.8 21.2,18 18,21.2 14.8,18"
        fill="url(#flowx-emerald-core)"
        stroke="#65E6B5"
        strokeWidth="1"
      />
    </svg>
  );
}
