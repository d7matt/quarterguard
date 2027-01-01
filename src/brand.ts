export const brand = {
  name: "QuarterGuard",
  tagline: "Operations systems for security companies",
  module: {
    name: "Zamu",
    tagline: "Every shift accounted for.",
  },
  version: "5.4.4",
} as const;

/** Pilot-mode flag: hide Armoury card until legal/custody sign-off. */
export const PILOT_HIDE_ARMOURY = false;

export const theme = {
  navy: "#08233f",
  emerald: "#0f766e",
  invertedNavy: "#ffffff",
  invertedEmerald: "#34d399",
} as const;

export type TabIconName =
  | "dashboard"
  | "sites"
  | "checkin"
  | "report"
  | "roster"
  | "people"
  | "armoury"
  | "incidents"
  | "ops"
  | "shield";

/** Four bottom-nav tabs. */
export const tabs = [
  { id: "dashboard", label: "Home", icon: "dashboard" },
  { id: "checkin", label: "Check-In", icon: "checkin" },
  { id: "reports", label: "Reports", icon: "report" },
  { id: "command", label: "Command", icon: "shield" },
] as const;

export type TopTabId = (typeof tabs)[number]["id"];

/** Every route the app can render. */
export type TabId =
  | "dashboard"
  | "roster"
  | "sites-qr"
  | "checkin"
  | "incidents"
  | "people"
  | "armoury"
  | "reports"
  | "gate-log"
  | "occurrence-book"
  | "rapid-response"
  | "k9-registry"
  | "command"
  | "command-settings"
  | "device-sync"
  | "hq-console"
  | "empty-post-rescue";
