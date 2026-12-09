import { prismaClientFor } from '../src/core/prisma.service.js';
import { loadLocations } from '../src/locations/load.js';
import { shippedLocationRows } from '../src/locations/shipped.js';

// Loads the shipped locations (docs/source/data/bd-locations.csv) into any database, production
// included: new codes are added and changed names updated, nothing is ever deleted, and a second
// run changes nothing. Part of `pnpm db:migrate`.
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const rows = shippedLocationRows();
  const prisma = prismaClientFor(url);
  try {
    const result = await loadLocations(prisma, rows);
    process.stdout.write(
      `locations synced (${result.inserted} inserted, ${result.updated} updated, ${result.unchanged} unchanged, ${result.deactivated} deactivated)\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

// a failed load stops the migrate step that runs this
main().catch((error: unknown) => {
  process.stderr.write(`locations:sync failed: ${String(error)}
`);
  process.exit(1);
});
