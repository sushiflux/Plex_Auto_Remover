using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;

namespace PlexAutoRemover.Security;

/// <summary>
/// Encrypts secrets at rest (Plex token, Discord webhook URL, Home user PINs) with ASP.NET Core Data Protection.
/// Stored values carry a prefix so plaintext values from older releases can be recognised and migrated.
/// </summary>
public sealed class SecretProtector(IDataProtectionProvider provider)
{
    public const string Prefix = "dp1:";
    private readonly IDataProtector _protector = provider.CreateProtector("PlexAutoRemover.Secrets.v1");

    public static bool IsProtected(string? stored) => stored?.StartsWith(Prefix, StringComparison.Ordinal) == true;

    public string Protect(string plaintext) =>
        string.IsNullOrEmpty(plaintext) ? string.Empty : Prefix + _protector.Protect(plaintext);

    /// <summary>Returns the plaintext; empty input gives empty output. Throws <see cref="ApiException"/> when the key ring cannot decrypt it.</summary>
    public string Reveal(string? stored, string what)
    {
        if (string.IsNullOrEmpty(stored))
            return string.Empty;
        if (!IsProtected(stored))
            return stored; // not yet migrated (only possible before the startup migration ran)

        try
        {
            return _protector.Unprotect(stored[Prefix.Length..]);
        }
        catch (CryptographicException ex)
        {
            throw new ApiException(StatusCodes.Status409Conflict, "secret_unreadable",
                $"{what} kann nicht entschlüsselt werden: Der Schlüsselbund im Ordner „keys“ des Konfigurationsordners fehlt oder wurde ersetzt. " +
                "Bitte den Wert in den Einstellungen neu eingeben.", ex);
        }
    }

    /// <summary>Encrypts plaintext secrets left by older releases. Runs once per start, idempotent.</summary>
    public async Task<int> MigratePlaintextSecretsAsync(AppDbContext db, CancellationToken ct = default)
    {
        var changed = 0;
        var settings = await db.Settings.OrderBy(x => x.Id).FirstAsync(ct);
        if (!string.IsNullOrEmpty(settings.PlexTokenProtected) && !IsProtected(settings.PlexTokenProtected))
        {
            settings.PlexTokenProtected = Protect(settings.PlexTokenProtected);
            changed++;
        }
        if (!string.IsNullOrEmpty(settings.DiscordWebhookUrlProtected) && !IsProtected(settings.DiscordWebhookUrlProtected))
        {
            settings.DiscordWebhookUrlProtected = Protect(settings.DiscordWebhookUrlProtected);
            changed++;
        }

        if (changed > 0)
            await db.SaveChangesAsync(ct);
        return changed;
    }
}
