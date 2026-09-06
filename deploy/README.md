# Self-hosted test deployment

The self-hosted test stack runs the built Worker locally with Wrangler and a
persistent D1-compatible data directory. Nginx exposes one HTTPS origin:

- `/api/v1/*` is public for native clients.
- `/login` provides the administrator sign-in page.
- `/api/admin/*` and the dashboard require an HttpOnly session cookie.
- Failed logins are rate limited and passwords are stored as PBKDF2 hashes.

Create `deploy/secrets/.dev.vars` before the first start with
`ADMIN_USERNAME`, `ADMIN_INITIAL_PASSWORD`, `ADMIN_USER_ID`, and a random
32-byte Base64URL `LICENSE_STORAGE_KEY`. The license key encrypts recoverable
card codes at rest and must be backed up without exposing it to clients. After the
first successful login provisions the account, remove `ADMIN_INITIAL_PASSWORD`
from that file and restart the container.

Self-hosted deployments must leave `TRUST_OAI_AUTH_HEADERS` unset. It is only
for a trusted platform proxy that strips client-supplied identity headers.

This runtime is intended for integration testing. Before high-value production
use, migrate the database and signing private key to managed production
services and add monitored backups.

Run the remote integration flow with `KEYPILOT_TEST_URL` set to the HTTPS
origin and `KEYPILOT_ADMIN_AUTH` set to `username:password`.
