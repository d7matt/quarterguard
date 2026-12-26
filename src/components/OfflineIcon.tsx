export function OfflineIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      focusable="false"
    >
      <path d="M7 18h10a4 4 0 0 0 .7-7.9A6 6 0 0 0 6.6 8.4 4.5 4.5 0 0 0 7 18Z" />
      <path d="m4 4 16 16" />
    </svg>
  );
}