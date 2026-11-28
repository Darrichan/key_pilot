using System.Text.Json;

namespace KeyPilot.Client;

/// <summary>The public client manifest emitted by WinSeal core build-cloud.</summary>
public sealed class WinSealCloudManifest
{
    private readonly byte[] _digest;

    private WinSealCloudManifest(string digest, int argumentCount)
    {
        CoreSha256 = digest;
        ArgumentCount = argumentCount;
        _digest = Convert.FromHexString(digest);
    }

    /// <summary>The SHA-256 digest of the server-side encrypted core.</summary>
    public string CoreSha256 { get; }

    /// <summary>The number of arguments required by the cloud core.</summary>
    public int ArgumentCount { get; }

    internal ReadOnlyMemory<byte> Digest => _digest;

    /// <summary>Parses the public core.json file shipped with the client.</summary>
    public static WinSealCloudManifest Parse(ReadOnlyMemory<byte> json)
    {
        if (json.Length is < 1 or > 1024)
            throw new InvalidDataException("云端核心清单长度无效。");
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object || root.EnumerateObject().Count() != 3 ||
            !root.TryGetProperty("format", out var format) || format.ValueKind != JsonValueKind.String ||
            format.GetString() != "WSCLOUD1" ||
            !root.TryGetProperty("core_sha256", out var hash) || hash.ValueKind != JsonValueKind.String ||
            !root.TryGetProperty("argument_count", out var count) || count.ValueKind != JsonValueKind.Number ||
            !count.TryGetInt32(out var argumentCount) || argumentCount is < 0 or > 32)
            throw new InvalidDataException("云端核心清单格式无效。");

        var digest = hash.GetString();
        if (digest is null || digest.Length != 64 || digest.Any(c => c is not (>= '0' and <= '9' or >= 'a' and <= 'f')))
            throw new InvalidDataException("云端核心摘要无效。");
        return new WinSealCloudManifest(digest, argumentCount);
    }
}
