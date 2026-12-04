import { X } from 'lucide-react';

const guessPillClass =
  'inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border border-brand-primary/25 bg-brand-primary/10 px-3 py-1.5 text-center text-sm font-semibold text-brand-primary tabular-nums';

interface GuessPillProps {
  value: string;
  remove?: { label: string; onClick: () => void };
}

export default function GuessPill({ value, remove }: GuessPillProps) {
  if (!remove) return <span className={`${guessPillClass} wrap-anywhere`}>{value}</span>;
  return (
    <button type="button" aria-label={remove.label} onClick={remove.onClick}
      className={`${guessPillClass} transition-transform active:scale-95`}>
      <span className="wrap-anywhere">{value}</span>
      <X className="size-3 shrink-0" aria-hidden />
    </button>
  );
}
