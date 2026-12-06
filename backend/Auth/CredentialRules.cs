using System.Text.RegularExpressions;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Auth;

/// <summary>A failed rule check: the notice carries code, German message and the limits as params.</summary>
public sealed record RuleViolation(Notice Notice)
{
    public string Code => Notice.Code!;
    public string Message => Notice.Message;
}

/// <summary>
/// The single source of the user name and password rules. <c>GET /api/auth/status</c> returns the same values so the
/// frontend validates live with identical limits.
/// </summary>
public static partial class CredentialRules
{
    public const int UserNameMinLength = 3;
    public const int UserNameMaxLength = 32;
    public const string UserNamePattern = "^[A-Za-z0-9._-]+$";

    public const int PasswordMinLength = 10;
    public const int PasswordMaxLength = 128;

    [GeneratedRegex(@"^[A-Za-z0-9._-]{3,32}\z", RegexOptions.CultureInvariant)]
    private static partial Regex UserNameRegex();

    public static object PasswordRulesDto { get; } = new
    {
        minLength = PasswordMinLength,
        maxLength = PasswordMaxLength,
        requireLetter = true,
        requireDigit = true,
        notEqualUserName = true
    };

    /// <summary>Names no account may have (compared ignoring case): "system" is how the scheduler appears in the activity log.</summary>
    public static readonly IReadOnlyList<string> ReservedUserNames = ["system"];

    public static object UserNameRulesDto { get; } = new
    {
        minLength = UserNameMinLength,
        maxLength = UserNameMaxLength,
        pattern = UserNamePattern,
        caseInsensitiveUnique = true,
        reserved = ReservedUserNames
    };

    public static string NormalizeUserName(string? userName) => (userName ?? string.Empty).Trim();

    public static bool IsReservedUserName(string? userName) =>
        ReservedUserNames.Contains(NormalizeUserName(userName), StringComparer.OrdinalIgnoreCase);

    public static RuleViolation? CheckUserName(string? userName)
    {
        var name = NormalizeUserName(userName);
        if (!UserNameRegex().IsMatch(name))
            return new RuleViolation(Notices.InvalidUserName.Create(UserNameMinLength, UserNameMaxLength));
        if (IsReservedUserName(name))
            return new RuleViolation(Notices.UserNameReserved.Create(name));
        return null;
    }

    public static RuleViolation? CheckPassword(string? password, string? userName)
    {
        if (string.IsNullOrEmpty(password) || password.Length < PasswordMinLength)
            return new RuleViolation(Notices.PasswordTooShort.Create(PasswordMinLength));
        if (password.Length > PasswordMaxLength)
            return new RuleViolation(Notices.PasswordTooLong.Create(PasswordMaxLength));
        if (!password.Any(char.IsLetter))
            return new RuleViolation(new Notice("password_needs_letter", "Das Passwort muss mindestens einen Buchstaben enthalten.", null));
        if (!password.Any(char.IsDigit))
            return new RuleViolation(new Notice("password_needs_digit", "Das Passwort muss mindestens eine Ziffer enthalten.", null));
        if (!string.IsNullOrEmpty(userName) && string.Equals(password, NormalizeUserName(userName), StringComparison.OrdinalIgnoreCase))
            return new RuleViolation(new Notice("password_equals_user_name", "Das Passwort darf nicht dem Benutzernamen entsprechen.", null));
        return null;
    }
}
