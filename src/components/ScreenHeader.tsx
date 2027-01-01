type HeaderProps = {
  title: string;
  description: string;
};

export function ScreenHeader({ title, description }: HeaderProps) {
  return (
    <div className="space-y-1.5">
      <h1 className="text-xl font-bold tracking-tight text-navy-950 sm:text-2xl">{title}</h1>
      <p className="text-sm text-slate-600">{description}</p>
    </div>
  );
}