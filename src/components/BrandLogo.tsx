import React, { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * Minimal 3-fold symmetrical geometric orbital symbol for GameAssist.
 * Uses exact 0/120/240-degree rotational symmetry so every interlocking
 * weave crossing is geometrically identical on a transparent background.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 40, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const maskA = `ga-orb-a-${uid}`;
  const maskB = `ga-orb-b-${uid}`;
  const maskC = `ga-orb-c-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="GameAssist"
    >
      <defs>
        {/* Exact 0 / 120 / 240 deg rotational masks -> identical over/under weave at every crossing */}
        <mask id={maskA} maskUnits="userSpaceOnUse">
          <rect width="256" height="256" fill="#FFFFFF" />
          <g transform="translate(128 128) rotate(120)">
            <path d="M-98,0 A98,40 0 0,1 98,0" fill="none" stroke="#000000" strokeWidth="26" strokeLinecap="round" />
          </g>
        </mask>
        <mask id={maskB} maskUnits="userSpaceOnUse">
          <rect width="256" height="256" fill="#FFFFFF" />
          <g transform="translate(128 128) rotate(240)">
            <path d="M-98,0 A98,40 0 0,1 98,0" fill="none" stroke="#000000" strokeWidth="26" strokeLinecap="round" />
          </g>
        </mask>
        <mask id={maskC} maskUnits="userSpaceOnUse">
          <rect width="256" height="256" fill="#FFFFFF" />
          <g transform="translate(128 128) rotate(0)">
            <path d="M-98,0 A98,40 0 0,1 98,0" fill="none" stroke="#000000" strokeWidth="26" strokeLinecap="round" />
          </g>
        </mask>
      </defs>

      {/* Orbit 1: 0 deg — Metallic Silver */}
      <g mask={`url(#${maskA})`}>
        <ellipse cx="128" cy="128" rx="98" ry="40" stroke="#AEBBC8" strokeWidth="17" />
      </g>

      {/* Orbit 2: 120 deg — Champagne Gold */}
      <g mask={`url(#${maskB})`}>
        <ellipse
          cx="128"
          cy="128"
          rx="98"
          ry="40"
          transform="rotate(120 128 128)"
          stroke="#D6A84F"
          strokeWidth="17"
        />
      </g>

      {/* Orbit 3: 240 deg — Metallic Silver */}
      <g mask={`url(#${maskC})`}>
        <ellipse
          cx="128"
          cy="128"
          rx="98"
          ry="40"
          transform="rotate(240 128 128)"
          stroke="#AEBBC8"
          strokeWidth="17"
        />
      </g>

      {/* Balanced central champagne-gold node */}
      <circle cx="128" cy="128" r="15" fill="#D6A84F" />
    </svg>
  );
};
