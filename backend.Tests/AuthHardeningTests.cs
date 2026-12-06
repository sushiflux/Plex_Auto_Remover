using System.Data.Common;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;

namespace PlexAutoRemover.Tests;

/// <summary>Lockout per account and network, enumeration, re-authentication, activity gaps (review findings auth-*).</summary>
public sealed class LockoutPerNetworkTests
{
    private const string Wrong = "Falsch-Passwort-9";
    private static object Login(string name, string password) => new { userName = name, password };

    private static async Task LockAsync(TestSession s, string name)
    {
        for (var i = 1; i <= 4; i++)
            await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", Login(name, Wrong)), HttpStatusCode.Unauthorized, "invalid_credentials");
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", Login(name, Wrong)), HttpStatusCode.Forbidden, "account_locked");
    }

    [Fact]
    public async Task FailuresFromOneNetwork_DoNotLockTheRealUserOnAnotherNetwork()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.CreateUserAsync(admin, "anna");

        var attacker = app.Session();
        attacker.ClientIp = "203.0.113.5";
        await LockAsync(attacker, "anna");
        // Locked for the attacker's address, even with the right password.
        await TestSession.ExpectErrorAsync(await attacker.PostAsync("/api/auth/login", Login("anna", TestPasswords.User)), HttpStatusCode.Forbidden, "account_locked");

        var anna = app.Session();
        anna.ClientIp = "192.168.1.20";
        await TestSession.EnsureAsync(await anna.PostAsync("/api/auth/login", Login("anna", TestPasswords.User)), HttpStatusCode.OK);
    }

    [Fact]
    public async Task Ipv6_LockCoversTheWhole64_ButNotTheNextOne()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.CreateUserAsync(admin, "anna");

        var a = app.Session();
        a.ClientIp = "2001:db8:1:2::1";
        await LockAsync(a, "anna");

        var sameNet = app.Session();
        sameNet.ClientIp = "2001:db8:1:2:ffff::99";
        await TestSession.ExpectErrorAsync(await sameNet.PostAsync("/api/auth/login", Login("anna", TestPasswords.User)), HttpStatusCode.Forbidden, "account_locked");

        var otherNet = app.Session();
        otherNet.ClientIp = "2001:db8:1:3::1";
        await TestSession.EnsureAsync(await otherNet.PostAsync("/api/auth/login", Login("anna", TestPasswords.User)), HttpStatusCode.OK);
    }

    [Fact]
    public async Task UnknownName_GetsExactlyTheSameAnswers_AsARealAccount()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.CreateUserAsync(admin, "anna");

        async Task<List<string>> Probe(string name)
        {
            var s = app.Session();
            s.ClientIp = "198.51.100.7";
            var answers = new List<string>();
            for (var i = 0; i < 7; i++)
            {
                var res = await s.PostAsync("/api/auth/login", Login(name, Wrong));
                var body = await res.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
                answers.Add($"{(int)res.StatusCode} {JsonDocument.Parse(body).RootElement.GetProperty("code").GetString()} {JsonDocument.Parse(body).RootElement.GetProperty("message").GetString()}");
            }
            return answers;
        }

        var real = await Probe("anna");
        var unknown = await Probe("ghost");
        Assert.Equal(real, unknown);
        Assert.StartsWith("403 account_locked", real[4]);
    }

    [Fact]
    public async Task Restart_LiftsEveryLockout_AndSaysSoInTheLog()
    {
        string dir;
        await using (var app = new AppFactory { KeepFolder = true })
        {
            dir = app.ConfigDir;
            var admin = await app.SetupAdminAsync();
            var locker = app.Session();
            await LockAsync(locker, "admin");
            await TestSession.ExpectErrorAsync(await locker.PostAsync("/api/auth/login", Login("admin", TestPasswords.Admin)), HttpStatusCode.Forbidden, "account_locked");
        }

        var logs = new CapturingLoggerProvider();
        await using var restarted = new AppFactory(dir) { ExtraServices = s => s.AddSingleton<ILoggerProvider>(logs) };
        await TestSession.EnsureAsync(await restarted.Session().PostAsync("/api/auth/login", Login("admin", TestPasswords.Admin)), HttpStatusCode.OK);
        Assert.Contains(logs.Lines, l => l.Contains("Anmeldesperren", StringComparison.Ordinal) && l.Contains("aufgehoben", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AdminList_ShowsTheLock_AndAPasswordResetLiftsItEverywhere()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (_, annaId) = await app.CreateUserAsync(admin, "anna");
        var attacker = app.Session();
        attacker.ClientIp = "203.0.113.5";
        await LockAsync(attacker, "anna");

        var users = await TestSession.EnsureAsync(await admin.GetAsync("/api/admin/users"), HttpStatusCode.OK);
        var row = users.EnumerateArray().Single(u => u.GetProperty("userName").GetString() == "anna");
        Assert.Equal(JsonValueKind.String, row.GetProperty("lockedUntil").ValueKind);

        await TestSession.EnsureAsync(await admin.PostAsync($"/api/admin/users/{annaId}/reset-password", new { newPassword = TestPasswords.Initial }), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await attacker.PostAsync("/api/auth/login", Login("anna", TestPasswords.Initial)), HttpStatusCode.OK);
    }

    [Fact]
    public async Task AttemptLimitPerAccount_IsPerNetwork_WithAnOverallCap()
    {
        await using var app = new AppFactory(configureAuth: o =>
        {
            o.AuthAttemptsPerAccountPerMinute = 2;
            o.AuthAttemptsPerAccountAllNetworksPerMinute = 3;
            o.MaxFailedLogins = 100;
        });
        var attacker = app.Session();
        attacker.ClientIp = "203.0.113.5";
        await attacker.PostAsync("/api/auth/login", Login("target", "x"));
        await attacker.PostAsync("/api/auth/login", Login("target", "x"));
        await TestSession.ExpectErrorAsync(await attacker.PostAsync("/api/auth/login", Login("target", "x")), HttpStatusCode.TooManyRequests, "rate_limited");

        // The attacker's budget is not the real user's.
        var user = app.Session();
        user.ClientIp = "192.168.1.20";
        await TestSession.ExpectErrorAsync(await user.PostAsync("/api/auth/login", Login("target", "x")), HttpStatusCode.Unauthorized, "invalid_credentials");

        // Over all networks together the account has a cap (guessing from many addresses at once).
        var third = app.Session();
        third.ClientIp = "198.51.100.9";
        await TestSession.ExpectErrorAsync(await third.PostAsync("/api/auth/login", Login("target", "x")), HttpStatusCode.TooManyRequests, "rate_limited");
    }
}

public sealed class ReauthenticationTests
{
    [Fact]
    public async Task WrongCurrentPassword_CountsTowardTheLockout_AndIsLogged()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (anna, _) = await app.CreateUserAsync(admin, "anna");

        for (var i = 1; i <= 4; i++)
            await TestSession.ExpectErrorAsync(await anna.PostAsync("/api/account/password", new { currentPassword = "Geraten-Passwort-" + i, newPassword = "Neues-Passwort-77" }),
                HttpStatusCode.BadRequest, "invalid_current_password");
        await TestSession.ExpectErrorAsync(await anna.PostAsync("/api/account/password", new { currentPassword = "Geraten-Passwort-5", newPassword = "Neues-Passwort-77" }),
            HttpStatusCode.Forbidden, "account_locked");
        // Locked now, even the right password does not help from this network.
        await TestSession.ExpectErrorAsync(await anna.PostAsync("/api/account/password", new { currentPassword = TestPasswords.User, newPassword = "Neues-Passwort-77" }),
            HttpStatusCode.Forbidden, "account_locked");

        var reasons = await app.WithDbAsync(db => db.ActivityLog
            .Where(a => a.Action == ActivityActions.LoginFailed && a.Target == "anna")
            .Select(a => a.DetailsJson!).ToListAsync());
        Assert.Equal(5, reasons.Count(r => r.Contains("reauth_password")));
        Assert.True(await app.WithDbAsync(db => db.ActivityLog.AnyAsync(a => a.Action == ActivityActions.AccountLocked && a.Target == "anna")));
    }

    [Fact]
    public async Task WrongPasswordForRecoveryCodes_IsCountedAndLogged()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var setup = await TestSession.EnsureAsync(await admin.PostAsync("/api/account/2fa/setup"), HttpStatusCode.OK);
        var secret = setup.GetProperty("secret").GetString()!;
        await TestSession.EnsureAsync(await admin.PostAsync("/api/account/2fa/confirm", new { code = TotpTestCodes.Now(secret) }), HttpStatusCode.OK);

        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/account/2fa/recovery-codes", new { password = "Geraten-Passwort-1" }),
            HttpStatusCode.BadRequest, "invalid_current_password");
        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/account/2fa/disable", new { password = TestPasswords.Admin, code = "000000" }),
            HttpStatusCode.BadRequest, "invalid_two_factor_code");

        var details = await app.WithDbAsync(db => db.ActivityLog.Where(a => a.Action == ActivityActions.LoginFailed).Select(a => a.DetailsJson!).ToListAsync());
        Assert.Contains(details, d => d.Contains("reauth_password") && d.Contains("\"streak\":1"));
        Assert.Contains(details, d => d.Contains("reauth_totp") && d.Contains("\"streak\":2"));
    }
}

public sealed class ActivityGapTests
{
    [Fact]
    public async Task WrongSetupCode_IsLogged_WithTheAddress_ButNeverTheCode()
    {
        await using var app = new AppFactory();
        var s = app.Session();
        s.ClientIp = "203.0.113.44";
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/setup", new { setupCode = "AAAA-BBBB-CCCC", userName = "boss", password = TestPasswords.Admin }),
            HttpStatusCode.Forbidden, "invalid_setup_code");

        var row = await app.WithDbAsync(db => db.ActivityLog.SingleAsync(a => a.Action == ActivityActions.SetupFailed));
        Assert.Equal("203.0.113.44", row.Ip);
        Assert.Null(row.UserId);
        Assert.DoesNotContain("AAAA", row.DetailsJson);
    }
}

public sealed class RefreshHardeningTests
{
    [Fact]
    public async Task TokenRevokedOnPurpose_Gives401_WithoutATheftAlert()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (pc, _) = await app.CreateUserAsync(admin, "anna");
        var phone = app.Session();
        await TestSession.EnsureAsync(await phone.PostAsync("/api/auth/login", new { userName = "anna", password = TestPasswords.User }), HttpStatusCode.OK);

        // Password change on the PC ends the phone's session (its refresh token is revoked, never rotated).
        await TestSession.EnsureAsync(await pc.PostAsync("/api/account/password", new { currentPassword = TestPasswords.User, newPassword = "Neues-Passwort-77" }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await phone.PostAsync("/api/auth/refresh"), HttpStatusCode.Unauthorized, "not_authenticated");

        Assert.False(await app.WithDbAsync(db => db.ActivityLog.AnyAsync(a => a.Action == ActivityActions.RefreshTokenReuse)));
    }

    /// <summary>Records the transaction of every RefreshTokens command and can cancel a token when the claim runs.</summary>
    private sealed class RefreshTokenSpy : DbCommandInterceptor
    {
        public CancellationTokenSource? CancelOnClaim { get; set; }
        public List<(string Sql, DbTransaction? Tx)> Commands { get; } = [];

        private void Record(DbCommand command)
        {
            if (!command.CommandText.Contains("\"RefreshTokens\"", StringComparison.Ordinal) || command.CommandText.StartsWith("SELECT", StringComparison.OrdinalIgnoreCase))
                return;
            lock (Commands)
                Commands.Add((command.CommandText, command.Transaction));
        }

        public override ValueTask<int> NonQueryExecutedAsync(DbCommand command, CommandExecutedEventData eventData, int result, CancellationToken ct = default)
        {
            Record(command);
            if (command.CommandText.Contains("UPDATE", StringComparison.Ordinal) && command.CommandText.Contains("RotatedAt", StringComparison.Ordinal))
                CancelOnClaim?.Cancel(); // the client goes away right after the claim
            return base.NonQueryExecutedAsync(command, eventData, result, ct);
        }

        public override ValueTask<DbDataReader> ReaderExecutedAsync(DbCommand command, CommandExecutedEventData eventData, DbDataReader result, CancellationToken ct = default)
        {
            Record(command);
            return base.ReaderExecutedAsync(command, eventData, result, ct);
        }
    }

    private static async Task<(RefreshOutcome Outcome, Exception? Error)> RefreshDirectlyAsync(AppFactory app, string rawToken, CancellationToken ct)
    {
        await using var scope = app.Services.CreateAsyncScope();
        var ctx = new DefaultHttpContext { RequestServices = scope.ServiceProvider };
        ctx.Request.Headers.Cookie = $"{SessionService.RefreshCookie}={rawToken}";
        try
        {
            var (outcome, _) = await scope.ServiceProvider.GetRequiredService<SessionService>().RefreshAsync(ctx, ct);
            return (outcome, null);
        }
        catch (Exception ex)
        {
            return (default, ex);
        }
    }

    [Fact]
    public async Task ClientAbortRightAfterTheClaim_StillLeavesAUsableSuccessor()
    {
        var spy = new RefreshTokenSpy();
        await using var app = new AppFactory { ExtraServices = s => s.ConfigureDbContext<AppDbContext>(o => o.AddInterceptors(spy)) };
        var admin = await app.SetupAdminAsync();
        var raw = admin.Cookies[SessionService.RefreshCookie];

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        spy.CancelOnClaim = cts;
        var (outcome, error) = await RefreshDirectlyAsync(app, raw, cts.Token);

        Assert.Null(error);
        Assert.Equal(RefreshOutcome.Ok, outcome);
        var family = await app.WithDbAsync(db => db.RefreshTokens.AsNoTracking().ToListAsync());
        Assert.Equal(2, family.Count);
        Assert.Single(family, t => t.RotatedAt is null && t.RevokedAt is null); // the successor
    }

    [Fact]
    public async Task ClaimAndSuccessor_AreWrittenInOneTransaction()
    {
        var spy = new RefreshTokenSpy();
        await using var app = new AppFactory { ExtraServices = s => s.ConfigureDbContext<AppDbContext>(o => o.AddInterceptors(spy)) };
        var admin = await app.SetupAdminAsync();
        lock (spy.Commands)
            spy.Commands.Clear();

        await TestSession.EnsureAsync(await admin.PostAsync("/api/auth/refresh"), HttpStatusCode.OK);

        List<(string Sql, DbTransaction? Tx)> writes;
        lock (spy.Commands)
            writes = spy.Commands.ToList();
        var claim = writes.Single(c => c.Sql.Contains("UPDATE", StringComparison.Ordinal) && c.Sql.Contains("RotatedAt", StringComparison.Ordinal));
        var insert = writes.Single(c => c.Sql.Contains("INSERT", StringComparison.Ordinal));
        Assert.NotNull(claim.Tx);
        Assert.Same(claim.Tx, insert.Tx);
    }
}

public sealed class TwoFactorEnforcementRaceTests
{
    [Fact]
    public async Task DisableUnlessEnforced_RefusesWhenEnforcementWasSwitchedOnMeanwhile()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var setup = await TestSession.EnsureAsync(await admin.PostAsync("/api/account/2fa/setup"), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await admin.PostAsync("/api/account/2fa/confirm", new { code = TotpTestCodes.Now(setup.GetProperty("secret").GetString()!) }), HttpStatusCode.OK);

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.Users.SingleAsync(TestContext.Current.CancellationToken);
        // The disable request read Enforce2Fa = false earlier; an admin switches it on before the write.
        await db.Settings.ExecuteUpdateAsync(s => s.SetProperty(x => x.Enforce2Fa, true), TestContext.Current.CancellationToken);

        var security = scope.ServiceProvider.GetRequiredService<AccountSecurity>();
        Assert.False(await security.DisableTwoFactorUnlessEnforcedAsync(user, TestContext.Current.CancellationToken));
        Assert.True(await app.WithDbAsync(d => d.Users.Select(u => u.TotpEnabled).SingleAsync()));
    }

    [Fact]
    public async Task ObligationIsDerivedAgain_AfterAWriteBasedOnAStaleFlag()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (_, annaId) = await app.CreateUserAsync(admin, "anna");

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        // Enforcement went on while anna's row was written with the old value.
        await db.Settings.ExecuteUpdateAsync(s => s.SetProperty(x => x.Enforce2Fa, true), TestContext.Current.CancellationToken);
        await db.Users.Where(u => u.Id == annaId).ExecuteUpdateAsync(s => s.SetProperty(u => u.MustSetup2Fa, false), TestContext.Current.CancellationToken);

        await scope.ServiceProvider.GetRequiredService<AccountSecurity>().SyncTwoFactorObligationAsync(annaId, TestContext.Current.CancellationToken);
        Assert.True(await app.WithDbAsync(d => d.Users.Where(u => u.Id == annaId).Select(u => u.MustSetup2Fa).SingleAsync()));
    }
}

public sealed class AccountAndActivityContractTests
{
    [Fact]
    public async Task Account_ReportsInstanceWideEnforcement_ToViewersToo()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (viewer, _) = await app.CreateUserAsync(admin, "anna");

        var before = await TestSession.EnsureAsync(await viewer.GetAsync("/api/account"), HttpStatusCode.OK);
        Assert.False(before.GetProperty("enforce2Fa").GetBoolean());

        // Only the instance flag (anna's own obligation is not set here, so the viewer can still read her account).
        await app.WithDbAsync(db => db.Settings.ExecuteUpdateAsync(s => s.SetProperty(x => x.Enforce2Fa, true)));
        var after = await TestSession.EnsureAsync(await viewer.GetAsync("/api/account"), HttpStatusCode.OK);
        Assert.True(after.GetProperty("enforce2Fa").GetBoolean());
    }

    [Theory]
    [InlineData("system")]
    [InlineData("System")]
    [InlineData("SYSTEM")]
    public async Task ReservedName_System_CannotBeCreated(string name)
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var body = await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/admin/users", new { userName = name, role = "viewer", initialPassword = TestPasswords.Initial }),
            HttpStatusCode.BadRequest, "user_name_reserved");
        Assert.Contains("reserviert", body.GetProperty("message").GetString());
    }

    [Fact]
    public async Task ReservedName_System_CannotBeTheFirstAdmin()
    {
        await using var app = new AppFactory();
        await TestSession.ExpectErrorAsync(await app.Session().PostAsync("/api/auth/setup", new { setupCode = app.ReadSetupCode(), userName = "System", password = TestPasswords.Admin }),
            HttpStatusCode.BadRequest, "user_name_reserved");
    }

    [Fact]
    public async Task StatusRules_ListTheReservedNames()
    {
        await using var app = new AppFactory();
        var status = await TestSession.EnsureAsync(await app.Session().GetAsync("/api/auth/status"), HttpStatusCode.OK);
        Assert.Equal(["system"], status.GetProperty("userNameRules").GetProperty("reserved").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public async Task SystemFilter_ShowsOnlySchedulerRows_NotSignInAttemptsUnderThatName()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        // Someone tries to sign in as "System" (and "system"): must not show up as a system entry.
        await app.Session().PostAsync("/api/auth/login", new { userName = "System", password = "Irgendwas-123" });
        await app.Session().PostAsync("/api/auth/login", new { userName = "system", password = "Irgendwas-123" });
        // A scheduler row.
        await app.WithDbAsync(async db =>
        {
            await using var scope = app.Services.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<PlexAutoRemover.Services.ActivityLogger>()
                .WriteAsync(ActivityActions.ScanStarted, null, new { trigger = "scheduled" }, PlexAutoRemover.Services.Actor.System);
            return 0;
        });

        var page = await TestSession.EnsureAsync(await admin.GetAsync("/api/admin/activity?actor=system"), HttpStatusCode.OK);
        var items = page.GetProperty("items").EnumerateArray().ToList();
        var item = Assert.Single(items);
        Assert.Equal(ActivityActions.ScanStarted, item.GetProperty("action").GetString());
        Assert.Equal(JsonValueKind.Null, item.GetProperty("userId").ValueKind);

        // The old name filter cannot be fooled either.
        var byName = await TestSession.EnsureAsync(await admin.GetAsync("/api/admin/activity?userName=System"), HttpStatusCode.OK);
        Assert.Single(byName.GetProperty("items").EnumerateArray());

        // The attempts are still there, with the submitted name as target.
        var failed = await TestSession.EnsureAsync(await admin.GetAsync("/api/admin/activity?action=login_failed"), HttpStatusCode.OK);
        Assert.Equal(2, failed.GetProperty("items").EnumerateArray().Count(i => string.Equals(i.GetProperty("target").GetString(), "system", StringComparison.OrdinalIgnoreCase)));

        await TestSession.ExpectErrorAsync(await admin.GetAsync("/api/admin/activity?actor=anna"), HttpStatusCode.BadRequest, "invalid_request");
    }
}
