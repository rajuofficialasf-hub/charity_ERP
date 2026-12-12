import {
  type EducationValue,
  parseProfessionDetails,
  type PermanentAddress,
  type SkillsValue,
} from '@css/shared/registration';
import { type CourierAddress, courierAddressSchema } from '@css/shared/distribution';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../i18n/api-error.js';

/**
 * The personal, profession and skills data of a volunteer in one place: the columns to select, the
 * view an API answer carries, the columns of a registration and the update an approved request
 * makes. The values are validated by `@css/shared/registration` before they get here; the
 * profession details are parsed once more against their own profession, so nothing but that
 * profession's fields is ever stored.
 */
export const DETAILS_SELECT = {
  genderCode: true,
  bloodGroup: true,
  dateOfBirth: true,
  tshirtSize: true,
  volunteeringArea: true,
  profession: true,
  professionDetails: true,
  interestAreas: true,
  vehicle: true,
  canSwim: true,
  availability: true,
  emergencyFullTime: true,
  educationDetails: true,
  permanentAddress: true,
  courierAddress: true,
} as const;

type DetailsRow = Prisma.VolunteerGetPayload<{ select: typeof DETAILS_SELECT }>;

/** The data as an answer carries it (a date as YYYY-MM-DD, the contact as one object). */
export function detailsView(v: DetailsRow) {
  return {
    gender: v.genderCode,
    bloodGroup: v.bloodGroup,
    dateOfBirth: v.dateOfBirth?.toISOString().slice(0, 10) ?? null,
    tshirtSize: v.tshirtSize,
    volunteeringArea: v.volunteeringArea,
    profession: v.profession,
    // JSON columns, parsed at the boundary (the database checks their type)
    professionDetails: z.record(z.string(), z.unknown()).parse(v.professionDetails),
    interestAreas: z.array(z.string()).catch([]).parse(v.interestAreas),
    vehicle: v.vehicle,
    canSwim: v.canSwim,
    availability: v.availability,
    emergencyFullTime: v.emergencyFullTime,
    educationDetails: z.record(z.string(), z.unknown()).catch({}).parse(v.educationDetails),
    permanentAddress: z
      .record(z.string(), z.unknown())
      .nullable()
      .catch(null)
      .parse(v.permanentAddress),
    courierAddress: courierAddressSchema.nullable().catch(null).parse(v.courierAddress),
  };
}

const asDate = (value: string | undefined | null) =>
  value ? new Date(`${value}T00:00:00.000Z`) : null;

/** The details of a profession as the JSON column takes them. */
function detailsOf(profession: string, details: unknown): Prisma.InputJsonObject {
  const parsed = parseProfessionDetails(profession, details);
  if (!parsed.success)
    throw new ApiError('validation.failed', 422, undefined, [
      {
        path: ['professionDetails', ...parsed.issues.flatMap((i) => i.path)].join('.'),
        code: 'validation.option_unknown',
      },
    ]);
  return parsed.data as Prisma.InputJsonObject;
}

export interface RegistrationDetails {
  gender: string;
  dateOfBirth?: string | undefined;
  bloodGroup?: string | undefined;
  tshirtSize?: string | undefined;
  volunteeringArea?: string | undefined;
  profession: string;
  professionDetails?: unknown;
  interestAreas?: string[] | undefined;
  vehicle?: string | undefined;
  canSwim?: boolean | undefined;
  availability?: string | undefined;
  emergencyFullTime?: boolean | undefined;
  educationDetails?: EducationValue | undefined;
  permanentAddress?: PermanentAddress | undefined;
}

/** The columns a registration sets; whatever the form left out is cleared (a reused account too). */
export function registrationDetailsColumns(body: RegistrationDetails) {
  return {
    genderCode: body.gender,
    dateOfBirth: asDate(body.dateOfBirth),
    bloodGroup: body.bloodGroup ?? null,
    tshirtSize: body.tshirtSize ?? null,
    volunteeringArea: body.volunteeringArea ?? null,
    profession: body.profession,
    professionDetails: detailsOf(body.profession, body.professionDetails),
    interestAreas: body.interestAreas ?? [],
    vehicle: body.vehicle ?? null,
    canSwim: body.canSwim ?? null,
    availability: body.availability ?? null,
    emergencyFullTime: body.emergencyFullTime ?? null,
    educationDetails: (body.educationDetails ?? {}) as Prisma.InputJsonObject,
    permanentAddress: body.permanentAddress
      ? (body.permanentAddress as Prisma.InputJsonObject)
      : Prisma.DbNull,
  };
}

/** The update an approved or answered request makes for one of the new fields, or null for others. */
export function detailsUpdate(
  field: string,
  value: unknown,
): Prisma.VolunteerUncheckedUpdateInput | null {
  switch (field) {
    case 'gender':
      return { genderCode: value as string };
    case 'bloodGroup':
    case 'tshirtSize':
    case 'volunteeringArea':
      return { [field]: value as string };
    case 'dateOfBirth':
      return { dateOfBirth: asDate(value as string) };
    case 'profession': {
      const v = value as { profession: string; details?: unknown };
      return { profession: v.profession, professionDetails: detailsOf(v.profession, v.details) };
    }
    case 'skills': {
      const v = value as SkillsValue;
      return {
        interestAreas: v.interestAreas ?? [],
        vehicle: v.vehicle ?? null,
        canSwim: v.canSwim ?? null,
        availability: v.availability ?? null,
        emergencyFullTime: v.emergencyFullTime ?? null,
      };
    }
    case 'educationDetails':
      return { educationDetails: value as EducationValue as Prisma.InputJsonObject };
    case 'permanentAddress':
      return { permanentAddress: value as PermanentAddress as Prisma.InputJsonObject };
    case 'courierAddress':
      return { courierAddress: value as CourierAddress as Prisma.InputJsonObject };
    default:
      return null;
  }
}
