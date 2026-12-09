import { parseArgs } from 'node:util';
import { prismaClientFor } from '../src/core/prisma.service.js';
import {
  BootstrapRefused,
  bootstrapMainAdmin,
  bootstrapRequest,
  renewMainAdminLink,
} from '../src/services/admin-bootstrap.js';

// pnpm --filter @css/api admin:bootstrap --job-id <id> --name <name> --designation <title> --email <email>
// Makes the first Main Admin of a database that has none and prints their set-password link once.
// Refuses while a Main Admin exists. Sends no email; whoever runs it hands the link to the person.
// With --renew alone: a new link for that Main Admin while they have not yet set a password.
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'job-id': { type: 'string' },
      name: { type: 'string' },
      designation: { type: 'string' },
      email: { type: 'string' },
      renew: { type: 'boolean' },
    },
    strict: true,
  });
  const url = process.env.DATABASE_URL;
  const appOrigin = process.env.APP_ORIGIN;
  if (!url) throw new BootstrapRefused('DATABASE_URL is required');
  // the link names the app's address, so a missing one would print a link to nowhere
  if (!appOrigin) throw new BootstrapRefused('APP_ORIGIN is required');
  if (values.renew) {
    const prisma = prismaClientFor(url, { max: 1 });
    try {
      const made = await renewMainAdminLink(prisma, { appOrigin, now: new Date() });
      process.stdout.write(
        `A new set-password link for the Main Admin ${made.jobId}, shown this once, valid until ${made.expiresAt.toISOString()}:
${made.link}
`,
      );
    } finally {
      await prisma.$disconnect();
    }
    return;
  }
  const body = bootstrapRequest({
    jobId: values['job-id'] ?? '',
    name: values.name ?? '',
    designation: values.designation ?? '',
    email: values.email ?? '',
  });
  const prisma = prismaClientFor(url, { max: 1 });
  try {
    const made = await bootstrapMainAdmin(prisma, body, { appOrigin, now: new Date() });
    process.stdout.write(
      `Main Admin ${body.jobId} made. Their set-password link, shown this once, valid until ${made.expiresAt.toISOString()}:\n${made.link}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  if (error instanceof BootstrapRefused) {
    process.stderr.write(`admin:bootstrap refused: ${error.message}\n`);
    process.exit(1);
  }
  throw error;
});
