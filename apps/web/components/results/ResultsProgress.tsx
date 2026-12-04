export default function ResultsProgress({ step }: { step: 1 | 2 | 3 }) {
  return (
    <div className="bg-brand-primary px-4 pb-3 text-white">
      <p className="mb-2 text-right text-xs font-semibold">Etapa {step}/3</p>
      <ol aria-label={`Etapa ${step} de 3`} className="grid grid-cols-3 gap-1.5">
        {[1, 2, 3].map((position) => (
          <li key={position} aria-hidden className={`h-1 rounded-full ${position <= step ? 'bg-white' : 'bg-white/30'}`} />
        ))}
      </ol>
    </div>
  );
}
