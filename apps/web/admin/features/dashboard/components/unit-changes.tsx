import type { AdminAuditEntry } from '@sysjb/contracts';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table';
import { AUDIT_ACTION_LABELS, describeAuditDetails } from '@/lib/admin/audit-query';
import { formatCommission } from '@/lib/admin/commission';
import { formatDateTime } from '@/lib/datetime';

const commission = (value: unknown) => typeof value === 'number' ? formatCommission(value) : null;

export function UnitChanges({ entries }: { entries: AdminAuditEntry[] | null }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Registro de Alterações</h2></CardTitle>
      </CardHeader>
      <CardContent>
        {entries === null ? (
          <p className="text-sm text-muted-foreground">Histórico indisponível.</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma alteração de unidade registrada.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Alterado em</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Unidade</TableHead>
                <TableHead>Comissão ant.</TableHead>
                <TableHead>Comissão atual</TableHead>
                <TableHead>Alterações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => {
                const changes = entry.details?.changes ?? [];
                const unitCommission = changes.find(({ field }) => field === 'unitCommissionBps');
                return (
                  <TableRow key={entry.id}>
                    <TableCell>
                      {formatDateTime(entry.createdAt)}
                      <div className="text-xs text-muted-foreground">{entry.operator.name}</div>
                    </TableCell>
                    <TableCell>{entry.action === 'user.unit' ? 'Unidade alterada' : AUDIT_ACTION_LABELS[entry.action]}</TableCell>
                    <TableCell>{entry.target ? `${entry.target.displayId} | ${entry.target.name}` : '—'}</TableCell>
                    <TableCell>{commission(entry.unitCommission?.beforeBps ?? unitCommission?.from)}</TableCell>
                    <TableCell>{commission(entry.unitCommission?.afterBps ?? unitCommission?.to)}</TableCell>
                    <TableCell className="min-w-40 whitespace-normal">{describeAuditDetails(entry)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
