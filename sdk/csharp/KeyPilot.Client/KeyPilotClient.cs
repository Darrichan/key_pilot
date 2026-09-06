using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace KeyPilot.Client;

public sealed class KeyPilotClient : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly HttpClient _http;
    private readonly KeyPilotOptions _options;
    private readonly DeviceProfile _device;
    private readonly WindowsDeviceKey _deviceKey;
    private readonly bool _ownsClient;

    public KeyPilotClient(KeyPilotOptions options, DeviceProfile device, HttpClient? httpClient = null)
    {
        _options = options;
        _device = device;
        _deviceKey = new WindowsDeviceKey(options.DeviceKeyName);
        _ownsClient = httpClient is null;
        _http = httpClient ?? new HttpClient { BaseAddress = options.BaseUri, Timeout = TimeSpan.FromSeconds(15) };
        _http.BaseAddress ??= options.BaseUri;
    }

    public bool IsTpmBacked => _deviceKey.IsTpmBacked;

    public async Task<LicenseSession> ActivateAsync(string cardCode, CancellationToken cancellationToken = default)
    {
        var challenge = await GetChallengeAsync(cancellationToken);
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var signature = _deviceKey.Sign(Canonical(challenge.Nonce, timestamp));
        var response = await SendAsync(HttpMethod.Post, "api/v1/licenses/activate", new
        {
            project_id = _options.ProjectId,
            app_id = _options.AppId,
            card_code = cardCode,
            installation_id = _device.InstallationId,
            device_name = _device.DeviceName,
            fingerprint_hash = _device.FingerprintHash,
            device_public_key = _deviceKey.ExportPublicJwk(),
            platform = _device.Platform,
            os_version = _device.OsVersion ?? Environment.OSVersion.VersionString,
            client_version = _options.ClientVersion,
            timestamp,
            nonce = challenge.Nonce,
            signature,
        }, cancellationToken);
        return response["data"]!.Deserialize<LicenseSession>(JsonOptions)!;
    }

    public async Task<LicenseSession> OpenSessionAsync(CancellationToken cancellationToken = default)
    {
        var challenge = await GetChallengeAsync(cancellationToken);
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var response = await SendAsync(HttpMethod.Post, "api/v1/session/open", new
        {
            project_id = _options.ProjectId,
            app_id = _options.AppId,
            installation_id = _device.InstallationId,
            client_version = _options.ClientVersion,
            timestamp,
            nonce = challenge.Nonce,
            signature = _deviceKey.Sign(Canonical(challenge.Nonce, timestamp)),
        }, cancellationToken);
        return response["data"]!.Deserialize<LicenseSession>(JsonOptions)!;
    }

    public async Task<LicenseSession> HeartbeatAsync(string sessionId, CancellationToken cancellationToken = default)
    {
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var nonce = Base64Url(RandomNumberGenerator.GetBytes(24));
        var response = await SendAsync(HttpMethod.Post, "api/v1/session/heartbeat", new
        {
            project_id = _options.ProjectId,
            session_id = sessionId,
            timestamp,
            nonce,
            signature = _deviceKey.Sign($"{sessionId}\n{timestamp}\n{nonce}"),
        }, cancellationToken);
        var data = response["data"]!;
        return new LicenseSession(sessionId, "", data["lease"]!.GetValue<string>(), data["lease_expires_at"]!.GetValue<DateTimeOffset>(), data["license_expires_at"]?.GetValue<DateTimeOffset?>(), data["heartbeat_seconds"]!.GetValue<int>(), data["server_key_id"]!.GetValue<string>(), data["server_public_key"]!.Deserialize<JsonElement>());
    }

    private async Task<(string Nonce, DateTimeOffset ExpiresAt)> GetChallengeAsync(CancellationToken cancellationToken)
    {
        var response = await SendAsync(HttpMethod.Post, "api/v1/session/challenge", new { project_id = _options.ProjectId, app_id = _options.AppId, installation_id = _device.InstallationId }, cancellationToken);
        return (response["data"]!["nonce"]!.GetValue<string>(), response["data"]!["expires_at"]!.GetValue<DateTimeOffset>());
    }

    private async Task<JsonObject> SendAsync(HttpMethod method, string path, object payload, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, path) { Content = JsonContent.Create(payload, options: JsonOptions) };
        using var response = await _http.SendAsync(request, cancellationToken).ConfigureAwait(false);
        var body = await JsonNode.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken) as JsonObject ?? new JsonObject();
        if (!response.IsSuccessStatusCode) throw new KeyPilotException(body["code"]?.GetValue<string>() ?? "HTTP_ERROR", body["message"]?.GetValue<string>() ?? "授权服务请求失败", (int)response.StatusCode);
        return body;
    }

    private string Canonical(string nonce, long timestamp) => $"{_options.ProjectId}\n{_options.AppId}\n{_device.InstallationId}\n{nonce}\n{timestamp}";
    private static string Base64Url(byte[] value) => Convert.ToBase64String(value).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public void Dispose() { _deviceKey.Dispose(); if (_ownsClient) _http.Dispose(); }
}
