import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LocationRow } from './convert.js';
import { parseCsvRecords } from './csv.js';

/** The locations the repository ships, docs/source/data/bd-locations.csv, as loader rows. */
export function shippedLocationRows(): LocationRow[] {
  const csv = readFileSync(
    join(import.meta.dirname, '../../../../docs/source/data/bd-locations.csv'),
    'utf8',
  );
  return parseCsvRecords(csv) as LocationRow[];
}
