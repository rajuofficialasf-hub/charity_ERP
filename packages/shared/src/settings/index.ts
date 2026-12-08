import { z } from 'zod';
import { reasonRequestSchema } from '../auth/schemas.js';
import { toEnglishDigits } from '../digits.js';
import { bilingualText } from '../i18n/bilingual.js';
import { SUPPORTED_LOCALES } from '../i18n/locales.js';
import { isAmount, toPaisa } from '../projects/budget.js';
import { PLATFORM_KINDS } from '../jsonb/media.js';

/**
 * The system settings kept in the `settings` table (docs/database/DATABASE_SCHEMA.md, "Locations,
 * reference data and settings"): one schema and one default per key. The API
 * validates every write against the key's schema and answers the default while no row exists; the
 * PWA builds its forms on the same schemas.
 */

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1, { message: 'validation.required' })
    .max(max, { message: 'validation.too_long' });
const bilingual = (max: number) =>
  bilingualText.refine((v) => v.bn.length <= max && v.en.length <= max, {
    message: 'validation.too_long',
  });
const mobile = z
  .string()
  .transform((v) => toEnglishDigits(v.trim()))
  .pipe(z.string().regex(/^01[3-9][0-9]{8}$/, { message: 'validation.mobile_format' }));
const email = z
  .email({ message: 'validation.email_format' })
  .max(254)
  .transform((v) => v.toLowerCase());
const intInRange = (min: number, max: number) =>
  z
    .number({ message: 'validation.out_of_range' })
    .int({ message: 'validation.out_of_range' })
    .min(min, { message: 'validation.out_of_range' })
    .max(max, { message: 'validation.out_of_range' });
const days = intInRange(1, 365);

/** The Foundation's and the department's names, address and contact (heads reports and emails). */
export const organisationSettingSchema = z.strictObject({
  foundationName: bilingual(200),
  departmentName: bilingual(200),
  address: bilingual(500),
  phone: mobile,
  email,
});
export type OrganisationSetting = z.infer<typeof organisationSettingSchema>;

/** The language of a visitor without a choice and of a new account; no Hijri date is shown. */
export const localizationSettingSchema = z.strictObject({
  defaultLanguage: z.enum(SUPPORTED_LOCALES),
});
export type LocalizationSetting = z.infer<typeof localizationSettingSchema>;

/** When the monitoring work raises an alert; read by the daily scan of the alerts. */
export const monitoringThresholdsSchema = z.strictObject({
  reviewPendingDays: days,
  approvalPendingDays: days,
  noUpdateDays: days,
  inactiveVolunteerDays: days,
  budgetAlertPercent: intInRange(1, 100),
  /** How many attempts by one volunteer on known identities in one session open an alert. */
  identityAttemptCount: intInRange(2, 100),
  /** How long the photos of a distribution may take to arrive before the row counts as without them. */
  photoGraceHours: intInRange(1, 720),
});
export type MonitoringThresholds = z.infer<typeof monitoringThresholdsSchema>;

/**
 * The WHATWG URL parser, present in Node and in every browser; declared here because this package
 * compiles without the DOM and Node type libraries, so it is typed here.
 */
interface ParsedUrl {
  protocol: string;
  username: string;
  password: string;
  search: string;
  hash: string;
  hostname: string;
}
const Url = (globalThis as unknown as { URL: new (input: string) => ParsedUrl }).URL;

/** Host names the server must never be pointed at: local names and internal domains. */
const INTERNAL_NAME = /^(localhost|.+\.localhost|.+\.local|.+\.internal|.+\.home\.arpa)$/;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Whether an IPv4 address is not on the public internet (this network, private, loopback, shared, link-local). */
function isInternalIpv4(a: number, b: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/**
 * Whether a text is an https URL on a public host, without user info or a query string: a stored
 * provider endpoint is called by the
 * server, so local names, internal domains, private, loopback, shared and link-local addresses and
 * IPv6 literals are refused. A host name that resolves to a private address is caught only where
 * the adapter connects; the real provider's adapter checks its host there.
 */
export function isPublicHttpsUrl(raw: string): boolean {
  let url: ParsedUrl;
  try {
    url = new Url(raw);
  } catch {
    return false;
  }
  // no credentials in the address: no user info, no query string (a key there would be stored)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    return false;
  // a fully qualified name may end in dots ("localhost."); the name is the same without them
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (host === '' || host.startsWith('[') || INTERNAL_NAME.test(host)) return false;
  const ip = IPV4.exec(host);
  return !ip || !isInternalIpv4(Number(ip[1]), Number(ip[2]));
}

/**
 * The provider-agnostic SMS adapter configuration, kept until a provider is chosen. The provider's
 * key never lives here; it stays in the server's environment.
 */
export const smsProviderSettingSchema = z
  .strictObject({
    provider: z
      .string()
      .regex(/^[a-z][a-z0-9_]{1,39}$/, { message: 'validation.list_code' })
      .nullable(),
    senderId: text(20).nullable(),
    enabled: z.boolean(),
    endpoint: z
      .string()
      .trim()
      .max(500, { message: 'validation.too_long' })
      .refine(isPublicHttpsUrl, { message: 'validation.https_public_url' })
      .nullable(),
  })
  // switched on only with a provider named, so SMS never looks on while nothing can send
  .refine((v) => !v.enabled || v.provider !== null, {
    path: ['provider'],
    message: 'validation.required',
  });
export type SmsProviderSetting = z.infer<typeof smsProviderSettingSchema>;

/**
 * How many name lookups (`POST /beneficiaries/match`) one user may make in a day in Bangladesh,
 * found or not; past it the lookup answers 429 until the next day.
 */
export const matchDailyLimitSchema = intInRange(1, 10_000);

/** The most office addresses kept; each is one network the office reaches the server from. */
export const OFFICE_ADDRESSES_MAX = 20;
/** The widest ranges an entry may name: a /24 of IPv4, a /56 of IPv6 (the client the limiter counts). */
const OFFICE_PREFIX_MIN = { ipv4: 24, ipv6: 56 } as const;
const ipv4 = z.ipv4();
const ipv6 = z.ipv6();
const cidrv4 = z.cidrv4();
const cidrv6 = z.cidrv6();

/**
 * Whether an IPv6 address (or the address of a range) lies in the /56 of zeros, where loopback,
 * the unspecified address and the IPv4 addresses in their IPv6 form are: an entry there would
 * cover every IPv4 client, since an IPv6 entry counts as its whole /56.
 */
export function inZeroIpv6Network(raw: string): boolean {
  const address = (raw.split('/')[0] ?? '').toLowerCase();
  const halves = address.split('::');
  // a dotted IPv4 tail stands for the last two groups
  const groupsOf = (part: string) =>
    part === '' ? [] : part.split(':').flatMap((g) => (g.includes('.') ? ['1', '1'] : [g]));
  const front = groupsOf(halves[0] ?? '');
  const back = halves.length > 1 ? groupsOf(halves[1] ?? '') : [];
  const zeros = Math.max(0, 8 - front.length - back.length);
  const groups = halves.length > 1 ? [...front, ...Array<string>(zeros).fill('0'), ...back] : front;
  const value = (i: number) => parseInt(groups.at(i) ?? '0', 16);
  // the first 56 bits: three whole groups and the high byte of the fourth
  return value(0) === 0 && value(1) === 0 && value(2) === 0 && value(3) >> 8 === 0;
}

/** Whether a text is one address, or a range no wider than the office prefixes allow. */
function isOfficeAddress(raw: string): boolean {
  if (ipv4.safeParse(raw).success) return true;
  if (ipv6.safeParse(raw).success) return !inZeroIpv6Network(raw);
  const prefix = Number(raw.slice(raw.lastIndexOf('/') + 1));
  if (cidrv4.safeParse(raw).success) return prefix >= OFFICE_PREFIX_MIN.ipv4;
  if (cidrv6.safeParse(raw).success)
    return prefix >= OFFICE_PREFIX_MIN.ipv6 && !inZeroIpv6Network(raw);
  return false;
}

/**
 * The office addresses an Admin lists: requests from them skip the per-address rate limits, while
 * the per-account and per-draft limits apply to everyone. Single addresses or ranges no wider than
 * a /24 (IPv4) or a /56 (IPv6), at most twenty, each once.
 */
export const officeAddressesSchema = z.strictObject({
  addresses: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .max(64, { message: 'validation.office_address' })
        .refine(isOfficeAddress, { message: 'validation.office_address' }),
    )
    .max(OFFICE_ADDRESSES_MAX, { message: 'validation.office_addresses_too_many' })
    .refine((list) => new Set(list).size === list.length, {
      message: 'validation.office_address_repeated',
    }),
});
export type OfficeAddressesSetting = z.infer<typeof officeAddressesSchema>;

export const SETTING_SCHEMAS = {
  organisation: organisationSettingSchema,
  localization: localizationSettingSchema,
  'monitoring.thresholds': monitoringThresholdsSchema,
  'sms.provider': smsProviderSettingSchema,
  'lookup.match_daily_limit': matchDailyLimitSchema,
  'security.office_ips': officeAddressesSchema,
} as const;
export type SettingKey = keyof typeof SETTING_SCHEMAS;
export const SETTING_KEYS = Object.keys(SETTING_SCHEMAS) as SettingKey[];
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTING_SCHEMAS)[K]>;

/** The keys read and written through the settings page; the SMS key has its own channels page. */
export const GENERAL_SETTING_KEYS = [
  'organisation',
  'localization',
  'monitoring.thresholds',
] as const;
export type GeneralSettingKey = (typeof GENERAL_SETTING_KEYS)[number];

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTING_SCHEMAS, key);
}

/**
 * The values in force until someone changes them (the decided alert thresholds; the department's names). The
 * names are bilingual data the admin edits, not interface text; the contact is a placeholder the
 * admin replaces on the settings page.
 */
export const SETTING_DEFAULTS: { [K in SettingKey]: SettingValue<K> } = {
  organisation: {
    foundationName: { bn: 'আস-সুন্নাহ ফাউন্ডেশন', en: 'As-Sunnah Foundation' }, // i18n-allow-bengali: bilingual data
    departmentName: {
      bn: 'চ্যারিটি এন্ড সোশ্যাল সার্ভিস ডিপার্টমেন্ট', // i18n-allow-bengali: bilingual data
      en: 'Charity & Social Service Department',
    },
    address: { bn: 'ঢাকা, বাংলাদেশ', en: 'Dhaka, Bangladesh' }, // i18n-allow-bengali: bilingual data
    phone: '01700000000',
    email: 'contact@example.org',
  },
  localization: { defaultLanguage: 'bn' },
  'monitoring.thresholds': {
    reviewPendingDays: 7,
    approvalPendingDays: 5,
    noUpdateDays: 7,
    inactiveVolunteerDays: 14,
    budgetAlertPercent: 90,
    identityAttemptCount: 3,
    photoGraceHours: 24,
  },
  'sms.provider': { provider: null, senderId: null, enabled: false, endpoint: null },
  'lookup.match_daily_limit': 60,
  'security.office_ips': { addresses: [] },
};

/** A setting change: the whole value of the key, validated by the key's schema. */
export const settingUpdateSchema = z.strictObject({ value: z.unknown() });

// ---- Reference lists kept on the settings page ---------------------------------------------------

/** The lists the settings page keeps; the other reference lists are fixed by decisions. */
export const EDITABLE_LISTS = [
  'expense_category_default',
  'payment_method',
  'issue_type_default',
  'media_stage',
  'media_role',
  'media_platform',
] as const;

/** The lists whose items carry a kind: a media platform's kind decides the host of its links. */
export const LISTS_WITH_KIND: readonly string[] = ['media_platform'];
export type EditableList = (typeof EDITABLE_LISTS)[number];

export function isEditableList(key: string): key is EditableList {
  return (EDITABLE_LISTS as readonly string[]).includes(key);
}

/** A new item's code: small English letters, digits and _, starting with a letter; never changed. */
export const listCodeSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,63}$/, { message: 'validation.list_code' });

const sortOrder = intInRange(0, 10_000).optional();

const kind = z.enum(PLATFORM_KINDS).optional();

export const referenceItemCreateSchema = z.strictObject({
  code: listCodeSchema,
  label: bilingual(200),
  active: z.boolean().optional(),
  sortOrder,
  /** A media platform's kind; required there, refused on the other lists. */
  kind,
});
export type ReferenceItemCreate = z.infer<typeof referenceItemCreateSchema>;

export const referenceItemUpdateSchema = z
  .strictObject({
    label: bilingual(200).optional(),
    active: z.boolean().optional(),
    sortOrder,
    kind,
  })
  .refine(
    (v) =>
      v.label !== undefined ||
      v.active !== undefined ||
      v.sortOrder !== undefined ||
      v.kind !== undefined,
    { message: 'validation.required' },
  );
export type ReferenceItemUpdate = z.infer<typeof referenceItemUpdateSchema>;

// ---- Nisab --------------------------------------------------------------------------------------

/** The largest nisab accepted, in Taka: a mistyped amount must not become a version. */
export const NISAB_MAX_TAKA = 10_000_000;
/** How far ahead a new version may take effect, in days; the service checks it against today. */
export const NISAB_MAX_DAYS_AHEAD = 366;

/** A calendar date written YYYY-MM-DD that exists (no 31 February, 29 February in leap years). */
export const isoDateSchema = z.iso.date({ message: 'validation.date_format' });

export const nisabAddSchema = z.strictObject({
  value: z
    .string()
    .trim()
    // eslint-disable-next-line security/detect-unsafe-regex -- bounded repetitions without nesting: linear
    .regex(/^[0-9]{1,12}(\.[0-9]{1,2})?$/, { message: 'validation.amount_format' })
    .refine(
      (v) => !isAmount(v) || (toPaisa(v) > 0n && toPaisa(v) <= BigInt(NISAB_MAX_TAKA) * 100n),
      {
        message: 'validation.out_of_range',
      },
    ),
  effectiveFrom: isoDateSchema,
  basisNote: z.string().trim().max(500, { message: 'validation.too_long' }).optional(),
});
export type NisabAdd = z.infer<typeof nisabAddSchema>;

/** The reason for withdrawing a version, as every reason in the API (3 to 1000 characters). */
export const nisabWithdrawSchema = reasonRequestSchema;
export type NisabWithdraw = z.infer<typeof nisabWithdrawSchema>;

export interface NisabVersionView {
  id: string;
  value: string;
  effectiveFrom: string;
  basisNote: string | null;
  setBy: { id: string; name: string };
  createdAt: string;
  /** In force today: the latest version that took effect and was not withdrawn. */
  inForce: boolean;
  withdrawn: { at: string; by: { id: string; name: string }; reason: string } | null;
}
