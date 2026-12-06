using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlexAutoRemover.Data.Migrations;

/// <inheritdoc />
public partial class UserManagement : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<bool>(
            name: "Enforce2Fa",
            table: "Settings",
            type: "INTEGER",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<string>(
            name: "TriggeredBy",
            table: "DeletionLogs",
            type: "TEXT",
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "TriggeredByUserId",
            table: "DeletionLogs",
            type: "INTEGER",
            nullable: true);

        migrationBuilder.CreateTable(
            name: "ActivityLog",
            columns: table => new
            {
                Id = table.Column<long>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                At = table.Column<long>(type: "INTEGER", nullable: false),
                UserId = table.Column<int>(type: "INTEGER", nullable: true),
                UserName = table.Column<string>(type: "TEXT", nullable: false),
                Action = table.Column<string>(type: "TEXT", nullable: false),
                Target = table.Column<string>(type: "TEXT", nullable: true),
                DetailsJson = table.Column<string>(type: "TEXT", nullable: true),
                Ip = table.Column<string>(type: "TEXT", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_ActivityLog", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "AppUsers",
            columns: table => new
            {
                Id = table.Column<int>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                UserName = table.Column<string>(type: "TEXT", maxLength: 32, nullable: false, collation: "NOCASE"),
                PasswordHash = table.Column<string>(type: "TEXT", nullable: false),
                Role = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false),
                Disabled = table.Column<bool>(type: "INTEGER", nullable: false),
                MustChangePassword = table.Column<bool>(type: "INTEGER", nullable: false),
                TotpSecretProtected = table.Column<string>(type: "TEXT", nullable: true),
                TotpEnabled = table.Column<bool>(type: "INTEGER", nullable: false),
                LastTotpStep = table.Column<long>(type: "INTEGER", nullable: true),
                MustSetup2Fa = table.Column<bool>(type: "INTEGER", nullable: false),
                SecurityStamp = table.Column<string>(type: "TEXT", nullable: false),
                FailedLoginCount = table.Column<int>(type: "INTEGER", nullable: false),
                LockoutUntil = table.Column<DateTimeOffset>(type: "TEXT", nullable: true),
                PreferredLanguage = table.Column<string>(type: "TEXT", nullable: true),
                PreferredTheme = table.Column<string>(type: "TEXT", nullable: true),
                CreatedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: false),
                LastLoginAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_AppUsers", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "RecoveryCodes",
            columns: table => new
            {
                Id = table.Column<int>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                UserId = table.Column<int>(type: "INTEGER", nullable: false),
                CodeHash = table.Column<string>(type: "TEXT", nullable: false),
                UsedAt = table.Column<DateTimeOffset>(type: "TEXT", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_RecoveryCodes", x => x.Id);
                table.ForeignKey(
                    name: "FK_RecoveryCodes_AppUsers_UserId",
                    column: x => x.UserId,
                    principalTable: "AppUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "RefreshTokens",
            columns: table => new
            {
                Id = table.Column<int>(type: "INTEGER", nullable: false)
                    .Annotation("Sqlite:Autoincrement", true),
                UserId = table.Column<int>(type: "INTEGER", nullable: false),
                TokenHash = table.Column<string>(type: "TEXT", nullable: false),
                FamilyId = table.Column<string>(type: "TEXT", nullable: false),
                CreatedAt = table.Column<long>(type: "INTEGER", nullable: false),
                ExpiresAt = table.Column<long>(type: "INTEGER", nullable: false),
                FamilyExpiresAt = table.Column<long>(type: "INTEGER", nullable: false),
                RotatedAt = table.Column<long>(type: "INTEGER", nullable: true),
                RevokedAt = table.Column<long>(type: "INTEGER", nullable: true),
                CreatedIp = table.Column<string>(type: "TEXT", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_RefreshTokens", x => x.Id);
                table.ForeignKey(
                    name: "FK_RefreshTokens_AppUsers_UserId",
                    column: x => x.UserId,
                    principalTable: "AppUsers",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_ActivityLog_Action",
            table: "ActivityLog",
            column: "Action");

        migrationBuilder.CreateIndex(
            name: "IX_ActivityLog_At",
            table: "ActivityLog",
            column: "At");

        migrationBuilder.CreateIndex(
            name: "IX_ActivityLog_UserName",
            table: "ActivityLog",
            column: "UserName");

        migrationBuilder.CreateIndex(
            name: "IX_AppUsers_UserName",
            table: "AppUsers",
            column: "UserName",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_RecoveryCodes_UserId_CodeHash",
            table: "RecoveryCodes",
            columns: new[] { "UserId", "CodeHash" });

        migrationBuilder.CreateIndex(
            name: "IX_RefreshTokens_FamilyId",
            table: "RefreshTokens",
            column: "FamilyId");

        migrationBuilder.CreateIndex(
            name: "IX_RefreshTokens_TokenHash",
            table: "RefreshTokens",
            column: "TokenHash",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_RefreshTokens_UserId",
            table: "RefreshTokens",
            column: "UserId");

        // The activity log is append-only at the database level too. NOTE for later migrations: an EF table rebuild of
        // ActivityLog drops these triggers; recreate them in that migration.
        migrationBuilder.Sql(
            "CREATE TRIGGER ActivityLog_NoUpdate BEFORE UPDATE ON ActivityLog BEGIN SELECT RAISE(ABORT, 'ActivityLog is append-only'); END;");
        migrationBuilder.Sql(
            "CREATE TRIGGER ActivityLog_NoDelete BEFORE DELETE ON ActivityLog BEGIN SELECT RAISE(ABORT, 'ActivityLog is append-only'); END;");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("DROP TRIGGER IF EXISTS ActivityLog_NoUpdate;");
        migrationBuilder.Sql("DROP TRIGGER IF EXISTS ActivityLog_NoDelete;");

        migrationBuilder.DropTable(
            name: "ActivityLog");

        migrationBuilder.DropTable(
            name: "RecoveryCodes");

        migrationBuilder.DropTable(
            name: "RefreshTokens");

        migrationBuilder.DropTable(
            name: "AppUsers");

        migrationBuilder.DropColumn(
            name: "Enforce2Fa",
            table: "Settings");

        migrationBuilder.DropColumn(
            name: "TriggeredBy",
            table: "DeletionLogs");

        migrationBuilder.DropColumn(
            name: "TriggeredByUserId",
            table: "DeletionLogs");
    }
}
