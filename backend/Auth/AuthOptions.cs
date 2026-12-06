namespace PlexAutoRemover.Auth;

/// <summary>
/// Tunables of sign-in and sessions. Not bound to configuration on purpose: operators get the secure defaults,
/// only the test suite changes them (lower hash cost, different limits).
/// </summary>
public sealed class AuthOptions
{
    public TimeSpan AccessTokenLifetime { get; set; } = TimeSpan.FromMinutes(15);
    public TimeSpan RefreshTokenSlidingLifetime { get; set; } = TimeSpan.FromDays(14);
    public TimeSpan RefreshTokenAbsoluteLifetime { get; set; } = TimeSpan.FromDays(30);

    /// <summary>
    /// A rotated refresh token presented again within this window is treated as a race between two tabs, not as theft:
    /// it gets no new tokens, but the family is not revoked either.
    /// </summary>
    public TimeSpan RefreshReuseGrace { get; set; } = TimeSpan.FromSeconds(5);

    public TimeSpan PendingTwoFactorLifetime { get; set; } = TimeSpan.FromMinutes(5);

    /// <summary>How long the per-request user snapshot (security stamp, role, flags) may be reused.</summary>
    public TimeSpan UserStateCacheLifetime { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>Consecutive failures of one account from one client network (IPv4 address, IPv6 /64) that lock it there.</summary>
    public int MaxFailedLogins { get; set; } = 5;

    /// <summary>How long such a lockout lasts; a streak also ends after this long without a failure.</summary>
    public TimeSpan LockoutDuration { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>Sign-in, 2FA and setup attempts per client IP (IPv6 /64) and minute.</summary>
    public int AuthAttemptsPerIpPerMinute { get; set; } = 10;

    /// <summary>Password and 2FA checks per user name, client network and minute.</summary>
    public int AuthAttemptsPerAccountPerMinute { get; set; } = 5;

    /// <summary>Password and 2FA checks per user name and minute over all networks together.</summary>
    public int AuthAttemptsPerAccountAllNetworksPerMinute { get; set; } = 30;

    /// <summary>PBKDF2-HMAC-SHA512 iterations for new hashes (OWASP 2023 recommendation: 210,000).</summary>
    public int PasswordHashIterations { get; set; } = 210_000;
}
