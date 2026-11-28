using System.Buffers.Binary;
using System.Globalization;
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

    /// <summary>Requests a short-lived WinSeal card for the registered device and core package.</summary>
    public async Task<WinSealGrant> GetWinSealGrantAsync(string sessionId, ReadOnlyMemory<byte> coreSha256,
        ReadOnlyMemory<byte> devicePublicKeySpki, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(sessionId);
        if (coreSha256.Length != 32 || devicePublicKeySpki.Length is < 1 or > 768)
            throw new ArgumentException("核心摘要或设备解密公钥长度错误。");
        RequireWinSealConnection();

        var digest = Convert.ToHexString(coreSha256.Span).ToLowerInvariant();
        var devicePublicKey = Base64Url(devicePublicKeySpki.ToArray());
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var nonce = Base64Url(RandomNumberGenerator.GetBytes(24));
        var signature = _deviceKey.Sign(string.Join("\n", "KEYPILOT-WINSEAL-GRANT-V1", _options.ProjectId,
            _options.AppId, sessionId, timestamp.ToString(CultureInfo.InvariantCulture), nonce, digest, devicePublicKey));
        var response = await SendAsync(HttpMethod.Post, "api/v1/core/grant", new
        {
            project_id = _options.ProjectId,
            app_id = _options.AppId,
            session_id = sessionId,
            timestamp,
            nonce,
            core_sha256 = digest,
            device_public_key = devicePublicKey,
            signature,
        }, cancellationToken);
        var data = response["data"];
        var encoded = data?["card"]?.GetValue<string>();
        if (data?["core_sha256"]?.GetValue<string>() != digest || encoded is null || encoded.Length != 491 ||
            !encoded.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_'))
            throw new KeyPilotException("INVALID_CORE_GRANT", "核心授权响应格式无效", 200);
        var card = Convert.FromBase64String(encoded.Replace('-', '+').Replace('_', '/') + "=");
        if (card.Length != 368 || !card.AsSpan(0, 8).SequenceEqual("WSCARD1\0"u8) ||
            !card.AsSpan(16, 32).SequenceEqual(coreSha256.Span))
            throw new KeyPilotException("INVALID_CORE_GRANT", "核心授权响应不匹配", 200);
        var expiry = data!["expires_at"]!.GetValue<DateTimeOffset>();
        var serverTime = DateTimeOffset.FromUnixTimeSeconds(data["server_time"]!.GetValue<long>());
        if (BinaryPrimitives.ReadInt64LittleEndian(card.AsSpan(8, 8)) != expiry.ToUnixTimeSeconds() ||
            expiry <= serverTime || expiry - serverTime > TimeSpan.FromMinutes(5))
            throw new KeyPilotException("INVALID_CORE_GRANT", "核心授权有效期无效", 200);
        return new WinSealGrant(card, expiry, serverTime);
    }

    /// <summary>Executes the server-only WinSeal core identified by a public build manifest.</summary>
    public Task<long> ExecuteWinSealCoreAsync(string sessionId, WinSealCloudManifest manifest,
        ReadOnlyMemory<long> arguments, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(manifest);
        if (arguments.Length != manifest.ArgumentCount)
            throw new ArgumentException("参数数量与云端核心清单不匹配。", nameof(arguments));
        return ExecuteWinSealCoreAsync(sessionId, manifest.Digest, arguments, cancellationToken);
    }

    /// <summary>Executes a server-only WinSeal core and returns its signed 64-bit integer result.</summary>
    public async Task<long> ExecuteWinSealCoreAsync(string sessionId, ReadOnlyMemory<byte> coreSha256,
        ReadOnlyMemory<long> arguments, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrEmpty(sessionId);
        if (coreSha256.Length != 32 || arguments.Length > 32)
            throw new ArgumentException("核心摘要或参数数量错误。");
        RequireWinSealConnection();

        var digest = Convert.ToHexString(coreSha256.Span).ToLowerInvariant();
        var inputs = arguments.ToArray().Select(argument => argument.ToString(CultureInfo.InvariantCulture)).ToArray();
        var time = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var nonce = Base64Url(RandomNumberGenerator.GetBytes(24));
        string[] fields = ["KEYPILOT-WINSEAL-EXECUTE-V1", _options.ProjectId, _options.AppId, sessionId,
            time.ToString(CultureInfo.InvariantCulture), nonce, digest, .. inputs];
        var response = await SendAsync(HttpMethod.Post, "api/v1/core/execute", new
        {
            project_id = _options.ProjectId,
            app_id = _options.AppId,
            session_id = sessionId,
            timestamp = time,
            nonce,
            core_sha256 = digest,
            arguments = inputs,
            signature = _deviceKey.Sign(string.Join("\n", fields)),
        }, cancellationToken);
        if (response["code"]?.GetValue<string>() != "CORE_EXECUTE_OK" ||
            response["data"]?["result"] is not JsonValue json || !json.TryGetValue<string>(out var encoded) ||
            !long.TryParse(encoded, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var result) ||
            encoded != result.ToString(CultureInfo.InvariantCulture))
            throw new KeyPilotException("INVALID_CORE_RESULT", "云端核心响应格式无效", 200);
        return result;
    }

    private void RequireWinSealConnection()
    {
        var baseUri = _http.BaseAddress!;
        if (baseUri.Scheme != Uri.UriSchemeHttps && !(baseUri.Scheme == Uri.UriSchemeHttp && baseUri.IsLoopback))
            throw new InvalidOperationException("WinSeal 核心请求要求 HTTPS。");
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
