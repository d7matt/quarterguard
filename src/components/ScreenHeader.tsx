import { brand } from "../brand";

type HeaderProps = {
  title: string;
  description: string;
};

export function ScreenHeader({ title, description }: HeaderProps) {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
          {brand.name} · {brand.version}
        </p>
        <p className="text-xs font-medium text-slate-600">
          {brand.module.name}
        </p>
      </div>
      <h1 className="mt-1.5 text-xl font-bold tracking-tight text-navy-950 sm:text-2xl">{title}</h1>
      <p className="mt-1 text-sm text-slate-600">{description}</p>
    </div>
  );
}