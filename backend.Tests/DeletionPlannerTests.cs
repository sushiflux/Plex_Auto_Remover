using PlexAutoRemover.Models;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Deletion;

namespace PlexAutoRemover.Tests;

public class DeletionPlannerTests
{
    private static readonly List<PathMappingRule> Rules =
    [
        new() { PlexPrefix = "/data/tv", LocalPrefix = "/media/tv" },
        new() { PlexPrefix = "/data/movies", LocalPrefix = "/media/movies" }
    ];

    private static PlanResult Plan(FakeFileSystem fs, IReadOnlyList<string> parts, IReadOnlyList<string>? locations = null, bool prune = true, IReadOnlyList<PathMappingRule>? rules = null) =>
        DeletionPlanner.Plan(parts, rules ?? Rules, locations ?? ["/data/tv", "/data/movies"], prune, fs, StringComparison.Ordinal);

    [Fact]
    public void SeasonLayout_PrunesSeasonAndShowFolder_ButNeverLibraryRoot()
    {
        var fs = new FakeFileSystem().WithFiles(
            "/media/tv/Show/Season 01/Show - S01E01.mkv",
            "/media/tv/Show/Season 01/Show - S01E02.mkv",
            "/media/tv/Other Show/Season 01/Other - S01E01.mkv");

        var result = Plan(fs, ["/data/tv/Show/Season 01/Show - S01E01.mkv", "/data/tv/Show/Season 01/Show - S01E02.mkv"]);

        Assert.True(result.Ok);
        Assert.Equal(["/media/tv/Show/Season 01", "/media/tv/Show"], result.Plan!.FoldersToPrune);

        var exec = DeletionPlanner.Execute(result.Plan, fs);
        Assert.Empty(exec.Errors);
        Assert.False(fs.HasDir("/media/tv/Show"));
        Assert.True(fs.HasDir("/media/tv"));
        Assert.True(fs.HasFile("/media/tv/Other Show/Season 01/Other - S01E01.mkv"));
    }

    [Fact]
    public void NoSeasonLayout_OnlyShowFolderIsPruned_NotTheLibrary()
    {
        // Show/Episode.mkv without season folders: the old "two folders up" rule would have hit /media/tv itself.
        var fs = new FakeFileSystem().WithFiles(
            "/media/tv/Show/Show - S01E01.mkv",
            "/media/tv/Another/Another - S01E01.mkv");

        var result = Plan(fs, ["/data/tv/Show/Show - S01E01.mkv"]);
        Assert.Equal(["/media/tv/Show"], result.Plan!.FoldersToPrune);

        DeletionPlanner.Execute(result.Plan, fs);
        Assert.True(fs.HasDir("/media/tv"));
        Assert.True(fs.HasFile("/media/tv/Another/Another - S01E01.mkv"));
    }

    [Fact]
    public void FilesDirectlyInLibraryRoot_NoFolderIsPruned()
    {
        var fs = new FakeFileSystem().WithFiles("/media/movies/Film (2020).mkv");
        var result = Plan(fs, ["/data/movies/Film (2020).mkv"]);
        Assert.Empty(result.Plan!.FoldersToPrune);
    }

    [Fact]
    public void MappingRoot_IsProtected_EvenWhenLibraryLocationIsUnknown()
    {
        var fs = new FakeFileSystem().WithFiles("/media/movies/Film/Film.mkv");
        var result = Plan(fs, ["/data/movies/Film/Film.mkv"], locations: []);
        Assert.Equal(["/media/movies/Film"], result.Plan!.FoldersToPrune);
    }

    [Fact]
    public void LibraryLocationBelowMappingRoot_IsProtected()
    {
        var rules = new List<PathMappingRule> { new() { PlexPrefix = "/data", LocalPrefix = "/media" } };
        var fs = new FakeFileSystem().WithFiles("/media/movies/Film/Film.mkv");
        var result = Plan(fs, ["/data/movies/Film/Film.mkv"], locations: ["/data/movies"], rules: rules);
        Assert.Equal(["/media/movies/Film"], result.Plan!.FoldersToPrune);
    }

    [Fact]
    public void FolderContainingALibraryLocation_IsNeverPruned()
    {
        var rules = new List<PathMappingRule> { new() { PlexPrefix = "/data", LocalPrefix = "/media" } };
        var fs = new FakeFileSystem().WithFiles("/media/stuff/Film.mkv");
        // A library lives below /media/stuff/lib; /media/stuff must stay even if it looked empty.
        var result = Plan(fs, ["/data/stuff/Film.mkv"], locations: ["/data/stuff/lib"], rules: rules);
        Assert.Empty(result.Plan!.FoldersToPrune);
    }

    [Fact]
    public void Sidecars_WithSameBaseName_AreDeleted_OthersStay()
    {
        var fs = new FakeFileSystem().WithFiles(
            "/media/movies/Film (2020)/Film (2020).mkv",
            "/media/movies/Film (2020)/Film (2020).de.srt",
            "/media/movies/Film (2020)/Film (2020).nfo",
            "/media/movies/Film (2020)/Film (2020).forced.en.ass",
            "/media/movies/Film (2020)/poster.jpg",
            "/media/movies/Film (2020)/Film (2020) - Trailer.mp4",
            "/media/movies/Film (2020)/Film (2020).sample.mkv");

        var result = Plan(fs, ["/data/movies/Film (2020)/Film (2020).mkv"]);
        var sidecars = result.Plan!.SidecarFiles.Order().ToList();
        Assert.Equal([
            "/media/movies/Film (2020)/Film (2020).de.srt",
            "/media/movies/Film (2020)/Film (2020).forced.en.ass",
            "/media/movies/Film (2020)/Film (2020).nfo"], sidecars);

        DeletionPlanner.Execute(result.Plan, fs);
        Assert.True(fs.HasFile("/media/movies/Film (2020)/poster.jpg"));
        Assert.True(fs.HasFile("/media/movies/Film (2020)/Film (2020).sample.mkv"));
        Assert.True(fs.HasDir("/media/movies/Film (2020)")); // not empty, so kept
    }

    [Fact]
    public void SidecarsOfAnotherVideoWithALongerName_InTheSameFolder_Stay()
    {
        var fs = new FakeFileSystem().WithFiles(
            "/media/movies/Cars.mkv",
            "/media/movies/Cars.de.srt",
            "/media/movies/Cars.nfo",
            "/media/movies/Cars.2.mkv",
            "/media/movies/Cars.2.de.srt",
            "/media/movies/Cars.2.nfo");

        var result = Plan(fs, ["/data/movies/Cars.mkv"]);

        Assert.Equal(["/media/movies/Cars.de.srt", "/media/movies/Cars.nfo"], result.Plan!.SidecarFiles.Order().ToList());
        DeletionPlanner.Execute(result.Plan, fs);
        Assert.True(fs.HasFile("/media/movies/Cars.2.de.srt"));
        Assert.True(fs.HasFile("/media/movies/Cars.2.nfo"));
        Assert.True(fs.HasFile("/media/movies/Cars.2.mkv"));
    }

    [Fact]
    public void MultiPart_AndMultiVersion_AllFilesAreDeleted()
    {
        var fs = new FakeFileSystem().WithFiles(
            "/media/movies/A/A - cd1.mkv",
            "/media/movies/A/A - cd2.mkv",
            "/media/movies/A/A - 4K.mkv");

        var result = Plan(fs, ["/data/movies/A/A - cd1.mkv", "/data/movies/A/A - cd2.mkv", "/data/movies/A/A - 4K.mkv"]);
        Assert.Equal(3, result.Plan!.VideoFiles.Count);

        var exec = DeletionPlanner.Execute(result.Plan, fs);
        Assert.Equal(3, exec.DeletedFiles);
        Assert.False(fs.HasDir("/media/movies/A"));
    }

    [Fact]
    public void NoRules_IsRefused()
    {
        var fs = new FakeFileSystem().WithFiles("/data/movies/A/A.mkv");
        var result = Plan(fs, ["/data/movies/A/A.mkv"], rules: []);
        Assert.Equal("path_mapping_missing", result.ErrorCode);
    }

    [Fact]
    public void UnmappedPath_RefusesTheWholeItem()
    {
        var fs = new FakeFileSystem().WithFiles("/media/movies/A/A.mkv", "/other/A/A2.mkv");
        var result = Plan(fs, ["/data/movies/A/A.mkv", "/other/A/A2.mkv"]);
        Assert.Equal("path_not_mapped", result.ErrorCode);
    }

    [Theory]
    [InlineData("/data/movies/../../etc/passwd")]
    [InlineData("/data/movies/..")]
    [InlineData("/data/movies")]
    public void TraversalOrRootPaths_AreRefused(string plexPath)
    {
        var fs = new FakeFileSystem().WithFiles("/etc/passwd");
        var result = Plan(fs, [plexPath]);
        Assert.False(result.Ok);
    }

    [Fact]
    public void NoFileExists_FailsWithFileNotFound_SomeMissing_DeletesTheRest()
    {
        var empty = new FakeFileSystem();
        Assert.Equal("file_not_found", Plan(empty, ["/data/movies/A/A.mkv"]).ErrorCode);

        var fs = new FakeFileSystem().WithFiles("/media/movies/A/A - cd1.mkv");
        var result = Plan(fs, ["/data/movies/A/A - cd1.mkv", "/data/movies/A/A - cd2.mkv"]);
        Assert.True(result.Ok);
        Assert.Equal(["/media/movies/A/A - cd2.mkv"], result.Plan!.MissingFiles);
    }

    [Fact]
    public void PruneDisabled_LeavesFolders()
    {
        var fs = new FakeFileSystem().WithFiles("/media/movies/A/A.mkv");
        var result = Plan(fs, ["/data/movies/A/A.mkv"], prune: false);
        Assert.Empty(result.Plan!.FoldersToPrune);
        DeletionPlanner.Execute(result.Plan, fs);
        Assert.True(fs.HasDir("/media/movies/A"));
    }

    [Fact]
    public void FolderWithForeignContent_IsNotDeleted()
    {
        var fs = new FakeFileSystem().WithFiles("/media/tv/Show/Season 01/E01.mkv", "/media/tv/Show/fanart.jpg");
        var result = Plan(fs, ["/data/tv/Show/Season 01/E01.mkv"]);
        DeletionPlanner.Execute(result.Plan!, fs);
        Assert.False(fs.HasDir("/media/tv/Show/Season 01"));
        Assert.True(fs.HasDir("/media/tv/Show"));
        Assert.True(fs.HasFile("/media/tv/Show/fanart.jpg"));
    }
}

public class PathMappingServiceTests
{
    [Theory]
    [InlineData("/a/b/../c", "/a/c")]
    [InlineData("\\\\a\\b", "/a/b")]
    [InlineData("d:\\Media\\x", "D:/Media/x")]
    [InlineData("/", "/")]
    [InlineData("relative/path", null)]
    [InlineData("/a/../..", null)]
    public void Normalize(string input, string? expected) =>
        Assert.Equal(expected, PathMappingService.Normalize(input));

    [Fact]
    public void Map_UsesFirstMatchingRule_AndStaysInside()
    {
        var rules = new List<PathMappingRule> { new() { PlexPrefix = "D:\\Media", LocalPrefix = "/media" } };
        Assert.Equal("/media/Movies/A.mkv", PathMappingService.MapToLocalPath("D:\\Media\\Movies\\A.mkv", rules));
        Assert.Null(PathMappingService.MapToLocalPath("D:\\Mediathek\\A.mkv", rules)); // prefix must end at a segment
        Assert.Null(PathMappingService.MapToLocalPath("/other/A.mkv", rules));
        Assert.Null(PathMappingService.MapToLocalPath("/other/A.mkv", []));
    }

    [Fact]
    public void Validate_RejectsRootAsLocalPrefix()
    {
        Assert.NotNull(PathMappingService.Validate([new PathMappingRule { PlexPrefix = "/data", LocalPrefix = "/" }]));
        Assert.NotNull(PathMappingService.Validate([new PathMappingRule { PlexPrefix = "/data", LocalPrefix = "media" }]));
        Assert.Null(PathMappingService.Validate([new PathMappingRule { PlexPrefix = "/data", LocalPrefix = "/media" }]));
    }
}
