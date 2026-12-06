namespace PlexAutoRemover.Security;

/// <summary>
/// CSRF protection by the custom header rule: a cross-site form or image cannot set custom headers, and without
/// CORS a foreign script cannot either. Every state-changing API request must carry the header.
/// </summary>
public static class CsrfGuard
{
    public const string HeaderName = "X-Requested-With";
    public const string HeaderValue = "PlexAutoRemover";

    public static bool IsApiPath(PathString path) =>
        path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase);

    public static bool RequiresHeader(HttpRequest request) =>
        IsApiPath(request.Path) && !HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method);

    public static bool HasValidHeader(HttpRequest request) =>
        request.Headers.TryGetValue(HeaderName, out var values) &&
        values.Count == 1 &&
        string.Equals(values[0], HeaderValue, StringComparison.Ordinal);

    public static IApplicationBuilder UseCsrfHeaderCheck(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            if (RequiresHeader(ctx.Request) && !HasValidHeader(ctx.Request))
            {
                await ApiErrors.WriteAsync(ctx, StatusCodes.Status403Forbidden, "csrf_header_missing",
                    $"Die Anfrage wurde abgelehnt: Header „{HeaderName}: {HeaderValue}“ fehlt (Schutz gegen Cross-Site-Anfragen).");
                return;
            }
            await next();
        });
}
