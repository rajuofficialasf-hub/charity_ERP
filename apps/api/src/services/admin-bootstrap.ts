import { uuidv7 } from '@css/shared';
import { type StaffCreateRequest, staffCreateRequestSchema } from '@css/shared/auth';
import { AuditWriter } from '../audit/audit-writer.js';
import { ApiError } from '../i18n/api-error.js';
import type { PrismaService } from '../core/prisma.service.js';
import { createInvitation, createOfficialAccount, invitationLink } from './staff-accounts.js';
import { SettingsService } from './settings.js';

/** The role the first Main Admin holds. */
const ADMIN_ROLE = 'admin';

/** A refusal of the command, with the reason printed for the person who ran it. */
export class BootstrapRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BootstrapRefused';
  }
}

export interface BootstrapInput {
  jobId: string;
  name: string;
  designation: string;
  email: string;
}

/**
 * The account request of the first Main Admin, checked by the same rules as an official made on
 * the admin's screen. A bad value is refused here, before the command opens the database.
 */
export function bootstrapRequest(input: BootstrapInput): StaffCreateRequest {
  const parsed = staffCreateRequestSchema.safeParse({
    jobId: input.jobId,
    displayName: input.name,
    designation: input.designation,
    affiliation: 'department',
    affiliationUnit: null,
    homeProgramId: null,
    supervisorUserId: null,
    email: input.email,
    mobile: null,
    roleKey: ADMIN_ROLE,
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join('.')} (${i.message})`);
    throw new BootstrapRefused(`invalid ${fields.join(', ')}`);
  }
  return parsed.data;
}

/**
 * Makes the first Main Admin of a database that has none: the pending account with the Admin
 * role and the owner flag, its set-password link, and the `user.bootstrapped` entry without an
 * actor, all in one transaction. There is no one before this person, so the account's own id
 * stands as its creator. No email goes out (the mail settings may not exist yet); the caller
 * prints the link once.
 */
export async function bootstrapMainAdmin(
  prisma: PrismaService,
  body: StaffCreateRequest,
  options: { appOrigin: string; now: Date },
): Promise<{ userId: string; link: string; expiresAt: Date }> {
  const audit = new AuditWriter();
  const settings = new SettingsService(prisma, audit);
  const id = uuidv7();
  const issued = await prisma.$transaction(async (tx) => {
    // one command at a time: a second run waits here and then finds the first one's owner
    await tx.$executeRaw`LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE`;
    if (await tx.user.count({ where: { isSystemOwner: true } }))
      throw new BootstrapRefused('a Main Admin already exists');
    const language = (await settings.get('localization', tx)).defaultLanguage;
    try {
      await createOfficialAccount(tx, audit, {
        id,
        body,
        language,
        createdBy: id,
        systemOwner: true,
      });
    } catch (error) {
      // the job ID or the email already belongs to an account: named plainly for whoever runs it
      if (error instanceof ApiError) throw new BootstrapRefused(error.code);
      throw error;
    }
    await audit.record(tx, {
      action: 'user.bootstrapped',
      entityType: 'user',
      entityId: id,
      actorUserId: null,
      new: { jobId: body.jobId, role: ADMIN_ROLE, isSystemOwner: true },
    });
    return createInvitation(tx, audit, {
      userId: id,
      createdBy: id,
      now: options.now,
      reissued: false,
    });
  });
  return {
    userId: id,
    link: invitationLink(options.appOrigin, issued.token),
    expiresAt: issued.expiresAt,
  };
}

/**
 * A new link for a first Main Admin whose link lapsed before they used it: only while that
 * account is still pending without a password, since afterwards they renew links themselves.
 * The earlier link is revoked.
 */
export async function renewMainAdminLink(
  prisma: PrismaService,
  options: { appOrigin: string; now: Date },
): Promise<{ userId: string; jobId: string; link: string; expiresAt: Date }> {
  const audit = new AuditWriter();
  const { owner, issued } = await prisma.$transaction(async (tx) => {
    const owner = await tx.user.findFirst({
      where: { isSystemOwner: true },
      select: { id: true, jobId: true },
    });
    if (!owner) throw new BootstrapRefused('there is no Main Admin yet; make one first');
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${owner.id}::uuid FOR UPDATE`;
    const fresh = await tx.user.findUniqueOrThrow({
      where: { id: owner.id },
      select: { state: true, passwordHash: true },
    });
    if (fresh.state !== 'pending' || fresh.passwordHash)
      throw new BootstrapRefused('the Main Admin has already set a password');
    const issued = await createInvitation(tx, audit, {
      userId: owner.id,
      createdBy: owner.id,
      now: options.now,
      reissued: true,
    });
    return { owner, issued };
  });
  return {
    userId: owner.id,
    jobId: owner.jobId ?? '',
    link: invitationLink(options.appOrigin, issued.token),
    expiresAt: issued.expiresAt,
  };
}
