# Self-hosted test deployment

The self-hosted test stack runs the built Worker locally with Wrangler and a
persistent D1-compatible data directory. Nginx exposes one HTTPS origin:

- `/api/v1/*` is public for native clients.
- `/api/admin/*` and the dashboard require HTTP Basic authentication.
- Nginx injects the trusted administrator identity only after Basic Auth.

This runtime is intended for integration testing. Before high-value production
use, migrate the database and signing private key to managed production
services and add monitored backups.

Run the remote integration flow with `KEYPILOT_TEST_URL` set to the HTTPS
origin and `KEYPILOT_ADMIN_AUTH` set to `username:password`.
