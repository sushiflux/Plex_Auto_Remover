using System.Data.Common;
using System.Reflection;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PlexAutoRemover.Models;

namespace PlexAutoRemover.Data;

public enum LegacyDatabaseState
{
    /// <summary>Empty database, all migrations will run.</summary>
    Fresh,

    /// <summary>Database already tracked by EF Core migrations.</summary>
    Managed,

    /// <summary>Database created by EnsureCreated in v2026.11.2 or earlier; marked as being at the Baseline migration.</summary>
    LegacyAdopted
}

public static class DatabaseInitializer
{
    /// <summary>Id of the migration that reproduces the schema of the published v2026.11.2 release.</summary>
    public const string BaselineMigrationId = "20261123100951_Baseline";

    public static async Task InitializeAsync(AppDbContext db, ILogger logger, CancellationToken ct = default)
    {
        await db.Database.OpenConnectionAsync(ct);
        try
        {
            var connection = db.Database.GetDbConnection();
            await ExecuteScalarAsync(connection, "PRAGMA journal_mode=WAL;", ct);

            var state = await AdoptLegacyDatabaseAsync(db, ct);
            if (state == LegacyDatabaseState.LegacyAdopted)
                logger.LogInformation("Bestehende Datenbank aus Version v2026.11.2 übernommen (Baseline-Migration eingetragen).");

            var pending = (await db.Database.GetPendingMigrationsAsync(ct)).ToList();
            if (pending.Count > 0)
            {
                logger.LogInformation("Datenbank wird aktualisiert: {Count} Migration(en) ({Names}).", pending.Count, string.Join(", ", pending));
                await db.Database.MigrateAsync(ct);
            }

            var check = await ExecuteScalarAsync(connection, "PRAGMA quick_check;", ct);
            if (!string.Equals(check, "ok", StringComparison.OrdinalIgnoreCase))
                logger.LogError("SQLite quick_check meldet Probleme: {Result}", check);

            await SeedAsync(db, ct);
        }
        finally
        {
            await db.Database.CloseConnectionAsync();
        }
    }

    /// <summary>
    /// Creates the migrations history table up front (so the first start logs no failing query) and, when the
    /// database was created by the pre-migration release via EnsureCreated, records the Baseline migration as applied.
    /// The connection must be open.
    /// </summary>
    public static async Task<LegacyDatabaseState> AdoptLegacyDatabaseAsync(AppDbContext db, CancellationToken ct = default)
    {
        var history = db.GetService<IHistoryRepository>();
        var connection = db.Database.GetDbConnection();

        await db.Database.ExecuteSqlRawAsync(history.GetCreateIfNotExistsScript(), ct);

        var settingsTableExists = await ExecuteScalarAsync(connection,
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'Settings';", ct) != "0";
        var applied = await history.GetAppliedMigrationsAsync(ct);

        if (!settingsTableExists)
            return LegacyDatabaseState.Fresh;
        if (applied.Count > 0)
            return LegacyDatabaseState.Managed;

        // Older builds added these two columns with ALTER TABLE at runtime; make sure they exist before
        // the database is declared to be at the Baseline schema.
        var columns = await ReadColumnNamesAsync(connection, "Settings", ct);
        if (!columns.Contains("UpdateChannel"))
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE Settings ADD COLUMN UpdateChannel TEXT NOT NULL DEFAULT 'release';", ct);
        if (!columns.Contains("AutoDeleteOnScan"))
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE Settings ADD COLUMN AutoDeleteOnScan INTEGER NOT NULL DEFAULT 0;", ct);

        var insert = history.GetInsertScript(new HistoryRow(BaselineMigrationId, EfProductVersion()));
        await db.Database.ExecuteSqlRawAsync(insert, ct);
        return LegacyDatabaseState.LegacyAdopted;
    }

    private static async Task SeedAsync(AppDbContext db, CancellationToken ct)
    {
        var settings = await db.Settings.OrderBy(x => x.Id).FirstOrDefaultAsync(ct);
        if (settings is null)
        {
            settings = new AppSettings
            {
                Id = 1,
                InactivityDays = 90,
                ScanIntervalDays = 90,
                DryRun = false,
                DeleteEmptyFolders = true
            };
            db.Settings.Add(settings);
        }

        if (string.IsNullOrWhiteSpace(settings.PlexClientIdentifier))
            settings.PlexClientIdentifier = Guid.NewGuid().ToString("N");

        await db.SaveChangesAsync(ct);
    }

    private static string EfProductVersion()
    {
        var info = typeof(DbContext).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion;
        return string.IsNullOrWhiteSpace(info) ? "11.0.0" : info.Split('+')[0];
    }

    private static async Task<HashSet<string>> ReadColumnNamesAsync(DbConnection connection, string table, CancellationToken ct)
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using var cmd = connection.CreateCommand();
        // Table name is a compile-time constant at every call site, never user input.
        cmd.CommandText = $"SELECT name FROM pragma_table_info('{table}');";
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            names.Add(reader.GetString(0));
        return names;
    }

    private static async Task<string?> ExecuteScalarAsync(DbConnection connection, string sql, CancellationToken ct)
    {
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        var result = await cmd.ExecuteScalarAsync(ct);
        return result is null or DBNull ? null : Convert.ToString(result, System.Globalization.CultureInfo.InvariantCulture);
    }
}
