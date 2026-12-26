import type { TabIconName } from "../brand";

type TabIconProps = {
  name: TabIconName;
  className?: string;
};

export function TabIcon({ name, className }: TabIconProps) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className,
  };

  if (name === "dashboard") {
    return (
      <svg {...common}>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </svg>
    );
  }

  if (name === "shield") {
    return (
      <svg {...common}>
        <path d="M12 3.5 21 8v7c0 7-9 11-9 11s-9-4-9-11V8l9-4.5z" />
      </svg>
    );
  }

  if (name === "roster") {
    return (
      <svg {...common}>
        <rect x="3.5" y="4" width="17" height="16" rx="2" />
        <path d="M8 2.8v2.6M16 2.8v2.6M3.5 9.5h17" />
        <path d="M7.5 13h2M11.5 13h2M15.5 13h2M7.5 16.5h2M11.5 16.5h2M15.5 16.5h2" />
      </svg>
    );
  }

  if (name === "people") {
    return (
      <svg {...common}>
        <circle cx="9.5" cy="8" r="3.2" />
        <path d="M3 19.5c0-3.5 2.9-5.8 6.5-5.8s6.5 2.3 6.5 5.8" />
        <path d="M16.5 6.2a3 3 0 0 1 0 5.8" />
        <path d="M18 14.6c1.9.7 3 2.4 3 4.9" />
      </svg>
    );
  }

  if (name === "armoury") {
    return (
      <svg {...common}>
        <rect x="3.5" y="10" width="17" height="11" rx="2" />
        <path d="M7 10V7.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2V10" />
        <path d="M7.5 15h1.5M15.5 15h1.5M7.5 17.5h9" />
      </svg>
    );
  }

  if (name === "incidents") {
    return (
      <svg {...common}>
        <path d="M12 3.5 21 20H3z" />
        <path d="M12 9.5v4.5" />
        <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  if (name === "sites") {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <path d="M17 17h2.5v2.5H17zM14 20h2.5v2.5H14zM18.5 14h2.5v2.5h-2.5z" />
      </svg>
    );
  }

  if (name === "checkin") {
    return (
      <svg {...common}>
        <rect x="5" y="4.5" width="14" height="17" rx="2.5" />
        <path d="M9 4.5V3.5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1" />
        <path d="m8.5 12.5 2.2 2.2 4.8-5" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <path d="M6 3.5h8l4 4v13H6z" />
      <path d="M14 3.5v4h4" />
      <path d="M9 12h6" />
      <path d="M9 15.5h6" />
      <path d="M9 19h4" />
    </svg>
  );
}