import type { ReactNode } from 'react';

export type VaalFrameTone = 'default' | 'gold' | 'cyan' | 'crimson' | 'violet' | 'unique';

interface VaalFrameProps {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  tone?: VaalFrameTone;
  filigree?: boolean;
  specular?: boolean;
  as?: 'section' | 'div' | 'article';
  'aria-label'?: string;
  'data-testid'?: string;
}

const TONE_MAP: Record<
  VaalFrameTone,
  { border: string; innerRim: string; bracket: string; sheen: string }
> = {
  default: {
    border: 'border-[#5C6478]/85',
    innerRim: 'rgba(130, 142, 168, 0.22)',
    bracket: '#F0C165',
    sheen: 'from-transparent via-[#F0C165]/35 to-transparent',
  },
  gold: {
    border: 'border-[#D9A74E]/90',
    innerRim: 'rgba(240, 193, 101, 0.28)',
    bracket: '#F0C165',
    sheen: 'from-transparent via-[#F0C165]/65 to-transparent',
  },
  unique: {
    border: 'border-[#C67B48]/90',
    innerRim: 'rgba(217, 134, 78, 0.28)',
    bracket: '#E39A64',
    sheen: 'from-transparent via-[#E39A64]/60 to-transparent',
  },
  cyan: {
    border: 'border-[#22D3EE]/80',
    innerRim: 'rgba(34, 211, 238, 0.26)',
    bracket: '#22D3EE',
    sheen: 'from-transparent via-[#22D3EE]/60 to-transparent',
  },
  crimson: {
    border: 'border-[#F43F5E]/85',
    innerRim: 'rgba(244, 63, 94, 0.28)',
    bracket: '#F43F5E',
    sheen: 'from-transparent via-[#F43F5E]/60 to-transparent',
  },
  violet: {
    border: 'border-[#A855F7]/80',
    innerRim: 'rgba(168, 85, 247, 0.25)',
    bracket: '#A855F7',
    sheen: 'from-transparent via-[#A855F7]/55 to-transparent',
  },
};

/**
 * Non-clipping Vaal Technomancy obsidian chamber.
 * Applies 45-degree chamfered clip-path strictly to a pointer-events-none background layer
 * so interactive buttons, WCAG focus-visible outlines, and popovers are NEVER clipped.
 */
export function VaalFrame({
  children,
  className = '',
  contentClassName = '',
  tone = 'default',
  filigree = true,
  specular = true,
  as = 'section',
  'aria-label': ariaLabel,
  'data-testid': dataTestId,
}: VaalFrameProps) {
  const Tag = as;
  const palette = TONE_MAP[tone];

  return (
    <Tag
      aria-label={ariaLabel}
      data-testid={dataTestId}
      className={`relative ${className}`}
    >
      {/* Decorative chamfered obsidian backdrop — non-interactive & isolated so focus rings never clip */}
      <div
        aria-hidden="true"
        className={`vaal-chamfer-bg pointer-events-none absolute inset-0 border ${palette.border} bg-[#0F121A]/90`}
        style={{
          boxShadow: `inset 0 0 0 1px ${palette.innerRim}, 0 14px 36px -18px rgba(0, 0, 0, 0.85)`,
        }}
      />

      {/* Top-edge metallic specular highlight */}
      {specular && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r ${palette.sheen}`}
        />
      )}

      {/* Subtle SVG Vaal filigree corner brackets */}
      {filigree && (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 18 18"
            className="pointer-events-none absolute left-1.5 top-1.5 h-3.5 w-3.5 opacity-75"
            fill="none"
          >
            <path d="M1 12V6L6 1H12" stroke={palette.bracket} strokeWidth="1.25" />
            <circle cx="4.5" cy="4.5" r="1" fill={palette.bracket} />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 18 18"
            className="pointer-events-none absolute right-1.5 top-1.5 h-3.5 w-3.5 opacity-75"
            fill="none"
          >
            <path d="M17 12V6L12 1H6" stroke={palette.bracket} strokeWidth="1.25" />
            <circle cx="13.5" cy="4.5" r="1" fill={palette.bracket} />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 18 18"
            className="pointer-events-none absolute bottom-1.5 left-1.5 h-3.5 w-3.5 opacity-60"
            fill="none"
          >
            <path d="M1 6V12L6 17H12" stroke={palette.bracket} strokeWidth="1.25" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 18 18"
            className="pointer-events-none absolute bottom-1.5 right-1.5 h-3.5 w-3.5 opacity-60"
            fill="none"
          >
            <path d="M17 6V12L12 17H6" stroke={palette.bracket} strokeWidth="1.25" />
          </svg>
        </>
      )}

      {/* Unclipped interactive content layer */}
      <div className={`relative z-[1] ${contentClassName}`}>{children}</div>
    </Tag>
  );
}
