using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Data;
using PlexAutoRemover.Models;

namespace PlexAutoRemover.Services;

/// <summary>Who triggers an action: a signed-in user, or the scheduler ("System").</summary>
public sealed record Actor(int? UserId, string UserName, string? Ip)
{
    public const string SystemName = "System";

    public static Actor System { get; } = new(null, SystemName, null);
}

/// <summary>
/// Writes the append-only activity log. <see cref="Add"/> only stages the row on the request's context, so it is saved
/// together with the change it describes (same SaveChanges, same transaction). <see cref="WriteAsync"/> saves at once
/// through its own short-lived context, so it never flushes half-finished changes of the caller (e.g. after a failed scan).
/// Details must never carry secrets or secret values; callers pass names of changed keys, counts and codes only.
/// </summary>
public sealed class ActivityLogger(AppDbContext db, DbContextOptions<AppDbContext> dbOptions, IHttpContextAccessor http)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    };

    /// <summary>The current request's user, or System outside a request (scheduler).</summary>
    public Actor CurrentActor
    {
        get
        {
            var ctx = http.HttpContext;
            if (ctx is null)
                return Actor.System;
            var ip = ClientIp(ctx);
            return ctx.CurrentUser() is { } user ? new Actor(user.Id, user.UserName, ip) : new Actor(null, "", ip);
        }
    }

    public void Add(string action, string? target = null, object? details = null, Actor? actor = null) =>
        db.ActivityLog.Add(Create(action, target, details, actor));

    public async Task WriteAsync(string action, string? target = null, object? details = null, Actor? actor = null, CancellationToken ct = default)
    {
        await using var own = new AppDbContext(dbOptions);
        own.ActivityLog.Add(Create(action, target, details, actor));
        await own.SaveChangesAsync(ct);
    }

    private ActivityLogEntry Create(string action, string? target, object? details, Actor? actor)
    {
        var who = actor ?? CurrentActor;
        var name = who.UserName;
        // "System" (any case) is reserved for the scheduler's own rows (Actor.System). Someone signing in with that
        // name gets an empty user name here (the submitted name stays in Target), so the system filter of the
        // activity log never shows foreign rows.
        if (!ReferenceEquals(who, Actor.System) && CredentialRules.IsReservedUserName(name))
            name = string.Empty;
        return new ActivityLogEntry
        {
            At = DateTimeOffset.UtcNow,
            UserId = who.UserId,
            UserName = Truncate(name, 64) ?? string.Empty,
            Action = action,
            Target = Truncate(target, 300),
            DetailsJson = details is null ? null : JsonSerializer.Serialize(details, JsonOptions),
            Ip = who.Ip
        };
    }

    public static string? ClientIp(HttpContext ctx)
    {
        var ip = ctx.Connection.RemoteIpAddress;
        if (ip is null)
            return null;
        return (ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4() : ip).ToString();
    }

    private static string? Truncate(string? value, int max) =>
        value is null ? null : value.Length <= max ? value : value[..max];
}
