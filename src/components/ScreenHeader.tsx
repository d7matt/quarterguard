import { brand } from "../brand";

type HeaderProps = {
  title: string;
  description: string;
};

export function ScreenHeader({ title, description }: HeaderProps) {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-emerald-700">
          {brand.name} · {brand.version}
        </p>
        <p className="text-[0.625rem] font-medium text-slate-400">
          {brand.module.name}
        </p>
      </div>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-navy-950">{title}</h1>
      <p className="mt-1 text-sm text-slate-600">{description}</p>
    </div>
  );
}