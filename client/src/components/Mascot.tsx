import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';

export type MascotState = 'idle' | 'running' | 'success' | 'failure' | 'thinking' | 'approval';
type MascotVariant = 'header' | 'notification';

interface MascotProps {
  state: MascotState;
  variant: MascotVariant;
}

export function Mascot({ state, variant }: MascotProps) {
  const gradientId = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [motionAllowed, setMotionAllowed] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setMotionAllowed(!query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const trackPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (!motionAllowed || variant !== 'header') return;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = Math.max(
      -1,
      Math.min(1, (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2))
    );
    const ny = Math.max(
      -1,
      Math.min(1, (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2))
    );
    setLook({ x: nx * 3.2, y: ny * 2.4 });
  };

  const resetPointer = () => setLook({ x: 0, y: 0 });

  return (
    <svg
      ref={svgRef}
      className={`mascot mascot--${state} mascot--${variant}`}
      viewBox={variant === 'header' ? '0 0 160 140' : '0 0 160 180'}
      aria-hidden="true"
      focusable="false"
      onPointerMove={trackPointer}
      onPointerLeave={resetPointer}
      style={
        {
          '--look-x': `${look.x}px`,
          '--look-y': `${look.y}px`,
        } as CSSProperties
      }
    >
      <defs>
        <linearGradient id={`${gradientId}-body`} x1="30" y1="20" x2="130" y2="160" gradientUnits="userSpaceOnUse">
          <stop stopColor="#CFFFF1" />
          <stop offset=".52" stopColor="#79E0C5" />
          <stop offset="1" stopColor="#38B99A" />
        </linearGradient>
        <linearGradient id={`${gradientId}-face`} x1="48" y1="34" x2="112" y2="94" gradientUnits="userSpaceOnUse">
          <stop stopColor="#97EBD4" />
          <stop offset="1" stopColor="#3EB79A" />
        </linearGradient>
        <linearGradient id={`${gradientId}-weight`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#4A4D55" />
          <stop offset=".5" stopColor="#17191D" />
          <stop offset="1" stopColor="#050608" />
        </linearGradient>
      </defs>

      <ellipse className="mascot__shadow" cx="80" cy="169" rx="45" ry="7" />
      <g className="mascot__antenna">
        <path d="M80 34V17" />
        <circle cx="80" cy="13" r="7" />
        <ellipse cx="78" cy="11" rx="2" ry="2.5" />
      </g>

      <g className="mascot__legs">
        <path d="M67 137C64 146 62 151 62 157M93 137C96 146 98 151 98 157" />
        <ellipse cx="57" cy="161" rx="17" ry="8" fill={`url(#${gradientId}-body)`} />
        <ellipse cx="103" cy="161" rx="17" ry="8" fill={`url(#${gradientId}-body)`} />
      </g>

      <g className="mascot__sparkles">
        <path d="M22 44l2.2 5.8L30 52l-5.8 2.2L22 60l-2.2-5.8L14 52l5.8-2.2z" />
        <path d="M138 40l2.6 6.8L147 49l-6.4 2.2L138 58l-2.6-6.8L129 49l6.4-2.2z" />
        <path d="M34 18l1.7 4.6L40 24l-4.3 1.4L34 30l-1.7-4.6L28 24l4.3-1.4z" />
        <path d="M126 16l1.7 4.6L132 22l-4.3 1.4L126 28l-1.7-4.6L120 22l4.3-1.4z" />
      </g>

      <g className="mascot__arm mascot__arm--left">
        <path className="mascot__upper-arm" d="M53 99C44 101 38 107 36 113" />
        <g className="mascot__forearm mascot__forearm--left">
          <path d="M36 113C30 119 32 126 38 127" />
          <g className="mascot__dumbbell">
            <rect x="10" y="116" width="9" height="19" rx="3" fill={`url(#${gradientId}-weight)`} />
            <rect x="32" y="116" width="9" height="19" rx="3" fill={`url(#${gradientId}-weight)`} />
            <rect x="17" y="122" width="18" height="7" rx="3" fill={`url(#${gradientId}-weight)`} />
          </g>
          <ellipse cx="37" cy="126" rx="6" ry="5" />
        </g>
      </g>
      <g className="mascot__arm mascot__arm--right">
        <path className="mascot__upper-arm" d="M107 99C116 101 122 107 124 113" />
        <g className="mascot__forearm mascot__forearm--right">
          <path d="M124 113C130 119 128 126 122 127" />
          <g className="mascot__dumbbell">
            <rect x="141" y="116" width="9" height="19" rx="3" fill={`url(#${gradientId}-weight)`} />
            <rect x="119" y="116" width="9" height="19" rx="3" fill={`url(#${gradientId}-weight)`} />
            <rect x="125" y="122" width="18" height="7" rx="3" fill={`url(#${gradientId}-weight)`} />
          </g>
          <ellipse cx="123" cy="126" rx="6" ry="5" />
        </g>
      </g>

      <g className="mascot__torso">
        <ellipse cx="80" cy="119" rx="31" ry="37" fill={`url(#${gradientId}-body)`} />
        <ellipse className="mascot__torso-gloss" cx="68" cy="103" rx="9" ry="4" />
        <path d="M68 130C74 135 86 135 92 130" />
      </g>

      <g className="mascot__head">
        <circle className="mascot__ear" cx="38" cy="63" r="10" />
        <circle className="mascot__ear" cx="122" cy="63" r="10" />
        <rect className="mascot__head-shell" x="35" y="30" width="90" height="68" rx="29" fill={`url(#${gradientId}-body)`} />
        <rect className="mascot__face" x="41" y="36" width="78" height="55" rx="22" fill={`url(#${gradientId}-face)`} />
        <ellipse className="mascot__head-gloss" cx="60" cy="39" rx="14" ry="4" />

        <g className="mascot__expression mascot__expression--default">
          <ellipse cx="63" cy="62" rx="3.5" ry="5.5" />
          <ellipse cx="97" cy="62" rx="3.5" ry="5.5" />
          <path d="M68 75C73 83 87 83 92 75" />
        </g>
        <g className="mascot__expression mascot__expression--joy">
          <path d="M57 64C61 57 67 57 71 64M89 64C93 57 99 57 103 64" />
          <ellipse cx="80" cy="75" rx="8" ry="6" />
          <path d="M74 75C77 78 83 78 86 75" />
        </g>
        <g className="mascot__expression mascot__expression--failure">
          <ellipse cx="63" cy="64" rx="3.5" ry="5" />
          <ellipse cx="97" cy="64" rx="3.5" ry="5" />
          <path d="M57 53L68 56M92 56L103 53M69 80C75 76 85 76 91 80" />
        </g>
        <g className="mascot__expression mascot__expression--thinking">
          <ellipse cx="63" cy="62" rx="3.5" ry="5.5" />
          <ellipse cx="97" cy="62" rx="3.5" ry="5.5" />
          <circle cx="65" cy="60" r="1.5" />
          <circle cx="99" cy="60" r="1.5" />
          <path d="M72 78C76 75 84 75 88 78" />
          <circle cx="119" cy="36" r="2" />
          <circle cx="126" cy="30" r="2.5" />
        </g>
        <g className="mascot__expression mascot__expression--approval">
          <ellipse cx="63" cy="62" rx="3.5" ry="5.5" />
          <ellipse cx="97" cy="62" rx="3.5" ry="5.5" />
          <path d="M70 77C75 80 85 80 90 77" />
          <path className="mascot__wait-mark" d="M126 42V49M126 53V54" />
        </g>
      </g>
    </svg>
  );
}
