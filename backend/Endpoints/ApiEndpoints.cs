using PlexAutoRemover.Auth;
using PlexAutoRemover.Security;

namespace PlexAutoRemover.Endpoints;

/// <summary>
/// Composes the API. Public: sign-in endpoints, meta, version and health. Everything else sits below the
/// <c>secured</c> group (signed-in viewer or admin); admin-only endpoints add the admin policy on top, either on their
/// group or per endpoint. The checks run on the server for every request.
/// </summary>
public static class ApiEndpoints
{
    public static void MapApi(this WebApplication app)
    {
        var api = app.MapGroup("/api");

        api.MapAuthEndpoints();

        var secured = api.MapGroup("").RequireAuthorization(AuthPolicies.User);
        secured.MapAccountEndpoints();
        secured.MapDashboardEndpoints();
        secured.MapCandidateEndpoints();
        secured.MapWhitelistEndpoints();
        secured.MapLogEndpoints();
        secured.MapSettingsEndpoints();
        secured.MapScanEndpoints();
        secured.MapPlexUserEndpoints();
        secured.MapUpdateEndpoints();
        secured.MapManualEndpoints();
        secured.MapAdminEndpoints();

        // Version and health last (backend-regeln order).
        api.MapSystemEndpoints();

        // Unknown API routes answer with a JSON 404 instead of falling through to the SPA's index.html.
        app.MapFallback("/api/{**rest}", () =>
            ApiErrors.NotFound("not_found", "Diesen API-Endpunkt gibt es nicht."));
    }
}
