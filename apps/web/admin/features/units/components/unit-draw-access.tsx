import type { AdminDraw } from '@sysjb/contracts';
import type { Dispatch, SetStateAction } from 'react';

type UnitDrawAccessProps = {
  draws: AdminDraw[] | null;
  disabledDrawIds: ReadonlySet<string>;
  readOnly: boolean;
  setDisabledDrawIds: Dispatch<SetStateAction<Set<string>>>;
};

export function UnitDrawAccess({ draws, disabledDrawIds, readOnly, setDisabledDrawIds }: UnitDrawAccessProps) {
  const options = draws?.filter((draw) => draw.games.some((kind) => kind !== 'fazendinha'));
  if (!options?.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {options ? 'Nenhuma extração cadastrada.' : 'Catálogo de extrações indisponível.'}
      </p>
    );
  }
  return (
    <fieldset className="overflow-hidden rounded-md border" disabled={readOnly}>
      <legend className="px-2 text-sm font-medium">Extrações permitidas</legend>
      <p className="px-3 pb-2 text-xs text-muted-foreground">
        A permissão também vale para a Fazendinha quando ela usa a mesma extração.
      </p>
      <ul className="max-h-72 divide-y overflow-auto">
        {options.map((draw) => (
          <li key={draw.id}>
            <label className="flex items-center gap-3 px-3 py-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={!disabledDrawIds.has(draw.id)}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setDisabledDrawIds((current) => {
                    const next = new Set(current);
                    if (enabled) next.delete(draw.id);
                    else next.add(draw.id);
                    return next;
                  });
                }}
              />
              <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">{draw.code}</span>
              <span>{draw.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
