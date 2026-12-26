import { CheckIcon } from "./CheckIcon";

type LoadingStateProps = {
  label: string;
};

export function LoadingState({ label }: LoadingStateProps) {
  return (
    <div
      className="flex min-h-32 items-center justify-center gap-2.5 rounded-3xl border border-slate-200 bg-white p-6"
      role="status"
      aria-live="polite"
    >
      <span
        className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-200 border-t-emerald-700"
        aria-hidden="true"
      />
      <span className="text-sm font-medium text-slate-600">
        {label} …
      </span>
      <span className="sr-only">
        <CheckIcon className="sr-only" />
      </span>
    </div>
  );
}