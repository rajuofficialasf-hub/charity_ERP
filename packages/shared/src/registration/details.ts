import { z } from 'zod';

/**
 * The personal, profession and skills data of a volunteer: the
 * fixed lists, the schema of each profession's own fields and the grouped values an edit request
 * carries. Pure and shared by the API (which validates and stores) and the PWA (which builds the
 * registration steps and the profile inputs on them). Every field is optional except the
 * profession choice and the gender; an empty text counts as not given.
 */
/** The gender, the two codes of the gender reference list a beneficiary's gender uses too. */
export const GENDERS = ['male', 'female'] as const;
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'] as const;
export const TSHIRT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;
export const VOLUNTEERING_AREAS = ['own_union', 'own_upazila', 'own_district', 'anywhere'] as const;
export const VEHICLES = ['bicycle', 'motorcycle', 'none'] as const;
export const AVAILABILITIES = ['holidays', 'anytime', 'on_call'] as const;
export const INTEREST_AREAS = [
  'field_relief',
  'survey',
  'data_entry',
  'media',
  'first_aid',
] as const;
export const PROFESSIONS = [
  'student',
  'teacher',
  'imam',
  'businessman',
  'job_seeker',
  'service_holder',
] as const;

export type Gender = (typeof GENDERS)[number];
export type BloodGroup = (typeof BLOOD_GROUPS)[number];
export type TshirtSize = (typeof TSHIRT_SIZES)[number];
export type VolunteeringArea = (typeof VOLUNTEERING_AREAS)[number];
export type Vehicle = (typeof VEHICLES)[number];
export type Availability = (typeof AVAILABILITIES)[number];
export type InterestArea = (typeof INTEREST_AREAS)[number];
export type Profession = (typeof PROFESSIONS)[number];

/** A text that may be left out: blank counts as not given. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();

/** The date of birth: a real calendar date in the past, not before 1900. */
export const dateOfBirthSchema = z
  .string()
  .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, { message: 'validation.date_format' })
  // a real calendar date: 1990-02-30 does not survive the round trip
  .refine(
    (v) => {
      const at = new Date(`${v}T00:00:00.000Z`);
      return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === v;
    },
    { message: 'validation.date_format' },
  )
  .refine((v) => v >= '1900-01-01', { message: 'validation.date_format' })
  .refine((v) => v <= new Date().toISOString().slice(0, 10), { message: 'validation.date_future' });

export const genderSchema = z.enum(GENDERS);
/** The office's setting of a volunteer's gender. */
export const volunteerGenderRequestSchema = z.strictObject({ gender: genderSchema });
export type VolunteerGenderRequest = z.infer<typeof volunteerGenderRequestSchema>;
export const bloodGroupSchema = z.enum(BLOOD_GROUPS);
export const tshirtSizeSchema = z.enum(TSHIRT_SIZES);
export const volunteeringAreaSchema = z.enum(VOLUNTEERING_AREAS);

/** The areas of interest: a list without repeats of the fixed options. */
export const interestAreasSchema = z
  .array(z.enum(INTEREST_AREAS))
  .max(INTEREST_AREAS.length)
  .refine((v) => new Set(v).size === v.length, { message: 'validation.option_unknown' });

/** The skills of a volunteer as one edit value; every part is optional. */
export const skillsValueSchema = z.strictObject({
  interestAreas: interestAreasSchema.optional(),
  vehicle: z.enum(VEHICLES).optional(),
  canSwim: z.boolean().optional(),
  availability: z.enum(AVAILABILITIES).optional(),
  /** Can give full time in an emergency (a yes or no, asked only here and not in a profession). */
  emergencyFullTime: z.boolean().optional(),
});
export type SkillsValue = z.infer<typeof skillsValueSchema>;

/** The hosts a Facebook account link may have besides the subdomains of facebook.com. */
const FACEBOOK_HOSTS = new Set(['facebook.com', 'fb.com', 'www.fb.com', 'fb.me']);

/** Facebook's own redirect hosts: a link there can send the reader anywhere. */
const FACEBOOK_REDIRECTS = new Set(['l.facebook.com', 'lm.facebook.com']);

/** Control characters (C0, DEL, C1) and the invisible width and direction marks. */
const isHidden = (code: number): boolean =>
  code < 0x20 ||
  (code >= 0x7f && code <= 0x9f) ||
  (code >= 0x200b && code <= 0x200f) ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2066 && code <= 0x2069) ||
  code === 0xfeff;

/**
 * Whether the text is an https link to Facebook: it starts with `https://`, its authority (the
 * part before the first `/`, `?` or `#`) is a plain host without a user name, password or port,
 * that host is exactly one of the hosts above or a subdomain of facebook.com, and the text has no
 * whitespace, control character or backslash. Shared with the PWA, which draws an anchor only when
 * this holds; the server never fetches the link. Written without the `URL` class because this
 * package has neither the DOM nor the Node types.
 */
export function isFacebookLink(value: string): boolean {
  // whitespace, a backslash, control characters (C0, DEL, C1) and the invisible direction and
  // width marks that could make the shown text differ from the link
  if (/[\s\\]/.test(value) || [...value].some((c) => isHidden(c.charCodeAt(0)))) return false;
  const match = /^https:\/\/([^/?#]*)([/?#].*)?$/i.exec(value);
  if (!match) return false;
  const host = match[1]!.toLowerCase();
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) return false;
  // Facebook's own "leaving Facebook" pages forward to any address
  if (/^\/(?:l\.php|flx\/warn)(?:[/?#]|$)/i.test(match[2] ?? '')) return false;
  return (
    !FACEBOOK_REDIRECTS.has(host) && (FACEBOOK_HOSTS.has(host) || host.endsWith('.facebook.com'))
  );
}

/**
 * A Facebook address as a person types it, made a link: without a scheme ("facebook.com/name",
 * "www.facebook.com/name") it takes `https://`, and `http://` becomes `https://`; anything else
 * stays as typed, for `isFacebookLink` to judge.
 */
export function facebookLink(value: string): string {
  const typed = value.trim();
  if (!typed) return typed;
  if (/^http:\/\//i.test(typed)) return `https://${typed.slice('http://'.length)}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(typed)) return typed;
  return `https://${typed.replace(/^\/\//, '')}`;
}

/** The Facebook account as a link: https, a Facebook host, no credentials, at most 300 characters. */
export const facebookLinkSchema = z
  .string()
  .trim()
  .max(300)
  .refine(isFacebookLink, { message: 'validation.facebook_link' });

export const QUALIFICATIONS = [
  'psc',
  'jsc',
  'ssc',
  'dakhil',
  'hsc',
  'alim',
  'diploma',
  'bachelor',
  'fazil',
  'masters',
  'kamil',
  'hafez',
  'other',
] as const;
export const EDUCATION_STATUSES = ['studying', 'completed'] as const;
export type Qualification = (typeof QUALIFICATIONS)[number];
export type EducationStatus = (typeof EDUCATION_STATUSES)[number];

/** Education as one value; every part is optional. */
export const educationValueSchema = z.strictObject({
  highestQualification: z.enum(QUALIFICATIONS).optional(),
  institutionName: optionalText(200),
  subject: optionalText(200),
  passingYear: z
    .number()
    .int()
    .min(1950)
    .refine((v) => v <= new Date().getFullYear() + 8, { message: 'validation.out_of_range' })
    .optional(),
  result: optionalText(60),
  status: z.enum(EDUCATION_STATUSES).optional(),
});
export type EducationValue = z.infer<typeof educationValueSchema>;

/** The options of the profession fields that are a choice, in the order the form shows them. */
export const DETAIL_OPTIONS = {
  educationMedium: ['general', 'aliya', 'qawmi', 'technical'],
  institutionType: ['school', 'college', 'university', 'madrasa'],
  role: ['khatib', 'imam', 'muazzin'],
  mosqueType: ['jame', 'panjegana'],
  businessType: ['retail', 'wholesale', 'service', 'agriculture', 'it_online', 'other'],
} as const;

/** The own fields of each profession (all optional; an unknown field is refused). */
export const PROFESSION_DETAILS = {
  student: z.strictObject({
    educationMedium: z.enum(DETAIL_OPTIONS.educationMedium).optional(),
    institutionName: optionalText(200),
    currentClass: optionalText(100),
    subject: optionalText(200),
    institutionLocation: optionalText(300),
  }),
  teacher: z.strictObject({
    institutionType: z.enum(DETAIL_OPTIONS.institutionType).optional(),
    institutionNameAddress: optionalText(400),
    designation: optionalText(200),
    teachingSubject: optionalText(200),
  }),
  imam: z.strictObject({
    role: z.enum(DETAIL_OPTIONS.role).optional(),
    mosqueName: optionalText(200),
    mosqueType: z.enum(DETAIL_OPTIONS.mosqueType).optional(),
    mosqueAddress: optionalText(400),
  }),
  businessman: z.strictObject({
    businessName: optionalText(200),
    businessType: z.enum(DETAIL_OPTIONS.businessType).optional(),
    businessAddress: optionalText(400),
  }),
  job_seeker: z.strictObject({
    skills: optionalText(400),
  }),
  service_holder: z.strictObject({
    sector: optionalText(200),
    organization: optionalText(200),
    designation: optionalText(200),
    workplaceLocation: optionalText(300),
  }),
} as const satisfies Record<Profession, z.ZodType>;

export type ProfessionDetails = {
  [P in Profession]: z.infer<(typeof PROFESSION_DETAILS)[P]>;
}[Profession];

/** The field names of each profession, in the order the form shows them. */
export const PROFESSION_FIELDS: { [P in Profession]: readonly string[] } = {
  student: Object.keys(PROFESSION_DETAILS.student.shape),
  teacher: Object.keys(PROFESSION_DETAILS.teacher.shape),
  imam: Object.keys(PROFESSION_DETAILS.imam.shape),
  businessman: Object.keys(PROFESSION_DETAILS.businessman.shape),
  job_seeker: Object.keys(PROFESSION_DETAILS.job_seeker.shape),
  service_holder: Object.keys(PROFESSION_DETAILS.service_holder.shape),
};

export interface DetailsIssue {
  path: PropertyKey[];
  message: string;
}

/**
 * The details of a profession against the schema of that profession only, so a field of another
 * profession (a stale value after a change of choice) is refused. The schema is looked up by an own
 * key, so an inherited name such as `constructor` is an unknown profession. Returns the cleaned
 * object.
 */
export function parseProfessionDetails(
  profession: string,
  details: unknown,
): { success: true; data: Record<string, unknown> } | { success: false; issues: DetailsIssue[] } {
  if (!Object.hasOwn(PROFESSION_DETAILS, profession))
    return {
      success: false,
      issues: [{ path: ['profession'], message: 'validation.option_unknown' }],
    };
  const schema = PROFESSION_DETAILS[profession as Profession];
  const parsed = schema.safeParse(details ?? {});
  if (parsed.success) return { success: true, data: parsed.data };
  return {
    success: false,
    issues: parsed.error.issues.map((i) => ({ path: i.path, message: i.message })),
  };
}

/** The profession with its details as one edit value ({ profession, details }). */
export const professionValueSchema = z
  .strictObject({
    profession: z.enum(PROFESSIONS),
    details: z.record(z.string(), z.unknown()).default({}),
  })
  .transform((value, ctx) => {
    const parsed = parseProfessionDetails(value.profession, value.details);
    if (!parsed.success) {
      for (const issue of parsed.issues)
        ctx.addIssue({
          code: 'custom',
          path: ['details', ...issue.path],
          message: issue.message,
        });
      return z.NEVER;
    }
    return { profession: value.profession, details: parsed.data };
  });
