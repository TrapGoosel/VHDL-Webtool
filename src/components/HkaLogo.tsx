import React from 'react';

interface HkaLogoProps {
  className?: string;
}

/**
 * Geometric SVG wordmark matching the HKA (+ I K A) logo in HKA red (#D82305).
 */
export const HkaLogo: React.FC<HkaLogoProps> = ({ className = 'h-4 w-auto' }) => (
  <svg
    viewBox="0 0 358 100"
    fill="#D82305"
    aria-label="HKA"
    role="img"
    className={className}
  >
    {/* + */}
    <rect x="40" y="4" width="16" height="92" rx="2" />
    <rect x="2" y="42" width="92" height="16" rx="2" />
    {/* I */}
    <rect x="104" y="4" width="16" height="92" rx="2" />
    {/* K */}
    <rect x="148" y="4" width="16" height="92" rx="2" />
    <path
      d="M 162 41 L 226 4 L 228 4 L 228 22 L 180 50 L 228 78 L 228 96 L 226 96 L 162 59 Z"
      strokeLinejoin="round"
    />
    {/* A */}
    <path
      fillRule="evenodd"
      d="M 292 4 L 312 4 L 356 96 L 338 96 L 325 70 L 279 70 L 266 96 L 248 96 Z M 302 22 L 286 54 L 318 54 Z"
    />
  </svg>
);
