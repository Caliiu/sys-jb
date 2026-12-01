import { MovementPage } from '@/admin/features/movement/movement-page';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Movimento Geral' };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return MovementPage({ searchParams });
}
