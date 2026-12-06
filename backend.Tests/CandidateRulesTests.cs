using PlexAutoRemover.Models;
using PlexAutoRemover.Services.Rules;

namespace PlexAutoRemover.Tests;

public class CandidateRulesTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 23, 12, 0, 0, TimeSpan.Zero);

    private static AccountActivity User(int id, string name, int daysAgo = -1, int views = 0, bool inProgress = false, bool included = true, bool hidden = false) =>
        new(id, name, included, hidden, daysAgo < 0 ? null : Now.AddDays(-daysAgo), views, inProgress, ActivitySources.History);

    private static RuleInput Input(params AccountActivity[] users) => new()
    {
        Now = Now,
        InactivityDays = 90,
        AddedAt = Now.AddDays(-400),
        Activities = users
    };

    [Fact]
    public void Any_NobodyWatched_OldItem_Qualifies()
    {
        var r = CandidateRules.Evaluate(Input(User(1, "owner")));
        Assert.True(r.Qualifies);
        Assert.Equal(400, r.DaysSinceTouched);
    }

    [Fact]
    public void Any_OneIncludedUserWatchedRecently_Protects()
    {
        var r = CandidateRules.Evaluate(Input(User(1, "owner", 300, 1), User(7, "anna", 10, 1)));
        Assert.False(r.Qualifies);
        Assert.Equal(CandidateRules.RecentlyTouched, r.ReasonCode);
    }

    [Fact]
    public void Any_ExcludedUserActivity_IsIgnored()
    {
        var r = CandidateRules.Evaluate(Input(User(1, "owner", 300, 1), User(7, "guest", 1, 1, included: false)));
        Assert.True(r.Qualifies);
    }

    [Theory]
    [InlineData(90, true)]   // exactly at the threshold
    [InlineData(89, false)]  // one day short
    [InlineData(91, true)]
    public void Threshold_Edges(int daysAgo, bool expected)
    {
        var r = CandidateRules.Evaluate(Input(User(1, "owner", daysAgo, 1)));
        Assert.Equal(expected, r.Qualifies);
    }

    [Fact]
    public void Threshold_OneMinuteShortOfDay90_DoesNotQualify()
    {
        var input = Input(new AccountActivity(1, "owner", true, false, Now.AddDays(-90).AddMinutes(1), 1, false, ActivitySources.State));
        Assert.False(CandidateRules.Evaluate(input).Qualifies);
    }

    [Fact]
    public void RecentlyAdded_Protects_EvenWithOldViews()
    {
        var input = Input(User(1, "owner", 300, 1)) with { AddedAt = Now.AddDays(-5) };
        var r = CandidateRules.Evaluate(input);
        Assert.False(r.Qualifies);
        Assert.Equal(CandidateRules.RecentlyTouched, r.ReasonCode);
    }

    [Fact]
    public void AllSeen_SomeoneHasNotSeen_IsProtected()
    {
        var input = Input(User(1, "owner", 200, 1), User(7, "anna")) with { ProtectionRule = ProtectionRules.AllSeen };
        var r = CandidateRules.Evaluate(input);
        Assert.False(r.Qualifies);
        Assert.Equal(CandidateRules.NotSeenByAll, r.ReasonCode);
        Assert.Contains("anna", r.Reason);
    }

    [Fact]
    public void AllSeen_EveryoneSeen_AndOld_Qualifies()
    {
        var input = Input(User(1, "owner", 200, 1), User(7, "anna", 150, 2)) with { ProtectionRule = ProtectionRules.AllSeen };
        Assert.True(CandidateRules.Evaluate(input).Qualifies);
    }

    [Fact]
    public void AllSeen_EveryoneSeen_ButRecentTouch_IsProtected()
    {
        var input = Input(User(1, "owner", 200, 1), User(7, "anna", 20, 2)) with { ProtectionRule = ProtectionRules.AllSeen };
        Assert.Equal(CandidateRules.RecentlyTouched, CandidateRules.Evaluate(input).ReasonCode);
    }

    [Fact]
    public void AllSeen_HiddenAndExcludedUsersDoNotNeedToHaveSeen()
    {
        var input = Input(User(1, "owner", 200, 1), User(2, "", hidden: true), User(9, "kid", included: false))
            with { ProtectionRule = ProtectionRules.AllSeen };
        Assert.True(CandidateRules.Evaluate(input).Qualifies);
    }

    [Fact]
    public void AllSeen_WithoutAnyIncludedUser_NeverQualifies()
    {
        var input = Input(User(1, "owner", included: false)) with { ProtectionRule = ProtectionRules.AllSeen };
        Assert.Equal(CandidateRules.NoUsers, CandidateRules.Evaluate(input).ReasonCode);
    }

    [Fact]
    public void InProgress_ByIncludedUser_Protects_WhenEnabled()
    {
        var users = new[] { User(1, "owner", 300, 0), User(7, "anna", 300, 0, inProgress: true) };
        Assert.Equal(CandidateRules.InProgress, CandidateRules.Evaluate(Input(users)).ReasonCode);
        Assert.True(CandidateRules.Evaluate(Input(users) with { ProtectInProgress = false }).Qualifies);
    }

    [Fact]
    public void InProgress_ByExcludedUser_DoesNotProtect()
    {
        var r = CandidateRules.Evaluate(Input(User(1, "owner"), User(7, "guest", 300, 0, inProgress: true, included: false)));
        Assert.True(r.Qualifies);
    }

    [Fact]
    public void KeepLabel_AndWhitelist_Protect()
    {
        Assert.Equal(CandidateRules.KeepLabel, CandidateRules.Evaluate(Input(User(1, "o")) with { HasKeepLabel = true }).ReasonCode);
        Assert.Equal(CandidateRules.Whitelisted, CandidateRules.Evaluate(Input(User(1, "o")) with { IsWhitelisted = true }).ReasonCode);
    }

    [Fact]
    public void Watchlist_OnlyWhenProtectionEnabled()
    {
        var onList = Input(User(1, "o")) with { WatchlistedBy = ["anna"] };
        Assert.True(CandidateRules.Evaluate(onList).Qualifies);
        var r = CandidateRules.Evaluate(onList with { WatchlistProtection = true });
        Assert.Equal(CandidateRules.OnWatchlist, r.ReasonCode);
        Assert.Contains("anna", r.Reason);
    }

    [Fact]
    public void Watchlist_Unknown_ProtectsWhenEnabled()
    {
        var input = Input(User(1, "o")) with { WatchlistProtection = true, WatchlistUnknown = true };
        Assert.Equal(CandidateRules.WatchlistUnavailable, CandidateRules.Evaluate(input).ReasonCode);
    }
}
