// The content security policy and the permissions policy of the web app
// (docs/security/SECURITY_POLICY.md, "Headers"). Caddy sends them in a deployment
// (infra/caddy/Caddyfile, which the deployment check compares with these values) and `vite preview`
// sends them to the E2E run, so every journey runs under the policy production serves.
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://i.ytimg.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

export const PERMISSIONS_POLICY = 'camera=(self), geolocation=(self), microphone=()';
