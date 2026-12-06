using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PlexAutoRemover.Models;
using PlexAutoRemover.Security;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Plex;

namespace PlexAutoRemover.Tests;

/// <summary>The notice catalog: every entry renders, is unique and is documented in backend/API.md.</summary>
public sealed partial class NoticeCatalogTests
{
    private static readonly string[] DummyValues = ["x"];

    private static string ApiMd()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "backend", "API.md")))
            dir = dir.Parent;
        Assert.NotNull(dir);
        return File.ReadAllText(Path.Combine(dir.FullName, "backend", "API.md"));
    }

    private static Notice Build(NoticeDef def) =>
        def.Build(def.HasCause ? Notice.Legacy("CAUSE.") : null, null, null, def.ParamNames.Select(n => (object?)("v-" + n)).ToArray());

    [GeneratedRegex(@"\{\w+\}")]
    private static partial Regex Placeholder();

    [Fact]
    public void EveryEntry_RendersItsGermanTextWithoutLeftoverPlaceholders()
    {
        Assert.NotEmpty(Notices.All);
        foreach (var def in Notices.All)
        {
            var notice = Build(def);
            Assert.False(Placeholder().IsMatch(notice.Message), $"{def.Code}: {notice.Message}");
            Assert.Equal(def.Code, notice.Code);
            foreach (var name in def.ParamNames)
                Assert.Equal("v-" + name, notice.Params[name]);
            foreach (var (key, value) in def.Fixed)
                Assert.Equal(value, notice.Params[key]);
            if (def.HasCause)
                Assert.Contains("CAUSE", notice.Message);
        }
    }

    [Fact]
    public void CodeAndVariant_AreUnique()
    {
        var keys = Notices.All.Select(d => d.Code + "|" + string.Join(",", d.Fixed.Select(f => f.Key + "=" + f.Value))).ToList();
        Assert.Equal(keys.Count, keys.Distinct().Count());
    }

    [Fact]
    public void WrongNumberOfValues_IsRefused()
    {
        Assert.Throws<ArgumentException>(() => Notices.UsersHistoryOnly.Create());
        Assert.Throws<ArgumentException>(() => Notices.WatchlistUnreadable.Create("anna")); // needs a cause
    }

    [Fact]
    public void ParamValue_ContainingAPlaceholder_IsNotSubstitutedAgain()
    {
        var notice = Notices.WatchlistPrivate.Create("{count} und {user}");
        Assert.Equal("Merkliste von „{count} und {user}“ ist privat und wird nicht berücksichtigt.", notice.Message);
    }

    [Fact]
    public void ApiMd_ListsEveryEntry_WithParamsAndGermanText()
    {
        var rows = ApiMd().Split('\n')
            .Where(l => l.StartsWith("| `", StringComparison.Ordinal))
            .Select(l => l.TrimEnd('\r').Trim('|').Split('|').Select(c => c.Trim()).ToArray())
            .Where(c => c.Length == 5)
            .ToList();

        foreach (var def in Notices.All)
        {
            var variant = def.Fixed.Count == 0 ? "–" : string.Join(", ", def.Fixed.Select(f => $"`{f.Key}={f.Value}`"));
            var row = rows.SingleOrDefault(c => c[0] == $"`{def.Code}`" && c[1] == variant);
            Assert.True(row is not null, $"API.md has no table row for {def.Code} [{variant}]");
            foreach (var name in def.ParamNames)
                Assert.Contains($"`{name}`", row![2]);
            if (def.HasCause)
                Assert.Contains("`cause`", row![2]);
            Assert.True(row![4] == def.Template, $"API.md text of {def.Code} [{variant}] differs from the catalog: {row[4]}");
        }
    }

    [Fact]
    public void ApiMd_ListsEveryActionKey_AndTheSettingKey()
    {
        var md = ApiMd();
        foreach (var (key, label) in PlexActions.All)
            Assert.Contains($"| `{key}` | {label} |", md);
        Assert.Contains($"`{SettingLabels.PerUserState}`", md);
    }
}

public sealed class NoticeShapeTests
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    [Fact]
    public void Notice_RoundTripsThroughJson_WithCause()
    {
        var cause = Notices.PlexTvUnauthorized.Create(401, PlexActions.PlexTvReadUsers);
        var notice = Notices.PlexTvUsersUnavailable.WithCause(cause);

        var back = Notice.FromJson(notice.ToJson());

        Assert.NotNull(back);
        Assert.Equal("plex_tv_users_unavailable", back.Code);
        Assert.Equal(notice.Message, back.Message);
        Assert.Equal("plex_tv_unauthorized", back.Cause!.Code);
        Assert.Equal("401", back.Cause.Params["httpStatus"]);
        Assert.Equal("plextv_read_users", back.Cause.Params["action"]);
        Assert.Contains("Benutzerliste bei plex.tv abfragen", back.Message);
    }

    [Fact]
    public void Notice_JsonShape_IsCodeMessageParams_AndCauseOnlyWhenPresent()
    {
        using var plain = JsonDocument.Parse(JsonSerializer.Serialize(Notices.FilesNotMapped.Create(3), Web));
        Assert.Equal(["code", "message", "params"], plain.RootElement.EnumerateObject().Select(p => p.Name));
        Assert.Equal("3", plain.RootElement.GetProperty("params").GetProperty("count").GetString());

        using var nested = JsonDocument.Parse(JsonSerializer.Serialize(
            Notices.WatchlistUnreadable.WithCause(Notices.PlexTvWatchlistError.Create(), "anna"), Web));
        Assert.Equal(["code", "message", "params", "cause"], nested.RootElement.EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public void WarningList_FromOldRows_ComesOutAsNoticesWithoutCode()
    {
        var legacy = Notice.ListFromJson("""["Merkliste von „anna“ ist privat und wird nicht berücksichtigt.","zweiter Text"]""");

        Assert.Equal(2, legacy.Count);
        Assert.All(legacy, n =>
        {
            Assert.Null(n.Code);
            Assert.Empty(n.Params);
        });
        Assert.Equal("zweiter Text", legacy[1].Message);
    }

    [Fact]
    public void WarningList_MixedAndBroken_IsReadAsFarAsPossible()
    {
        var json = "[\"alt\"," + Notices.NoPlexGuid.Create().ToJson() + "]";
        var list = Notice.ListFromJson(json);
        Assert.Equal([null, "no_plex_guid"], list.Select(n => n.Code));

        Assert.Empty(Notice.ListFromJson("[]"));
        Assert.Empty(Notice.ListFromJson(""));
        Assert.Empty(Notice.ListFromJson("not json"));
        Assert.Empty(Notice.ListFromJson("""{"a":1}"""));
    }

    [Fact]
    public void ErrorBody_CarriesFieldParamsAndCause_OnlyWhenSet()
    {
        var plain = JsonSerializer.Serialize(new ApiErrorBody("x", "y"), Web);
        Assert.Equal("""{"code":"x","message":"y"}""", plain);

        var notice = Notices.PlexHistoryUnavailable.WithCause(new PlexRequestException(PlexFailureKind.Timeout, "http://plex:32400", null).ToNotice(PlexActions.ReadHistory));
        using var body = JsonDocument.Parse(JsonSerializer.Serialize(ApiErrors.BodyOf(notice, "plexUrl"), Web));
        Assert.Equal("plexUrl", body.RootElement.GetProperty("field").GetString());
        Assert.Equal("plex_history_unavailable", body.RootElement.GetProperty("code").GetString());
        var cause = body.RootElement.GetProperty("cause");
        Assert.Equal("plex_unreachable", cause.GetProperty("code").GetString());
        Assert.Equal("timeout", cause.GetProperty("params").GetProperty("kind").GetString());
        Assert.Equal("http://plex:32400", cause.GetProperty("params").GetProperty("origin").GetString());
        Assert.False(body.RootElement.TryGetProperty("params", out _)); // the wrapper itself has no values
    }

    [Theory]
    [InlineData(PlexFailureKind.Unreachable, null, "plex_unreachable", "unreachable")]
    [InlineData(PlexFailureKind.Timeout, null, "plex_unreachable", "timeout")]
    [InlineData(PlexFailureKind.HttpError, 500, "plex_unreachable", "httpError")]
    [InlineData(PlexFailureKind.InvalidResponse, null, "plex_unreachable", "badResponse")]
    [InlineData(PlexFailureKind.Unauthorized, 401, "plex_unauthorized", null)]
    public void PlexFailure_BecomesANoticeWithKindOriginAndAction(PlexFailureKind kind, int? status, string code, string? kindParam)
    {
        var notice = new PlexRequestException(kind, "http://192.168.1.10:32400", status).ToNotice(PlexAction.ReadLibrary("Filme"));

        Assert.Equal(code, notice.Code);
        Assert.Equal("http://192.168.1.10:32400", notice.Params["origin"]);
        Assert.Equal("read_library", notice.Params["action"]);
        Assert.Equal("Filme", notice.Params["library"]);
        Assert.Contains("Bibliothek „Filme“ lesen", notice.Message);
        if (kindParam is null)
            Assert.False(notice.Params.ContainsKey("kind"));
        else
            Assert.Equal(kindParam, notice.Params["kind"]);
        if (status is { } s)
            Assert.Equal(s.ToString(), notice.Params["httpStatus"]);
        else
            Assert.False(notice.Params.ContainsKey("httpStatus"));
    }

    [Fact]
    public void ApiException_FromPlexFailure_KeepsMessageCodeAndField()
    {
        var ex = new PlexRequestException(PlexFailureKind.Unauthorized, "http://plex", 401)
            .ToApiException(PlexActions.TestConnection, field: "plexToken");

        Assert.Equal("plex_unauthorized", ex.Code);
        Assert.Equal("plexToken", ex.Field);
        Assert.Equal(ex.Message, ex.Notice.Message);
        Assert.Equal("test_connection", ex.ToBody().Params!["action"]);
    }

    [Fact]
    public void PlexAccountState_PrefersTheNotice_AndFallsBackToTheOldText()
    {
        var a = new PlexAccount { AccountId = 7 };
        Assert.Null(a.StateNotice);

        a.StateError = "Alter Text ohne Code.";
        Assert.Null(a.StateNotice!.Code);
        Assert.Equal("Alter Text ohne Code.", a.StateNotice.Message);

        a.SetState(PlexAccountStateStatus.PinRequired, Notices.HomePinRequired.Create());
        Assert.Equal("home_pin_required", a.StateNotice!.Code);
        Assert.Equal(a.StateNotice.Message, a.StateError);

        a.SetState(PlexAccountStateStatus.Ok);
        Assert.Null(a.StateError);
        Assert.Null(a.StateNotice);
    }

    [Fact]
    public void PathMappingProblems_NameTheRuleAndTheLimit()
    {
        var notAbsolute = PathMappingService.Validate([new PathMappingRule { PlexPrefix = "/ok", LocalPrefix = "/ok" }, new PathMappingRule { PlexPrefix = "data", LocalPrefix = "/m" }]);
        Assert.Equal("invalid_path_mapping", notAbsolute!.Code);
        Assert.Equal("not_absolute", notAbsolute.Params["problem"]);
        Assert.Equal("1", notAbsolute.Params["index"]);
        Assert.Equal("data", notAbsolute.Params["plexPrefix"]);
        Assert.Contains("„data“ → „/m“", notAbsolute.Message);

        var root = PathMappingService.Validate([new PathMappingRule { PlexPrefix = "/data", LocalPrefix = "/" }]);
        Assert.Equal("root_not_allowed", root!.Params["problem"]);

        var tooMany = PathMappingService.Validate(Enumerable.Range(0, 51).Select(i => new PathMappingRule { PlexPrefix = "/a" + i, LocalPrefix = "/b" + i }).ToList());
        Assert.Equal("too_many", tooMany!.Params["problem"]);
        Assert.Equal("50", tooMany.Params["max"]);

        var tooLong = PathMappingService.Validate([new PathMappingRule { PlexPrefix = "/" + new string('a', 1001), LocalPrefix = "/m" }]);
        Assert.Equal("too_long", tooLong!.Params["problem"]);
        Assert.Equal("1000", tooLong.Params["max"]);
    }

    [Theory]
    [InlineData("", "empty")]
    [InlineData("ftp://x", "scheme")]
    [InlineData("http://u:p@x:32400", "parts")]
    [InlineData("http://x:32400/?a=1", "parts")]
    public void PlexUrlProblems_NameTheVariant(string url, string problem)
    {
        var notice = PlexUri.CheckServerUrl(url, out _);
        Assert.Equal("invalid_plex_url", notice!.Code);
        Assert.Equal(problem, notice.Params["problem"]);
        Assert.False(PlexUri.TryParseServerUrl(url, out _, out var error));
        Assert.Equal(notice.Message, error);
    }

    [Fact]
    public async Task DiscordFailures_CarryCodeAndParams()
    {
        static DiscordWebhookService Service(HttpResponseMessage? answer, Exception? error = null) =>
            new(new FakeHttpClientFactory(new RecordingHandler(_ => answer ?? throw error!)),
                Microsoft.Extensions.Logging.Abstractions.NullLogger<DiscordWebhookService>.Instance);
        const string url = "https://discord.com/api/webhooks/1/abc";
        var ct = TestContext.Current.CancellationToken;

        var notFound = await Service(new HttpResponseMessage(HttpStatusCode.NotFound)).SendScanNotificationAsync(url, 1, 1, null, "de", ct);
        Assert.False(notFound.Success);
        Assert.Equal("discord_http_error", notFound.Error!.Code);
        Assert.Equal("404", notFound.Error.Params["httpStatus"]);
        Assert.Contains("HTTP 404", notFound.Error.Message);

        var down = await Service(null, new HttpRequestException("boom")).SendScanNotificationAsync(url, 1, 1, null, "de", ct);
        Assert.Equal("discord_unreachable", down.Error!.Code);

        var invalid = await Service(new HttpResponseMessage(HttpStatusCode.OK)).SendScanNotificationAsync("http://evil.example/x", 1, 1, null, "de", ct);
        Assert.Equal("discord_webhook_invalid", invalid.Error!.Code);
    }

    [Fact]
    public async Task UpdateCheckFailure_CarriesCodeAndParams_AndKeepsTheGermanError()
    {
        var service = new UpdateCheckService(new FakeHttpClientFactory(new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError))),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<UpdateCheckService>.Instance);

        var result = await service.CheckAsync("v2026.11.3", "release", force: true, TestContext.Current.CancellationToken);

        Assert.Equal("update_github_http_error", result.ErrorNotice!.Code);
        Assert.Equal("500", result.ErrorNotice.Params["httpStatus"]);
        Assert.Equal(result.ErrorNotice.Message, result.Error);
        Assert.Contains("HTTP 500", result.Error);
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(result, Web));
        Assert.Equal(result.Error, json.RootElement.GetProperty("error").GetString());
        Assert.Equal("update_github_http_error", json.RootElement.GetProperty("errorNotice").GetProperty("code").GetString());
    }

    [Fact]
    public void RuleResult_KeepsReasonAndCode_AndAddsTheNotice()
    {
        var r = Services.Rules.CandidateRules.Evaluate(new Services.Rules.RuleInput
        {
            Now = DateTimeOffset.UtcNow,
            InactivityDays = 180,
            AddedAt = DateTimeOffset.UtcNow.AddDays(-400),
            Activities = [new Services.Rules.AccountActivity(7, "anna", true, false, DateTimeOffset.UtcNow.AddDays(-2).AddHours(-1), 1, false, "history")]
        });

        Assert.False(r.Qualifies);
        Assert.Equal("recently_watched", r.ReasonCode);
        Assert.Equal(r.Notice!.Message, r.Reason);
        Assert.Equal("viewed", r.Notice.Params["basis"]);
        Assert.Equal("2", r.Notice.Params["days"]);
        Assert.Equal("180", r.Notice.Params["threshold"]);
        Assert.Equal("Zuletzt vor 2 Tag(en) angesehen (Schwelle 180 Tage).", r.Reason);
    }

    [Fact]
    public void FileDeleteFailures_DescribeTheFirstFile_AndListAllInTheMessage()
    {
        var fs = new FakeFileSystem().WithFiles("/m/a.mkv", "/m/b.mkv");
        var plan = Services.Deletion.DeletionPlanner.Plan(["/p/a.mkv", "/p/b.mkv"],
            [new PathMappingRule { PlexPrefix = "/p", LocalPrefix = "/m" }], [], false, fs, StringComparison.Ordinal);
        Assert.True(plan.Ok);

        var exec = Services.Deletion.DeletionPlanner.Execute(plan.Plan!, new ThrowingFileSystem(fs));
        var notice = exec.ToNotice()!;

        Assert.Equal("file_delete_failed", notice.Code);
        Assert.Equal("permission", notice.Params["problem"]);
        Assert.Equal("/m/a.mkv", notice.Params["file"]);
        Assert.Equal("2", notice.Params["count"]);
        Assert.Contains("/m/a.mkv", notice.Message);
        Assert.Contains("/m/b.mkv", notice.Message);
        Assert.Equal(2, exec.Errors.Count);
    }

    private sealed class ThrowingFileSystem(FakeFileSystem inner) : Services.Deletion.IFileSystemOps
    {
        public bool FileExists(string path) => inner.FileExists(path);
        public bool DirectoryExists(string path) => inner.DirectoryExists(path);
        public IEnumerable<string> EnumerateFiles(string directory) => inner.EnumerateFiles(directory);
        public bool IsDirectoryEmpty(string directory) => inner.IsDirectoryEmpty(directory);
        public void DeleteFile(string path) => throw new UnauthorizedAccessException(path);
        public void DeleteEmptyDirectory(string directory) => inner.DeleteEmptyDirectory(directory);
    }
}

/// <summary>Per-item results of a deletion batch and the deletion log carry code, params and the nested cause.</summary>
public sealed class DeletionNoticeTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Skip_HasParams_AndTheLogRowKeepsTheStructuredForm()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.History["101"] = [FakePlexServer.Play("101", 1, 2)];

        var result = await h.DeleteAsync(id);

        var skip = Assert.Single(result.Skipped);
        Assert.Equal("recently_watched", skip.Code);
        Assert.Equal("viewed", skip.Params["basis"]);
        Assert.Equal("2", skip.Params["days"]);
        Assert.Equal("30", skip.Params["threshold"]);
        Assert.Null(skip.Cause);

        var log = Assert.Single(await h.LogsAsync());
        Assert.Equal("recently_watched", log.Reason);
        Assert.Equal(skip.Message, log.ErrorMessage);
        var notice = Notice.FromJson(log.NoticeJson)!;
        Assert.Equal("recently_watched", notice.Code);
        Assert.Equal("2", notice.Params["days"]);
    }

    [Fact]
    public async Task SuccessfulDeletion_HasNoNotice()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");

        await h.DeleteAsync(id);

        var log = Assert.Single(await h.LogsAsync());
        Assert.Null(log.NoticeJson);
        Assert.Null(log.ErrorMessage);
    }

    [Fact]
    public async Task ChangedItem_NamesBothSides()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddCandidateAsync("101", "Old", "plex://movie/101");
        h.Plex.Items[FakePlexServer.OwnerToken]["101"] = FakePlexServer.Movie("101", "Other", "plex://movie/999");

        var error = Assert.Single((await h.DeleteAsync(id)).Errors);

        Assert.Equal("plex_item_changed", error.Code);
        Assert.Equal("101", error.Params["ratingKey"]);
        Assert.Equal("Other", error.Params["nowTitle"]);
        Assert.Equal("movie", error.Params["nowType"]);
        Assert.Equal("Old", error.Params["scanTitle"]);
        Assert.Equal("true", error.Params["guidDiffers"]);
        Assert.Equal("plex://movie/999", error.Params["nowGuid"]);
        Assert.Equal("plex://movie/101", error.Params["scanGuid"]);
        Assert.Contains("jetzt „Other“ (Film, GUID plex://movie/999)", error.Message);
    }

    [Fact]
    public async Task ChangedTitleOnly_HasNoGuidParams()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddCandidateAsync("101", "Old", "plex://movie/101");
        h.Plex.Items[FakePlexServer.OwnerToken]["101"] = FakePlexServer.Movie("101", "Other", "plex://movie/101");

        var error = Assert.Single((await h.DeleteAsync(id)).Errors);

        Assert.False(error.Params.ContainsKey("guidDiffers"));
        Assert.False(error.Params.ContainsKey("nowGuid"));
    }

    [Fact]
    public async Task ExcludedLibrary_NamesTheLibrary_InBothVariants()
    {
        await using var h = await DeletionHarness.CreateAsync(s => s.ExcludedLibrariesJson = """["2"]""");
        var inSettings = await h.AddQualifyingMovieAsync("101", "Kinderfilm", section: "2");
        var moved = await h.AddCandidateAsync("102", "Old", "plex://movie/102", section: "1");
        h.Plex.Items[FakePlexServer.OwnerToken]["102"] = FakePlexServer.Movie("102", "Old", "plex://movie/102", section: "2");

        var result = await h.DeleteAsync(inSettings, moved);

        var first = result.Skipped.Single(s => s.CandidateId == inSettings);
        Assert.Equal("excluded_in_settings", first.Params["situation"]);
        Assert.Equal("Filme", first.Params["library"]);
        var second = result.Skipped.Single(s => s.CandidateId == moved);
        Assert.Equal("item_moved", second.Params["situation"]);
        Assert.Equal("2", second.Params["library"]);
    }

    [Fact]
    public async Task GoneItem_HasASituation()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddCandidateAsync("101", "Old", "plex://movie/101"); // nothing in Plex

        var skip = Assert.Single((await h.DeleteAsync(id)).Skipped);

        Assert.Equal("gone", skip.Code);
        Assert.Equal("missing", skip.Params["situation"]);
    }

    [Fact]
    public async Task FileSystemFailures_NamePathsAndCounts()
    {
        await using var h = await DeletionHarness.CreateAsync(s => s.DeletionMethod = DeletionMethods.FileSystem);
        var noMapping = await h.AddQualifyingMovieAsync("101", "Old");
        var first = (await h.DeleteAsync(noMapping)).Errors.Single();
        Assert.Equal("path_mapping_missing", first.Code);
        Assert.Empty(first.Params);

        await using var db = h.NewDb();
        (await db.Settings.SingleAsync(Ct)).PathMappingsJson = """[{"PlexPrefix":"/other","LocalPrefix":"/media"}]""";
        await db.SaveChangesAsync(Ct);
        var second = (await h.DeleteAsync(noMapping)).Errors.Single();
        Assert.Equal("path_not_mapped", second.Code);
        Assert.Equal("/data/movies/Old.mkv", second.Params["plexPath"]);

        (await db.Settings.SingleAsync(Ct)).PathMappingsJson = """[{"PlexPrefix":"/data","LocalPrefix":"/media"}]""";
        await db.SaveChangesAsync(Ct);
        var third = (await h.DeleteAsync(noMapping)).Errors.Single();
        Assert.Equal("file_not_found", third.Code);
        Assert.Equal("1", third.Params["count"]);
        Assert.Equal("/media/movies/Old.mkv", third.Params["path"]);
    }

    [Fact]
    public async Task PlexDeleteFailure_NestsThePlexCause()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.Override = r => r.Method == HttpMethod.Delete ? new HttpResponseMessage(HttpStatusCode.InternalServerError) : null;

        var error = Assert.Single((await h.DeleteAsync(id)).Errors);

        Assert.Equal("plex_delete_failed", error.Code);
        Assert.Equal("plex_unreachable", error.Cause!.Code);
        Assert.Equal("httpError", error.Cause.Params["kind"]);
        Assert.Equal("500", error.Cause.Params["httpStatus"]);
        Assert.Equal("delete_item", error.Cause.Params["action"]);
        Assert.Equal(error.Cause.Message, error.Message);
        var log = Notice.FromJson(Assert.Single(await h.LogsAsync()).NoticeJson)!;
        Assert.Equal("plex_unreachable", log.Cause!.Code);

        // Wire shape of a result entry: the notice fields next to candidateId and title.
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(error, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        Assert.Equal(["candidateId", "title", "code", "message", "params", "cause"], json.RootElement.EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public async Task ResultEntryWithoutCause_OmitsTheCauseProperty()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.History["101"] = [FakePlexServer.Play("101", 1, 2)];

        var result = await h.DeleteAsync(id);

        using var json = JsonDocument.Parse(JsonSerializer.Serialize(result, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        var skipped = json.RootElement.GetProperty("skipped")[0];
        Assert.Equal(["candidateId", "title", "code", "message", "params"], skipped.EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public async Task RecheckFailure_IsAPlexNotice_WithKindAndAction()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.Override = r => r.RequestUri!.AbsolutePath == "/library/metadata/101" && r.Method == HttpMethod.Get
            ? new HttpResponseMessage(HttpStatusCode.Unauthorized)
            : null;

        var error = Assert.Single((await h.DeleteAsync(id)).Errors);

        Assert.Equal("plex_unauthorized", error.Code);
        Assert.Equal("401", error.Params["httpStatus"]);
        Assert.Equal("recheck_item_before_delete", error.Params["action"]);
        Assert.Equal(FakePlexServer.Origin, error.Params["origin"]);
    }

    private static async Task<DeletionHarness> WithSharedUserAsync()
    {
        var h = await DeletionHarness.CreateAsync(s => s.PerUserStateEnabled = true);
        await using var db = h.NewDb();
        db.PlexAccounts.Add(new PlexAccount { AccountId = 7, Name = "anna", Kind = PlexAccountKinds.Shared, Included = true, PlexTvUserId = 555, ViewCount = 3 });
        await db.SaveChangesAsync(Ct);
        return h;
    }

    [Fact]
    public async Task UserStateUnreadable_PerItem_HasUserAndCause()
    {
        await using var h = await WithSharedUserAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.PlexTv = _ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""<MediaContainer><SharedServer userID="555" accessToken="ANNA-TOKEN" /></MediaContainer>""")
        };
        h.Plex.Override = r => r.Headers.GetValues("X-Plex-Token").Single() == "ANNA-TOKEN" ? new HttpResponseMessage(HttpStatusCode.InternalServerError) : null;

        var error = Assert.Single((await h.DeleteAsync(id)).Errors);

        Assert.Equal("user_state_unavailable", error.Code);
        Assert.Equal("item", error.Params["scope"]);
        Assert.Equal("anna", error.Params["user"]);
        Assert.Equal("plex_unreachable", error.Cause!.Code);
        Assert.Equal("check_user_state_before_delete", error.Cause.Params["action"]);
        Assert.Contains("„anna“", error.Message);
    }

    [Fact]
    public async Task UserStateUnreadable_ForTheWholeBatch_NamesTheUsers_AndKeepsTheDetailInTheMessage()
    {
        await using var h = await WithSharedUserAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.PlexTv = _ => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);

        var error = Assert.Single((await h.DeleteAsync(id)).Errors);

        Assert.Equal("user_state_unavailable", error.Code);
        Assert.Equal("batch", error.Params["scope"]);
        Assert.Equal("anna", error.Params["users"]);
        Assert.Contains("HTTP 503", error.Message); // the per-user error text stays in the German message

        // The same failure is stored on the user as a notice with code and params.
        await using var db = h.NewDb();
        var account = await db.PlexAccounts.SingleAsync(a => a.AccountId == 7, Ct);
        Assert.Equal("plex_shares_unreadable", account.StateNotice!.Code);
        Assert.Equal("plex_tv_http_error", account.StateNotice.Cause!.Code);
        Assert.Equal("503", account.StateNotice.Cause.Params["httpStatus"]);
        Assert.Equal("plextv_read_shares", account.StateNotice.Cause.Params["action"]);
        Assert.NotNull(account.StateNoticeJson);
    }

    [Fact]
    public async Task KeptWhileTheBatchRuns_IsTheKeptVariantOfWhitelisted()
    {
        await using var h = await DeletionHarness.CreateAsync();
        var id = await h.AddQualifyingMovieAsync("101", "Old");
        h.Plex.BeforeMetadata["101"] = () =>
        {
            using var db = h.NewDb();
            db.Candidates.Single(c => c.Id == id).Status = CandidateStatus.Kept;
            db.SaveChanges();
        };

        var skip = Assert.Single((await h.DeleteAsync(id)).Skipped);

        Assert.Equal("whitelisted", skip.Code);
        Assert.Equal("kept_during_batch", skip.Params["situation"]);
    }
}

/// <summary>What a scan reports: warnings with code and params, stored on the candidate as the structured form.</summary>
public sealed class ScanNoticeTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static HttpResponseMessage Xml(string xml, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(xml, System.Text.Encoding.UTF8, "application/xml") };

    private static async Task<(ScanSummary Summary, MediaCandidate Candidate)> ScanAsync(DeletionHarness h)
    {
        h.Plex.Override = r => r.RequestUri!.AbsolutePath switch
        {
            "/accounts" => RecordingHandler.Json("""{"MediaContainer":{"Account":[{"id":1,"name":"owner"},{"id":7,"name":"anna"}]}}"""),
            "/library/sections/1/label" => RecordingHandler.Json("""{"MediaContainer":{"Directory":[]}}"""),
            "/library/sections/1/all" => RecordingHandler.Json("{\"MediaContainer\":{\"size\":1,\"totalSize\":1,\"Metadata\":[" +
                FakePlexServer.Movie("101", "Old", "legacy://old").Replace("plex://", "legacy://") + "]}}"),
            _ => null
        };
        h.Plex.History[""] = [FakePlexServer.Play("55", 7, 400)];
        // plex.tv: the owner is known, the user list is refused (401); the owner's watchlist is empty.
        h.Plex.PlexTv = r => r.RequestUri!.AbsolutePath switch
        {
            "/api/v2/user" => Xml("""<user id="1" uuid="u1" username="owner" title="owner" />"""),
            "/api/users/" => Xml("<error/>", HttpStatusCode.Unauthorized),
            _ => Xml("""<MediaContainer size="0" totalSize="0" />""")
        };

        await using var db = h.NewDb();
        var factory = new FakeHttpClientFactory(h.Plex.Handler);
        var info = new AppInfo("v-test", "");
        var plex = new PlexClient(factory, info);
        var plexTv = new PlexTvClient(factory, info);
        var scanner = new ScannerService(db, plex, new PlexAccountService(db, plex, plexTv, h.Secrets,
                Microsoft.Extensions.Logging.Abstractions.NullLogger<PlexAccountService>.Instance),
            new WatchlistService(plexTv), new SettingsReader(h.Secrets), new DiscordWebhookService(factory,
                Microsoft.Extensions.Logging.Abstractions.NullLogger<DiscordWebhookService>.Instance),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<ScannerService>.Instance);
        var summary = await scanner.RunScanAsync(false, Ct);
        return (summary, await db.Candidates.AsNoTracking().SingleAsync(Ct));
    }

    [Fact]
    public async Task Scan_ReportsWarningsWithCodeParamsAndCause()
    {
        await using var h = await DeletionHarness.CreateAsync(s =>
        {
            s.WatchlistProtection = true;
            s.DeletionMethod = DeletionMethods.FileSystem;
        });

        var (summary, candidate) = await ScanAsync(h);

        Assert.Equal(1, summary.CandidateCount);
        using (var json = JsonDocument.Parse(JsonSerializer.Serialize(summary, new JsonSerializerOptions(JsonSerializerDefaults.Web))))
        {
            Assert.Equal(JsonValueKind.Null, json.RootElement.GetProperty("webhookError").ValueKind);
            Assert.Equal(JsonValueKind.Null, json.RootElement.GetProperty("webhookErrorNotice").ValueKind);
            var first = json.RootElement.GetProperty("warnings")[0];
            Assert.Equal("plex_tv_users_unavailable", first.GetProperty("code").GetString());
            Assert.Equal("plex_tv_unauthorized", first.GetProperty("cause").GetProperty("code").GetString());
        }
        var codes = summary.Warnings.Select(w => w.Code).ToList();
        Assert.Equal(["plex_tv_users_unavailable", "users_history_only_enable_setting", "watchlist_no_plex_account"], codes);

        var users = summary.Warnings[0];
        Assert.Equal("plex_tv_unauthorized", users.Cause!.Code);
        Assert.Equal("401", users.Cause.Params["httpStatus"]);
        Assert.Equal("plextv_read_users", users.Cause.Params["action"]);
        Assert.Contains("lehnt die Anmeldung ab", users.Message);

        var historyOnly = summary.Warnings[1];
        Assert.Equal("1", historyOnly.Params["count"]);
        Assert.Equal("perUserStateEnabled", historyOnly.Params["setting"]);
        Assert.Contains("„Eigenen Wiedergabestatus pro Benutzer lesen (plex.tv)“", historyOnly.Message);
        Assert.DoesNotContain("Ansehstand", historyOnly.Message);

        Assert.Equal("anna", summary.Warnings[2].Params["user"]);

        // The candidate keeps its own warnings in the structured form.
        var stored = Notice.ListFromJson(candidate.WarningsJson);
        Assert.Equal(["files_not_mapped", "no_plex_guid"], stored.Select(w => w.Code));
        Assert.Equal("1", stored[0].Params["count"]);
        Assert.StartsWith("[{", candidate.WarningsJson, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Scan_WithThePerUserSetting_DoesNotPointAtIt()
    {
        await using var h = await DeletionHarness.CreateAsync(s => s.PerUserStateEnabled = true);

        var (summary, _) = await ScanAsync(h);

        Assert.Contains(summary.Warnings, w => w.Code == "users_history_only");
        Assert.DoesNotContain(summary.Warnings, w => w.Code == "users_history_only_enable_setting");
    }

    [Fact]
    public async Task Scan_StoresStateNoticesOnTheUsers()
    {
        await using var h = await DeletionHarness.CreateAsync(s => s.PerUserStateEnabled = true);

        var (summary, _) = await ScanAsync(h);

        await using var db = h.NewDb();
        var anna = await db.PlexAccounts.SingleAsync(a => a.AccountId == 7, Ct);
        Assert.Equal(PlexAccountStateStatus.Error, anna.StateStatus);
        Assert.Equal("plex_user_no_tv_account", anna.StateNotice!.Code);
        Assert.Equal(anna.StateError, anna.StateNotice.Message);

        // The warning about her state nests the same notice as its cause.
        var warning = Assert.Single(summary.Warnings, w => w.Code == "user_state_unreadable");
        Assert.Equal("anna", warning.Params["user"]);
        Assert.Equal("7", warning.Params["accountId"]);
        Assert.Equal("plex_user_no_tv_account", warning.Cause!.Code);
    }
}

/// <summary>The API shapes: lists of notices, old rows without codes, and the request field of validation errors.</summary>
public sealed class NoticeApiTests
{
    private static async Task<JsonElement> Ok(Task<HttpResponseMessage> res) => await TestSession.EnsureAsync(await res, HttpStatusCode.OK);

    private static async Task<JsonElement> Error(Task<HttpResponseMessage> res, HttpStatusCode status, string code, string? field)
    {
        var body = await TestSession.ExpectErrorAsync(await res, status, code);
        if (field is null)
            Assert.False(body.TryGetProperty("field", out _), $"{code} should carry no field");
        else
            Assert.Equal(field, body.GetProperty("field").GetString());
        return body;
    }

    [Fact]
    public async Task Candidates_ListWarningsAsNotices_AndOldRowsStayReadable()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.WithDbAsync(async db =>
        {
            MediaCandidate Row(string key, string warnings) => new()
            {
                PlexRatingKey = key, Title = "T" + key, Status = CandidateStatus.Pending, AddedAt = DateTimeOffset.UtcNow,
                DetectedAt = DateTimeOffset.UtcNow, WarningsJson = warnings, FileSizeBytes = int.Parse(key)
            };
            db.Candidates.AddRange(
                Row("2", """["Merkliste von „anna“ ist privat und wird nicht berücksichtigt."]"""),
                Row("1", Notice.ListToJson([Notices.FilesNotMapped.Create(3), Notices.NoPlexGuid.Create()])));
            await db.SaveChangesAsync(Ct);
            return 0;
        });

        var list = await Ok(admin.GetAsync("/api/candidates"));

        var old = list[0].GetProperty("warnings");
        Assert.Equal(1, old.GetArrayLength());
        Assert.Equal(JsonValueKind.Null, old[0].GetProperty("code").ValueKind);
        Assert.Equal("Merkliste von „anna“ ist privat und wird nicht berücksichtigt.", old[0].GetProperty("message").GetString());
        Assert.Equal(0, old[0].GetProperty("params").EnumerateObject().Count());

        var fresh = list[1].GetProperty("warnings");
        Assert.Equal("files_not_mapped", fresh[0].GetProperty("code").GetString());
        Assert.Equal("3", fresh[0].GetProperty("params").GetProperty("count").GetString());
        Assert.Equal("3 Datei(en) ohne passende Pfad-Zuordnung; Löschen über das Dateisystem würde abgelehnt.", fresh[0].GetProperty("message").GetString());
        Assert.Equal("no_plex_guid", fresh[1].GetProperty("code").GetString());
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task PlexUsers_ReturnStateNotice_AndOldRowsHaveOnlyTheMessage()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.WithDbAsync(async db =>
        {
            db.PlexAccounts.Add(new PlexAccount { AccountId = 1, Name = "owner", Kind = PlexAccountKinds.Owner });
            var old = new PlexAccount { AccountId = 7, Name = "anna", Kind = PlexAccountKinds.Shared, ViewCount = 1 };
            old.StateStatus = PlexAccountStateStatus.Error;
            old.StateError = "Alter Fehlertext aus einer früheren Version.";
            db.PlexAccounts.Add(old);
            var fresh = new PlexAccount { AccountId = 8, Name = "bob", Kind = PlexAccountKinds.Home, ViewCount = 1 };
            fresh.SetState(PlexAccountStateStatus.PinRequired, Notices.HomePinRequired.Create());
            db.PlexAccounts.Add(fresh);
            await db.SaveChangesAsync(Ct);
            return 0;
        });

        var users = await Ok(admin.GetAsync("/api/plex-users"));

        var byId = users.EnumerateArray().ToDictionary(u => u.GetProperty("accountId").GetInt32());
        Assert.Equal(JsonValueKind.Null, byId[1].GetProperty("stateNotice").ValueKind);
        Assert.Equal("Alter Fehlertext aus einer früheren Version.", byId[7].GetProperty("stateError").GetString());
        Assert.Equal(JsonValueKind.Null, byId[7].GetProperty("stateNotice").GetProperty("code").ValueKind);
        Assert.Equal("Alter Fehlertext aus einer früheren Version.", byId[7].GetProperty("stateNotice").GetProperty("message").GetString());
        Assert.Equal("home_pin_required", byId[8].GetProperty("stateNotice").GetProperty("code").GetString());
        Assert.Equal(byId[8].GetProperty("stateError").GetString(), byId[8].GetProperty("stateNotice").GetProperty("message").GetString());
    }

    [Fact]
    public async Task Logs_ReturnNotice_AndOldRowsKeepReasonAndMessage()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.WithDbAsync(async db =>
        {
            DeletionLog Row(string key, string? noticeJson) => new()
            {
                PlexRatingKey = key, Title = "T" + key, Outcome = DeletionOutcomes.Skipped, Method = "plex", Reason = "recently_watched",
                ErrorMessage = "Zuletzt vor 2 Tag(en) angesehen (Schwelle 180 Tage).", ExecutedAt = DateTimeOffset.UtcNow, NoticeJson = noticeJson
            };
            db.DeletionLogs.AddRange(Row("1", null), Row("2", Notices.RecentlyViewed.Create(2, 180).ToJson()));
            await db.SaveChangesAsync(Ct);
            return 0;
        });

        var logs = await Ok(admin.GetAsync("/api/logs"));

        var fresh = logs[0]; // newest first
        Assert.Equal("2", fresh.GetProperty("notice").GetProperty("params").GetProperty("days").GetString());
        Assert.Equal("viewed", fresh.GetProperty("notice").GetProperty("params").GetProperty("basis").GetString());
        var old = logs[1];
        Assert.Equal(JsonValueKind.Null, old.GetProperty("notice").ValueKind);
        Assert.Equal("recently_watched", old.GetProperty("reason").GetString());
        Assert.Equal("Zuletzt vor 2 Tag(en) angesehen (Schwelle 180 Tage).", old.GetProperty("errorMessage").GetString());
        Assert.False(old.TryGetProperty("noticeJson", out _));
    }

    [Fact]
    public async Task Whitelist_DefaultReasonHasANotice_AndTypedReasonsDoNot()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await app.WithDbAsync(async db =>
        {
            db.Candidates.AddRange(
                new MediaCandidate { PlexRatingKey = "1", Title = "A", Status = CandidateStatus.Pending, AddedAt = DateTimeOffset.UtcNow, DetectedAt = DateTimeOffset.UtcNow },
                new MediaCandidate { PlexRatingKey = "2", Title = "B", Status = CandidateStatus.Pending, AddedAt = DateTimeOffset.UtcNow, DetectedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync(Ct);
            return 0;
        });
        var ids = await app.WithDbAsync(db => db.Candidates.OrderBy(c => c.Id).Select(c => c.Id).ToListAsync(Ct));
        await Ok(admin.PostAsync($"/api/candidates/{ids[0]}/keep", new { }));
        await Ok(admin.PostAsync($"/api/candidates/{ids[1]}/keep", new { reason = "Lieblingsfilm" }));

        var list = await Ok(admin.GetAsync("/api/whitelist"));

        var typed = list[0];
        var manual = list[1];
        Assert.Equal("Lieblingsfilm", typed.GetProperty("reason").GetString());
        Assert.Equal(JsonValueKind.Null, typed.GetProperty("reasonNotice").ValueKind);
        Assert.Equal("Manuell geschützt", manual.GetProperty("reason").GetString());
        Assert.Equal("manual_protection", manual.GetProperty("reasonNotice").GetProperty("code").GetString());
    }

    // ------------------------------------------------------------ field names of validation errors

    [Fact]
    public async Task Setup_ErrorsNameTheirField()
    {
        await using var app = new AppFactory();
        var s = app.Session();
        var code = app.ReadSetupCode();

        await Error(s.PostAsync("/api/auth/setup", new { setupCode = "AAAA-BBBB-CCCC", userName = "admin", password = TestPasswords.Admin }),
            HttpStatusCode.Forbidden, "invalid_setup_code", "setupCode");
        var badName = await Error(s.PostAsync("/api/auth/setup", new { setupCode = code, userName = "a b", password = TestPasswords.Admin }),
            HttpStatusCode.BadRequest, "invalid_user_name", "userName");
        Assert.Equal("3", badName.GetProperty("params").GetProperty("min").GetString());
        Assert.Equal("32", badName.GetProperty("params").GetProperty("max").GetString());
        var reserved = await Error(s.PostAsync("/api/auth/setup", new { setupCode = code, userName = "System", password = TestPasswords.Admin }),
            HttpStatusCode.BadRequest, "user_name_reserved", "userName");
        Assert.Equal("System", reserved.GetProperty("params").GetProperty("userName").GetString());
        var tooShort = await Error(s.PostAsync("/api/auth/setup", new { setupCode = code, userName = "admin", password = "kurz1" }),
            HttpStatusCode.BadRequest, "password_too_short", "password");
        Assert.Equal("10", tooShort.GetProperty("params").GetProperty("min").GetString());
        await Error(s.PostAsync("/api/auth/setup", new { setupCode = code, userName = "admin", password = "nurbuchstaben" }),
            HttpStatusCode.BadRequest, "password_needs_digit", "password");
        await Error(s.PostAsync("/api/auth/setup", new { setupCode = code, userName = "admin", password = "1234567890" }),
            HttpStatusCode.BadRequest, "password_needs_letter", "password");
    }

    [Fact]
    public async Task AdminUserEndpoints_ErrorsNameTheirField()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        var adminId = await app.WithDbAsync(db => db.Users.Select(u => u.Id).SingleAsync(Ct));

        await Error(admin.PostAsync("/api/admin/users", new { userName = "x", role = "viewer", initialPassword = TestPasswords.Initial }),
            HttpStatusCode.BadRequest, "invalid_user_name", "userName");
        await Error(admin.PostAsync("/api/admin/users", new { userName = "anna", role = "boss", initialPassword = TestPasswords.Initial }),
            HttpStatusCode.BadRequest, "invalid_role", "role");
        await Error(admin.PostAsync("/api/admin/users", new { userName = "anna", role = "viewer", initialPassword = "kurz1" }),
            HttpStatusCode.BadRequest, "password_too_short", "initialPassword");
        await Ok(admin.PostAsync("/api/admin/users", new { userName = "anna", role = "viewer", initialPassword = TestPasswords.Initial }));
        var taken = await Error(admin.PostAsync("/api/admin/users", new { userName = "ANNA", role = "viewer", initialPassword = TestPasswords.Initial }),
            HttpStatusCode.Conflict, "user_name_taken", "userName");
        Assert.Equal("ANNA", taken.GetProperty("params").GetProperty("userName").GetString());

        var annaId = await app.WithDbAsync(db => db.Users.Where(u => u.UserName == "anna").Select(u => u.Id).SingleAsync(Ct));
        await Error(admin.PostAsync($"/api/admin/users/{annaId}/reset-password", new { newPassword = "kurz1" }),
            HttpStatusCode.BadRequest, "password_too_short", "newPassword");
        await Error(admin.PutAsync($"/api/admin/users/{annaId}", new { role = "boss" }), HttpStatusCode.BadRequest, "invalid_role", "role");
        await Error(admin.PutAsync($"/api/admin/users/{adminId}", new { role = "viewer" }), HttpStatusCode.Conflict, "cannot_demote_self", "role");
        await Error(admin.PutAsync($"/api/admin/users/{adminId}", new { disabled = true }), HttpStatusCode.Conflict, "cannot_disable_self", "disabled");
        var gone = await Error(admin.PostAsync("/api/admin/users/999/reset-password", new { newPassword = TestPasswords.User }),
            HttpStatusCode.NotFound, "user_not_found", null);
        Assert.Equal("999", gone.GetProperty("params").GetProperty("id").GetString());

        await Error(admin.PutAsync("/api/admin/security", new { }), HttpStatusCode.BadRequest, "invalid_request", "enforce2Fa");
        await Error(admin.GetAsync("/api/admin/activity?actor=other"), HttpStatusCode.BadRequest, "invalid_request", "actor");
        await Error(admin.GetAsync("/api/admin/activity?userName=" + new string('a', 65)), HttpStatusCode.BadRequest, "invalid_request", "userName");
        await Error(admin.GetAsync("/api/admin/activity?action=" + new string('a', 65)), HttpStatusCode.BadRequest, "invalid_request", "action");
    }

    [Fact]
    public async Task OwnAccountEndpoints_ErrorsNameTheirField()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();

        await Error(admin.PostAsync("/api/account/password", new { currentPassword = "falsch", newPassword = TestPasswords.User }),
            HttpStatusCode.BadRequest, "invalid_current_password", "currentPassword");
        await Error(admin.PostAsync("/api/account/password", new { currentPassword = TestPasswords.Admin, newPassword = "kurz1" }),
            HttpStatusCode.BadRequest, "password_too_short", "newPassword");
        await Error(admin.PostAsync("/api/account/password", new { currentPassword = TestPasswords.Admin, newPassword = TestPasswords.Admin }),
            HttpStatusCode.BadRequest, "password_unchanged", "newPassword");
        await Error(admin.PutAsync("/api/account/preferences", new { language = "fr" }), HttpStatusCode.BadRequest, "invalid_language", "language");
        await Error(admin.PutAsync("/api/account/preferences", new { theme = "blue" }), HttpStatusCode.BadRequest, "invalid_theme", "theme");

    }

    [Fact]
    public async Task TwoFactorEndpoints_ErrorsNameTheirField()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();

        // Wrong code on confirm, then password and code on disable and at the second sign-in step. The sign-in steps
        // come from another network, so their failures do not add up with the ones above to a lockout.
        var setup = await Ok(admin.PostAsync("/api/account/2fa/setup"));
        await Error(admin.PostAsync("/api/account/2fa/confirm", new { code = "000000" }), HttpStatusCode.BadRequest, "invalid_two_factor_code", "code");
        var secret = setup.GetProperty("secret").GetString()!;
        await Ok(admin.PostAsync("/api/account/2fa/confirm", new { code = TotpTestCodes.Now(secret) }));
        await Error(admin.PostAsync("/api/account/2fa/disable", new { password = "falsch", code = "000000" }),
            HttpStatusCode.BadRequest, "invalid_current_password", "password");
        await Error(admin.PostAsync("/api/account/2fa/disable", new { password = TestPasswords.Admin, code = "000000" }),
            HttpStatusCode.BadRequest, "invalid_two_factor_code", "code");
        await Error(admin.PostAsync("/api/account/2fa/recovery-codes", new { password = "falsch" }),
            HttpStatusCode.BadRequest, "invalid_current_password", "password");

        var second = app.Session();
        second.ClientIp = "10.0.0.2";
        await Ok(second.PostAsync("/api/auth/login", new { userName = "admin", password = TestPasswords.Admin }));
        await Error(second.PostAsync("/api/auth/login/2fa", new { code = "000000" }), HttpStatusCode.Unauthorized, "invalid_two_factor_code", "code");
        await Error(second.PostAsync("/api/auth/login/2fa", new { recoveryCode = "AAAAA-BBBBB" }), HttpStatusCode.Unauthorized, "invalid_recovery_code", "recoveryCode");
    }

    [Fact]
    public async Task Settings_ErrorsNameTheirField_AndPathMappingsNameTheRule()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        object Body(Action<Dictionary<string, object?>> change)
        {
            var b = new Dictionary<string, object?>
            {
                ["plexUrl"] = null, ["plexToken"] = "", ["inactivityDays"] = 120, ["scanIntervalDays"] = 7, ["dryRun"] = true,
                ["autoDeleteOnScan"] = false, ["deleteEmptyFolders"] = true
            };
            change(b);
            return b;
        }

        var days = await Error(admin.PutAsync("/api/settings", Body(b => b["inactivityDays"] = 0)), HttpStatusCode.BadRequest, "invalid_inactivity_days", "inactivityDays");
        Assert.Equal("3650", days.GetProperty("params").GetProperty("max").GetString());
        await Error(admin.PutAsync("/api/settings", Body(b => b["scanIntervalDays"] = 999)), HttpStatusCode.BadRequest, "invalid_scan_interval", "scanIntervalDays");
        var url = await Error(admin.PutAsync("/api/settings", Body(b => b["plexUrl"] = "ftp://x")), HttpStatusCode.BadRequest, "invalid_plex_url", "plexUrl");
        Assert.Equal("scheme", url.GetProperty("params").GetProperty("problem").GetString());
        await Error(admin.PutAsync("/api/settings", Body(b => b["plexToken"] = new string('x', 201))), HttpStatusCode.BadRequest, "invalid_plex_token", "plexToken");
        await Error(admin.PutAsync("/api/settings", Body(b => b["appPublicUrl"] = "tower")), HttpStatusCode.BadRequest, "invalid_public_url", "appPublicUrl");
        await Error(admin.PutAsync("/api/settings", Body(b => b["discordWebhookUrl"] = "https://example.com/x")), HttpStatusCode.BadRequest, "invalid_discord_webhook", "discordWebhookUrl");
        await Error(admin.PutAsync("/api/settings", Body(b => b["excludedLibraries"] = new[] { new string('1', 51) })), HttpStatusCode.BadRequest, "invalid_excluded_libraries", "excludedLibraries");
        await Error(admin.PutAsync("/api/settings", Body(b => b["deletionMethod"] = "x")), HttpStatusCode.BadRequest, "invalid_deletion_method", "deletionMethod");
        await Error(admin.PutAsync("/api/settings", Body(b => b["protectionRule"] = "x")), HttpStatusCode.BadRequest, "invalid_protection_rule", "protectionRule");
        await Error(admin.PutAsync("/api/settings", Body(b => b["notificationLanguage"] = "fr")), HttpStatusCode.BadRequest, "invalid_notification_language", "notificationLanguage");

        var mapping = await Error(
            admin.PutAsync("/api/settings", Body(b => b["pathMappings"] = new[] { new { plexPrefix = "/a", localPrefix = "/b" }, new { plexPrefix = "data", localPrefix = "/m" } })),
            HttpStatusCode.BadRequest, "invalid_path_mapping", "pathMappings");
        Assert.Equal("not_absolute", mapping.GetProperty("params").GetProperty("problem").GetString());
        Assert.Equal("1", mapping.GetProperty("params").GetProperty("index").GetString());
        Assert.Equal("data", mapping.GetProperty("params").GetProperty("plexPrefix").GetString());
    }

    [Fact]
    public async Task ConnectionAndWebhookTests_ErrorsNameTheirField()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();
        await Ok(admin.PutAsync("/api/settings", new
        {
            plexUrl = "http://192.0.2.10:32400", plexToken = "OWNER-TOKEN", inactivityDays = 120, scanIntervalDays = 7,
            dryRun = true, autoDeleteOnScan = false, deleteEmptyFolders = true
        }));

        await Error(admin.PostAsync("/api/settings/test-plex", new { plexUrl = "http://192.0.2.99:32400", plexToken = "" }),
            HttpStatusCode.BadRequest, "plex_token_required", "plexToken");
        await Error(admin.PostAsync("/api/settings/test-plex", new { plexUrl = "ftp://x", plexToken = "T" }),
            HttpStatusCode.BadRequest, "invalid_plex_url", "plexUrl");
        var unreachable = await Error(admin.PostAsync("/api/settings/test-plex", new { plexUrl = "http://127.0.0.1:9", plexToken = "abc" }),
            HttpStatusCode.BadGateway, "plex_unreachable", "plexUrl");
        Assert.Equal("unreachable", unreachable.GetProperty("params").GetProperty("kind").GetString());
        Assert.Equal("test_connection", unreachable.GetProperty("params").GetProperty("action").GetString());
        Assert.Equal("http://127.0.0.1:9", unreachable.GetProperty("params").GetProperty("origin").GetString());

        await Error(admin.PostAsync("/api/settings/test-webhook", new { discordWebhookUrl = "" }),
            HttpStatusCode.BadRequest, "discord_webhook_missing", "discordWebhookUrl");
        var failed = await Error(admin.PostAsync("/api/settings/test-webhook", new { discordWebhookUrl = "http://evil.example/x" }),
            HttpStatusCode.BadRequest, "discord_webhook_failed", "discordWebhookUrl");
        Assert.Equal("discord_webhook_invalid", failed.GetProperty("cause").GetProperty("code").GetString());
    }

    [Fact]
    public async Task CandidateAndPlexUserEndpoints_ErrorsNameTheirField()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();

        await Error(admin.PostAsync("/api/candidates/delete", new { candidateIds = Array.Empty<int>() }), HttpStatusCode.BadRequest, "no_selection", "candidateIds");
        var many = await Error(admin.PostAsync("/api/candidates/delete", new { candidateIds = Enumerable.Range(1, 1001).ToArray() }),
            HttpStatusCode.BadRequest, "too_many_items", "candidateIds");
        Assert.Equal("1000", many.GetProperty("params").GetProperty("max").GetString());

        var missing = await Error(admin.PostAsync("/api/candidates/999/keep", new { }), HttpStatusCode.NotFound, "candidate_not_found", null);
        Assert.Equal("999", missing.GetProperty("params").GetProperty("id").GetString());

        await app.WithDbAsync(async db =>
        {
            db.Candidates.Add(new MediaCandidate { PlexRatingKey = "1", Title = "A", Status = CandidateStatus.Pending, AddedAt = DateTimeOffset.UtcNow, DetectedAt = DateTimeOffset.UtcNow });
            db.PlexAccounts.AddRange(new PlexAccount { AccountId = 1, Name = "owner", Kind = PlexAccountKinds.Owner },
                new PlexAccount { AccountId = 8, Name = "bob", Kind = PlexAccountKinds.Home });
            await db.SaveChangesAsync(Ct);
            return 0;
        });
        var id = await app.WithDbAsync(db => db.Candidates.Select(c => c.Id).SingleAsync(Ct));
        var tooLong = await Error(admin.PostAsync($"/api/candidates/{id}/keep", new { reason = new string('x', 201) }), HttpStatusCode.BadRequest, "reason_too_long", "reason");
        Assert.Equal("200", tooLong.GetProperty("params").GetProperty("max").GetString());

        await Error(admin.PutAsync("/api/plex-users/8", new { pin = "12" }), HttpStatusCode.BadRequest, "invalid_pin", "pin");
        await Error(admin.PutAsync("/api/plex-users/1", new { pin = "1234" }), HttpStatusCode.BadRequest, "pin_not_applicable", "pin");
        var unknown = await Error(admin.PutAsync("/api/plex-users/55", new { included = false }), HttpStatusCode.NotFound, "plex_user_not_found", null);
        Assert.Equal("55", unknown.GetProperty("params").GetProperty("accountId").GetString());
    }

    [Fact]
    public async Task RequestTooLarge_AndHostNotAllowed_CarryTheirValues()
    {
        await using var app = new AppFactory();
        var admin = await app.SetupAdminAsync();

        // A real Content-Length over the limit (the in-memory server does not enforce Kestrel's own limit).
        var tooBig = await app.Session().Client.PutAsync("/api/settings", new StringContent(new string('x', 70_000), System.Text.Encoding.UTF8, "application/json"), Ct);
        var big = await TestSession.ExpectErrorAsync(tooBig, HttpStatusCode.RequestEntityTooLarge, "request_too_large");
        Assert.Equal("64", big.GetProperty("params").GetProperty("maxKb").GetString());

        using var req = new HttpRequestMessage(HttpMethod.Get, "/api/health");
        req.Headers.Host = "evil.example.com";
        var res = await app.Session().Client.SendAsync(req, Ct);
        var host = await TestSession.ExpectErrorAsync(res, HttpStatusCode.BadRequest, "host_not_allowed");
        Assert.Equal("evil.example.com", host.GetProperty("params").GetProperty("host").GetString());
        Assert.Equal("ALLOWED_HOSTS", host.GetProperty("params").GetProperty("envVar").GetString());
    }

    [Fact]
    public async Task AccountLocked_CarriesTheMinutes()
    {
        await using var app = new AppFactory(configureAuth: o => { });
        await app.SetupAdminAsync();
        var s = app.Session();
        for (var i = 0; i < 5; i++)
            await s.PostAsync("/api/auth/login", new { userName = "admin", password = "falsch-falsch-1" });

        var locked = await TestSession.ExpectErrorAsync(await s.PostAsync("/api/auth/login", new { userName = "admin", password = TestPasswords.Admin }),
            HttpStatusCode.Forbidden, "account_locked");

        var minutes = int.Parse(locked.GetProperty("params").GetProperty("minutes").GetString()!);
        Assert.InRange(minutes, 1, 15);
        Assert.Contains($"{minutes} Minute(n)", locked.GetProperty("message").GetString());
    }
}
