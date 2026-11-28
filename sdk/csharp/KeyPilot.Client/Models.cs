using System.Text.Json;
using System.Text.Json.Serialization;

namespace KeyPilot.Client;

public sealed record KeyPilotOptions(
    Uri BaseUri,
    string ProjectId,
    string AppId,
    string ClientVersion,
    string DeviceKeyName = "KeyPilot.DeviceKey.v1");

public sealed record DeviceProfile(
    string InstallationId,
    string DeviceName,
    string FingerprintHash,
    string Platform = "windows-wpf",
    string? OsVersion = null);

public sealed record LicenseSession(
    [property: JsonPropertyName("session_id")] string SessionId,
    [property: JsonPropertyName("device_id")] string DeviceId,
    [property: JsonPropertyName("lease")] string Lease,
    [property: JsonPropertyName("lease_expires_at")] DateTimeOffset LeaseExpiresAt,
    [property: JsonPropertyName("license_expires_at")] DateTimeOffset? LicenseExpiresAt,
    [property: JsonPropertyName("heartbeat_seconds")] int HeartbeatSeconds,
    [property: JsonPropertyName("server_key_id")] string ServerKeyId,
    [property: JsonPropertyName("server_public_key")] JsonElement ServerPublicKey);

public sealed class KeyPilotException(string code, string message, int statusCode) : Exception(message)
{
    public string Code { get; } = code;
    public int StatusCode { get; } = statusCode;
}

/// <summary>A native WinSeal card and the server timestamps used to schedule renewal.</summary>
/// <param name="Card">The signed WSCARD1 bytes accepted by the native WinSeal runtime.</param>
/// <param name="ExpiresAt">The card expiry reported by the service.</param>
/// <param name="ServerTime">The server time when the card was issued.</param>
public sealed record WinSealGrant(byte[] Card, DateTimeOffset ExpiresAt, DateTimeOffset ServerTime);
