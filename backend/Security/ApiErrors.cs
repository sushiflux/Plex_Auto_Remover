using System.Security.Cryptography;
using System.Text.Json.Serialization;
using PlexAutoRemover.Services;

namespace PlexAutoRemover.Security;

/// <summary>
/// The one error body every API response uses: a stable English <c>code</c> for the frontend and a concrete
/// German <c>message</c> written by the app. Raw exception text never goes in here; it stays in the server log
/// and is referenced by <c>errorId</c>.
/// </summary>
public sealed record ApiErrorBody(
    string Code,
    string Message,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ErrorId = null,
    // Raw technical details ("Technische Details"): filled for admins only, never for viewers or anonymous callers.
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Details = null,
    // Request field the error belongs to (camelCase name), so the UI can show it next to that input.
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Field = null,
    // Concrete values of the error (limits, names, paths) so the UI can render it in its own language. Present only
    // for the codes of the notice table in API.md.
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyDictionary<string, string>? Params = null,
    // The failure behind this error (for example the Plex failure inside plex_history_unavailable).
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Notice? Cause = null);

/// <summary>
/// An expected failure with a known cause. Carries the HTTP status, stable code and German message, optionally the
/// request field it belongs to, and the structured <see cref="Services.Notice"/> (params, cause) behind the message.
/// </summary>
public sealed class ApiException : Exception
{
    public ApiException(int statusCode, string code, string message, Exception? inner = null, string? field = null)
        : base(message, inner)
    {
        StatusCode = statusCode;
        Code = code;
        Field = field;
        Notice = new Notice(code, message, null);
    }

    public ApiException(int statusCode, Notice notice, string? field = null, Exception? inner = null)
        : base(notice.Message, inner)
    {
        StatusCode = statusCode;
        Code = notice.Code ?? throw new ArgumentException("An API error needs a code.", nameof(notice));
        Field = field;
        Notice = notice;
    }

    public int StatusCode { get; }
    public string Code { get; }

    /// <summary>The request property this error belongs to (camelCase), or null when it concerns no single input.</summary>
    public string? Field { get; }

    public Notice Notice { get; }

    public ApiErrorBody ToBody() => ApiErrors.BodyOf(Notice, Field);
}

public static class ApiErrors
{
    public static IResult Result(int statusCode, string code, string message) =>
        Results.Json(new ApiErrorBody(code, message), statusCode: statusCode);

    /// <summary>The error body of a notice: code, German message, params and cause; <paramref name="field"/> names the request field.</summary>
    public static ApiErrorBody BodyOf(Notice notice, string? field = null, string? errorId = null, string? details = null) =>
        new(notice.Code ?? "internal_error", notice.Message, errorId, details, field,
            notice.Params.Count > 0 ? notice.Params : null, notice.Cause);

    public static IResult Result(int statusCode, Notice notice, string? field = null) =>
        Results.Json(BodyOf(notice, field), statusCode: statusCode);

    public static IResult BadRequest(string code, string message) => Result(StatusCodes.Status400BadRequest, code, message);

    public static IResult BadRequest(Notice notice, string? field = null) => Result(StatusCodes.Status400BadRequest, notice, field);

    /// <summary>400 that names the request field to fix.</summary>
    public static IResult FieldError(string field, string code, string message) =>
        Results.Json(new ApiErrorBody(code, message, Field: field), statusCode: StatusCodes.Status400BadRequest);

    public static IResult NotFound(string code, string message) => Result(StatusCodes.Status404NotFound, code, message);
    public static IResult NotFound(Notice notice) => Result(StatusCodes.Status404NotFound, notice);
    public static IResult Conflict(string code, string message) => Result(StatusCodes.Status409Conflict, code, message);
    public static IResult Conflict(Notice notice, string? field = null) => Result(StatusCodes.Status409Conflict, notice, field);

    /// <summary>A conflict (409) that names the request field it belongs to.</summary>
    public static IResult FieldConflict(string field, string code, string message) =>
        Results.Json(new ApiErrorBody(code, message, Field: field), statusCode: StatusCodes.Status409Conflict);

    public static Task WriteAsync(HttpContext ctx, int statusCode, string code, string message, string? errorId = null, string? details = null) =>
        WriteAsync(ctx, statusCode, new ApiErrorBody(code, message, errorId, details));

    public static Task WriteAsync(HttpContext ctx, int statusCode, Notice notice, string? field = null, string? details = null) =>
        WriteAsync(ctx, statusCode, BodyOf(notice, field, details: details));

    private static Task WriteAsync(HttpContext ctx, int statusCode, ApiErrorBody body)
    {
        ctx.Response.StatusCode = statusCode;
        ctx.Response.Headers.CacheControl = "no-store";
        return ctx.Response.WriteAsJsonAsync(body);
    }

    /// <summary>Short id that appears both in the log line and in the copyable user message.</summary>
    public static string NewErrorId() => Convert.ToHexString(RandomNumberGenerator.GetBytes(4));
}
