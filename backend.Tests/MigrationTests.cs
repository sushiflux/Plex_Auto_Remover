using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Logging.Abstractions;
using PlexAutoRemover.Data;

namespace PlexAutoRemover.Tests;

/// <summary>Upgrade path from the EnsureCreated database of v2026.11.2 to EF Core migrations.</summary>
public sealed class MigrationTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "par-tests-" + Guid.NewGuid().ToString("N"));

    public MigrationTests() => Directory.CreateDirectory(_dir);

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try { Directory.Delete(_dir, recursive: true); } catch (IOException) { }
    }

    private AppDbContext Context(string file) =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseSqlite($"Data Source={Path.Combine(_dir, file)};Pooling=False").Options);

    private void Exec(string file, string sql)
    {
        using var conn = new SqliteConnection($"Data Source={Path.Combine(_dir, file)};Pooling=False");
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.ExecuteNonQuery();
    }

    private static string LegacySchema => Fixtures.Read("legacy-v2026.11.2-schema.sql");

    private const string LegacyRows = """
        INSERT INTO Settings (PlexUrl,PlexToken,InactivityDays,ScanIntervalDays,DryRun,AutoDeleteOnScan,DeleteEmptyFolders,DiscordWebhookUrl,AppPublicUrl,PathMappingsJson,ExcludedLibrariesJson,UpdateChannel,LastScanAt,NextScanAt)
        VALUES ('http://192.0.2.1:32400','plain-token',60,30,1,0,1,'','','[]','[]','beta',NULL,NULL);
        INSERT INTO DeletionLogs (PlexRatingKey,Title,MediaType,FilePath,FileSizeBytes,WasDryRun,Succeeded,ErrorMessage,ExecutedAt)
        VALUES ('1','A','movie','/a',10,0,1,NULL,'2026-11-01 00:00:00+00:00'),
               ('2','B','movie','/b',20,1,1,NULL,'2026-11-01 00:00:00+00:00'),
               ('3','C','movie','/c',30,0,0,'x','2026-11-01 00:00:00+00:00');
        INSERT INTO Whitelist (PlexRatingKey,Title,MediaType,Reason,CreatedAt) VALUES ('202','W','movie','r','2026-11-01 00:00:00+00:00');
        """;

    [Fact]
    public async Task EmptyDatabase_IsFresh()
    {
        await using var db = Context("fresh.db");
        await db.Database.OpenConnectionAsync(TestContext.Current.CancellationToken);
        Assert.Equal(LegacyDatabaseState.Fresh, await DatabaseInitializer.AdoptLegacyDatabaseAsync(db, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task LegacyDatabase_IsAdopted_AndUpgradedWithoutDataLoss()
    {
        Exec("legacy.db", LegacySchema + LegacyRows);

        await using (var db = Context("legacy.db"))
        {
            await db.Database.OpenConnectionAsync(TestContext.Current.CancellationToken);
            Assert.Equal(LegacyDatabaseState.LegacyAdopted, await DatabaseInitializer.AdoptLegacyDatabaseAsync(db, TestContext.Current.CancellationToken));
            var applied = await db.Database.GetAppliedMigrationsAsync(TestContext.Current.CancellationToken);
            Assert.Equal([DatabaseInitializer.BaselineMigrationId], applied);
        }

        await using (var db = Context("legacy.db"))
        {
            await DatabaseInitializer.InitializeAsync(db, NullLogger.Instance, TestContext.Current.CancellationToken);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync(TestContext.Current.CancellationToken));

            var s = await db.Settings.SingleAsync(TestContext.Current.CancellationToken);
            Assert.Equal("plain-token", s.PlexTokenProtected); // encrypted later by SecretProtector, not by the migration
            Assert.Equal("beta", s.UpdateChannel);
            Assert.Equal("plex", s.DeletionMethod);
            Assert.Equal("any", s.ProtectionRule);
            Assert.True(s.ProtectInProgress);
            Assert.Equal("de", s.NotificationLanguage);
            Assert.False(string.IsNullOrEmpty(s.PlexClientIdentifier));

            var outcomes = await db.DeletionLogs.OrderBy(l => l.Id).Select(l => l.Outcome).ToListAsync(TestContext.Current.CancellationToken);
            Assert.Equal(["deleted", "dryRun", "failed"], outcomes);
            Assert.Equal(1, await db.Whitelist.CountAsync(TestContext.Current.CancellationToken));
        }

        // A second start finds a managed database and changes nothing.
        await using (var db = Context("legacy.db"))
        {
            await db.Database.OpenConnectionAsync(TestContext.Current.CancellationToken);
            Assert.Equal(LegacyDatabaseState.Managed, await DatabaseInitializer.AdoptLegacyDatabaseAsync(db, TestContext.Current.CancellationToken));
        }
    }

    [Fact]
    public async Task LegacyPendingCandidates_AreNotDeletableAfterTheUpgrade()
    {
        var ct = TestContext.Current.CancellationToken;
        Exec("pending.db", LegacySchema + LegacyRows + """
            INSERT INTO Candidates (PlexRatingKey,LibrarySectionId,LibraryTitle,MediaType,Title,Year,FilePath,MappedLocalPath,FileSizeBytes,AddedAt,LastViewedAt,ViewCount,DaysSinceTouched,Status,ThumbPath,DetectedAt)
            VALUES ('101','1','Filme','movie','Old',2001,'/a','/a',10,'2025-01-01 00:00:00+00:00',NULL,0,300,'pending','','2026-11-01 00:00:00+00:00'),
                   ('102','1','Filme','movie','Gone',2001,'/b','/b',10,'2025-01-01 00:00:00+00:00',NULL,0,300,'deleted','','2026-11-01 00:00:00+00:00');
            """);

        await using var db = Context("pending.db");
        await DatabaseInitializer.InitializeAsync(db, NullLogger.Instance, ct);

        var rows = await db.Candidates.OrderBy(c => c.Id).ToListAsync(ct);
        Assert.DoesNotContain(rows, c => c.Status == PlexAutoRemover.Models.CandidateStatus.Pending);
        Assert.Equal(PlexAutoRemover.Models.CandidateStatus.Skipped, rows[0].Status);
        Assert.Contains("neu scannen", rows[0].StatusReason);
        Assert.Equal(PlexAutoRemover.Models.CandidateStatus.Deleted, rows[1].Status);
    }

    [Fact]
    public async Task VeryOldDatabase_WithoutRuntimeColumns_GetsThemBeforeBaseline()
    {
        // Builds before the ALTER TABLE columns existed: same schema minus UpdateChannel and AutoDeleteOnScan.
        var schema = LegacySchema
            .Replace("    \"AutoDeleteOnScan\" INTEGER NOT NULL,\n", "")
            .Replace("    \"AutoDeleteOnScan\" INTEGER NOT NULL,\r\n", "")
            .Replace("    \"UpdateChannel\" TEXT NOT NULL,\n", "")
            .Replace("    \"UpdateChannel\" TEXT NOT NULL,\r\n", "");
        Assert.DoesNotContain("AutoDeleteOnScan", schema);
        Exec("older.db", schema);

        await using var db = Context("older.db");
        await DatabaseInitializer.InitializeAsync(db, NullLogger.Instance, TestContext.Current.CancellationToken);
        var s = await db.Settings.SingleAsync(TestContext.Current.CancellationToken);
        Assert.Equal("release", s.UpdateChannel);
        Assert.False(s.AutoDeleteOnScan);
    }

    [Fact]
    public async Task FreshInstall_RunsAllMigrations_AndSeedsSettings()
    {
        await using var db = Context("new.db");
        await DatabaseInitializer.InitializeAsync(db, NullLogger.Instance, TestContext.Current.CancellationToken);
        Assert.Equal(4, (await db.Database.GetAppliedMigrationsAsync(TestContext.Current.CancellationToken)).Count());
        Assert.Equal(0, await db.Users.CountAsync(TestContext.Current.CancellationToken));
        var s = await db.Settings.SingleAsync(TestContext.Current.CancellationToken);
        Assert.False(s.Enforce2Fa);
        Assert.Equal(90, s.InactivityDays);
        Assert.Equal("plex", s.DeletionMethod);
    }

    [Fact]
    public async Task Upgrade_FromMultiUserDeletionSafety_KeepsData_AndAddsUserManagement()
    {
        var ct = TestContext.Current.CancellationToken;
        await using (var db = Context("v3.db"))
        {
            await db.GetService<IMigrator>().MigrateAsync("20261123102928_MultiUserDeletionSafety", ct);
        }
        Exec("v3.db", """
            INSERT INTO Settings (PlexUrl,PlexToken,InactivityDays,ScanIntervalDays,DryRun,AutoDeleteOnScan,DeleteEmptyFolders,DiscordWebhookUrl,AppPublicUrl,PathMappingsJson,ExcludedLibrariesJson,UpdateChannel,DeletionMethod,NotificationLanguage,PerUserStateEnabled,PlexClientIdentifier,ProtectInProgress,ProtectionRule,WatchlistProtection)
            VALUES ('http://192.0.2.1:32400','dp1:x',45,7,0,1,1,'','','[]','[]','release','filesystem','en',1,'abc',1,'allSeen',1);
            INSERT INTO DeletionLogs (PlexRatingKey,Title,MediaType,FilePath,FileSizeBytes,WasDryRun,Succeeded,ErrorMessage,ExecutedAt,Outcome,Method,Reason)
            VALUES ('1','A','movie','/a',10,0,1,NULL,'2026-11-01 00:00:00+00:00','deleted','plex',NULL);
            """);

        await using (var db = Context("v3.db"))
        {
            await DatabaseInitializer.InitializeAsync(db, NullLogger.Instance, ct);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync(ct));
            var s = await db.Settings.SingleAsync(ct);
            Assert.Equal(45, s.InactivityDays);
            Assert.Equal("filesystem", s.DeletionMethod);
            Assert.Equal("abc", s.PlexClientIdentifier);
            Assert.False(s.Enforce2Fa);
            var log = await db.DeletionLogs.SingleAsync(ct);
            Assert.Equal("deleted", log.Outcome);
            Assert.Null(log.TriggeredBy);
            Assert.Null(log.TriggeredByUserId);
            Assert.Equal(0, await db.Users.CountAsync(ct));
        }

        // Append-only triggers came with the migration.
        Exec("v3.db", "INSERT INTO ActivityLog (At,UserName,Action) VALUES (1,'System','scan_started');");
        var update = Assert.Throws<SqliteException>(() => Exec("v3.db", "UPDATE ActivityLog SET Action = 'x';"));
        Assert.Contains("append-only", update.Message);
        var delete = Assert.Throws<SqliteException>(() => Exec("v3.db", "DELETE FROM ActivityLog;"));
        Assert.Contains("append-only", delete.Message);
    }

    [Fact]
    public async Task Upgrade_FromUserManagement_AddsNoticeColumns_AndOldRowsKeepTheirTexts()
    {
        var ct = TestContext.Current.CancellationToken;
        await using (var db = Context("v4.db"))
        {
            await db.GetService<IMigrator>().MigrateAsync("20261123111225_UserManagement", ct);
        }
        Exec("v4.db", """
            INSERT INTO PlexAccounts (AccountId,Name,Kind,Included,ViewCount,PinProtected,StateStatus,StateError,UpdatedAt)
            VALUES (7,'anna','shared',1,3,0,'error','Kein passendes plex.tv-Konto gefunden.','2026-11-01 00:00:00+00:00');
            INSERT INTO DeletionLogs (PlexRatingKey,Title,MediaType,FilePath,FileSizeBytes,WasDryRun,Succeeded,ErrorMessage,ExecutedAt,Outcome,Method,Reason)
            VALUES ('1','A','movie','/a',10,0,0,'Steht auf der Schutzliste.','2026-11-01 00:00:00+00:00','skipped','plex','whitelisted');
            INSERT INTO Candidates (PlexRatingKey,PlexGuid,LibrarySectionId,LibraryTitle,MediaType,Title,Year,FilePath,MappedLocalPath,FileSizeBytes,AddedAt,ViewCount,DaysSinceTouched,Status,ThumbPath,DetectedAt,UserActivityJson,WarningsJson)
            VALUES ('101','plex://movie/101','1','Filme','movie','Old',2001,'/a','/a',10,'2025-01-01 00:00:00+00:00',0,300,'pending','','2026-11-01 00:00:00+00:00','[]','["Alter Hinweis als Text."]');
            """);

        await using var up = Context("v4.db");
        await DatabaseInitializer.InitializeAsync(up, NullLogger.Instance, ct);

        Assert.Empty(await up.Database.GetPendingMigrationsAsync(ct));
        var account = await up.PlexAccounts.SingleAsync(ct);
        Assert.Equal("Kein passendes plex.tv-Konto gefunden.", account.StateError);
        Assert.Null(account.StateNoticeJson);
        Assert.Null(account.StateNotice!.Code); // old text, shown as it is
        var log = await up.DeletionLogs.SingleAsync(ct);
        Assert.Equal("whitelisted", log.Reason);
        Assert.Equal("Steht auf der Schutzliste.", log.ErrorMessage);
        Assert.Null(log.NoticeJson);
        var warnings = PlexAutoRemover.Services.Notice.ListFromJson((await up.Candidates.SingleAsync(ct)).WarningsJson);
        Assert.Equal("Alter Hinweis als Text.", Assert.Single(warnings).Message);
        Assert.Null(warnings[0].Code);
    }

    [Fact]
    public async Task UserNames_AreUniqueIgnoringCase()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var db = Context("nocase.db");
        await DatabaseInitializer.InitializeAsync(db, NullLogger.Instance, ct);
        db.Users.Add(new PlexAutoRemover.Models.AppUser { UserName = "Anna", PasswordHash = "x", SecurityStamp = "s", CreatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
        db.Users.Add(new PlexAutoRemover.Models.AppUser { UserName = "anna", PasswordHash = "x", SecurityStamp = "s", CreatedAt = DateTimeOffset.UtcNow });
        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(ct));
    }
}
