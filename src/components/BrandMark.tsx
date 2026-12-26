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
};

export function BrandLockup({ className }: BrandLockupProps) {
  return (
    <div className={`flex min-w-0 items-center gap-2.5 ${className ?? ""}`}>
      <BrandMark className="h-10 w-10 shrink-0" />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-base font-bold tracking-tight text-navy-950">
          {brand.name}
        </p>
        <p className="text-[0.6875rem] font-medium text-slate-500">
          {brand.tagline}
        </p>
        <div className="mt-1">
          <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[0.6875rem] font-semibold text-emerald-900 ring-1 ring-emerald-200">
            {brand.module.name} — {brand.module.tagline}
          </span>
        </div>
      </div>
    </div>
  );
}