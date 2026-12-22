import { describe, expect, it } from 'vitest';
import { componentSettingsSchema } from '../jsonb/component-settings.js';
import { packageItems } from './package.js';
import {
  courierAddressSchema,
  dispatchCreateSchema,
  distributionRowBodySchema,
  distributionRowSchema,
  receiptSchemaFor,
  receiptShape,
  remainderSchema,
  ROW_PHOTOS_MAX,
  rowItemsMatchPackage,
  statusReportBodySchema,
} from './requests.js';

const UUID = '019a2c3e-7b1d-7c2a-9b1e-2d3f4a5b6c7d';
const OTHER = '019a2c3e-7b1d-7c2a-9b1e-2d3f4a5b6c7e';

const issues = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) => (result.error?.issues ?? []).map((i) => `${i.path.join('.')}:${i.message}`);

describe('a dispatch', () => {
  const base = { volunteerId: UUID, quantity: 50, dispatchedOn: '2026-12-10' };

  it('takes a number of packages, a date and an optional courier address', () => {
    expect(dispatchCreateSchema.safeParse(base).success).toBe(true);
    expect(
      dispatchCreateSchema.safeParse({
        ...base,
        courierAddress: { name: 'সুন্দরবন কুরিয়ার', address: 'রংপুর সদর শাখা' },
      }).success,
    ).toBe(true);
  });

  it('refuses zero and negative numbers and a part of a package', () => {
    for (const quantity of [0, -1, 2.5])
      expect(dispatchCreateSchema.safeParse({ ...base, quantity }).success, String(quantity)).toBe(
        false,
      );
  });

  it('refuses a courier address without its office or its address', () => {
    expect(courierAddressSchema.safeParse({ name: ' ', address: 'রংপুর' }).success).toBe(false);
    expect(courierAddressSchema.safeParse({ name: 'সুন্দরবন', address: '' }).success).toBe(false);
  });
});

describe('a receipt', () => {
  const body = { receivedQuantity: 50, receivedOn: '2026-12-11', plannedOn: '2026-12-15' };

  it('takes every package without a reason', () => {
    expect(receiptSchemaFor(50).safeParse(body).success).toBe(true);
  });

  it('asks a reason when fewer arrived than were sent', () => {
    const short = { ...body, receivedQuantity: 48 };
    expect(issues(receiptSchemaFor(50).safeParse(short))).toEqual([
      'shortfallReason:validation.required',
    ]);
    expect(
      receiptSchemaFor(50).safeParse({ ...short, shortfallReason: 'দুটি প্যাকেট ছেঁড়া ছিল' })
        .success,
    ).toBe(true);
  });

  it('refuses more packages than were sent', () => {
    expect(issues(receiptSchemaFor(50).safeParse({ ...body, receivedQuantity: 51 }))).toEqual([
      'receivedQuantity:validation.received_more_than_sent',
    ]);
  });

  it('arrives neither before the dispatch nor after today', () => {
    const days = { dispatchedOn: '2026-12-10', today: '2026-12-12' };
    expect(receiptSchemaFor(50, days).safeParse(body).success).toBe(true);
    expect(
      issues(receiptSchemaFor(50, days).safeParse({ ...body, receivedOn: '2026-12-09' })),
    ).toEqual(['receivedOn:validation.received_before_dispatch']);
    expect(
      issues(
        receiptSchemaFor(50, days).safeParse({
          ...body,
          receivedOn: '2026-12-13',
          plannedOn: '2026-12-14',
        }),
      ),
    ).toEqual(['receivedOn:validation.date_future']);
  });

  it('keeps the fields alone apart from the number sent, which only the dispatch knows', () => {
    // the route reads the fields; the service checks them against the dispatch it loads
    expect(receiptShape.safeParse({ ...body, receivedQuantity: 48 }).success).toBe(true);
    expect(receiptShape.safeParse({ ...body, extra: 1 }).success).toBe(false);
    expect(receiptShape.safeParse({ ...body, receivedQuantity: -1 }).success).toBe(false);
  });
});

describe('the dates of a receipt', () => {
  it('refuses a planned distribution day before the day the packages arrived', () => {
    const body = { receivedQuantity: 50, receivedOn: '2026-12-11', plannedOn: '2026-12-10' };
    expect(issues(receiptSchemaFor(50).safeParse(body))).toEqual([
      'plannedOn:validation.planned_before_receipt',
    ]);
    expect(receiptSchemaFor(50).safeParse({ ...body, plannedOn: '2026-12-11' }).success).toBe(true);
  });
});

describe('a distribution row', () => {
  const base = {
    clientUuid: UUID,
    applicationId: OTHER,
    outcome: 'distributed',
    on: '2026-12-15',
    photoCount: 1,
  };

  it('takes a distributed row', () => {
    expect(distributionRowSchema.safeParse(base).success).toBe(true);
  });

  it('carries at most ten photos, the limit the phone keeps to', () => {
    expect(ROW_PHOTOS_MAX).toBe(10);
    expect(distributionRowSchema.safeParse({ ...base, photoCount: ROW_PHOTOS_MAX }).success).toBe(
      true,
    );
    expect(
      distributionRowSchema.safeParse({ ...base, photoCount: ROW_PHOTOS_MAX + 1 }).success,
    ).toBe(false);
  });

  it('asks a reason of an absence', () => {
    expect(issues(distributionRowSchema.safeParse({ ...base, outcome: 'absent' }))).toEqual([
      'reason:validation.required',
    ]);
    expect(
      distributionRowSchema.safeParse({ ...base, outcome: 'absent', reason: 'বাড়িতে ছিলেন না' })
        .success,
    ).toBe(true);
  });

  it('takes a later date only after the distribution day', () => {
    const later = { ...base, outcome: 'later', photoCount: 0 };
    for (const laterDate of ['2026-12-15', '2026-12-14'])
      expect(issues(distributionRowSchema.safeParse({ ...later, laterDate })), laterDate).toEqual([
        'laterDate:validation.later_date_after',
      ]);
    expect(distributionRowSchema.safeParse({ ...later, laterDate: '2026-12-16' }).success).toBe(
      true,
    );
  });

  it('asks the date of a later distribution', () => {
    expect(issues(distributionRowSchema.safeParse({ ...base, outcome: 'later' }))).toEqual([
      'laterDate:validation.required',
    ]);
  });

  it('needs at least one ticked item on a partial row, and not all of them', () => {
    const partial = { ...base, outcome: 'partial' };
    expect(issues(distributionRowSchema.safeParse(partial))).toEqual(['items:validation.required']);
    const none = [
      { code: 'rice', received: false },
      { code: 'oil', received: false },
    ];
    const all = [
      { code: 'rice', received: true },
      { code: 'oil', received: true },
    ];
    expect(issues(distributionRowSchema.safeParse({ ...partial, items: none }))).toEqual([
      'items:validation.partial_items',
    ]);
    expect(issues(distributionRowSchema.safeParse({ ...partial, items: all }))).toEqual([
      'items:validation.partial_items',
    ]);
    const some = [
      { code: 'rice', received: true },
      { code: 'oil', received: false },
    ];
    expect(distributionRowSchema.safeParse({ ...partial, items: some }).success).toBe(true);
  });

  it('carries a number given or damaged, and on no other row', () => {
    expect(distributionRowSchema.safeParse({ ...base, units: 25 }).success).toBe(true);
    const damaged = { ...base, outcome: 'damaged', reason: 'পানিতে নষ্ট', units: 3 };
    expect(distributionRowSchema.safeParse(damaged).success).toBe(true);
    for (const outcome of ['absent', 'later', 'shortage'])
      expect(
        issues(
          distributionRowSchema.safeParse({
            ...base,
            outcome,
            reason: 'নেই',
            laterDate: outcome === 'later' ? '2026-12-20' : undefined,
            units: 5,
          }),
        ).filter((i) => i.startsWith('units')),
      ).toEqual(['units:validation.unknown_parameter']);
    expect(distributionRowSchema.safeParse({ ...base, units: 0 }).success).toBe(false);
    expect(distributionRowSchema.safeParse({ ...base, units: 100_001 }).success).toBe(false);
  });

  it('refuses a damaged row without a reason or without a photo', () => {
    const damaged = { ...base, outcome: 'damaged', photoCount: 0 };
    expect(issues(distributionRowSchema.safeParse(damaged)).sort()).toEqual(
      ['photoCount:validation.damage_photo', 'reason:validation.required'].sort(),
    );
    expect(
      distributionRowSchema.safeParse({ ...damaged, reason: 'বৃষ্টিতে ভিজে গেছে', photoCount: 2 })
        .success,
    ).toBe(true);
  });

  it('asks whether a beneficiary died or left, with a reason', () => {
    const report = { ...base, outcome: 'deceased_relocated', photoCount: 0 };
    expect(issues(distributionRowSchema.safeParse(report)).sort()).toEqual(
      ['reason:validation.required', 'status:validation.required'].sort(),
    );
    expect(
      distributionRowSchema.safeParse({
        ...report,
        status: 'relocated',
        reason: 'ঢাকায় চলে গেছেন',
      }).success,
    ).toBe(true);
  });

  it('refuses fields that belong to another outcome', () => {
    expect(
      distributionRowSchema.safeParse({ ...base, items: [{ code: 'rice', received: true }] })
        .success,
    ).toBe(false);
    expect(distributionRowSchema.safeParse({ ...base, status: 'deceased' }).success).toBe(false);
  });

  it('refuses the close outcome and unknown fields', () => {
    expect(distributionRowSchema.safeParse({ ...base, outcome: 'not_distributed' }).success).toBe(
      false,
    );
    expect(distributionRowSchema.safeParse({ ...base, cost: 900 }).success).toBe(false);
  });
});

describe('the items of a partial row against the package', () => {
  const pkg = [
    { code: 'rice', label: { bn: 'চাল', en: 'Rice' } },
    { code: 'oil', label: { bn: 'তেল', en: 'Oil' } },
  ];

  it('match when every item of the package is named once', () => {
    expect(
      rowItemsMatchPackage(
        [
          { code: 'oil', received: false },
          { code: 'rice', received: true },
        ],
        pkg,
      ),
    ).toBe(true);
  });

  it('do not match with an item missing, repeated or not in the package', () => {
    expect(rowItemsMatchPackage([{ code: 'rice', received: true }], pkg)).toBe(false);
    expect(
      rowItemsMatchPackage(
        [
          { code: 'rice', received: true },
          { code: 'rice', received: false },
        ],
        pkg,
      ),
    ).toBe(false);
    expect(
      rowItemsMatchPackage(
        [
          { code: 'rice', received: true },
          { code: 'sugar', received: false },
        ],
        pkg,
      ),
    ).toBe(false);
  });
});

describe('the package list in the settings', () => {
  const schema = componentSettingsSchema('dispatch_receive');
  const blanket = { code: 'blanket', label: { bn: 'কম্বল', en: 'Blanket' } };

  it('accepts bilingual labels', () => {
    expect(schema.safeParse({ package_items: [blanket] }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(true);
  });

  it('refuses an item switched off, since a package item is either in the list or not', () => {
    expect(schema.safeParse({ package_items: [{ ...blanket, active: false }] }).success).toBe(
      false,
    );
  });

  it('refuses an item named twice', () => {
    expect(schema.safeParse({ package_items: [blanket, blanket] }).success).toBe(false);
  });

  it('is read whole, or as no items for a project that says nothing', () => {
    expect(packageItems({ package_items: [blanket] })).toEqual([blanket]);
    expect(packageItems({})).toEqual([]);
    expect(packageItems(null)).toEqual([]);
    expect(packageItems({ package_items: 'blanket' })).toEqual([]);
  });
});

describe('the remaining figure', () => {
  it('says what was done with what remains', () => {
    expect(issues(remainderSchema.safeParse({ quantity: 3 }))).toEqual([
      'note:validation.required',
    ]);
    expect(
      remainderSchema.safeParse({ quantity: 3, note: 'অফিসে ফেরত দেওয়া হয়েছে' }).success,
    ).toBe(true);
    expect(remainderSchema.safeParse({ quantity: 0 }).success).toBe(true);
  });

  it('refuses a negative figure', () => {
    expect(remainderSchema.safeParse({ quantity: -1, note: 'x' }).success).toBe(false);
  });
});

describe('the decision on a reported death or relocation', () => {
  it('always carries a reason', () => {
    expect(statusReportBodySchema.safeParse({ reason: 'ফোনে নিশ্চিত হয়েছি' }).success).toBe(true);
    expect(statusReportBodySchema.safeParse({}).success).toBe(false);
    expect(statusReportBodySchema.safeParse({ reason: '  ' }).success).toBe(false);
    expect(statusReportBodySchema.safeParse({ reason: 'x', decision: 'confirm' }).success).toBe(
      false,
    );
  });
});

describe('a row sent at its application address', () => {
  it('takes the row without the application and checks it the same way', () => {
    const body = { clientUuid: UUID, outcome: 'distributed', on: '2026-12-15', photoCount: 1 };
    expect(distributionRowBodySchema.safeParse(body).success).toBe(true);
    expect(distributionRowBodySchema.safeParse({ ...body, applicationId: OTHER }).success).toBe(
      false,
    );
    expect(issues(distributionRowBodySchema.safeParse({ ...body, outcome: 'absent' }))).toEqual([
      'reason:validation.required',
    ]);
  });
});
