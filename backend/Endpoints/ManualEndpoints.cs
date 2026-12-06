using PlexAutoRemover.Security;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Endpoints;

public static class ManualEndpoints
{
    public static void MapManualEndpoints(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/manual");

        group.MapGet("/{lang}", (string lang, bool? download) =>
        {
            // Only two fixed file names are possible; the route value never becomes part of a path.
            var isDe = string.Equals(lang, "de", StringComparison.OrdinalIgnoreCase);
            var fileName = isDe ? "Plex-Auto-Remover-Handbuch.pdf" : "Plex-Auto-Remover-Handbook.pdf";
            var candidates = new[]
            {
                Path.Combine(AppContext.BaseDirectory, "docs", "handbuch", fileName),
                Path.Combine(Directory.GetCurrentDirectory(), "..", "docs", "handbuch", fileName),
                Path.Combine(Directory.GetCurrentDirectory(), "docs", "handbuch", fileName)
            };

            var found = candidates.FirstOrDefault(File.Exists);
            if (found is null)
                return ApiErrors.NotFound(Notices.ManualNotFound.Create(fileName));

            return download == true
                ? Results.File(found, "application/pdf", fileDownloadName: fileName)
                : Results.File(found, "application/pdf");
        });
    }
}
