'use client';

import { MOVEMENT_NO_REGION } from '@sysjb/contracts';
import { Label } from '@/admin/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/admin/components/ui/select';
import { regionLabel } from '@/lib/admin/movement-format';

export function RegionFilter({ id, regions, value, onChange }: {
  id: string;
  regions: readonly string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const options = [...new Set([...regions, ...(value && value !== MOVEMENT_NO_REGION ? [value] : [])])];
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Região</Label>
      <Select value={value ? `region:${value}` : 'all'} onValueChange={(key) => onChange(key === 'all' ? '' : key.slice(7))}>
        <SelectTrigger id={id} className="w-full sm:w-60"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todas as regiões</SelectItem>
          {options.map((name) => <SelectItem key={name} value={`region:${name}`}>{regionLabel(name)}</SelectItem>)}
          <SelectItem value={`region:${MOVEMENT_NO_REGION}`}>Sem região</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
