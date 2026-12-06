using System.Net;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Endpoints;
using PlexAutoRemover.Models;

namespace PlexAutoRemover.Tests;

public sealed class LoginAndLockoutTests
{
    [Fact]
    public async Task Login_WrongPassword_LocksAfterFive_AndLogsTheStreak()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.CreateUserAsync(admin, "anna");

        var s = app.Session();
        for (var i = 1; i <= 4; i++)
            await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", new { userName = "anna", password = "Falsch-Passwort-9" }),
                HttpStatusCode.Unauthorized, "invalid_credentials");
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", new { userName = "anna", password = "Falsch-Passwort-9" }),
            HttpStatusCode.Forbidden, "account_locked");

        // Locked: even the right password is refused.
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", new { userName = "ANNA", password = TestPasswords.User }),
            HttpStatusCode.Forbidden, "account_locked");

        var rows = await app.WithDbAsync(db => db.ActivityLog.Where(a => a.Target == "anna").OrderBy(a => a.Id).ToListAsync());
        var failed = rows.Where(r => r.Action == ActivityActions.LoginFailed).Select(r => JsonDocument.Parse(r.DetailsJson!).RootElement).ToList();
        var streaks = failed.Where(d => d.TryGetProperty("streak", out _)).Select(d => d.GetProperty("streak").GetInt32()).ToList();
        Assert.Equal([1, 2, 3, 4, 5], streaks);
        Assert.Contains(rows, r => r.Action == ActivityActions.AccountLocked);
        // The attempt during the lockout is logged too (auth-activity-gaps).
        Assert.Equal("locked", failed.Last().GetProperty("reason").GetString());

        // Admin lifts the lockout with a password reset.
        var annaId = await app.WithDbAsync(db => db.Users.Where(u => u.UserName == "anna").Select(u => u.Id).FirstAsync());
        await TestSession.EnsureAsync(await admin.PostAsync($"/api/admin/users/{annaId}/reset-password", new { newPassword = TestPasswords.Initial }), HttpStatusCode.OK);
        var login = await TestSession.EnsureAsync(await s.PostAsync("/api/auth/login", new { userName = "anna", password = TestPasswords.Initial }), HttpStatusCode.OK);
        Assert.True(login.GetProperty("user").GetProperty("mustChangePassword").GetBoolean());
    }

    [Fact]
    public async Task UnknownUser_GetsTheSameAnswer_AndIsLogged()
    {
        await using var app = new AppFactory();
        await app.SetupAdminAsync();
        await TestSession.ExpectErrorAsync(await app.Session().PostAsync("/api/auth/login", new { userName = "ghost", password = "Irgendwas-123" }),
            HttpStatusCode.Unauthorized, "invalid_credentials");
        var row = await app.WithDbAsync(db => db.ActivityLog.SingleAsync(a => a.Action == ActivityActions.LoginFailed));
        Assert.Null(row.UserId);
        Assert.Contains("unknown_user", row.DetailsJson);
    }

    [Fact]
    public async Task DisabledUser_CannotSignIn()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (_, id) = await app.CreateUserAsync(admin, "bob");
        await TestSession.EnsureAsync(await admin.PutAsync($"/api/admin/users/{id}", new { disabled = true }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await app.Session().PostAsync("/api/auth/login", new { userName = "bob", password = TestPasswords.User }),
            HttpStatusCode.Forbidden, "account_disabled");
    }
}

public sealed class RateLimitTests
{
    [Fact]
    public async Task Login_PerIp_Returns429()
    {
        await using var app = new AppFactory(configureAuth: o => o.AuthAttemptsPerIpPerMinute = 3);
        var s = app.Session();
        for (var i = 0; i < 3; i++)
            Assert.NotEqual(HttpStatusCode.TooManyRequests, (await s.PostAsync("/api/auth/login", new { userName = "u" + i, password = "x" })).StatusCode);
        var res = await s.PostAsync("/api/auth/login", new { userName = "other", password = "x" });
        await TestSession.ExpectErrorAsync(res, HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.True(res.Headers.Contains("Retry-After"));
        // The setup endpoint shares the per-IP budget.
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/setup", new { setupCode = "x", userName = "a", password = "b" }),
            HttpStatusCode.TooManyRequests, "rate_limited");
    }

    [Fact]
    public async Task Login_PerAccount_Returns429_OtherAccountsUnaffected()
    {
        await using var app = new AppFactory(configureAuth: o => { o.AuthAttemptsPerAccountPerMinute = 2; o.MaxFailedLogins = 100; });
        var s = app.Session();
        await s.PostAsync("/api/auth/login", new { userName = "Target", password = "x" });
        await s.PostAsync("/api/auth/login", new { userName = "target", password = "x" });
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", new { userName = "TARGET", password = "x" }),
            HttpStatusCode.TooManyRequests, "rate_limited");
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", new { userName = "someone", password = "x" }),
            HttpStatusCode.Unauthorized, "invalid_credentials");
    }
}

public sealed class RefreshTokenTests
{
    [Fact]
    public async Task Refresh_Rotates_AndReuseRevokesTheFamily()
    {
        await using var app = new AppFactory(configureAuth: o => o.RefreshReuseGrace = TimeSpan.Zero);
        var s = await app.SetupAdminAsync();
        var first = s.Cookies[SessionService.RefreshCookie];

        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/refresh"), HttpStatusCode.OK);
        var second = s.Cookies[SessionService.RefreshCookie];
        Assert.NotEqual(first, second);
        await TestSession.EnsureAsync(await s.GetAsync("/api/dashboard"), HttpStatusCode.OK);

        // An attacker replays the first (already rotated) token.
        var replay = await s.SendAsync(HttpMethod.Post, "/api/auth/refresh", new { },
            new Dictionary<string, string> { [SessionService.RefreshCookie] = first });
        await TestSession.ExpectErrorAsync(replay, HttpStatusCode.Unauthorized, "not_authenticated");

        // The whole family is gone, including the legitimate newest token.
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/refresh"), HttpStatusCode.Unauthorized, "not_authenticated");
        var tokens = await app.WithDbAsync(db => db.RefreshTokens.ToListAsync());
        Assert.All(tokens, t => Assert.NotNull(t.RevokedAt));
        Assert.True(await app.WithDbAsync(db => db.ActivityLog.AnyAsync(a => a.Action == ActivityActions.RefreshTokenReuse)));
        Assert.All(tokens, t => Assert.Equal(64, t.TokenHash.Length)); // only hashes are stored
        Assert.DoesNotContain(tokens, t => t.TokenHash == first || t.TokenHash == second);
    }

    [Fact]
    public async Task ConcurrentTab_WithinGrace_IsSuperseded_NotRevoked()
    {
        await using var app = new AppFactory(configureAuth: o => o.RefreshReuseGrace = TimeSpan.FromMinutes(1));
        var s = await app.SetupAdminAsync();
        var first = s.Cookies[SessionService.RefreshCookie];
        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/refresh"), HttpStatusCode.OK);

        var late = await s.SendAsync(HttpMethod.Post, "/api/auth/refresh", new { },
            new Dictionary<string, string> { [SessionService.RefreshCookie] = first });
        await TestSession.ExpectErrorAsync(late, HttpStatusCode.Conflict, "refresh_superseded");
        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/refresh"), HttpStatusCode.OK);
    }

    [Fact]
    public async Task Logout_RevokesTheSession()
    {
        await using var app = new AppFactory();
        var s = await app.SetupAdminAsync();
        var saved = new Dictionary<string, string>(s.Cookies);
        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/logout"), HttpStatusCode.OK);
        Assert.False(s.Cookies.ContainsKey(SessionService.RefreshCookie));
        await TestSession.ExpectErrorAsync(await s.SendAsync(HttpMethod.Post, "/api/auth/refresh", new { }, saved),
            HttpStatusCode.Unauthorized, "not_authenticated");
        Assert.True(await app.WithDbAsync(db => db.ActivityLog.AnyAsync(a => a.Action == ActivityActions.Logout)));
    }

    [Fact]
    public async Task Cookies_AreHttpOnly_SameSiteStrict_WithScopedPaths()
    {
        await using var app = new AppFactory();
        var s = app.Session();
        var res = await s.PostAsync("/api/auth/setup", new { setupCode = app.ReadSetupCode(), userName = "admin", password = TestPasswords.Admin });
        var cookies = res.Headers.GetValues("Set-Cookie").ToList();
        var access = cookies.Single(c => c.StartsWith(SessionService.AccessCookie + "=", StringComparison.Ordinal));
        var refresh = cookies.Single(c => c.StartsWith(SessionService.RefreshCookie + "=", StringComparison.Ordinal));
        foreach (var c in new[] { access, refresh })
        {
            Assert.Contains("httponly", c, StringComparison.OrdinalIgnoreCase);
            Assert.Contains("samesite=strict", c, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("secure", c, StringComparison.OrdinalIgnoreCase); // plain http in the test server
        }
        Assert.Contains("path=/api;", access + ";", StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/api/auth", refresh, StringComparison.OrdinalIgnoreCase);
    }
}

public sealed class TwoFactorTests
{
    private static async Task<(string Secret, List<string> Recovery)> EnableTotpAsync(TestSession s)
    {
        var setup = await TestSession.EnsureAsync(await s.PostAsync("/api/account/2fa/setup"), HttpStatusCode.OK);
        var secret = setup.GetProperty("secret").GetString()!;
        Assert.StartsWith("otpauth://totp/", setup.GetProperty("otpauthUri").GetString());
        var confirm = await TestSession.EnsureAsync(await s.PostAsync("/api/account/2fa/confirm", new { code = TotpTestCodes.Now(secret) }), HttpStatusCode.OK);
        var codes = confirm.GetProperty("recoveryCodes").EnumerateArray().Select(c => c.GetString()!).ToList();
        Assert.Equal(10, codes.Count);
        return (secret, codes);
    }

    [Fact]
    public async Task Totp_ReplayIsRejected_NextCodeWorks()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (secret, _) = await EnableTotpAsync(admin);

        var s = app.Session();
        var step1 = await TestSession.EnsureAsync(await s.PostAsync("/api/auth/login", new { userName = "admin", password = TestPasswords.Admin }), HttpStatusCode.OK);
        Assert.True(step1.GetProperty("twoFactorRequired").GetBoolean());
        Assert.True(s.Cookies.ContainsKey(SessionService.PendingCookie));
        Assert.False(s.Cookies.ContainsKey(SessionService.AccessCookie));
        await TestSession.ExpectErrorAsync(await s.GetAsync("/api/dashboard"), HttpStatusCode.Unauthorized, "not_authenticated");

        // The code already used for the confirmation is a replay.
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login/2fa", new { code = TotpTestCodes.Now(secret) }),
            HttpStatusCode.Unauthorized, "invalid_two_factor_code");

        var next = TotpTestCodes.Now(secret, +1);
        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/login/2fa", new { code = next }), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await s.GetAsync("/api/dashboard"), HttpStatusCode.OK);

        // The same code again, in a second browser: refused.
        var other = app.Session();
        await TestSession.EnsureAsync(await other.PostAsync("/api/auth/login", new { userName = "admin", password = TestPasswords.Admin }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await other.PostAsync("/api/auth/login/2fa", new { code = next }),
            HttpStatusCode.Unauthorized, "invalid_two_factor_code");
    }

    [Fact]
    public async Task RecoveryCode_IsSingleUse()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (_, recovery) = await EnableTotpAsync(admin);

        var s = app.Session();
        await s.PostAsync("/api/auth/login", new { userName = "admin", password = TestPasswords.Admin });
        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/login/2fa", new { recoveryCode = recovery[0].ToLowerInvariant() }), HttpStatusCode.OK);
        var account = await TestSession.EnsureAsync(await s.GetAsync("/api/account"), HttpStatusCode.OK);
        Assert.Equal(9, account.GetProperty("recoveryCodesRemaining").GetInt32());

        var again = app.Session();
        await again.PostAsync("/api/auth/login", new { userName = "admin", password = TestPasswords.Admin });
        await TestSession.ExpectErrorAsync(await again.PostAsync("/api/auth/login/2fa", new { recoveryCode = recovery[0] }),
            HttpStatusCode.Unauthorized, "invalid_recovery_code");
        await TestSession.EnsureAsync(await again.PostAsync("/api/auth/login/2fa", new { recoveryCode = recovery[1] }), HttpStatusCode.OK);

        var stored = await app.WithDbAsync(db => db.RecoveryCodes.Select(c => c.CodeHash).ToListAsync());
        Assert.DoesNotContain(stored, h => recovery.Contains(h));
    }

    [Fact]
    public async Task SecondFactor_WithoutPendingCookie_IsRefused()
    {
        await using var app = new AppFactory();
        await app.SetupAdminAsync();
        await TestSession.ExpectErrorAsync(await app.Session().PostAsync("/api/auth/login/2fa", new { code = "123456" }),
            HttpStatusCode.Unauthorized, "two_factor_session_expired");
    }

    [Fact]
    public async Task Disable_IsRefusedWhileEnforced_AndNeedsPasswordAndCode()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (secret, _) = await EnableTotpAsync(admin);
        await TestSession.EnsureAsync(await admin.PutAsync("/api/admin/security", new { enforce2Fa = true }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/account/2fa/disable", new { password = TestPasswords.Admin, code = TotpTestCodes.Now(secret, 1) }),
            HttpStatusCode.Conflict, "two_factor_enforced");

        await TestSession.EnsureAsync(await admin.PutAsync("/api/admin/security", new { enforce2Fa = false }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/account/2fa/disable", new { password = "Falsch-Passwort-1", code = TotpTestCodes.Now(secret, 1) }),
            HttpStatusCode.BadRequest, "invalid_current_password");
        var ok = await TestSession.EnsureAsync(await admin.PostAsync("/api/account/2fa/disable", new { password = TestPasswords.Admin, code = TotpTestCodes.Now(secret, 1) }),
            HttpStatusCode.OK);
        Assert.False(ok.GetProperty("user").GetProperty("twoFactorEnabled").GetBoolean());
        // The current browser stays signed in with a fresh session.
        await TestSession.EnsureAsync(await admin.GetAsync("/api/dashboard"), HttpStatusCode.OK);
    }
}

public sealed class RestrictionTests
{
    [Fact]
    public async Task MustChangePassword_OnlyAllowsThePasswordChange()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await TestSession.EnsureAsync(await admin.PostAsync("/api/admin/users", new { userName = "carl", role = "viewer", initialPassword = TestPasswords.Initial }), HttpStatusCode.OK);

        var s = app.Session();
        var login = await TestSession.EnsureAsync(await s.PostAsync("/api/auth/login", new { userName = "carl", password = TestPasswords.Initial }), HttpStatusCode.OK);
        Assert.True(login.GetProperty("user").GetProperty("mustChangePassword").GetBoolean());

        await TestSession.ExpectErrorAsync(await s.GetAsync("/api/dashboard"), HttpStatusCode.Forbidden, "password_change_required");
        await TestSession.ExpectErrorAsync(await s.GetAsync("/api/account"), HttpStatusCode.Forbidden, "password_change_required");
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/account/2fa/setup"), HttpStatusCode.Forbidden, "password_change_required");
        // Status, refresh and logout stay reachable.
        await TestSession.EnsureAsync(await s.GetAsync("/api/auth/status"), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await s.PostAsync("/api/auth/refresh"), HttpStatusCode.OK);

        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/account/password", new { currentPassword = TestPasswords.Initial, newPassword = "carl" }),
            HttpStatusCode.BadRequest, "password_too_short");
        await TestSession.ExpectErrorAsync(await s.PostAsync("/api/account/password", new { currentPassword = TestPasswords.Initial, newPassword = TestPasswords.Initial }),
            HttpStatusCode.BadRequest, "password_unchanged");
        var changed = await TestSession.EnsureAsync(await s.PostAsync("/api/account/password", new { currentPassword = TestPasswords.Initial, newPassword = TestPasswords.User }), HttpStatusCode.OK);
        Assert.False(changed.GetProperty("user").GetProperty("mustChangePassword").GetBoolean());
        await TestSession.EnsureAsync(await s.GetAsync("/api/dashboard"), HttpStatusCode.OK);
    }

    [Fact]
    public async Task Enforce2Fa_RestrictsUsersWithout2Fa_UntilTheySetItUp()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (viewer, _) = await app.CreateUserAsync(admin, "dora");

        // The acting admin needs 2FA first.
        await TestSession.ExpectErrorAsync(await admin.PutAsync("/api/admin/security", new { enforce2Fa = true }),
            HttpStatusCode.Conflict, "two_factor_required_for_enforce");
        var setup = await TestSession.EnsureAsync(await admin.PostAsync("/api/account/2fa/setup"), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await admin.PostAsync("/api/account/2fa/confirm", new { code = TotpTestCodes.Now(setup.GetProperty("secret").GetString()!) }), HttpStatusCode.OK);
        var enforced = await TestSession.EnsureAsync(await admin.PutAsync("/api/admin/security", new { enforce2Fa = true }), HttpStatusCode.OK);
        Assert.Equal(1, enforced.GetProperty("affectedUsers").GetInt32());

        // Immediately effective for the running session.
        await TestSession.ExpectErrorAsync(await viewer.GetAsync("/api/dashboard"), HttpStatusCode.Forbidden, "two_factor_setup_required");
        await TestSession.ExpectErrorAsync(await viewer.PostAsync("/api/account/password", new { currentPassword = TestPasswords.User, newPassword = "Noch-Ein-Passwort-4" }),
            HttpStatusCode.Forbidden, "two_factor_setup_required");
        var status = await TestSession.EnsureAsync(await viewer.GetAsync("/api/auth/status"), HttpStatusCode.OK);
        Assert.True(status.GetProperty("user").GetProperty("mustSetup2Fa").GetBoolean());

        var viewerSetup = await TestSession.EnsureAsync(await viewer.PostAsync("/api/account/2fa/setup"), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await viewer.PostAsync("/api/account/2fa/confirm", new { code = TotpTestCodes.Now(viewerSetup.GetProperty("secret").GetString()!) }), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await viewer.GetAsync("/api/dashboard"), HttpStatusCode.OK);

        // New users get the obligation too.
        var created = await TestSession.EnsureAsync(await admin.PostAsync("/api/admin/users", new { userName = "emil", role = "viewer", initialPassword = TestPasswords.Initial }), HttpStatusCode.OK);
        Assert.True(created.GetProperty("mustSetup2Fa").GetBoolean());
    }
}

public sealed class RoleGateTests
{
    private static readonly (string Method, string Url)[] AdminOnly =
    [
        ("POST", "/api/scan"),
        ("POST", "/api/candidates/delete"),
        ("DELETE", "/api/whitelist/1"),
        ("GET", "/api/settings"),
        ("PUT", "/api/settings"),
        ("POST", "/api/settings/test-plex"),
        ("POST", "/api/settings/test-webhook"),
        ("GET", "/api/settings/libraries"),
        ("GET", "/api/plex-users"),
        ("PUT", "/api/plex-users/1"),
        ("POST", "/api/plex-users/refresh"),
        ("GET", "/api/updates?force=true"),
        ("GET", "/api/admin/users"),
        ("POST", "/api/admin/users"),
        ("PUT", "/api/admin/users/999"),
        ("POST", "/api/admin/users/999/reset-2fa"),
        ("POST", "/api/admin/users/999/reset-password"),
        ("DELETE", "/api/admin/users/999"),
        ("GET", "/api/admin/security"),
        ("PUT", "/api/admin/security"),
        ("GET", "/api/admin/activity")
    ];

    private static readonly (string Method, string Url)[] ViewerAllowed =
    [
        ("GET", "/api/dashboard"),
        ("GET", "/api/candidates"),
        ("GET", "/api/whitelist"),
        ("GET", "/api/logs"),
        ("GET", "/api/account"),
        ("GET", "/api/updates"),
        ("GET", "/api/manual/de")
    ];

    private static Task<HttpResponseMessage> Call(TestSession s, string method, string url) =>
        s.SendAsync(new HttpMethod(method), url, method is "GET" or "DELETE" ? null : new { });

    [Fact]
    public async Task Viewer_GetsForbidden_OnEveryAdminEndpoint_Admin_PassesTheGate()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var (viewer, _) = await app.CreateUserAsync(admin, "vera");
        var anonymous = app.Session();

        foreach (var (method, url) in AdminOnly)
        {
            await TestSession.ExpectErrorAsync(await Call(viewer, method, url), HttpStatusCode.Forbidden, "forbidden");
            await TestSession.ExpectErrorAsync(await Call(anonymous, method, url), HttpStatusCode.Unauthorized, "not_authenticated");
            if (url.Contains("force=true", StringComparison.Ordinal))
                continue; // as admin this would really contact GitHub
            var asAdmin = await Call(admin, method, url);
            Assert.True(asAdmin.StatusCode is not (HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized),
                $"{method} {url} as admin: {(int)asAdmin.StatusCode} {await asAdmin.Content.ReadAsStringAsync(TestContext.Current.CancellationToken)}");
        }

        foreach (var (method, url) in ViewerAllowed)
        {
            var res = await Call(viewer, method, url);
            Assert.True(res.StatusCode is not (HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized),
                $"{method} {url} as viewer: {(int)res.StatusCode}");
            await TestSession.ExpectErrorAsync(await Call(anonymous, method, url), HttpStatusCode.Unauthorized, "not_authenticated");
        }

        // Viewers may protect a candidate (keep): the gate lets them through to the 404 of the missing item.
        await TestSession.ExpectErrorAsync(await viewer.PostAsync("/api/candidates/999/keep", new { }), HttpStatusCode.NotFound, "candidate_not_found");
        await TestSession.ExpectErrorAsync(await viewer.GetAsync("/api/candidates/999/thumb"), HttpStatusCode.NotFound, "candidate_not_found");
    }

    [Fact]
    public async Task PublicEndpoints_NeedNoLogin()
    {
        await using var app = new AppFactory();
        var anonymous = app.Session();
        foreach (var url in new[] { "/api/health", "/api/version", "/api/meta", "/api/auth/status" })
            await TestSession.EnsureAsync(await anonymous.GetAsync(url), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await anonymous.GetAsync("/api/does-not-exist"), HttpStatusCode.NotFound, "not_found");
    }

    [Fact]
    public async Task CsrfHeader_IsStillRequired_ForLogin()
    {
        await using var app = new AppFactory();
        var res = await app.Session().Client.PostAsync("/api/auth/login",
            new StringContent("{}", System.Text.Encoding.UTF8, "application/json"), TestContext.Current.CancellationToken);
        await TestSession.ExpectErrorAsync(res, HttpStatusCode.Forbidden, "csrf_header_missing");
    }

    [Fact]
    public async Task TechnicalDetails_OnlyForAdmins()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        // Port 9 (discard) on loopback is closed: a quick "unreachable" with an inner exception.
        var body = await TestSession.ExpectErrorAsync(
            await admin.PostAsync("/api/settings/test-plex", new { plexUrl = "http://127.0.0.1:9", plexToken = "abc" }),
            HttpStatusCode.BadGateway, "plex_unreachable");
        Assert.Contains("PlexRequestException", body.GetProperty("details").GetString());
        Assert.DoesNotContain("abc", body.GetProperty("details").GetString());
    }
}

public sealed class UserAdminTests
{
    [Fact]
    public async Task SelfProtection_AndUserLifecycle()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var adminId = await app.WithDbAsync(db => db.Users.Select(u => u.Id).SingleAsync());

        await TestSession.ExpectErrorAsync(await admin.PutAsync($"/api/admin/users/{adminId}", new { role = "viewer" }), HttpStatusCode.Conflict, "cannot_demote_self");
        await TestSession.ExpectErrorAsync(await admin.PutAsync($"/api/admin/users/{adminId}", new { disabled = true }), HttpStatusCode.Conflict, "cannot_disable_self");
        await TestSession.ExpectErrorAsync(await admin.DeleteAsync($"/api/admin/users/{adminId}"), HttpStatusCode.Conflict, "cannot_delete_self");

        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/admin/users", new { userName = "ADMIN", role = "viewer", initialPassword = TestPasswords.Initial }),
            HttpStatusCode.Conflict, "user_name_taken");
        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/admin/users", new { userName = "a b", role = "viewer", initialPassword = TestPasswords.Initial }),
            HttpStatusCode.BadRequest, "invalid_user_name");
        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/admin/users", new { userName = "fritz", role = "root", initialPassword = TestPasswords.Initial }),
            HttpStatusCode.BadRequest, "invalid_role");
        await TestSession.ExpectErrorAsync(await admin.PostAsync("/api/admin/users", new { userName = "fritz12345", role = "viewer", initialPassword = "FRITZ12345" }),
            HttpStatusCode.BadRequest, "password_equals_user_name");

        var (_, id) = await app.CreateUserAsync(admin, "fritz", role: "admin");
        await TestSession.EnsureAsync(await admin.PutAsync($"/api/admin/users/{id}", new { role = "viewer" }), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await admin.DeleteAsync($"/api/admin/users/{id}"), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await admin.DeleteAsync($"/api/admin/users/{id}"), HttpStatusCode.NotFound, "user_not_found");

        var actions = await app.WithDbAsync(db => db.ActivityLog.Select(a => a.Action).ToListAsync());
        Assert.Contains(ActivityActions.UserCreated, actions);
        Assert.Contains(ActivityActions.UserRoleChanged, actions);
        Assert.Contains(ActivityActions.UserDeleted, actions);

        var page = await TestSession.EnsureAsync(await admin.GetAsync("/api/admin/activity?action=user_created&pageSize=5"), HttpStatusCode.OK);
        Assert.Equal(1, page.GetProperty("total").GetInt32());
        Assert.Equal("fritz", page.GetProperty("items")[0].GetProperty("target").GetString());
        Assert.Equal("admin", page.GetProperty("items")[0].GetProperty("details").GetProperty("role").GetString());
    }

    [Fact]
    public async Task LastAdminGuard_RefusesInOneStatement()
    {
        await using var app = new AppFactory();
        await app.SetupAdminAsync();
        await app.WithDbAsync(async db =>
        {
            var adminId = await db.Users.Select(u => u.Id).SingleAsync();
            // Called directly: the endpoints already refuse self-changes, so only a race could reach this state.
            Assert.Equal(0, await AdminEndpoints.GuardedUpdateAsync(db, adminId, "viewer", null, "s", default));
            Assert.Equal(0, await AdminEndpoints.GuardedUpdateAsync(db, adminId, null, true, "s", default));
            Assert.Equal(0, await AdminEndpoints.GuardedDeleteAsync(db, adminId, default));
            Assert.Equal(UserRoles.Admin, (await db.Users.AsNoTracking().SingleAsync()).Role);
            return 0;
        });
    }

    [Fact]
    public async Task TwoAdmins_DemotingEachOtherAtOnce_LeaveOneAdmin()
    {
        await using var app = new AppFactory();
        var a = await app.SetupAdminAsync();
        var aId = await app.WithDbAsync(db => db.Users.Select(u => u.Id).SingleAsync());
        var (b, bId) = await app.CreateUserAsync(a, "berta", role: "admin");

        await Task.WhenAll(
            a.PutAsync($"/api/admin/users/{bId}", new { role = "viewer" }),
            b.PutAsync($"/api/admin/users/{aId}", new { role = "viewer" }));

        var activeAdmins = await app.WithDbAsync(db => db.Users.CountAsync(u => u.Role == UserRoles.Admin && !u.Disabled));
        Assert.True(activeAdmins >= 1);
    }
}

public sealed class SessionInvalidationTests
{
    [Fact]
    public async Task Disable_RoleChange_PasswordReset_And2FaReset_EndSessionsAtOnce()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();

        async Task<(TestSession, int)> Fresh(string name) => await app.CreateUserAsync(admin, name);

        var (s1, id1) = await Fresh("user1");
        await TestSession.EnsureAsync(await s1.GetAsync("/api/dashboard"), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await admin.PutAsync($"/api/admin/users/{id1}", new { disabled = true }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await s1.GetAsync("/api/dashboard"), HttpStatusCode.Unauthorized, "not_authenticated");
        await TestSession.ExpectErrorAsync(await s1.PostAsync("/api/auth/refresh"), HttpStatusCode.Unauthorized, "not_authenticated");

        var (s2, id2) = await Fresh("user2");
        await TestSession.EnsureAsync(await admin.PutAsync($"/api/admin/users/{id2}", new { role = "admin" }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await s2.GetAsync("/api/dashboard"), HttpStatusCode.Unauthorized, "not_authenticated");
        await TestSession.ExpectErrorAsync(await s2.PostAsync("/api/auth/refresh"), HttpStatusCode.Unauthorized, "not_authenticated");

        var (s3, id3) = await Fresh("user3");
        await TestSession.EnsureAsync(await admin.PostAsync($"/api/admin/users/{id3}/reset-password", new { newPassword = TestPasswords.Initial }), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await s3.GetAsync("/api/dashboard"), HttpStatusCode.Unauthorized, "not_authenticated");

        var (s4, id4) = await Fresh("user4");
        await TestSession.EnsureAsync(await admin.PostAsync($"/api/admin/users/{id4}/reset-2fa"), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await s4.GetAsync("/api/dashboard"), HttpStatusCode.Unauthorized, "not_authenticated");

        // Own password change: other browsers of the same user are signed out, this one continues.
        var (s5, _) = await Fresh("user5");
        var second = app.Session();
        await TestSession.EnsureAsync(await second.PostAsync("/api/auth/login", new { userName = "user5", password = TestPasswords.User }), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await s5.PostAsync("/api/account/password", new { currentPassword = TestPasswords.User, newPassword = "Ganz-Neues-Passwort-5" }), HttpStatusCode.OK);
        await TestSession.EnsureAsync(await s5.GetAsync("/api/dashboard"), HttpStatusCode.OK);
        await TestSession.ExpectErrorAsync(await second.GetAsync("/api/dashboard"), HttpStatusCode.Unauthorized, "not_authenticated");
        await TestSession.ExpectErrorAsync(await second.PostAsync("/api/auth/refresh"), HttpStatusCode.Unauthorized, "not_authenticated");
    }
}

public sealed class ActivityLogTests
{
    [Fact]
    public async Task ActivityLog_IsAppendOnly_InTheDatabase()
    {
        await using var app = new AppFactory();
        await app.SetupAdminAsync();
        await app.WithDbAsync(async db =>
        {
            Assert.True(await db.ActivityLog.AnyAsync());
            var update = await Assert.ThrowsAsync<SqliteException>(() => db.Database.ExecuteSqlRawAsync("UPDATE ActivityLog SET Action = 'tampered';", TestContext.Current.CancellationToken));
            Assert.Contains("append-only", update.Message);
            await Assert.ThrowsAsync<SqliteException>(() => db.Database.ExecuteSqlRawAsync("DELETE FROM ActivityLog;", TestContext.Current.CancellationToken));

            // Also through EF: a modified entity cannot be saved.
            var row = await db.ActivityLog.OrderBy(a => a.Id).FirstAsync(TestContext.Current.CancellationToken);
            row.Action = "tampered";
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(TestContext.Current.CancellationToken));
            return 0;
        });
    }

    [Fact]
    public async Task SettingsChange_LogsKeyNames_NeverSecretValues()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await TestSession.EnsureAsync(await admin.PutAsync("/api/settings", new
        {
            plexUrl = "http://192.0.2.10:32400",
            plexToken = "super-secret-token",
            inactivityDays = 120,
            scanIntervalDays = 7,
            dryRun = true,
            autoDeleteOnScan = false,
            deleteEmptyFolders = true
        }), HttpStatusCode.OK);

        var row = await app.WithDbAsync(db => db.ActivityLog.SingleAsync(a => a.Action == ActivityActions.SettingsChanged));
        Assert.Contains("plexToken", row.DetailsJson);
        Assert.Contains("inactivityDays", row.DetailsJson);
        Assert.DoesNotContain("super-secret-token", row.DetailsJson);
        Assert.Equal("admin", row.UserName);
    }
}

public sealed class SessionCleanupTests
{
    [Fact]
    public async Task ExpiredFamilies_AreRemoved_LiveOnesKept()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await TestSession.EnsureAsync(await admin.PostAsync("/api/auth/refresh"), HttpStatusCode.OK);
        Assert.Equal(2, await app.WithDbAsync(db => db.RefreshTokens.CountAsync()));

        Assert.Equal(0, await app.WithDbAsync(db => SessionCleanupService.DeleteExpiredAsync(db, DateTimeOffset.UtcNow, default)));
        Assert.Equal(2, await app.WithDbAsync(db => SessionCleanupService.DeleteExpiredAsync(db, DateTimeOffset.UtcNow.AddDays(31), default)));
        Assert.Equal(0, await app.WithDbAsync(db => db.RefreshTokens.CountAsync()));
    }

    [Fact]
    public async Task AuthResponses_AreNotCached()
    {
        await using var app = new AppFactory();
        var res = await app.Session().GetAsync("/api/auth/status");
        Assert.Equal("no-store", res.Headers.CacheControl?.ToString());
    }
}
