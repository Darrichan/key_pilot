# KeyPilot C# / WPF SDK

`KeyPilot.Client` targets Windows desktop applications. It generates a named
ECDSA P-256 device key through Windows CNG, prefers the TPM-backed platform
provider, and falls back to the Windows software key provider when needed.

The client implements challenge-response activation, session reopening, and
signed heartbeats. Keep the `ProjectId` and `AppId` public; never embed an admin
credential or server signing private key in the WPF application.

For production, pin at least one server public signing key in the application
and only accept a rotated key after it is signed by an already trusted key.
