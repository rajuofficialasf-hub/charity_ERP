import { describe, expect, it } from 'vitest';
import {
  animalAllocationSchema,
  animalDeallocateSchema,
  donorCancelSchema,
  donorPhotoNoteSchema,
  donorCreateSchema,
  donorImportColumnsSchema,
  donorImportConfirmSchema,
  donorMessageSendSchema,
  donorSharesSchema,
  donorsQuerySchema,
  animalsQuerySchema,
} from './requests.js';

const ID = '0195f1c2-7a3b-7c4d-8e5f-0a1b2c3d4e5f';
const ID2 = '0195f1c2-7a3b-7c4d-8e5f-0a1b2c3d4e60';

describe('the Qurbani requests', () => {
  it('takes a donor by hand and refuses one with no count or a bad amount', () => {
    const donor = { name: 'Test Donor', amount: '14000', cowShares: 1, goats: 0 };
    expect(donorCreateSchema.safeParse(donor).success).toBe(true);
    const none = donorCreateSchema.safeParse({ ...donor, cowShares: 0 });
    expect(none.success).toBe(false);
    expect(none.error?.issues[0]).toMatchObject({
      path: ['cowShares'],
      message: 'qurbani.count_required',
    });
    expect(donorCreateSchema.safeParse({ ...donor, amount: '14,000' }).success).toBe(false);
    expect(donorCreateSchema.safeParse({ ...donor, goats: 701 }).success).toBe(false);
    expect(donorCreateSchema.safeParse({ ...donor, extra: 1 }).success).toBe(false);
  });

  it('changes counts only to some count', () => {
    expect(donorSharesSchema.safeParse({ cowShares: 0, goats: 2 }).success).toBe(true);
    expect(donorSharesSchema.safeParse({ cowShares: 0, goats: 0 }).success).toBe(false);
    expect(donorSharesSchema.safeParse({ cowShares: 1.5, goats: 0 }).success).toBe(false);
  });

  it('asks a reason of three letters or more', () => {
    expect(donorCancelSchema.safeParse({ reason: 'paid twice' }).success).toBe(true);
    expect(donorCancelSchema.safeParse({ reason: ' ab ' }).success).toBe(false);
    expect(animalDeallocateSchema.safeParse({ reason: '' }).success).toBe(false);
  });

  it("takes a donor's photo comment of three to 500 letters", () => {
    expect(donorPhotoNoteSchema.safeParse({ text: 'ইমেইল ঠিকানা নেই' }).success).toBe(true);
    expect(donorPhotoNoteSchema.safeParse({ text: '   ' }).success).toBe(false);
    expect(donorPhotoNoteSchema.safeParse({ text: 'x'.repeat(501) }).success).toBe(false);
    expect(donorPhotoNoteSchema.safeParse({ text: 'ok ok', extra: 1 }).success).toBe(false);
  });

  it('takes a column choice of a known field within the sheet', () => {
    expect(donorImportColumnsSchema.safeParse({ columns: { transactionId: 0 } }).success).toBe(
      true,
    );
    expect(donorImportColumnsSchema.safeParse({ columns: { transactionId: 200 } }).success).toBe(
      false,
    );
    expect(donorImportColumnsSchema.safeParse({ columns: { unknown: 1 } }).success).toBe(false);
  });

  it('confirms with the lines taken as new, none by default', () => {
    expect(donorImportConfirmSchema.parse({})).toEqual({ newLines: [] });
    expect(donorImportConfirmSchema.safeParse({ newLines: [1] }).success).toBe(false);
  });

  it('names each animal once, by its id', () => {
    const spot = { districtId: ID, upazilaId: ID, unionId: ID };
    expect(animalAllocationSchema.safeParse({ animalIds: [ID, ID2], spot }).success).toBe(true);
    expect(animalAllocationSchema.safeParse({ animalIds: [ID, ID], spot }).success).toBe(false);
    expect(animalAllocationSchema.safeParse({ animalIds: ['cow-1'], spot }).success).toBe(false);
    expect(animalAllocationSchema.safeParse({ animalIds: [], spot }).success).toBe(false);
    expect(
      donorMessageSendSchema.safeParse({ kind: 'animal_photos', animalIds: [ID], fileIds: [ID2] })
        .success,
    ).toBe(true);
    // the photo email names the photos checked; the pre-notification names none
    expect(
      donorMessageSendSchema.safeParse({ kind: 'animal_photos', animalIds: [ID] }).success,
    ).toBe(false);
    expect(
      donorMessageSendSchema.safeParse({
        kind: 'pre_notification',
        animalIds: [ID],
        fileIds: [ID2],
      }).success,
    ).toBe(false);
    expect(donorMessageSendSchema.safeParse({ kind: 'voucher', animalIds: [ID] }).success).toBe(
      false,
    );
  });

  it('reads the donor list filters as yes or no, and pages from the first', () => {
    const query = donorsQuerySchema.parse({ placed: 'no', cancelled: 'yes', source: 'manual' });
    expect(query).toMatchObject({ placed: 'no', cancelled: 'yes', source: 'manual', page: 1 });
    expect(donorsQuerySchema.safeParse({ placed: 'true' }).success).toBe(false);
    expect(donorsQuerySchema.safeParse({ message: 'dry_run', approval: 'pending' }).success).toBe(
      true,
    );
    expect(donorsQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('reads the animal list filters by kind, step and fullness', () => {
    expect(animalsQuerySchema.parse({ type: 'cow', state: 'notified', full: 'yes' })).toMatchObject(
      {
        type: 'cow',
        state: 'notified',
        full: 'yes',
        page: 1,
      },
    );
    expect(animalsQuerySchema.safeParse({ state: 'eaten' }).success).toBe(false);
    expect(animalsQuerySchema.safeParse({ volunteerId: 'not-an-id' }).success).toBe(false);
  });
});
