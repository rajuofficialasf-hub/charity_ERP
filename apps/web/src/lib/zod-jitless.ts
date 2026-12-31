import { z } from 'zod';

// The content security policy (docs/security/SECURITY_POLICY.md, "Headers") allows no eval, so zod
// cannot compile its object checks and checks them the plain way. Told so before its first check,
// it also skips the `new Function` probe the browser would report as a refusal of the policy.
z.config({ jitless: true });
