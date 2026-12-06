using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PlexAutoRemover.Data.Migrations;

/// <inheritdoc />
public partial class NoticeCodes : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "StateNoticeJson",
            table: "PlexAccounts",
            type: "TEXT",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "NoticeJson",
            table: "DeletionLogs",
            type: "TEXT",
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(
            name: "StateNoticeJson",
            table: "PlexAccounts");

        migrationBuilder.DropColumn(
            name: "NoticeJson",
            table: "DeletionLogs");
    }
}
