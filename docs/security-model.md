# KeyPilot security model

## Trust boundaries

- `project_id`, `app_id`, device IDs, and key IDs are public identifiers.
- Administrator credentials and the lease signing private key never belong in a client.
- A client installation generates its own P-256 key. The service binds the public key to the license and device.
- Activation and session opening require a five-minute, single-use challenge.
- Heartbeats require a timestamp, a unique nonce, and a device signature.
- Lease responses are ES256 signed and short-lived. A client should pin an initial trusted server public key and accept rotations only through a trusted update path.

## Canonical messages

Activation and session opening sign UTF-8 bytes of:

```text
{project_id}\n{app_id}\n{installation_id}\n{challenge_nonce}\n{unix_timestamp}
```

Heartbeat and entitlement requests sign:

```text
{session_id}\n{unix_timestamp}\n{request_nonce}
```

ECDSA signatures use P-256, SHA-256, IEEE-P1363 fixed-field concatenation, then base64url without padding.

## Operational requirements

- Keep the Site private or enforce an administrator allowlist.
- Rotate the server signing key after a suspected compromise.
- Treat device integrity signals as risk inputs, not absolute proof.
- Move private signing material to a managed secret or hardware-backed key service before high-value production use.
- Retain security and administrator audit logs according to the applicable privacy policy.
