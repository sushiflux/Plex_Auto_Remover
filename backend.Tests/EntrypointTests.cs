using System.ComponentModel;
using System.Diagnostics;

namespace PlexAutoRemover.Tests;

/// <summary>
/// The container entrypoint's root guard, run with a POSIX sh (Git for Windows' sh or /bin/sh). Only refusals are
/// tested: they exit before the script touches /config or switches the user.
/// </summary>
public sealed class EntrypointTests
{
    private static string ScriptPath()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, "docker-entrypoint.sh");
            if (File.Exists(candidate))
                return candidate;
        }
        throw new FileNotFoundException("docker-entrypoint.sh not found above the test output folder.");
    }

    private static (int Exit, string Error) Run(string puid, string pgid)
    {
        var psi = new ProcessStartInfo("sh", [ScriptPath()])
        {
            RedirectStandardError = true,
            RedirectStandardOutput = true,
            UseShellExecute = false
        };
        psi.Environment["PUID"] = puid;
        psi.Environment["PGID"] = pgid;
        Process process;
        try
        {
            process = Process.Start(psi)!;
        }
        catch (Win32Exception)
        {
            Assert.Skip("No POSIX sh on this machine.");
            throw;
        }

        using (process)
        {
            var error = process.StandardError.ReadToEnd();
            process.WaitForExit(10_000);
            return (process.ExitCode, error);
        }
    }

    [Theory]
    [InlineData("0", "100")]
    [InlineData("00", "100")]
    [InlineData("0000", "100")]
    [InlineData("99", "0")]
    [InlineData("99", "000")]
    public void ZeroInAnyForm_IsRefusedAsRoot(string puid, string pgid)
    {
        var (exit, error) = Run(puid, pgid);
        Assert.Equal(1, exit);
        Assert.Contains("Refusing to run as root", error);
    }

    [Theory]
    [InlineData("root", "100")]
    [InlineData("-0", "100")]
    [InlineData("+0", "100")]
    [InlineData("99", "root")]
    [InlineData("0x0", "100")]
    [InlineData(" 0", "100")]
    [InlineData("12345678901", "100")]
    public void NonNumericOrOverlongIds_AreRefused(string puid, string pgid)
    {
        var (exit, error) = Run(puid, pgid);
        Assert.Equal(1, exit);
        Assert.Contains("must be a numeric id", error);
    }
}
