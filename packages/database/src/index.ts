import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

export * from './generated/prisma/client.js';

export interface CreatePrismaClientOptions {
  connectionString: string;
  /** Tamanho máximo do pool de conexões. */
  max?: number;
}

export function createPrismaClient({ connectionString, max = 10 }: CreatePrismaClientOptions): PrismaClient {
  // O adaptador serializa timestamps em UTC. O PostgreSQL também precisa interpretar em UTC os valores sem offset.
  const url = new URL(connectionString);
  const options = url.searchParams.get('options');
  url.searchParams.set('options', options ? `${options} -c TimeZone=UTC` : '-c TimeZone=UTC');
  const adapter = new PrismaPg({ connectionString: url.toString(), max });
  return new PrismaClient({ adapter });
}
