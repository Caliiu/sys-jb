import type { InputHTMLAttributes, ReactNode } from 'react';

interface AuthInputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon: ReactNode;
  trailing?: ReactNode;
}

/** Campo das telas de autenticação (visual original). Sem label visível: o placeholder vira o nome acessível. */
export default function AuthInput({ icon, trailing, className, ...props }: AuthInputProps) {
  return (
    <div className="relative">
      <input
        {...props}
        aria-label={props['aria-label'] ?? props.placeholder}
        className={`h-14 w-full rounded-2xl border border-slate-300 bg-white pl-12 ${trailing ? 'pr-12' : 'pr-4'} text-base text-slate-900 placeholder:text-slate-600 outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary ${
          className ?? ''
        }`}
      />
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-600">{icon}</span>
      {trailing && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-600">{trailing}</span>}
    </div>
  );
}
