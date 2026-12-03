'use client';

import { LOTTERY_MODALITIES } from '@sysjb/contracts';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { FieldError } from '@/admin/components/field-error';
import { Button } from '@/admin/components/ui/button';
import { Input } from '@/admin/components/ui/input';
import { commissionInputValue, formatCommission, parseReferralRate, REFERRAL_RATE_HELP } from '@/lib/admin/commission';
import { UnitSettingsField as Field } from './unit-settings-field';

const MODALITY_OPTIONS = [...LOTTERY_MODALITIES].sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));

type UnitModalityCommissionsProps = {
  modalityRates: Record<string, number>;
  setModalityRates: Dispatch<SetStateAction<Record<string, number>>>;
  canManage: boolean;
  readOnly: boolean;
  error?: string;
};

export function UnitModalityCommissions({
  modalityRates,
  setModalityRates,
  canManage,
  readOnly,
  error,
}: UnitModalityCommissionsProps) {
  const [modality, setModality] = useState('');
  const [modalityRate, setModalityRate] = useState('');
  const [modalityError, setModalityError] = useState<string | null>(null);
  return (
    <fieldset className="space-y-3 rounded-md border p-3 sm:col-span-2" disabled={readOnly}>
      <legend className="px-2 text-sm font-medium">Comissão por modalidade</legend>
      <p className="text-xs text-muted-foreground">
        Cada regra substitui a comissão geral da unidade naquela modalidade.
      </p>
      {Object.keys(modalityRates).length > 0 && (
        <ul className="divide-y rounded-md border">
          {MODALITY_OPTIONS.filter(({ id }) => Object.hasOwn(modalityRates, id)).map(({ id, label }) => (
            <li key={id} className="flex items-center justify-between gap-3 p-2 text-sm">
              <span>
                {label} · {formatCommission(modalityRates[id]!)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Remover comissão de ${label}`}
                onClick={() =>
                  setModalityRates((rates) => {
                    const next = { ...rates };
                    delete next[id];
                    return next;
                  })
                }
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
          <Field label="Modalidade" htmlFor="unit-commission-modality">
            <select
              id="unit-commission-modality"
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={modality}
              onChange={(event) => {
                const selected = event.target.value;
                setModality(selected);
                setModalityRate(
                  Object.hasOwn(modalityRates, selected) ? commissionInputValue(modalityRates[selected]!) : '',
                );
                setModalityError(null);
              }}
            >
              <option value="">Selecione uma modalidade</option>
              {MODALITY_OPTIONS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Comissão (%)" htmlFor="unit-modality-rate" error={modalityError ?? undefined}>
            <Input
              id="unit-modality-rate"
              inputMode="decimal"
              value={modalityRate}
              onChange={(event) => {
                setModalityRate(event.target.value);
                setModalityError(null);
              }}
            />
          </Field>
          <Button
            type="button"
            variant="outline"
            disabled={!modality || readOnly}
            onClick={() => {
              const rate = parseReferralRate(modalityRate);
              if (rate === null) {
                setModalityError(REFERRAL_RATE_HELP);
                return;
              }
              setModalityRates((current) => ({ ...current, [modality]: rate }));
              setModality('');
              setModalityRate('');
            }}
          >
            Adicionar comissão
          </Button>
        </div>
      )}
      <FieldError id="unit-modality-commission-error" message={error} />
    </fieldset>
  );
}
