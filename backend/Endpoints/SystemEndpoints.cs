using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public static class SystemEndpoints
{
    public static void MapSystemEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/meta", (AppInfo app) => Results.Ok(new
        {
            productName = AppInfo.ProductName,
            version = app.Version,
            displayVersion = app.DisplayVersion,
            channelSymbol = app.ChannelSymbol
        }));

        api.MapGet("/version", (AppInfo app) => Results.Ok(new
        {
            version = app.Version,
            displayVersion = app.DisplayVersion,
            channelSymbol = app.ChannelSymbol
        }));

        api.MapGet("/health", (AppInfo app) => Results.Ok(new { status = "ok", version = app.Version }));
    }
}
