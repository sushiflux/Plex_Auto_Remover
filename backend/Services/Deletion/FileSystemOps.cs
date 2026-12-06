namespace PlexAutoRemover.Services.Deletion;

/// <summary>The few file system operations deletion needs; faked in tests.</summary>
public interface IFileSystemOps
{
    bool FileExists(string path);
    bool DirectoryExists(string path);
    IEnumerable<string> EnumerateFiles(string directory);
    bool IsDirectoryEmpty(string directory);
    void DeleteFile(string path);

    /// <summary>Deletes an empty directory; never recursive.</summary>
    void DeleteEmptyDirectory(string directory);
}

public sealed class PhysicalFileSystemOps : IFileSystemOps
{
    public bool FileExists(string path) => File.Exists(path);
    public bool DirectoryExists(string path) => Directory.Exists(path);

    public IEnumerable<string> EnumerateFiles(string directory) =>
        Directory.Exists(directory)
            ? Directory.EnumerateFiles(directory, "*", SearchOption.TopDirectoryOnly).Select(p => p.Replace('\\', '/'))
            : [];

    public bool IsDirectoryEmpty(string directory) => !Directory.EnumerateFileSystemEntries(directory).Any();
    public void DeleteFile(string path) => File.Delete(path);
    public void DeleteEmptyDirectory(string directory) => Directory.Delete(directory, recursive: false);
}
