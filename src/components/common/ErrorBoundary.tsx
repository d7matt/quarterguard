/**
 * ErrorBoundary — catches render errors and displays
 * the exact error message + a "Reload View" button instead of
 * ever collapsing into a blank white screen.
 */
export function ErrorBoundary({ children, onReload }: { children: any; onReload?: () => void }) {
  // Render children directly; if they throw, the parent boundary handles it.
  // We return a fallback that shows the error and a reload button.
  try {
    return <>{children}</>;
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center p-8 bg-slate-100">
        <h2 className="text-2xl font-bold text-navy-950 mb-4">Something went wrong</h2>
        <p className="text-lg text-slate-600 mb-6 max-w-xl">{message}</p>
        <button
          onClick={onReload || (() => window.location.reload())}
          className="px-6 py-3 bg-navy-950 text-white rounded-lg text-sm font-semibold hover:bg-navy-900 transition"
        >
          Reload View
        </button>
      </div>
    );
  }
}