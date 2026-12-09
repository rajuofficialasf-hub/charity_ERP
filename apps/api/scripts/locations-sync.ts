import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prismaClientFor } from '../src/core/prisma.service.js';
import { type LocationRow } from '../src/locations/convert.js';
import { parseCsvRecords } from '../src/locations/csv.js';
import { loadLocations } from '../src/locations/load.js';

// Loads the shipped locations (docs/source/data/bd-locations.csv) into any database, production
// included: new codes are added and changed names updated, nothing is ever deleted, and a second
// run changes nothing. Part of `pnpm db:migrate`.
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const csv = readFileSync(
    join(import.meta.dirname, '../../../docs/source/data/bd-locations.csv'),
    'utf8',
  );
  const prisma = prismaClientFor(url);
  try {
    const result = await loadLocations(prisma, parseCsvRecords(csv) as LocationRow[]);
    process.stdout.write(
      `locations synced (${result.inserted} inserted, ${result.updated} updated, ${result.unchanged} unchanged, ${result.deactivated} deactivated)\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main();
