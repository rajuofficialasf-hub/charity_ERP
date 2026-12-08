import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '../core/prisma.service.js';
import { readDefinition } from './forms.js';

const SECTION = {
  key: 'basic',
  titleBn: 'মৌলিক',
  titleEn: 'Basic',
  visibility: 'volunteer',
  condition: null,
  librarySection: null,
  formFieldsFormSection: [
    {
      fieldKey: 'name',
      type: 'short_text',
      labelBn: 'নাম',
      labelEn: 'Name',
      required: true,
      standardColumn: 'name',
      settings: {},
      logic: null,
      calculation: null,
      libraryField: null,
      fieldOptionsFormField: [],
    },
  ],
};

/** A database that holds one version in the given state and counts the reads of its questions. */
function database(version: { status: string; publishedAt: Date | null }) {
  const findMany = vi.fn(async () => [structuredClone(SECTION)]);
  const findUnique = vi.fn(async () => ({ ...version, scoring: null }));
  const db = { formSection: { findMany }, formVersion: { findUnique } } as unknown as Tx;
  return { db, findMany, findUnique };
}

let next = 0;
const versionId = () => `00000000-0000-7000-8000-${String((next += 1)).padStart(12, '0')}`;

describe('reading a form version', () => {
  it('reads the questions of a published version once and keeps them for later reads', async () => {
    const id = versionId();
    const { db, findMany } = database({ status: 'published', publishedAt: new Date('2026-12-01') });
    const first = await readDefinition(db, id, 'volunteer');
    const second = await readDefinition(db, id, 'volunteer');
    expect(second).toEqual(first);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('keeps each audience apart, since a volunteer reads fewer sections than an official', async () => {
    const id = versionId();
    const { db, findMany } = database({ status: 'retired', publishedAt: new Date('2026-12-01') });
    await readDefinition(db, id, 'volunteer');
    await readDefinition(db, id, 'official');
    await readDefinition(db, id, 'official');
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('reads a draft in full every time, since its questions change', async () => {
    const id = versionId();
    const { db, findMany } = database({ status: 'draft', publishedAt: null });
    await readDefinition(db, id);
    await readDefinition(db, id);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('reads a version again once it carries another publication', async () => {
    const id = versionId();
    const before = database({ status: 'published', publishedAt: new Date('2026-12-01') });
    await readDefinition(before.db, id);
    const after = database({ status: 'published', publishedAt: new Date('2026-12-02') });
    await readDefinition(after.db, id);
    expect(after.findMany).toHaveBeenCalledTimes(1);
  });

  it('hands each caller its own copy, so a change by one never reaches the next', async () => {
    const id = versionId();
    const { db } = database({ status: 'published', publishedAt: new Date('2026-12-01') });
    const first = await readDefinition(db, id);
    first.sections[0]!.fields[0]!.label.en = 'changed';
    const second = await readDefinition(db, id);
    expect(second.sections[0]!.fields[0]!.label.en).toBe('Name');
  });
});
