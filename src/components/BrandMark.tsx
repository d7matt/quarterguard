import { brand, theme } from "../brand";

type BrandMarkProps = {
  className?: string;
  inverted?: boolean;
};

export function BrandMark({ className = "h-9 w-9", inverted = false }: BrandMarkProps) {
  const shieldFill = inverted ? theme.invertedNavy : theme.navy;
  const rimColor = inverted ? theme.invertedEmerald : theme.emerald;
  const accentColor = inverted ? theme.emerald : "#14b8a6";
  const monogramColor = inverted ? theme.navy : "#ffffff";

  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={className}
      focusable="false"
    >
      {/* Deep navy authoritative shield */}
      <path
        d="M24 3L41 9.5V22.5C41 33.8 33.4 41.6 24 45.5C14.6 41.6 7 33.8 7 22.5V9.5L24 3Z"
        fill={shieldFill}
      />
      {/* Crisp teal inner shield rim */}
      <path
        d="M24 6.2L38 11.6V22.2C38 31.6 31.6 38.3 24 41.7C16.4 38.3 10 31.6 10 22.2V11.6L24 6.2Z"
        stroke={rimColor}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Beacon crest arc + center beacon */}
      <path
        d="M19.8 14.2C20.6 11.8 22.2 10.5 24 10.5C25.8 10.5 27.4 11.8 28.2 14.2"
        stroke={accentColor}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="24" cy="13.8" r="1.8" fill={accentColor} />
      {/* Geometric Z monogram */}
      <path
        d="M17.5 19H30.5L17.5 29.2H30.5"
        stroke={monogramColor}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Security pulse wave */}
      <path
        d="M16.5 34.4H20L21.8 32L24 36.8L26.2 32.3L28 34.4H31.5"
        stroke={accentColor}
        strokeWidth="1.8"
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
