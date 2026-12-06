using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlexAutoRemover.Data.Migrations;

/// <inheritdoc />
public partial class MultiUserDeletionSafety : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "PlexGuid",
            table: "Whitelist",
            type: "TEXT",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "DeletionMethod",
            table: "Settings",
            type: "TEXT",
            nullable: false,
            defaultValue: "plex");

        migrationBuilder.AddColumn<string>(
            name: "NotificationLanguage",
            table: "Settings",
            type: "TEXT",
            nullable: false,
            defaultValue: "de");

        migrationBuilder.AddColumn<bool>(
            name: "PerUserStateEnabled",
            table: "Settings",
            type: "INTEGER",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<string>(
            name: "PlexClientIdentifier",
            table: "Settings",
            type: "TEXT",
            nullable: false,
            defaultValue: "");

        migrationBuilder.AddColumn<bool>(
            name: "ProtectInProgress",
            table: "Settings",
            type: "INTEGER",
            nullable: false,
            defaultValue: true);

        migrationBuilder.AddColumn<string>(
            name: "ProtectionRule",
            table: "Settings",
            type: "TEXT",
            nullable: false,
            defaultValue: "any");

        migrationBuilder.AddColumn<bool>(
            name: "WatchlistProtection",
            table: "Settings",
            type: "INTEGER",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<string>(
            name: "Method",
            table: "DeletionLogs",
            type: "TEXT",
            nullable: false,
            defaultValue: "filesystem");

        migrationBuilder.AddColumn<string>(
            name: "Outcome",
            table: "DeletionLogs",
            type: "TEXT",
            nullable: false,
            defaultValue: "deleted");

        migrationBuilder.AddColumn<string>(
            name: "Reason",
            table: "DeletionLogs",
            type: "TEXT",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "PlexGuid",
            table: "Candidates",
            type: "TEXT",
            nullable: false,
            defaultValue: "");

        migrationBuilder.AddColumn<string>(
            name: "StatusReason",
            table: "Candidates",
            type: "TEXT",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "UserActivityJson",
            table: "Candidates",
            type: "TEXT",
            nullable: false,
            defaultValue: "[]");

        migrationBuilder.AddColumn<string>(
            name: "WarningsJson",
            table: "Candidates",
            type: "TEXT",
            nullable: false,
            defaultValue: "[]");

        migrationBuilder.CreateTable(
            name: "PlexAccounts",
            columns: table => new
            {
                AccountId = table.Column<int>(type: "INTEGER", nullable: false),
                PlexTvUserId = table.Column<long>(type: "INTEGER", nullable: true),
                PlexTvUuid = table.Column<string>(type: "TEXT", nullable: true),
                Name = table.Column<string>(type: "TEXT", nullable: false),
                Kind = table.Column<string>(type: "TEXT", nullable: false),
                Included = table.Column<bool>(type: "INTEGER", nullable: false),
                LastActivityAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: true),
                ViewCount = table.Column<int>(type: "INTEGER", nullable: false),
                PinProtected = table.Column<bool>(type: "INTEGER", nullable: false),
                HomePinEncrypted = table.Column<string>(type: "TEXT", nullable: true),
                StateStatus = table.Column<string>(type: "TEXT", nullable: false),
                StateError = table.Column<string>(type: "TEXT", nullable: true),
                PlexTvMatch = table.Column<string>(type: "TEXT", nullable: true),
                UpdatedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_PlexAccounts", x => x.AccountId);
            });

        // Existing log rows were written by the filesystem-only release; derive their outcome from the old flags.
        migrationBuilder.Sql(
            "UPDATE DeletionLogs SET Outcome = CASE WHEN WasDryRun = 1 THEN 'dryRun' WHEN Succeeded = 1 THEN 'deleted' ELSE 'failed' END;");

        // Pending candidates of the old release were found without any per-user data (no account table, no GUID,
        // no activity per user). They must not be deletable before a new scan has rebuilt them; the next scan removes
        // skipped rows.
        migrationBuilder.Sql(
            "UPDATE Candidates SET Status = 'skipped', StatusReason = 'Aus der Version vor der Mehrbenutzer-Prüfung; bitte neu scannen.' WHERE Status = 'pending';");

        migrationBuilder.CreateIndex(
            name: "IX_Whitelist_PlexGuid",
            table: "Whitelist",
            column: "PlexGuid");

        migrationBuilder.CreateIndex(
            name: "IX_DeletionLogs_Outcome",
            table: "DeletionLogs",
            column: "Outcome");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "PlexAccounts");

        migrationBuilder.DropIndex(
            name: "IX_Whitelist_PlexGuid",
            table: "Whitelist");

        migrationBuilder.DropIndex(
            name: "IX_DeletionLogs_Outcome",
            table: "DeletionLogs");

        migrationBuilder.DropColumn(
            name: "PlexGuid",
            table: "Whitelist");

        migrationBuilder.DropColumn(
            name: "DeletionMethod",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "NotificationLanguage",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "PerUserStateEnabled",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "PlexClientIdentifier",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "ProtectInProgress",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "ProtectionRule",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "WatchlistProtection",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "Method",
            table: "DeletionLogs");

        migrationBuilder.DropColumn(
            name: "Outcome",
            table: "DeletionLogs");

        migrationBuilder.DropColumn(
            name: "Reason",
            table: "DeletionLogs");

        migrationBuilder.DropColumn(
            name: "PlexGuid",
            table: "Candidates");

        migrationBuilder.DropColumn(
            name: "StatusReason",
            table: "Candidates");

        migrationBuilder.DropColumn(
            name: "UserActivityJson",
            table: "Candidates");

        migrationBuilder.DropColumn(
            name: "WarningsJson",
            table: "Candidates");
    }
}
