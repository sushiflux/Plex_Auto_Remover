using Microsoft.AspNetCore.DataProtection;

namespace PlexAutoRemover.Security;

public static class DataProtectionSetup
{
    public const string ApplicationName = "PlexAutoRemover";

    private const UnixFileMode DirectoryMode = UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute;
    private const UnixFileMode FileMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;

    /// <summary>Key ring in &lt;configDir&gt;/keys, readable only by the app's own user.</summary>
    public static string AddAppDataProtection(this IServiceCollection services, string configDir)
    {
        var keysDir = Path.Combine(configDir, "keys");
        if (OperatingSystem.IsWindows())
            Directory.CreateDirectory(keysDir);
        else
            Directory.CreateDirectory(keysDir, DirectoryMode);

        var builder = services.AddDataProtection()
            .SetApplicationName(ApplicationName)
            .PersistKeysToFileSystem(new DirectoryInfo(keysDir));

        // On Windows (local development) the key files are additionally encrypted for the current user.
        // In the Linux container the folder permissions are the protection; the container has no key store.
        if (OperatingSystem.IsWindows())
            builder.ProtectKeysWithDpapi();

        return keysDir;
    }

    /// <summary>Sets folder 700 and files 600 on Linux. Called after the key ring exists.</summary>
    public static void HardenKeyDirectory(string keysDir)
    {
        if (OperatingSystem.IsWindows() || !Directory.Exists(keysDir))
            return;

        File.SetUnixFileMode(keysDir, DirectoryMode);
        foreach (var file in Directory.EnumerateFiles(keysDir))
            File.SetUnixFileMode(file, FileMode);
    }
}
