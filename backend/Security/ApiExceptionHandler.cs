using Microsoft.AspNetCore.Diagnostics;
using PlexAutoRemover.Auth;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Security;

/// <summary>Global exception handler: known failures become their error body, everything else gets an error id.</summary>
public static class ApiExceptionHandler
{
    public static bool IsExpected(Exception? ex) =>
        ex is ApiException or BadHttpRequestException or OperationCanceledException;

    public static async Task HandleAsync(HttpContext ctx)
    {
        var exception = ctx.Features.Get<IExceptionHandlerFeature>()?.Error;
        var logger = ctx.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("PlexAutoRemover.Api");

        switch (exception)
        {
            case ApiException api:
                logger.LogWarning("{Method} {Path} fehlgeschlagen: {Code} – {Message}", ctx.Request.Method, ctx.Request.Path, api.Code, api.Message);
                if (api.StatusCode == StatusCodes.Status429TooManyRequests)
                    ctx.Response.Headers.RetryAfter = "60";
                await ApiErrors.WriteAsync(ctx, api.StatusCode, api.Notice, api.Field,
                    details: api.InnerException is { } inner ? TechnicalDetails(ctx, inner) : null);
                return;

            case BadHttpRequestException bad:
                logger.LogDebug(bad, "Rejected request {Method} {Path}", ctx.Request.Method, ctx.Request.Path);
                var status = bad.StatusCode is >= 400 and < 500 ? bad.StatusCode : 400;
                if (bad.StatusCode == StatusCodes.Status413PayloadTooLarge)
                {
                    await ApiErrors.WriteAsync(ctx, status, RequestLimits.TooLarge);
                    return;
                }
                var (code, message) = bad.StatusCode switch
                {
                    StatusCodes.Status415UnsupportedMediaType => ("unsupported_media_type", "Die Anfrage muss als JSON (Content-Type: application/json) gesendet werden."),
                    _ => ("invalid_request", "Die Anfrage konnte nicht gelesen werden: ungültiges JSON oder ein Feld hat den falschen Typ.")
                };
                await ApiErrors.WriteAsync(ctx, status, code, message);
                return;

            case OperationCanceledException when ctx.RequestAborted.IsCancellationRequested:
                // The client went away; nobody reads the response.
                return;

            default:
                var errorId = ApiErrors.NewErrorId();
                logger.LogError(exception, "Unhandled error {ErrorId} on {Method} {Path}", errorId, ctx.Request.Method, ctx.Request.Path);
                await ApiErrors.WriteAsync(ctx, StatusCodes.Status500InternalServerError, "internal_error",
                    $"Interner Fehler. Fehler-ID: {errorId}", errorId, TechnicalDetails(ctx, exception));
                return;
        }
    }

    /// <summary>
    /// Raw exception type and text for the "Technische Details" view. Only admins get it: on a multi-user server the
    /// raw text can reveal paths, hosts or internals that viewers should not see. Stack traces stay in the log.
    /// </summary>
    internal static string? TechnicalDetails(HttpContext ctx, Exception? exception)
    {
        if (exception is null || !ctx.IsAdmin())
            return null;
        var text = $"{exception.GetType().FullName}: {exception.Message}";
        if (exception.InnerException is { } inner)
            text += $" ---> {inner.GetType().FullName}: {inner.Message}";
        return text.Length > 2000 ? text[..2000] : text;
    }
}

public static class RequestLimits
{
    /// <summary>The API only takes small JSON bodies; nothing in this app uploads files.</summary>
    public const long MaxJsonBodyBytes = 64 * 1024;

    public static Notice TooLarge => Notices.RequestTooLarge.Create(MaxJsonBodyBytes / 1024);

    public static string TooLargeMessage => TooLarge.Message;

    /// <summary>
    /// Rejects oversized bodies with the JSON error before anything reads them. Kestrel enforces the same limit for
    /// bodies without Content-Length.
    /// </summary>
    public static IApplicationBuilder UseRequestSizeLimit(this IApplicationBuilder app) =>
        app.Use(async (ctx, next) =>
        {
            if (ctx.Request.ContentLength > MaxJsonBodyBytes)
            {
                ctx.Response.Headers.Connection = "close";
                await ApiErrors.WriteAsync(ctx, StatusCodes.Status413PayloadTooLarge, TooLarge);
                return;
            }
            await next();
        });
}
