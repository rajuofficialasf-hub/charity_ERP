// The identifiers a phone makes itself: record and batch keys, the day's date, the address the
// virtual user arrives from, and the identity numbers of the new applications of a run.

/** A record's clientUuid, a batch's Idempotency-Key or an upload's clientUuid. */
export const newId = () => crypto.randomUUID();

/** The current moment as the phone writes it. */
export const now = () => new Date().toISOString();

/** The day's date in Dhaka (UTC+6, no daylight saving), as a distribution row carries it. */
export const today = () => new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10);

/**
 * The address a virtual user arrives from: its own one, as 2,000 phones reach the proxy from 2,000
 * addresses, so the windows counted per address see one phone each.
 */
export function addressOf(vu) {
  return `10.${(vu >> 16) & 255}.${(vu >> 8) & 255}.${vu & 255}`;
}

const pad = (n, width) => String(n).padStart(width, '0');

/** A part of every new identity number of one virtual user in one run, so runs do not collide. */
const runPart = pad(Math.floor(Math.random() * 100_000), 5);

/**
 * An identity number no beneficiary of the data set holds: 13 digits, a length the data set does
 * not use, made of the purpose's digit, the virtual user, a counter and the run's part.
 */
export function freshNid(purpose, vu, n) {
  return `${purpose}${pad(vu % 100_000, 5)}${pad(n % 100, 2)}${runPart}`;
}

/** A mobile number that is not the volunteer's own (the load accounts' numbers start with 016). */
export function freshMobile(vu, n) {
  return `019${pad(vu % 100_000, 5)}${pad(n % 1000, 3)}`;
}

/** A whole number in [low, high]. */
export const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
