import { brand, theme } from "../brand";

type BrandMarkProps = {
  className?: string;
  inverted?: boolean;
};

export function BrandMark({ className = "h-9 w-9", inverted = false }: BrandMarkProps) {
  const shieldColor = inverted ? theme.invertedNavy : theme.navy;
  const pulseColor = inverted ? theme.invertedEmerald : theme.emerald;

  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={className}
      focusable="false"
    >
      {/* Outer Security Shield */}
      <path
        d="M24 3.5 38 10v11c0 10.6-7.1 19.1-14 23.5C17.1 40.1 10 31.6 10 21V10L24 3.5Z"
        stroke={shieldColor}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Tactical Quarter-Compass lines */}
      <path d="M24 8v10M24 30v10M8 24h10M30 24h10" stroke={shieldColor} strokeWidth="1.2" opacity="0.4" strokeLinecap="round" />
      {/* Tactical Pulse lines */}
      <path
        d="M14 24h4l2.5-5 3 10 2.5-6h2"
        stroke={pulseColor}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type BrandLockupProps = {
  className?: string;
  hideMark?: boolean;
};

export function BrandLockup({ className, hideMark = false }: BrandLockupProps) {
  return (
    <div className={`flex min-w-0 items-center gap-2 ${className ?? ""}`}>
      {!hideMark && <BrandMark className="h-8 w-8 shrink-0" />}
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-bold tracking-tight text-navy-950 sm:text-base">
          {brand.module.name} <span className="font-medium text-slate-600">by {brand.name}</span>
        </p>
        <p className="hidden truncate text-xs font-medium text-slate-600 sm:block">{brand.tagline}</p>
      </div>
    </div>
  );
}
