using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;
using PlexAutoRemover.Models;

namespace PlexAutoRemover.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<AppSettings> Settings => Set<AppSettings>();
    public DbSet<MediaCandidate> Candidates => Set<MediaCandidate>();
    public DbSet<WhitelistEntry> Whitelist => Set<WhitelistEntry>();
    public DbSet<DeletionLog> DeletionLogs => Set<DeletionLog>();
    public DbSet<PlexAccount> PlexAccounts => Set<PlexAccount>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<RecoveryCode> RecoveryCodes => Set<RecoveryCode>();
    public DbSet<ActivityLogEntry> ActivityLog => Set<ActivityLogEntry>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AppSettings>(e =>
        {
            e.HasKey(x => x.Id);
            // Legacy column names from the published release; the values are encrypted since migration 2.
            e.Property(x => x.PlexTokenProtected).HasColumnName("PlexToken");
            e.Property(x => x.DiscordWebhookUrlProtected).HasColumnName("DiscordWebhookUrl");
        });

        modelBuilder.Entity<MediaCandidate>().HasIndex(x => x.PlexRatingKey);
        modelBuilder.Entity<MediaCandidate>().HasIndex(x => x.Status);

        modelBuilder.Entity<WhitelistEntry>().HasIndex(x => x.PlexRatingKey).IsUnique();
        modelBuilder.Entity<WhitelistEntry>().HasIndex(x => x.PlexGuid);

        modelBuilder.Entity<DeletionLog>().HasIndex(x => x.ExecutedAt);
        modelBuilder.Entity<DeletionLog>().HasIndex(x => x.Outcome);

        modelBuilder.Entity<PlexAccount>(e =>
        {
            e.HasKey(x => x.AccountId);
            e.Property(x => x.AccountId).ValueGeneratedNever();
            e.Ignore(x => x.IsHidden);
            e.Ignore(x => x.StateNotice);
        });

        modelBuilder.Entity<AppUser>(e =>
        {
            e.ToTable("AppUsers");
            // NOCASE on the column makes the unique index case-insensitive ("Admin" and "admin" collide).
            e.Property(x => x.UserName).HasMaxLength(32).UseCollation("NOCASE");
            e.HasIndex(x => x.UserName).IsUnique();
            e.Property(x => x.Role).HasMaxLength(16);
            e.HasMany(x => x.RefreshTokens).WithOne(t => t.User).HasForeignKey(t => t.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.RecoveryCodes).WithOne(c => c.User).HasForeignKey(c => c.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<RefreshToken>(e =>
        {
            // Unix milliseconds, so expiry checks and the cleanup can compare in SQL.
            e.Property(x => x.CreatedAt).HasConversion(UnixMillis);
            e.Property(x => x.ExpiresAt).HasConversion(UnixMillis);
            e.Property(x => x.FamilyExpiresAt).HasConversion(UnixMillis);
            e.Property(x => x.RotatedAt).HasConversion(UnixMillis);
            e.Property(x => x.RevokedAt).HasConversion(UnixMillis);
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => x.FamilyId);
        });

        modelBuilder.Entity<RecoveryCode>().HasIndex(x => new { x.UserId, x.CodeHash });

        modelBuilder.Entity<ActivityLogEntry>(e =>
        {
            e.ToTable("ActivityLog");
            // Unix milliseconds: SQLite has no native DateTimeOffset, and the admin view filters by time range in SQL.
            e.Property(x => x.At).HasConversion(UnixMillis);
            e.HasIndex(x => x.At);
            e.HasIndex(x => x.Action);
            e.HasIndex(x => x.UserName);
        });
    }

    private static readonly ValueConverter<DateTimeOffset, long> UnixMillis = new(
        v => v.ToUnixTimeMilliseconds(),
        v => DateTimeOffset.FromUnixTimeMilliseconds(v));
}
