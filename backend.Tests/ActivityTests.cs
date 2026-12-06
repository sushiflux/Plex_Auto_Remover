using PlexAutoRemover.Endpoints;
using PlexAutoRemover.Models;
using PlexAutoRemover.Services;
using PlexAutoRemover.Services.Plex;
using PlexAutoRemover.Services.Rules;

namespace PlexAutoRemover.Tests;

public class ActivityAggregatorTests
{
    private static readonly DateTimeOffset T = new(2026, 6, 1, 0, 0, 0, TimeSpan.Zero);

    private static PlexMetadata Leaf(string key, int views = 0, DateTimeOffset? viewed = null, long offset = 0) =>
        new() { RatingKey = key, ViewCount = views, LastViewedAt = viewed, ViewOffset = offset, AddedAt = T.AddYears(-2) };

    private static readonly List<PlexAccount> Accounts =
    [
        new() { AccountId = 1, Name = "owner", Kind = PlexAccountKinds.Owner },
        new() { AccountId = 7, Name = "anna", Kind = PlexAccountKinds.Shared, ViewCount = 3 },
        new() { AccountId = 9, Name = "", Kind = PlexAccountKinds.Unknown }
    ];

    [Fact]
    public void Owner_FromLibraryState_Others_FromHistory()
    {
        var leaves = new[] { Leaf("5001", 1, T.AddDays(-10)), Leaf("5002", 0, null, offset: 3000) };
        var history = HistoryIndex.Build([
            new PlexHistoryEntry("5001", 7, T.AddDays(-3), "3001"),
            new PlexHistoryEntry("5002", 7, T.AddDays(-5), "3001"),
            new PlexHistoryEntry("5001", 1, T.AddDays(-20), "3001")
        ]);

        var result = ActivityAggregator.Aggregate(leaves, history, new Dictionary<int, IReadOnlyDictionary<string, LeafState>>(), Accounts, ownerAccountId: 1);

        var owner = result.Single(a => a.AccountId == 1);
        Assert.Equal(ActivitySources.State, owner.Source);
        Assert.Equal(T.AddDays(-10), owner.LastViewedAt); // state is newer than the owner's history row
        Assert.True(owner.InProgress);

        var anna = result.Single(a => a.AccountId == 7);
        Assert.Equal(ActivitySources.History, anna.Source);
        Assert.Equal(2, anna.ViewCount);
        Assert.Equal(T.AddDays(-3), anna.LastViewedAt);
        Assert.False(anna.InProgress); // unknowable from history alone

        Assert.True(result.Single(a => a.AccountId == 9).Hidden);
    }

    [Fact]
    public void Stage2State_IsMergedWithHistory()
    {
        var leaves = new[] { Leaf("101") };
        var history = HistoryIndex.Build([new PlexHistoryEntry("101", 7, T.AddDays(-100), "")]);
        var states = new Dictionary<int, IReadOnlyDictionary<string, LeafState>>
        {
            [7] = new Dictionary<string, LeafState> { ["101"] = new(T.AddDays(-2), 0, true) }
        };

        var anna = ActivityAggregator.Aggregate(leaves, history, states, Accounts, 1).Single(a => a.AccountId == 7);
        Assert.Equal(ActivitySources.State, anna.Source);
        Assert.Equal(T.AddDays(-2), anna.LastViewedAt);
        Assert.Equal(1, anna.ViewCount);
        Assert.True(anna.InProgress);
    }

    [Fact]
    public void Stored_ListsOnlyIncludedAccountsWithActivity()
    {
        var activities = new List<AccountActivity>
        {
            new(1, "owner", true, false, T, 1, false, ActivitySources.State),
            new(7, "anna", false, false, T, 4, false, ActivitySources.History),
            new(9, "", true, true, null, 0, false, ActivitySources.History)
        };
        var stored = ActivityAggregator.ToStored(activities);
        Assert.Equal([1], stored.Select(s => s.AccountId));
    }
}

public class AccountMatchingTests
{
    [Fact]
    public void Owner_IsMatchedByPlexTvUsername_ElseIdOne()
    {
        var local = new List<PlexLocalAccount> { new(1, "someone"), new(5, "Morgan") };
        Assert.Equal(5, PlexAccountService.DetermineOwnerAccountId(local, new PlexTvOwner(123, "u", "morgan", "Morgan")));
        Assert.Equal(1, PlexAccountService.DetermineOwnerAccountId(local, null));
        Assert.Equal(4, PlexAccountService.DetermineOwnerAccountId([new(4, "x"), new(8, "y")], null));
    }

    [Fact]
    public void PlexTvUser_IsMatchedById_ThenByName()
    {
        var tvUsers = new List<PlexTvUser>
        {
            new(7, "uuid-7", "anna", "Anna", Home: true, Protected: true),
            new(555, "uuid-555", "bob", "Bob", Home: false, Protected: false)
        };

        var byId = new PlexAccount { AccountId = 7 };
        PlexAccountService.ApplyPlexTvMatch(byId, false, "", null, tvUsers);
        Assert.Equal(("home", "id", "anna", true), (byId.Kind, byId.PlexTvMatch, byId.Name, byId.PinProtected));

        var byName = new PlexAccount { AccountId = 2 };
        PlexAccountService.ApplyPlexTvMatch(byName, false, "Bob", null, tvUsers);
        Assert.Equal(("shared", "name", 555L), (byName.Kind, byName.PlexTvMatch, byName.PlexTvUserId!.Value));

        var none = new PlexAccount { AccountId = 3 };
        PlexAccountService.ApplyPlexTvMatch(none, false, "", null, tvUsers);
        Assert.Equal(PlexAccountKinds.Unknown, none.Kind);
        Assert.True(none.IsHidden);
    }
}

public class MiscTests
{
    [Fact]
    public void NextScan_IsRecomputedFromLastScan_NeverInThePast()
    {
        var now = new DateTimeOffset(2026, 11, 23, 0, 0, 0, TimeSpan.Zero);
        Assert.Equal(now.AddDays(-10).AddDays(30), SettingsEndpoints.ComputeNextScan(now.AddDays(-10), 30, now));
        Assert.Equal(now, SettingsEndpoints.ComputeNextScan(now.AddDays(-100), 30, now));
        Assert.Equal(now.AddDays(7), SettingsEndpoints.ComputeNextScan(null, 7, now));
    }

    [Fact]
    public void Coordinator_AllowsOneOperationAtATime()
    {
        var c = new ScanCoordinator();
        using (var lease = c.TryEnter(ScanCoordinator.Scan))
        {
            Assert.NotNull(lease);
            Assert.Null(c.TryEnter(ScanCoordinator.Deletion));
            Assert.Equal("scan_running", c.BusyException().Code);
        }
        Assert.False(c.IsBusy);
        using var second = c.TryEnter(ScanCoordinator.Deletion);
        Assert.Equal("deletion_running", c.BusyException().Code);
    }

    [Theory]
    [InlineData("de", "Plex-Speicherprüfung abgeschlossen", "unberührte Medien")]
    [InlineData("en", "Plex storage check finished", "untouched items")]
    public void Discord_IsBilingual(string lang, string title, string fragment)
    {
        var (t, d) = DiscordWebhookService.BuildMessage(3, 18_500_000_000, "http://tower.local:8080/", lang);
        Assert.Equal(title, t);
        Assert.Contains(fragment, d);
        Assert.Contains("http://tower.local:8080/?tab=candidates", d);
    }

    [Theory]
    [InlineData("https://discord.com/api/webhooks/1/abc", true)]
    [InlineData("https://discordapp.com/api/webhooks/1/abc", true)]
    [InlineData("http://discord.com/api/webhooks/1/abc", false)]
    [InlineData("https://discord.com.evil.net/api/webhooks/1", false)]
    [InlineData("https://discord.com:444/api/webhooks/1", false)]
    public void Discord_UrlValidation(string url, bool expected) =>
        Assert.Equal(expected, DiscordWebhookService.IsValidDiscordWebhookUrl(url));
}
