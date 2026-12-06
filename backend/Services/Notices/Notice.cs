using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace PlexAutoRemover.Services;

/// <summary>
/// A user-facing text the server produced, in a form the frontend can render in either UI language: a stable
/// <see cref="Code"/>, the concrete values as string <see cref="Params"/> and the German sentence as
/// <see cref="Message"/> (fallback and "technical details"). <see cref="Cause"/> nests the failure that led to it
/// (for example the plex.tv error inside "watchlist not readable"). A notice without a code is a legacy text
/// stored before codes existed; show its message as it is.
/// </summary>
public sealed class Notice
{
    private static readonly IReadOnlyDictionary<string, string> NoParams = new Dictionary<string, string>();

    [JsonConstructor]
    public Notice(string? code, string message, IReadOnlyDictionary<string, string>? @params, Notice? cause = null)
    {
        Code = code;
        Message = message;
        Params = @params ?? NoParams;
        Cause = cause;
    }

    public string? Code { get; }

    public string Message { get; }

    public IReadOnlyDictionary<string, string> Params { get; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Notice? Cause { get; }

    /// <summary>A text from before codes existed (old database rows): no code, no params, message only.</summary>
    public static Notice Legacy(string message) => new(null, message, null);

    internal static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public string ToJson() => JsonSerializer.Serialize(this, JsonOptions);

    /// <summary>The notice stored in a JSON column; null for empty or unreadable text.</summary>
    public static Notice? FromJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return null;
        try
        {
            return JsonSerializer.Deserialize<Notice>(json, JsonOptions);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public static string ListToJson(IEnumerable<Notice> notices) => JsonSerializer.Serialize(notices, JsonOptions);

    /// <summary>
    /// Reads a stored list. New rows hold objects, rows from before this change hold plain strings; both come out as
    /// notices (strings without a code).
    /// </summary>
    public static List<Notice> ListFromJson(string? json)
    {
        var result = new List<Notice>();
        if (string.IsNullOrWhiteSpace(json))
            return result;
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Array)
                return result;
            foreach (var el in doc.RootElement.EnumerateArray())
            {
                if (el.ValueKind == JsonValueKind.String)
                {
                    if (el.GetString() is { Length: > 0 } text)
                        result.Add(Legacy(text));
                }
                else if (el.ValueKind == JsonValueKind.Object && el.Deserialize<Notice>(JsonOptions) is { } notice)
                {
                    result.Add(notice);
                }
            }
        }
        catch (JsonException)
        {
            // Unreadable list: show nothing rather than fail the whole candidate list.
        }
        return result;
    }

    public override string ToString() => Message;
}

/// <summary>
/// One entry of the notice catalog: the code, its German sentence as a template with <c>{param}</c> placeholders and
/// the names of its params. <see cref="Fixed"/> params distinguish variants that share a code (for example
/// <c>kind=timeout</c>). The catalog is the single source for code, params and German text; the table in
/// <c>API.md</c> is checked against it by a test.
/// </summary>
public sealed partial class NoticeDef
{
    internal NoticeDef(string code, string template, string[] paramNames, KeyValuePair<string, string>[] fixedParams, string where)
    {
        Code = code;
        Template = template;
        ParamNames = paramNames;
        Fixed = fixedParams;
        Where = where;
    }

    public string Code { get; }

    /// <summary>German text; <c>{name}</c> placeholders, <c>{cause}</c> and <c>{causeTrim}</c> (cause without its final period).</summary>
    public string Template { get; }

    public IReadOnlyList<string> ParamNames { get; }

    public IReadOnlyList<KeyValuePair<string, string>> Fixed { get; }

    /// <summary>Where the notice appears, for the documentation table.</summary>
    public string Where { get; }

    public bool HasCause => Template.Contains("{cause", StringComparison.Ordinal);

    /// <summary>Builds the notice; <paramref name="values"/> follow <see cref="ParamNames"/> in order.</summary>
    public Notice Create(params object?[] values) => Build(null, null, null, values);

    /// <summary>Like <see cref="Create"/>, with the failure that led to it.</summary>
    public Notice WithCause(Notice cause, params object?[] values) => Build(cause, null, null, values);

    /// <summary>
    /// Full form: an optional explicit German message (when the sentence carries detail the params cannot express,
    /// such as per-user error texts) and params beyond the declared ones (<c>library</c> of an action).
    /// </summary>
    public Notice Build(Notice? cause, string? message, IEnumerable<KeyValuePair<string, string>>? extra, params object?[] values)
    {
        if (values.Length != ParamNames.Count)
            throw new ArgumentException($"Notice '{Code}' takes {ParamNames.Count} params ({string.Join(", ", ParamNames)}), got {values.Length}.");
        if (HasCause && cause is null)
            throw new ArgumentException($"Notice '{Code}' needs a cause.");

        var parms = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (key, value) in Fixed)
            parms[key] = value;
        for (var i = 0; i < values.Length; i++)
            parms[ParamNames[i]] = Format(values[i]);
        if (extra is not null)
        {
            foreach (var (key, value) in extra)
                parms[key] = value;
        }

        return new Notice(Code, message ?? Render(parms, cause), parms, cause);
    }

    private string Render(Dictionary<string, string> parms, Notice? cause)
    {
        // One pass over the template, so a value that happens to contain "{name}" is never substituted again.
        return Placeholder().Replace(Template, m =>
        {
            var name = m.Groups[1].Value;
            if (name == "cause")
                return cause?.Message ?? string.Empty;
            if (name == "causeTrim")
                return cause?.Message.TrimEnd('.') ?? string.Empty;
            return parms.TryGetValue(name, out var value) ? NoticeText.Display(name, value, parms) : m.Value;
        });
    }

    [GeneratedRegex(@"\{(\w+)\}", RegexOptions.CultureInvariant)]
    private static partial Regex Placeholder();

    private static string Format(object? value) => value switch
    {
        null => string.Empty,
        bool b => b ? "true" : "false",
        IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
        _ => value.ToString() ?? string.Empty
    };
}

/// <summary>Turns param values that are keys into German words for the fallback message.</summary>
internal static class NoticeText
{
    public static string Display(string name, string value, IReadOnlyDictionary<string, string> parms) => name switch
    {
        "action" => PlexActions.Label(value, parms),
        "setting" => SettingLabels.German(value),
        "nowType" or "scanType" => MediaKindLabel(value),
        _ => value
    };

    private static string MediaKindLabel(string type) => type switch
    {
        "movie" => "Film",
        "show" => "Serie",
        "unknown" => "unbekannter Typ",
        _ => type
    };
}

/// <summary>
/// Settings that notices point at, by their API property name. The German label is the one the UI shows, so the
/// fallback text names the control the user has to look for.
/// </summary>
public static class SettingLabels
{
    public const string PerUserState = "perUserStateEnabled";

    public static string German(string key) => key switch
    {
        PerUserState => "Eigenen Wiedergabestatus pro Benutzer lesen (plex.tv)",
        _ => key
    };
}

/// <summary>
/// What the app was doing when a call to Plex or plex.tv failed, as a stable key. The German label completes the
/// fallback sentence; the frontend maps the key to its own label.
/// </summary>
public static class PlexActions
{
    public const string TestConnection = "test_connection";
    public const string ReadLibraries = "read_libraries";
    public const string ReadLibrary = "read_library";
    public const string LoadThumbnail = "load_thumbnail";
    public const string ReadLibraryFolders = "read_library_folders";
    public const string ReadServerSettings = "read_server_settings";
    public const string CheckUserStateBeforeDelete = "check_user_state_before_delete";
    public const string RecheckItemBeforeDelete = "recheck_item_before_delete";
    public const string DeleteItem = "delete_item";
    public const string ReadHistory = "read_history";
    public const string ReadAccounts = "read_accounts";
    public const string ReadServerId = "read_server_id";
    public const string ReadUserState = "read_user_state";
    public const string PlexTvReadOwner = "plextv_read_owner";
    public const string PlexTvReadUsers = "plextv_read_users";
    public const string PlexTvReadShares = "plextv_read_shares";
    public const string PlexTvSwitchHomeUser = "plextv_switch_home_user";
    public const string PlexTvReadUserAccess = "plextv_read_user_access";
    public const string PlexTvReadOwnerWatchlist = "plextv_read_owner_watchlist";
    public const string PlexTvReadUserWatchlist = "plextv_read_user_watchlist";

    private static readonly Dictionary<string, string> German = new(StringComparer.Ordinal)
    {
        [TestConnection] = "Verbindungstest",
        [ReadLibraries] = "Bibliotheken lesen",
        [ReadLibrary] = "Bibliothek lesen",
        [LoadThumbnail] = "Vorschaubild laden",
        [ReadLibraryFolders] = "Bibliotheksordner lesen (Schutz der Bibliotheksordner)",
        [ReadServerSettings] = "Servereinstellungen lesen",
        [CheckUserStateBeforeDelete] = "Wiedergabestatus vor dem Löschen prüfen",
        [RecheckItemBeforeDelete] = "Eintrag vor dem Löschen erneut prüfen",
        [DeleteItem] = "Eintrag in Plex löschen",
        [ReadHistory] = "Wiedergabeverlauf lesen",
        [ReadAccounts] = "Benutzerkonten des Servers lesen",
        [ReadServerId] = "Server-Kennung lesen",
        [ReadUserState] = "Wiedergabestatus des Benutzers lesen",
        [PlexTvReadOwner] = "Besitzerkonto bei plex.tv abfragen",
        [PlexTvReadUsers] = "Benutzerliste bei plex.tv abfragen",
        [PlexTvReadShares] = "Freigaben bei plex.tv abfragen",
        [PlexTvSwitchHomeUser] = "Home-Benutzer bei plex.tv wechseln",
        [PlexTvReadUserAccess] = "Server-Zugriff des Benutzers bei plex.tv abfragen",
        [PlexTvReadOwnerWatchlist] = "Merkliste des Besitzers abfragen",
        [PlexTvReadUserWatchlist] = "Merkliste eines Benutzers abfragen"
    };

    /// <summary>Every key with its German label (documentation and tests).</summary>
    public static IReadOnlyDictionary<string, string> All => German;

    /// <summary>German label of an action; <c>read_library</c> names the library when the params carry its title.</summary>
    public static string Label(string key, IReadOnlyDictionary<string, string>? parms = null)
    {
        if (key == ReadLibrary && parms is not null && parms.TryGetValue("library", out var title) && title.Length > 0)
            return $"Bibliothek „{title}“ lesen";
        return German.TryGetValue(key, out var label) ? label : key;
    }
}

/// <summary>An action key plus the extra values its label needs (the library title of <see cref="PlexActions.ReadLibrary"/>).</summary>
public readonly record struct PlexAction(string Key, string? Library = null)
{
    public static implicit operator PlexAction(string key) => new(key);

    public static PlexAction ReadLibrary(string title) => new(PlexActions.ReadLibrary, title);

    internal IEnumerable<KeyValuePair<string, string>> Extra =>
        Library is { Length: > 0 } ? [new("library", Library)] : [];

    public string German => PlexActions.Label(Key, Library is { Length: > 0 } ? new Dictionary<string, string> { ["library"] = Library } : null);
}
