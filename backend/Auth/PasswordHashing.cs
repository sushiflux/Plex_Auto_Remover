using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;

namespace PlexAutoRemover.Auth;

/// <summary>
/// PBKDF2-HMAC-SHA512 with a 16-byte random salt, built on the framework's own implementation (no extra package).
/// Format: <c>pbkdf2-sha512$&lt;iterations&gt;$&lt;salt b64&gt;$&lt;hash b64&gt;</c>, so the cost can be raised later and old
/// hashes are recognised (<see cref="NeedsRehash"/>).
/// </summary>
public sealed class PasswordHashing
{
    private const string Scheme = "pbkdf2-sha512";
    private const int SaltBytes = 16;
    private const int HashBytes = 32;

    private readonly int _iterations;
    private readonly Lazy<string> _dummyHash;

    public PasswordHashing(IOptions<AuthOptions> options)
    {
        _iterations = Math.Max(1, options.Value.PasswordHashIterations);
        _dummyHash = new Lazy<string>(() => Hash(Convert.ToBase64String(RandomNumberGenerator.GetBytes(16))));
    }

    public string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltBytes);
        var hash = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, _iterations, HashAlgorithmName.SHA512, HashBytes);
        return string.Join('$', Scheme, _iterations.ToString(CultureInfo.InvariantCulture), Convert.ToBase64String(salt), Convert.ToBase64String(hash));
    }

    public bool Verify(string password, string? stored)
    {
        if (!TryParse(stored, out var iterations, out var salt, out var expected))
            return false;
        var actual = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, iterations, HashAlgorithmName.SHA512, expected.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    /// <summary>
    /// Burns the same time as a real check. Used when the user name does not exist, so response time does not reveal
    /// which names are taken.
    /// </summary>
    public void VerifyDummy(string password) => Verify(password, _dummyHash.Value);

    public bool NeedsRehash(string stored) => !TryParse(stored, out var iterations, out _, out _) || iterations < _iterations;

    private static bool TryParse(string? stored, out int iterations, out byte[] salt, out byte[] hash)
    {
        iterations = 0;
        salt = hash = [];
        var parts = stored?.Split('$');
        if (parts is not { Length: 4 } || parts[0] != Scheme ||
            !int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out iterations) || iterations < 1)
            return false;
        try
        {
            salt = Convert.FromBase64String(parts[2]);
            hash = Convert.FromBase64String(parts[3]);
        }
        catch (FormatException)
        {
            return false;
        }
        return salt.Length > 0 && hash.Length > 0;
    }
}
