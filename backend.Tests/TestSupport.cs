using System.Net;
using System.Text;
using PlexAutoRemover.Services.Deletion;

namespace PlexAutoRemover.Tests;

internal static class Fixtures
{
    public static string Read(string name) =>
        File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", name));
}

/// <summary>Records every request and answers through a routing function.</summary>
internal sealed class RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> route) : HttpMessageHandler
{
    public List<HttpRequestMessage> Requests { get; } = [];

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Add(request);
        return Task.FromResult(route(request));
    }

    public static HttpResponseMessage Json(string json, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
}

internal sealed class FakeHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
{
    public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
}

/// <summary>In-memory file system on normalised forward-slash paths.</summary>
internal sealed class FakeFileSystem : IFileSystemOps
{
    private readonly HashSet<string> _files = new(StringComparer.Ordinal);
    private readonly HashSet<string> _dirs = new(StringComparer.Ordinal);

    public List<string> DeletedFiles { get; } = [];
    public List<string> DeletedDirs { get; } = [];

    public FakeFileSystem WithFiles(params string[] files)
    {
        foreach (var f in files)
        {
            _files.Add(f);
            var dir = Parent(f);
            while (dir is not null)
            {
                _dirs.Add(dir);
                dir = Parent(dir);
            }
        }
        return this;
    }

    public FakeFileSystem WithDirs(params string[] dirs)
    {
        foreach (var d in dirs)
            _dirs.Add(d);
        return this;
    }

    public bool HasFile(string path) => _files.Contains(path);
    public bool HasDir(string path) => _dirs.Contains(path);

    public bool FileExists(string path) => _files.Contains(path);
    public bool DirectoryExists(string path) => _dirs.Contains(path);
    public IEnumerable<string> EnumerateFiles(string directory) => _files.Where(f => Parent(f) == directory).ToList();

    public bool IsDirectoryEmpty(string directory) =>
        !_files.Any(f => Parent(f) == directory) && !_dirs.Any(d => Parent(d) == directory);

    public void DeleteFile(string path)
    {
        if (!_files.Remove(path))
            throw new FileNotFoundException(path);
        DeletedFiles.Add(path);
    }

    public void DeleteEmptyDirectory(string directory)
    {
        if (!IsDirectoryEmpty(directory))
            throw new IOException("Directory not empty: " + directory);
        _dirs.Remove(directory);
        DeletedDirs.Add(directory);
    }

    private static string? Parent(string p)
    {
        var i = p.LastIndexOf('/');
        if (i <= 0)
            return i == 0 && p.Length > 1 ? "/" : null;
        return p[..i];
    }
}
