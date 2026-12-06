using System.Net;
using Microsoft.EntityFrameworkCore;

namespace PlexAutoRemover.Tests;

public sealed class AuthSetupFlowTests
{
    [Fact]
    public async Task SetupCode_WrongCode_Success_Reuse_FileDeleted()
    {
        await using var app = new AppFactory();
        var s = app.Session();

        var status = await TestSession.EnsureAsync(await s.GetAsync("/api/auth/status"), HttpStatusCode.OK);
        Assert.True(status.GetProperty("setupRequired").GetBoolean());
        Assert.False(status.GetProperty("authenticated").GetBoolean());
        Assert.Equal(10, status.GetProperty("passwordRules").GetProperty("minLength").GetInt32());

        Assert.True(File.Exists(app.SetupCodePath));
        var code = app.ReadSetupCode();
        Assert.Matches(@"^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$", code);

        await TestSession.ExpectErrorAsync(
            await s.PostAsync("/api/auth/setup", new { setupCode = "AAAA-BBBB-CCCC", userName = "admin", password = TestPasswords.Admin }),
            HttpStatusCode.Forbidden, "invalid_setup_code");

        // A weak password is refused before anything is created; the code stays valid.
        await TestSession.ExpectErrorAsync(
            await s.PostAsync("/api/auth/setup", new { setupCode = code, userName = "admin", password = "kurz1" }),
            HttpStatusCode.BadRequest, "password_too_short");

        // Lower case and without dashes is accepted (normalised).
        var ok = await TestSession.EnsureAsync(
            await s.PostAsync("/api/auth/setup", new { setupCode = code.Replace("-", "").ToLowerInvariant(), userName = "admin", password = TestPasswords.Admin }),
            HttpStatusCode.OK);
        Assert.True(ok.GetProperty("authenticated").GetBoolean());
        Assert.Equal("admin", ok.GetProperty("user").GetProperty("role").GetString());
        Assert.False(File.Exists(app.SetupCodePath));

        // Signed in right away.
        await TestSession.EnsureAsync(await s.GetAsync("/api/dashboard"), HttpStatusCode.OK);

        await TestSession.ExpectErrorAsync(
            await app.Session().PostAsync("/api/auth/setup", new { setupCode = code, userName = "intruder", password = TestPasswords.Admin }),
            HttpStatusCode.Conflict, "setup_already_done");

        var actions = await app.WithDbAsync(db => db.ActivityLog.Select(a => a.Action).ToListAsync());
        Assert.Contains("setup_completed", actions);
    }

    [Fact]
    public async Task LostSetupFile_IsRecreatedOnRestart_WhileNoAdminExists()
    {
        string dir, first;
        await using (var app = new AppFactory { KeepFolder = true })
        {
            dir = app.ConfigDir;
            _ = app.Services; // starts the app
            first = app.ReadSetupCode();
            File.Delete(app.SetupCodePath);
        }

        await using var restarted = new AppFactory(dir);
        _ = restarted.Services;
        Assert.True(File.Exists(restarted.SetupCodePath));
        Assert.NotEqual(first, restarted.ReadSetupCode());
        // The old code is void after the restart.
        await TestSession.ExpectErrorAsync(
            await restarted.Session().PostAsync("/api/auth/setup", new { setupCode = first, userName = "admin", password = TestPasswords.Admin }),
            HttpStatusCode.Forbidden, "invalid_setup_code");
    }

    [Fact]
    public async Task Restart_WithAdmin_WritesNoSetupFile_AndRemovesAStaleOne()
    {
        string dir;
        await using (var app = new AppFactory { KeepFolder = true })
        {
            dir = app.ConfigDir;
            await app.SetupAdminAsync();
        }
        await File.WriteAllTextAsync(Path.Combine(dir, "setup-code.txt"), "OLD", TestContext.Current.CancellationToken);

        await using var restarted = new AppFactory(dir);
        _ = restarted.Services;
        Assert.False(File.Exists(restarted.SetupCodePath));
        var status = await TestSession.EnsureAsync(await restarted.Session().GetAsync("/api/auth/status"), HttpStatusCode.OK);
        Assert.False(status.GetProperty("setupRequired").GetBoolean());
    }

    [Fact]
    public async Task SetupCodeFile_IsOwnerOnly()
    {
        await using var app = new AppFactory();
        _ = app.Services;
        if (OperatingSystem.IsWindows())
        {
            var acl = new FileInfo(app.SetupCodePath).GetAccessControl();
            Assert.True(acl.AreAccessRulesProtected);
            var rules = acl.GetAccessRules(true, true, typeof(System.Security.Principal.SecurityIdentifier));
            var only = Assert.Single(rules.Cast<System.Security.AccessControl.FileSystemAccessRule>());
            Assert.Equal(System.Security.Principal.WindowsIdentity.GetCurrent().User, only.IdentityReference);
        }
        else
        {
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(app.SetupCodePath));
        }
    }
}
