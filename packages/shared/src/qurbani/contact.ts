import { toEnglishDigits } from '../digits.js';

/** How a donor's mobile or email reads once taken from a sheet or a form. */
export interface ReadContact {
  /** The stored form, or the cell as written when it cannot be read; null when the cell is empty. */
  value: string | null;
  /** True when the cell holds something that is not one usable number or address. */
  unreadable: boolean;
}

const KEPT_LENGTH = 120;
const EMPTY: ReadContact = { value: null, unreadable: false };

function kept(raw: string): ReadContact {
  return { value: raw.slice(0, KEPT_LENGTH), unreadable: true };
}

/**
 * A donor's mobile: a Bangladeshi number in any common form (with or without 0, 88, +88 or 0088,
 * with spaces or dashes) is stored as 01XXXXXXXXX; a number with another country code is stored with
 * a leading +; anything else is kept as written and marked unreadable.
 */
export function readMobile(cell: string | null | undefined): ReadContact {
  const raw = (cell ?? '').trim();
  if (raw === '') return EMPTY;
  const plain = toEnglishDigits(raw).replace(/[\s\-().]/gu, '');
  const plus = plain.startsWith('+');
  let digits = plus ? plain.slice(1) : plain;
  if (!/^\d+$/u.test(digits)) return kept(raw);
  if (digits.startsWith('00')) digits = digits.slice(2);
  const local = /^(?:880)?0?(1[3-9]\d{8})$/u.exec(digits);
  if (local) return { value: `0${local[1]}`, unreadable: false };
  if ((plus || digits.length >= 11) && !digits.startsWith('0') && !digits.startsWith('880')) {
    if (digits.length >= 8 && digits.length <= 15)
      return { value: `+${digits}`, unreadable: false };
  }
  return kept(raw);
}

// One address: no spaces, commas, semicolons, angle brackets, quotes or brackets, one @, a dot after it.
const ONE_ADDRESS = /^[^\s@,;<>()"'[\]]+@[^\s@,;<>()"'[\]]+\.[^\s@,;<>()"'[\].]+$/u;

/**
 * A donor's email: taken only when the cell holds exactly one valid address, so a cell such as
 * "a@x.org, b@y.org" can never send the organisation's mail to a second person; anything else is
 * kept as written, marked unreadable and treated as no address.
 */
export function readEmail(cell: string | null | undefined): ReadContact {
  const raw = (cell ?? '').trim();
  if (raw === '') return EMPTY;
  if (raw.length > 254 || !ONE_ADDRESS.test(raw)) return kept(raw);
  return { value: raw.toLowerCase(), unreadable: false };
}
