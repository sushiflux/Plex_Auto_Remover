namespace PlexAutoRemover.Models;

/// <summary>
/// A person who can sign in to the web UI. Not related to Plex accounts: Plex users only matter for the
/// protection rules, app users only for who may see and do what.
/// </summary>
public sealed class AppUser
{
    public int Id { get; set; }

    /// <summary>3–32 characters <c>[A-Za-z0-9._-]</c>, unique ignoring case (column collation NOCASE).</summary>
    public string UserName { get; set; } = string.Empty;

    /// <summary>PBKDF2 hash in the self-describing format of <c>PasswordHashing</c>.</summary>
    public string PasswordHash { get; set; } = string.Empty;

    /// <summary>"admin" | "viewer", see <see cref="UserRoles"/>.</summary>
    public string Role { get; set; } = UserRoles.Viewer;

    public bool Disabled { get; set; }
    public bool MustChangePassword { get; set; }

    /// <summary>TOTP secret encrypted with SecretProtector. Set (but not yet enabled) during 2FA setup.</summary>
    public string? TotpSecretProtected { get; set; }

    public bool TotpEnabled { get; set; }

    /// <summary>Last accepted TOTP time step; a code for this or an earlier step is a replay and is refused.</summary>
    public long? LastTotpStep { get; set; }

    /// <summary>Set while two-factor is enforced instance-wide and the user has not set it up yet.</summary>
    public bool MustSetup2Fa { get; set; }

    /// <summary>Random value embedded in every session; changing it ends all sessions of the user at once.</summary>
    public string SecurityStamp { get; set; } = string.Empty;

    /// <summary>
    /// Unused: failures and lockouts are counted in memory per account and network (<see cref="PlexAutoRemover.Auth.LoginLockout"/>).
    /// The two columns stay so databases created by earlier builds of this version keep a matching schema.
    /// </summary>
    public int FailedLoginCount { get; set; }

    /// <summary>Unused, see <see cref="FailedLoginCount"/>.</summary>
    public DateTimeOffset? LockoutUntil { get; set; }

    /// <summary>"de" | "en" | null (follow the browser).</summary>
    public string? PreferredLanguage { get; set; }

    /// <summary>"light" | "dark" | null (follow the system).</summary>
    public string? PreferredTheme { get; set; }

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? LastLoginAt { get; set; }

    public List<RefreshToken> RefreshTokens { get; set; } = [];
    public List<RecoveryCode> RecoveryCodes { get; set; } = [];
}

public static class UserRoles
{
    public const string Admin = "admin";
    public const string Viewer = "viewer";

    public static bool IsValid(string? role) => role is Admin or Viewer;
}

/// <summary>
/// One refresh token. Only its SHA-256 hash is stored. Tokens of one sign-in share a <see cref="FamilyId"/>;
/// presenting a token that was already rotated revokes the whole family (reuse detection).
/// </summary>
public sealed class RefreshToken
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public AppUser? User { get; set; }

    /// <summary>Lower-case hex SHA-256 of the raw token.</summary>
    public string TokenHash { get; set; } = string.Empty;

    public string FamilyId { get; set; } = string.Empty;
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>Sliding expiry of this token (creation + 14 days, capped by the family expiry).</summary>
    public DateTimeOffset ExpiresAt { get; set; }

    /// <summary>Absolute expiry of the sign-in (first token + 30 days); rotation never extends it.</summary>
    public DateTimeOffset FamilyExpiresAt { get; set; }

    /// <summary>When this token was exchanged for its successor.</summary>
    public DateTimeOffset? RotatedAt { get; set; }

    public DateTimeOffset? RevokedAt { get; set; }
    public string? CreatedIp { get; set; }
}

/// <summary>Single-use two-factor recovery code; only the hash is stored.</summary>
public sealed class RecoveryCode
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public AppUser? User { get; set; }
    public string CodeHash { get; set; } = string.Empty;
    public DateTimeOffset? UsedAt { get; set; }
}

/// <summary>
/// Append-only audit row: SQLite triggers abort every UPDATE and DELETE on the table, and no endpoint changes it.
/// <see cref="UserId"/> is no foreign key on purpose, so rows survive the deletion of the user.
/// </summary>
public sealed class ActivityLogEntry
{
    public long Id { get; set; }
    public DateTimeOffset At { get; set; }
    public int? UserId { get; set; }

    /// <summary>Name at the time of the action; "System" for the scheduler.</summary>
    public string UserName { get; set; } = string.Empty;

    /// <summary>Stable code, see <see cref="ActivityActions"/>.</summary>
    public string Action { get; set; } = string.Empty;

    /// <summary>What the action was about (user name, media title, setting group), for display.</summary>
    public string? Target { get; set; }

    /// <summary>Small JSON object with extra facts. Never contains secrets or secret values.</summary>
    public string? DetailsJson { get; set; }

    public string? Ip { get; set; }
}

public static class ActivityActions
{
    public const string SetupCompleted = "setup_completed";
    public const string LoginSucceeded = "login_succeeded";
    public const string LoginFailed = "login_failed";
    public const string AccountLocked = "account_locked";
    public const string SetupFailed = "setup_failed";
    public const string Logout = "logout";
    public const string RefreshTokenReuse = "refresh_token_reuse";
    public const string PasswordChanged = "password_changed";
    public const string PasswordReset = "password_reset";
    public const string TwoFactorEnabled = "two_factor_enabled";
    public const string TwoFactorDisabled = "two_factor_disabled";
    public const string TwoFactorReset = "two_factor_reset";
    public const string RecoveryCodesRegenerated = "recovery_codes_regenerated";
    public const string RecoveryCodeUsed = "recovery_code_used";
    public const string Enforce2FaChanged = "enforce_2fa_changed";
    public const string UserCreated = "user_created";
    public const string UserRoleChanged = "user_role_changed";
    public const string UserDisabled = "user_disabled";
    public const string UserEnabled = "user_enabled";
    public const string UserDeleted = "user_deleted";
    public const string SettingsChanged = "settings_changed";
    public const string ScanStarted = "scan_started";
    public const string ScanFinished = "scan_finished";
    public const string ScanFailed = "scan_failed";
    public const string Deletion = "deletion";
    public const string CandidateKept = "candidate_kept";
    public const string WhitelistRemoved = "whitelist_removed";
    public const string PlexUserChanged = "plex_user_changed";
    public const string PlexUsersRefreshed = "plex_users_refreshed";
}
