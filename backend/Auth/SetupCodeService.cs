using System.Runtime.Versioning;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;

namespace PlexAutoRemover.Auth;

/// <summary>
/// First-admin bootstrap. While no admin exists, every start writes a fresh one-time code to
/// &lt;configDir&gt;/setup-code.txt (readable only by the app's own user) and logs only the path. Whoever presents the code
/// becomes the first admin; then the code is void and the file is deleted. No self-registration exists beyond this.
/// </summary>
public sealed class SetupCodeService(string configDir, ILogger<SetupCodeService> logger)
{
    public const string FileName = "setup-code.txt";

    private readonly object _lock = new();
    private byte[]? _codeBytes;

    /// <summary>Serialises the setup endpoint so two concurrent requests cannot both create a first admin.</summary>
    public SemaphoreSlim Gate { get; } = new(1, 1);

    public string FilePath => Path.Combine(configDir, FileName);

    public bool IsActive
    {
        get { lock (_lock) return _codeBytes is not null; }
    }

    /// <summary>Called once at startup after the database is ready.</summary>
    public async Task InitializeAsync(AppDbContext db, CancellationToken ct = default)
    {
        var hasAdmin = await db.Users.AnyAsync(u => u.Role == UserRoles.Admin, ct);
        if (hasAdmin)
        {
            Complete();
            return;
        }

        var code = HumanCodes.Generate(3, 4);
        WriteOwnerOnly(FilePath, code + Environment.NewLine);
        lock (_lock)
            _codeBytes = Encoding.ASCII.GetBytes(HumanCodes.Normalize(code));
        logger.LogWarning("Ersteinrichtung: Der Einmal-Code liegt in {Path}", FilePath);
    }

    /// <summary>Constant-time comparison against the active code.</summary>
    public bool Verify(string? code)
    {
        byte[]? expected;
        lock (_lock)
            expected = _codeBytes;
        if (expected is null || string.IsNullOrWhiteSpace(code) || code.Length > 64)
            return false;
        var given = Encoding.ASCII.GetBytes(HumanCodes.Normalize(code));
        return CryptographicOperations.FixedTimeEquals(expected, given);
    }

    /// <summary>Voids the code and removes the file.</summary>
    public void Complete()
    {
        lock (_lock)
            _codeBytes = null;
        try
        {
            if (File.Exists(FilePath))
                File.Delete(FilePath);
        }
        catch (IOException ex)
        {
            logger.LogWarning("Die Datei {Path} konnte nicht gelöscht werden: {Message}", FilePath, ex.Message);
        }
    }

    private static void WriteOwnerOnly(string path, string content)
    {
        if (File.Exists(path))
            File.Delete(path);

        if (OperatingSystem.IsWindows())
        {
            File.WriteAllText(path, content, Encoding.ASCII);
            RestrictToCurrentUser(path);
            return;
        }

        var options = new FileStreamOptions
        {
            Mode = FileMode.CreateNew,
            Access = FileAccess.Write,
            UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite
        };
        using var stream = new FileStream(path, options);
        using var writer = new StreamWriter(stream, Encoding.ASCII);
        writer.Write(content);
    }

    /// <summary>Windows development: removes inherited permissions and grants access to the current user only.</summary>
    [SupportedOSPlatform("windows")]
    private static void RestrictToCurrentUser(string path)
    {
        var info = new FileInfo(path);
        var security = new FileSecurity();
        security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        var user = WindowsIdentity.GetCurrent().User!;
        security.AddAccessRule(new FileSystemAccessRule(user, FileSystemRights.FullControl, AccessControlType.Allow));
        info.SetAccessControl(security);
    }
}
