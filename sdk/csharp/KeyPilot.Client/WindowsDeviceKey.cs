using System.Security.Cryptography;
using System.Text.Json;

namespace KeyPilot.Client;

public sealed class WindowsDeviceKey : IDisposable
{
    private readonly ECDsa _ecdsa;
    public bool IsTpmBacked { get; }

    public WindowsDeviceKey(string keyName)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(keyName);
        (_ecdsa, IsTpmBacked) = OpenOrCreate(keyName);
    }

    public JsonElement ExportPublicJwk()
    {
        var parameters = _ecdsa.ExportParameters(false);
        var jwk = new Dictionary<string, string>
        {
            ["kty"] = "EC",
            ["crv"] = "P-256",
            ["x"] = Base64Url(parameters.Q.X!),
            ["y"] = Base64Url(parameters.Q.Y!),
        };
        return JsonSerializer.SerializeToElement(jwk);
    }

    public string Sign(string canonicalMessage)
    {
        var signature = _ecdsa.SignData(
            System.Text.Encoding.UTF8.GetBytes(canonicalMessage),
            HashAlgorithmName.SHA256,
            DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        return Base64Url(signature);
    }

    public void Dispose() => _ecdsa.Dispose();

    private static (ECDsa Key, bool IsTpm) OpenOrCreate(string keyName)
    {
        try { return (OpenOrCreateCng(keyName, CngProvider.MicrosoftPlatformCryptoProvider), true); }
        catch (CryptographicException) { return (OpenOrCreateCng(keyName, CngProvider.MicrosoftSoftwareKeyStorageProvider), false); }
        catch (PlatformNotSupportedException) { return (ECDsa.Create(ECCurve.NamedCurves.nistP256), false); }
    }

    private static ECDsa OpenOrCreateCng(string keyName, CngProvider provider)
    {
        CngKey key;
        if (CngKey.Exists(keyName, provider)) key = CngKey.Open(keyName, provider);
        else
        {
            key = CngKey.Create(CngAlgorithm.ECDsaP256, keyName, new CngKeyCreationParameters
            {
                Provider = provider,
                ExportPolicy = CngExportPolicies.None,
                KeyUsage = CngKeyUsages.Signing,
            });
        }
        return new ECDsaCng(key) { HashAlgorithm = CngAlgorithm.Sha256 };
    }

    private static string Base64Url(byte[] value) => Convert.ToBase64String(value).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
