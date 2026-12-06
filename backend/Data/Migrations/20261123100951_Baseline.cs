using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlexAutoRemover.Data.Migrations;

/// <inheritdoc />
public partial class Baseline : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "Candidates",
            columns: table => new
            {
                Id = table.Column<int>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                PlexRatingKey = table.Column<string>(type: "TEXT", nullable: false),
                LibrarySectionId = table.Column<string>(type: "TEXT", nullable: false),
                LibraryTitle = table.Column<string>(type: "TEXT", nullable: false),
                MediaType = table.Column<string>(type: "TEXT", nullable: false),
                Title = table.Column<string>(type: "TEXT", nullable: false),
                Year = table.Column<int>(type: "INTEGER", nullable: true),
                FilePath = table.Column<string>(type: "TEXT", nullable: false),
                MappedLocalPath = table.Column<string>(type: "TEXT", nullable: false),
                FileSizeBytes = table.Column<long>(type: "INTEGER", nullable: false),
                AddedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: false),
                LastViewedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: true),
                ViewCount = table.Column<int>(type: "INTEGER", nullable: false),
                DaysSinceTouched = table.Column<int>(type: "INTEGER", nullable: false),
                Status = table.Column<string>(type: "TEXT", nullable: false),
                ThumbPath = table.Column<string>(type: "TEXT", nullable: false),
                DetectedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_Candidates", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "DeletionLogs",
            columns: table => new
            {
                Id = table.Column<int>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                PlexRatingKey = table.Column<string>(type: "TEXT", nullable: false),
                Title = table.Column<string>(type: "TEXT", nullable: false),
                MediaType = table.Column<string>(type: "TEXT", nullable: false),
                FilePath = table.Column<string>(type: "TEXT", nullable: false),
                FileSizeBytes = table.Column<long>(type: "INTEGER", nullable: false),
                WasDryRun = table.Column<bool>(type: "INTEGER", nullable: false),
                Succeeded = table.Column<bool>(type: "INTEGER", nullable: false),
                ErrorMessage = table.Column<string>(type: "TEXT", nullable: true),
                ExecutedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_DeletionLogs", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "Settings",
            columns: table => new
            {
                Id = table.Column<int>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                PlexUrl = table.Column<string>(type: "TEXT", nullable: false),
                PlexToken = table.Column<string>(type: "TEXT", nullable: false),
                InactivityDays = table.Column<int>(type: "INTEGER", nullable: false),
                ScanIntervalDays = table.Column<int>(type: "INTEGER", nullable: false),
                DryRun = table.Column<bool>(type: "INTEGER", nullable: false),
                AutoDeleteOnScan = table.Column<bool>(type: "INTEGER", nullable: false),
                DeleteEmptyFolders = table.Column<bool>(type: "INTEGER", nullable: false),
                DiscordWebhookUrl = table.Column<string>(type: "TEXT", nullable: false),
                AppPublicUrl = table.Column<string>(type: "TEXT", nullable: false),
                PathMappingsJson = table.Column<string>(type: "TEXT", nullable: false),
                ExcludedLibrariesJson = table.Column<string>(type: "TEXT", nullable: false),
                UpdateChannel = table.Column<string>(type: "TEXT", nullable: false),
                LastScanAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: true),
                NextScanAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_Settings", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "Whitelist",
            columns: table => new
            {
                Id = table.Column<int>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                PlexRatingKey = table.Column<string>(type: "TEXT", nullable: false),
                Title = table.Column<string>(type: "TEXT", nullable: false),
                MediaType = table.Column<string>(type: "TEXT", nullable: false),
                Reason = table.Column<string>(type: "TEXT", nullable: false),
                CreatedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_Whitelist", x => x.Id);
            });

        migrationBuilder.CreateIndex(
            name: "IX_Candidates_PlexRatingKey",
            table: "Candidates",
            column: "PlexRatingKey");

        migrationBuilder.CreateIndex(
            name: "IX_Candidates_Status",
            table: "Candidates",
            column: "Status");

        migrationBuilder.CreateIndex(
            name: "IX_DeletionLogs_ExecutedAt",
            table: "DeletionLogs",
            column: "ExecutedAt");

        migrationBuilder.CreateIndex(
            name: "IX_Whitelist_PlexRatingKey",
            table: "Whitelist",
            column: "PlexRatingKey",
            unique: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "Candidates");

        migrationBuilder.DropTable(
            name: "DeletionLogs");

        migrationBuilder.DropTable(
            name: "Settings");

        migrationBuilder.DropTable(
            name: "Whitelist");
    }
}
