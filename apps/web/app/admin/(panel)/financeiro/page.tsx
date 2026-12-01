import { MovementPage } from '@/admin/features/movement/movement-page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Financeiro das Unidades' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return MovementPage({ searchParams, unitFinance: true });
}
