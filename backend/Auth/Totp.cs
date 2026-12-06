using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace PlexAutoRemover.Auth;

/// <summary>
/// RFC 6238 TOTP with the parameters every authenticator app supports: HMAC-SHA1, 30-second steps, 6 digits.
/// One step of clock drift is accepted in each direction. Replay protection is the caller's job: it must accept a
/// matched step only if it is newer than the last accepted one (see <c>AppUser.LastTotpStep</c>).
/// </summary>
public static class Totp
{
    public const int StepSeconds = 30;
    public const int Digits = 6;
    public const int AllowedDriftSteps = 1;
    public const int SecretBytes = 20;

    public static byte[] NewSecret() => RandomNumberGenerator.GetBytes(SecretBytes);

    public static long StepAt(DateTimeOffset time) => time.ToUnixTimeSeconds() / StepSeconds;

    public static string Code(byte[] secret, long step)
    {
        Span<byte> counter = stackalloc byte[8];
        BinaryPrimitives.WriteInt64BigEndian(counter, step);
        Span<byte> mac = stackalloc byte[20];
        HMACSHA1.HashData(secret, counter, mac);
        var offset = mac[^1] & 0x0F;
        var binary = (BinaryPrimitives.ReadInt32BigEndian(mac.Slice(offset, 4)) & 0x7FFFFFFF) % 1_000_000;
        return binary.ToString("D6", System.Globalization.CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// Returns the matching step within the drift window that is newer than <paramref name="lastAcceptedStep"/>,
    /// or null. Every candidate is compared in constant time.
    /// </summary>
    public static long? Match(byte[] secret, string? code, DateTimeOffset now, long? lastAcceptedStep)
    {
        var normalized = NormalizeCode(code);
        if (normalized is null)
            return null;

        var given = Encoding.ASCII.GetBytes(normalized);
        var current = StepAt(now);
        long? matched = null;
        for (var step = current - AllowedDriftSteps; step <= current + AllowedDriftSteps; step++)
        {
            var expected = Encoding.ASCII.GetBytes(Code(secret, step));
            if (CryptographicOperations.FixedTimeEquals(expected, given) && (lastAcceptedStep is null || step > lastAcceptedStep))
                matched ??= step;
        }
        return matched;
    }

    /// <summary>Digits only, spaces allowed in the input ("123 456").</summary>
    public static string? NormalizeCode(string? code)
    {
        if (string.IsNullOrWhiteSpace(code) || code.Length > 16)
            return null;
        var digits = code.Replace(" ", string.Empty, StringComparison.Ordinal);
        return digits.Length == Digits && digits.All(char.IsAsciiDigit) ? digits : null;
    }

    public static string OtpAuthUri(string issuer, string accountName, byte[] secret) =>
        $"otpauth://totp/{Uri.EscapeDataString(issuer)}:{Uri.EscapeDataString(accountName)}" +
        $"?secret={Base32.Encode(secret)}&issuer={Uri.EscapeDataString(issuer)}&algorithm=SHA1&digits={Digits}&period={StepSeconds}";
}

/// <summary>RFC 4648 base32 (A–Z, 2–7) without padding, the format authenticator apps expect for secrets.</summary>
public static class Base32
{
    private const string Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

    public static string Encode(ReadOnlySpan<byte> data)
    {
        var sb = new StringBuilder((data.Length * 8 + 4) / 5);
        int buffer = 0, bits = 0;
        foreach (var b in data)
        {
            buffer = (buffer << 8) | b;
            bits += 8;
            while (bits >= 5)
            {
                sb.Append(Alphabet[(buffer >> (bits - 5)) & 31]);
                bits -= 5;
            }
        }
        if (bits > 0)
            sb.Append(Alphabet[(buffer << (5 - bits)) & 31]);
        return sb.ToString();
    }

    public static byte[] Decode(string text)
    {
        var clean = text.Trim().TrimEnd('=').Replace(" ", string.Empty, StringComparison.Ordinal).ToUpperInvariant();
        var output = new List<byte>(clean.Length * 5 / 8);
        int buffer = 0, bits = 0;
        foreach (var c in clean)
        {
            var value = Alphabet.IndexOf(c, StringComparison.Ordinal);
            if (value < 0)
                throw new FormatException("Invalid base32 character.");
            buffer = (buffer << 5) | value;
            bits += 5;
            if (bits >= 8)
            {
                output.Add((byte)((buffer >> (bits - 8)) & 0xFF));
                bits -= 8;
            }
        }
        return output.ToArray();
    }
}

/// <summary>
/// Human-typed one-time codes (setup code, recovery codes) from an alphabet without look-alikes: no 0/O and no 1/I,
/// so 32 symbols remain (5 bits each). Input is normalised (case, dashes, spaces) before comparison.
/// </summary>
public static class HumanCodes
{
    public const string Alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

    /// <summary>Groups of <paramref name="groupLength"/> random symbols joined by dashes, e.g. XXXX-XXXX-XXXX.</summary>
    public static string Generate(int groups, int groupLength)
    {
        var parts = new string[groups];
        for (var i = 0; i < groups; i++)
            parts[i] = RandomNumberGenerator.GetString(Alphabet, groupLength);
        return string.Join('-', parts);
    }

    public static string Normalize(string? code) =>
        new((code ?? string.Empty).Where(c => c is not ('-' or ' ')).Select(char.ToUpperInvariant).ToArray());

    /// <summary>Lower-case hex SHA-256 of the normalised code. The codes carry 50+ random bits, so no salt or stretching is needed.</summary>
    public static string HashNormalized(string code) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Normalize(code)))).ToLowerInvariant();
}
