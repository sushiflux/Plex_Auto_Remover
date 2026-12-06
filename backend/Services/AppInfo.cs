namespace PlexAutoRemover.Services;

/// <summary>Product name and version, resolved once at startup.</summary>
public sealed class AppInfo
{
    public const string ProductName = "Plex Auto Remover";

    public AppInfo(string version, string channelSymbol)
    {
        Version = version;
        ChannelSymbol = channelSymbol;
        DisplayVersion = string.IsNullOrEmpty(channelSymbol) ? version : $"{version} ({channelSymbol})";
    }

    public string Version { get; }
    public string ChannelSymbol { get; }
    public string DisplayVersion { get; }

    public static AppInfo Create(bool isDevelopment)
    {
        var version = ReadVersion();
        var symbol = Environment.GetEnvironmentVariable("APP_CHANNEL_SYMBOL") ?? (isDevelopment ? "</>" : "");
        return new AppInfo(version, symbol);
    }

    private static string ReadVersion()
    {
        var env = Environment.GetEnvironmentVariable("APP_VERSION");
        if (!string.IsNullOrWhiteSpace(env))
            return env.Trim();

        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "version.txt"),
            Path.Combine(Directory.GetCurrentDirectory(), "..", "version.txt"),
            Path.Combine(Directory.GetCurrentDirectory(), "version.txt")
        };

        foreach (var path in candidates)
        {
            if (!File.Exists(path))
                continue;

            var lines = File.ReadAllLines(path)
                .Select(l => l.Trim())
                .Where(l => !string.IsNullOrWhiteSpace(l))
                .ToArray();
            if (lines.Length >= 2)
                return lines[1];
            if (lines.Length == 1)
                return lines[0];
        }

        return "v2026.11.0.0.0";
    }
}
