using PlexAutoRemover.Security;

namespace PlexAutoRemover.Services;

/// <summary>
/// Process-wide lock so that only one scan, deletion or account refresh runs at a time. A second caller is
/// rejected immediately (409) instead of queueing; the scheduler simply skips its turn.
/// </summary>
public sealed class ScanCoordinator
{
    public const string Scan = "scan";
    public const string Deletion = "deletion";
    public const string AccountRefresh = "accountRefresh";

    private readonly SemaphoreSlim _gate = new(1, 1);
    private volatile string? _current;

    public string? CurrentOperation => _current;

    public bool IsBusy => _current is not null;

    public IDisposable? TryEnter(string operation)
    {
        if (!_gate.Wait(0))
            return null;
        _current = operation;
        return new Lease(this);
    }

    /// <summary>Enters or throws the 409 error describing what is already running.</summary>
    public IDisposable EnterOrThrow(string operation) => TryEnter(operation) ?? throw BusyException();

    public ApiException BusyException() => _current switch
    {
        Deletion => new ApiException(StatusCodes.Status409Conflict, "deletion_running",
            "Gerade läuft eine Löschung. Bitte warten, bis sie abgeschlossen ist."),
        AccountRefresh => new ApiException(StatusCodes.Status409Conflict, "scan_running",
            "Gerade werden die Plex-Benutzer aktualisiert. Bitte einen Moment warten und es dann erneut versuchen."),
        _ => new ApiException(StatusCodes.Status409Conflict, "scan_running",
            "Gerade läuft ein Scan. Bitte warten, bis er abgeschlossen ist, und es dann erneut versuchen.")
    };

    private sealed class Lease(ScanCoordinator owner) : IDisposable
    {
        private int _disposed;

        public void Dispose()
        {
            if (Interlocked.Exchange(ref _disposed, 1) != 0)
                return;
            owner._current = null;
            owner._gate.Release();
        }
    }
}
