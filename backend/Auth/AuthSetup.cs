using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Policy;
using Microsoft.Extensions.Options;
using PlexAutoRemover.Data;
using PlexAutoRemover.Security;

namespace PlexAutoRemover.Auth;

public static class AuthPolicies
{
    /// <summary>Any signed-in, enabled user without a pending forced password change or 2FA setup (viewer and admin).</summary>
    public const string User = "user";

    /// <summary>Like <see cref="User"/>, plus role admin.</summary>
    public const string Admin = "admin";
}

/// <summary>Pending obligations that block everything except the endpoints that resolve them.</summary>
public static class RestrictionFlags
{
    public const string PasswordChange = "passwordChange";
    public const string TwoFactorSetup = "twoFactorSetup";
}

/// <summary>Endpoint metadata: reachable while the user still has one of these obligations.</summary>
public sealed record AllowDuringRestrictionMetadata(IReadOnlyList<string> Flags);

public sealed class FullAccessRequirement : IAuthorizationRequirement;

public sealed class AdminRequirement : IAuthorizationRequirement;

/// <summary>
/// Checks the validated user snapshot (not the cookie claims): disabled users never get here (the cookie validation
/// rejects them), users with a forced password change or 2FA setup only reach the endpoints that resolve it.
/// </summary>
public sealed class FullAccessHandler : AuthorizationHandler<FullAccessRequirement>
{
    public const string PasswordChangeRequired = "password_change_required";
    public const string TwoFactorSetupRequired = "two_factor_setup_required";

    protected override Task HandleRequirementAsync(AuthorizationHandlerContext context, FullAccessRequirement requirement)
    {
        var http = context.Resource as HttpContext;
        var state = http?.CurrentUser();
        if (state is null)
        {
            context.Fail(new AuthorizationFailureReason(this, "not_authenticated"));
            return Task.CompletedTask;
        }

        var active = new List<string>(2);
        if (state.MustChangePassword) active.Add(RestrictionFlags.PasswordChange);
        if (state.MustSetup2Fa) active.Add(RestrictionFlags.TwoFactorSetup);
        if (active.Count == 0)
        {
            context.Succeed(requirement);
            return Task.CompletedTask;
        }

        // Allowed when the endpoint resolves at least one of the open obligations; with both open the user can do
        // them in either order.
        var allowed = http!.GetEndpoint()?.Metadata.GetMetadata<AllowDuringRestrictionMetadata>()?.Flags ?? [];
        if (active.Any(allowed.Contains))
        {
            context.Succeed(requirement);
            return Task.CompletedTask;
        }

        context.Fail(new AuthorizationFailureReason(this,
            active[0] == RestrictionFlags.PasswordChange ? PasswordChangeRequired : TwoFactorSetupRequired));
        return Task.CompletedTask;
    }
}

public sealed class AdminHandler : AuthorizationHandler<AdminRequirement>
{
    protected override Task HandleRequirementAsync(AuthorizationHandlerContext context, AdminRequirement requirement)
    {
        if ((context.Resource as HttpContext)?.CurrentUser()?.IsAdmin == true)
            context.Succeed(requirement);
        else
            context.Fail(new AuthorizationFailureReason(this, "forbidden"));
        return Task.CompletedTask;
    }
}

/// <summary>Turns authorization failures into the API's JSON errors instead of redirects.</summary>
public sealed class ApiAuthorizationResultHandler : IAuthorizationMiddlewareResultHandler
{
    public async Task HandleAsync(RequestDelegate next, HttpContext context, AuthorizationPolicy policy, PolicyAuthorizationResult authorizeResult)
    {
        if (authorizeResult.Succeeded)
        {
            await next(context);
            return;
        }

        if (authorizeResult.Challenged || context.CurrentUser() is null)
        {
            await ApiErrors.WriteAsync(context, StatusCodes.Status401Unauthorized, "not_authenticated",
                "Nicht angemeldet oder die Sitzung ist abgelaufen. Bitte anmelden.");
            return;
        }

        var reasons = authorizeResult.AuthorizationFailure?.FailureReasons.Select(r => r.Message).ToList() ?? [];
        if (reasons.Contains(FullAccessHandler.PasswordChangeRequired))
            await ApiErrors.WriteAsync(context, StatusCodes.Status403Forbidden, FullAccessHandler.PasswordChangeRequired,
                "Bitte zuerst ein neues Passwort festlegen.");
        else if (reasons.Contains(FullAccessHandler.TwoFactorSetupRequired))
            await ApiErrors.WriteAsync(context, StatusCodes.Status403Forbidden, FullAccessHandler.TwoFactorSetupRequired,
                "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten; sie ist für alle Konten vorgeschrieben.");
        else
            await ApiErrors.WriteAsync(context, StatusCodes.Status403Forbidden, "forbidden",
                "Dafür fehlt die Berechtigung. Nur Administratoren dürfen das.");
    }
}

/// <summary>
/// Attempt limits for password and second-factor checks of one account (the per-IP limit is a rate-limiter policy):
/// a small budget per account and client network, so one network cannot use up the real user's attempts, plus a
/// larger budget per account over all networks against guessing from many addresses at once.
/// </summary>
public sealed class AuthAttemptLimiter : IDisposable
{
    private readonly PartitionedRateLimiter<string> _perNetwork;
    private readonly PartitionedRateLimiter<string> _overall;

    public AuthAttemptLimiter(IOptions<AuthOptions> options)
    {
        _perNetwork = Create(options.Value.AuthAttemptsPerAccountPerMinute);
        _overall = Create(options.Value.AuthAttemptsPerAccountAllNetworksPerMinute);
    }

    private static PartitionedRateLimiter<string> Create(int permitsPerMinute)
    {
        var permits = Math.Max(1, permitsPerMinute);
        return PartitionedRateLimiter.Create<string, string>(key => RateLimitPartition.GetFixedWindowLimiter(key, _ =>
            new FixedWindowRateLimiterOptions
            {
                PermitLimit = permits,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
    }

    /// <summary>Throws 429 rate_limited when the account has used up its attempts for this minute.</summary>
    public void AcquireOrThrow(HttpContext ctx, string? userName)
    {
        var account = LoginLockout.AccountKey(userName);
        using var perNetwork = _perNetwork.AttemptAcquire(account + "|" + LoginLockout.Network(ctx));
        if (!perNetwork.IsAcquired)
            throw Limited();
        using var overall = _overall.AttemptAcquire(account);
        if (!overall.IsAcquired)
            throw Limited();
    }

    // Retry-After is added by the exception handler (it clears headers set before the throw).
    private static ApiException Limited() => new(StatusCodes.Status429TooManyRequests, "rate_limited",
        "Zu viele Anmeldeversuche für dieses Konto. Bitte eine Minute warten und es dann erneut versuchen.");

    public void Dispose()
    {
        _perNetwork.Dispose();
        _overall.Dispose();
    }
}

public static class AuthSetup
{
    public static IServiceCollection AddAppAuthentication(this IServiceCollection services)
    {
        services.AddOptions<AuthOptions>();
        services.AddMemoryCache();
        services.AddHttpContextAccessor();
        services.AddSingleton<PasswordHashing>();
        services.AddSingleton<UserStateCache>();
        services.AddSingleton<AuthAttemptLimiter>();
        services.AddSingleton<LoginLockout>();
        services.AddScoped<SessionService>();
        services.AddScoped<AccountSecurity>();
        services.AddSingleton<IAuthorizationHandler, FullAccessHandler>();
        services.AddSingleton<IAuthorizationHandler, AdminHandler>();
        services.AddSingleton<IAuthorizationMiddlewareResultHandler, ApiAuthorizationResultHandler>();
        services.AddHostedService<SessionCleanupService>();

        services.AddAuthentication(SessionService.Scheme)
            .AddCookie(SessionService.Scheme, o =>
            {
                o.Cookie.Name = SessionService.AccessCookie;
                o.Cookie.Path = SessionService.AccessCookiePath;
                o.Cookie.HttpOnly = true;
                o.Cookie.SameSite = SameSiteMode.Strict;
                // Secure whenever the request arrived over HTTPS (directly or via a trusted proxy, see TRUSTED_PROXIES).
                o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
                o.Cookie.IsEssential = true;
                o.SlidingExpiration = false;
                o.Events = new CookieAuthenticationEvents
                {
                    OnValidatePrincipal = ValidatePrincipalAsync,
                    OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; },
                    OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; }
                };
            });
        services.AddOptions<CookieAuthenticationOptions>(SessionService.Scheme)
            .Configure<IOptions<AuthOptions>>((cookie, auth) => cookie.ExpireTimeSpan = auth.Value.AccessTokenLifetime);

        services.AddAuthorizationBuilder()
            .AddPolicy(AuthPolicies.User, p => p.RequireAuthenticatedUser().AddRequirements(new FullAccessRequirement()))
            .AddPolicy(AuthPolicies.Admin, p => p.RequireAuthenticatedUser().AddRequirements(new FullAccessRequirement(), new AdminRequirement()));

        return services;
    }

    /// <summary>
    /// Runs for every request with an access cookie: the user must still exist, be enabled and carry the current
    /// security stamp. Disabling, role or password change and 2FA reset rotate the stamp, so old cookies stop working
    /// immediately.
    /// </summary>
    private static async Task ValidatePrincipalAsync(CookieValidatePrincipalContext ctx)
    {
        var userId = ctx.Principal?.UserId();
        var stamp = ctx.Principal?.FindFirst(AuthClaims.SecurityStamp)?.Value;
        UserState? state = null;
        if (userId is not null)
        {
            var cache = ctx.HttpContext.RequestServices.GetRequiredService<UserStateCache>();
            var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
            state = await cache.GetAsync(userId.Value, db, ctx.HttpContext.RequestAborted);
        }

        if (state is null || state.Disabled || !SessionService.FixedTimeEquals(state.SecurityStamp, stamp))
        {
            ctx.RejectPrincipal();
            await ctx.HttpContext.SignOutAsync(SessionService.Scheme);
            return;
        }

        ctx.HttpContext.Items[UserState.ItemKey] = state;
    }

    /// <summary>Responses with session data, secrets or recovery codes must never land in a browser or proxy cache.</summary>
    public static RouteGroupBuilder NoStore(this RouteGroupBuilder group) =>
        group.AddEndpointFilter(async (ctx, next) =>
        {
            ctx.HttpContext.Response.Headers.CacheControl = "no-store";
            return await next(ctx);
        });

    public static TBuilder AllowDuringRestriction<TBuilder>(this TBuilder builder, params string[] flags)
        where TBuilder : IEndpointConventionBuilder =>
        builder.WithMetadata(new AllowDuringRestrictionMetadata(flags));
}
