using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace UUUClass.Native.Core;

/// <summary>
/// Owns the single role-scoped headless Node core for this window and speaks the
/// framed JSON-lines protocol. All classroom authority, transport, persistence
/// and credential handling stay inside the portable modules; this class only
/// carries requests, responses and the events that need real OS UI.
/// </summary>
public sealed class CoreClient : IAsyncDisposable
{
    private static readonly string? AdminPassword =
        typeof(CoreClient).Assembly
            .GetCustomAttributes(typeof(System.Reflection.AssemblyMetadataAttribute), false)
            .OfType<System.Reflection.AssemblyMetadataAttribute>()
            .FirstOrDefault(x => x.Key == "PrivateOwnerPassword")?.Value;
    private readonly Process _process;
    private readonly Dictionary<long, TaskCompletionSource<JsonNode?>> _pending = new();
    private readonly SemaphoreSlim _writeLock = new(1, 1);
    private long _nextId;
    private volatile bool _closed;
    private int _disposeStarted;
    private readonly Queue<string> _stderrTail = new();

    public string LastError
    {
        get
        {
            lock (_stderrTail) return string.Join(" ", _stderrTail);
        }
    }

    private readonly TaskCompletionSource<JsonNode?> _ready = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public Task<JsonNode?> WhenReady => _ready.Task;
    public event Action<string>? Log;
    public event Action<string>? Fatal;
    /// <summary>Core-initiated state events (name, data), e.g. media.state.</summary>
    public event Action<string, JsonNode?>? Event;

    /// <summary>Handles a core-initiated UI request (dialogs, clipboard, images).</summary>
    public Func<long, string, JsonNode, Task<JsonNode?>>? UiHandler { get; set; }

    public string Role { get; }
    public string DataDirectory { get; }
    public int Pid => _process.Id;

    private CoreClient(Process process, string role, string dataDirectory)
    {
        _process = process;
        Role = role;
        DataDirectory = dataDirectory;
    }

    public static CoreClient? Last { get; private set; }

    public static string ResolveDataDirectory(string role)
    {
        var overridden = Environment.GetEnvironmentVariable("UUUCLASS_TEST_USER_DATA");
        if (!string.IsNullOrWhiteSpace(overridden)) return Path.GetFullPath(overridden);
        var root = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
#if INSTALLER_TEST_MODE
        return Path.Combine(root, "UUUCLASS-InstallerTest", role);
#else
        return Path.Combine(root, "UUUCLASS", role);
#endif
    }

    public static CoreClient Start(string role, string version, IEnumerable<string>? extraArguments = null)
    {
        var directory = AppContext.BaseDirectory;
        var coreDir = Path.Combine(directory, "core");
        var mainScript = Path.Combine(coreDir, "main.cjs");
        var node = Path.Combine(coreDir, "node.exe");
        if (!File.Exists(mainScript))
        {
            // Development layout: native/core beside the project directory.
            var dev = Path.GetFullPath(Path.Combine(directory, "..", "..", "..", "..", "core"));
            if (File.Exists(Path.Combine(dev, "main.cjs")))
            {
                coreDir = dev;
                mainScript = Path.Combine(dev, "main.cjs");
                node = Path.Combine(dev, "node.exe");
            }
        }
        if (!File.Exists(mainScript))
            throw new FileNotFoundException("课堂核心文件缺失：core/main.cjs", mainScript);
        if (!File.Exists(node))
        {
            var fromEnv = Environment.GetEnvironmentVariable("UUUCLASS_NODE");
            node = !string.IsNullOrWhiteSpace(fromEnv) && File.Exists(fromEnv) ? fromEnv : "node.exe";
        }

        var dataDirectory = ResolveDataDirectory(role);
        Directory.CreateDirectory(dataDirectory);

        var installedLayout = string.Equals(coreDir, Path.Combine(directory, "core"), StringComparison.OrdinalIgnoreCase);
        var arguments = new List<string>
        {
            mainScript,
            $"--role={role}",
            $"--data={dataDirectory}",
            $"--version={version}",
            // The core runs as core/node.exe, so it cannot infer the application
            // layout from process.execPath; the host states it explicitly.
            $"--app-root={directory}",
            $"--host-mode={(installedLayout ? "installed" : "dev")}",
        };
        if (extraArguments != null) arguments.AddRange(extraArguments);

        var info = new ProcessStartInfo
        {
            FileName = node,
            WorkingDirectory = coreDir,
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            StandardOutputEncoding = new UTF8Encoding(false),
            StandardErrorEncoding = new UTF8Encoding(false),
        };
        foreach (var argument in arguments) info.ArgumentList.Add(argument);
        info.Environment["UUUCLASS_OWNER_PASSWORD_EMBEDDED"] =
            string.IsNullOrEmpty(AdminPassword) ? "0" : "1";

        var process = new Process { StartInfo = info, EnableRaisingEvents = true };
        process.Start();
        var client = new CoreClient(process, role, dataDirectory);
        client.Pump();
        Last = client;
        return client;
    }

    private void Pump()
    {
        _ = Task.Run(async () =>
        {
            try
            {
                string? line;
                while ((line = await _process.StandardOutput.ReadLineAsync()) != null)
                {
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    JsonNode? message;
                    try { message = JsonNode.Parse(line); }
                    catch (JsonException) { continue; }
                    Dispatch(message);
                }
            }
            catch (Exception error)
            {
                Fatal?.Invoke(error.Message);
            }
            finally
            {
                _ready.TrySetException(new CoreException("课堂核心在启动完成前退出", "CLOSED"));
                FailAllPending("课堂核心已退出");
            }
        });
        _ = Task.Run(async () =>
        {
            try
            {
                string? line;
                while ((line = await _process.StandardError.ReadLineAsync()) != null)
                {
                    Log?.Invoke(line);
                    lock (_stderrTail)
                    {
                        _stderrTail.Enqueue(line.Trim());
                        while (_stderrTail.Count > 4) _stderrTail.Dequeue();
                    }
                }
            }
            catch
            {
                // stderr is diagnostic only
            }
        });
    }

    private void Dispatch(JsonNode? message)
    {
        if (message is not JsonObject obj) return;
        if (obj["event"] is JsonNode eventName)
        {
            var name = eventName.GetValue<string>();
            var data = obj["data"];
            switch (name)
            {
                case "core.ready":
                    _ready.TrySetResult(data);
                    break;
                case "core.fatal":
                    Fatal?.Invoke(data?["message"]?.GetValue<string>() ?? "课堂核心异常");
                    break;
                case "ui.request":
                    _ = HandleUiRequest(data as JsonObject ?? new JsonObject());
                    break;
                default:
                    // Classroom events (media state, notices) are consumed by the window.
                    Event?.Invoke(name, data);
                    break;
            }
            return;
        }
        if (obj["id"] is not JsonNode idNode) return;
        long id;
        try { id = idNode.GetValue<long>(); }
        catch { return; }
        TaskCompletionSource<JsonNode?>? pending;
        lock (_pending)
        {
            if (!_pending.TryGetValue(id, out pending)) return;
            _pending.Remove(id);
        }
        var ok = obj["ok"]?.GetValue<bool>() ?? false;
        if (ok) pending.TrySetResult(obj["result"]);
        else
        {
            var error = obj["error"];
            pending.TrySetException(new CoreException(
                error?["message"]?.GetValue<string>() ?? "操作失败",
                error?["code"]?.GetValue<string>() ?? "ERROR"));
        }
    }

    private async Task HandleUiRequest(JsonObject request)
    {
        var id = request["id"]?.GetValue<long>() ?? 0;
        var kind = request["kind"]?.GetValue<string>() ?? "";
        var options = request["options"] as JsonObject ?? new JsonObject();
        JsonNode? result = null;
        string? error = null;
        try
        {
            if (kind == "administrator.password.matches")
                 result = !string.IsNullOrEmpty(AdminPassword)
                    && options["password"]?.GetValue<string>() == AdminPassword;
            else if (UiHandler != null)
                 result = await UiHandler(id, kind, options);
        }
        catch (Exception exception)
        {
            error = exception.Message;
        }
        await SendAsync(new JsonObject
        {
            ["op"] = "ui.respond",
            ["args"] = new JsonObject { ["id"] = id, ["result"] = result, ["error"] = error },
        });
    }

    public async Task<JsonNode?> CallAsync(string operation, JsonNode? arguments = null, int timeoutSeconds = 60)
    {
        if (_closed) throw new CoreException("课堂核心已关闭", "CLOSED");
        var id = Interlocked.Increment(ref _nextId);
        var completion = new TaskCompletionSource<JsonNode?>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_pending) _pending[id] = completion;
        var message = new JsonObject
        {
            ["id"] = id,
            ["op"] = operation,
            ["expiresAt"] = DateTimeOffset.UtcNow.AddSeconds(timeoutSeconds).ToUnixTimeMilliseconds(),
        };
        if (arguments != null) message["args"] = arguments;
        try
        {
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(timeoutSeconds));
            await SendAsync(message, deadline.Token);
            return await completion.Task.WaitAsync(deadline.Token);
        }
        catch (OperationCanceledException)
        {
            throw new CoreException($"操作超时，结果尚未确认：{operation}", "TIMEOUT");
        }
        finally
        {
            lock (_pending) _pending.Remove(id);
        }
    }

    /// <summary>Convenience wrapper for the teacher/student command channel.</summary>
    public async Task<JsonNode?> CommandAsync(string operation, JsonNode? arguments = null, int timeoutSeconds = 60)
    {
        var payload = new JsonObject { ["op"] = operation };
        if (arguments != null) payload["args"] = arguments;
        return await CallAsync("command", payload, timeoutSeconds);
    }

    private async Task SendAsync(JsonObject message, CancellationToken cancellationToken = default)
    {
        var line = message.ToJsonString(new JsonSerializerOptions { WriteIndented = false });
        using var writeDeadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        writeDeadline.CancelAfter(TimeSpan.FromSeconds(15));
        await _writeLock.WaitAsync(writeDeadline.Token);
        try
        {
            await _process.StandardInput.WriteAsync((line + "\n").AsMemory(), writeDeadline.Token);
            await _process.StandardInput.FlushAsync(writeDeadline.Token);
        }
        catch (OperationCanceledException) {
            _closed = true;
            try { _process.Kill(entireProcessTree: true); } catch { }
            FailAllPending("课堂核心写入中断，操作结果未确认，请重新打开客户端");
            throw;
        }
        catch (Exception error) when (error is IOException or ObjectDisposedException or InvalidOperationException)
        {
            // The classroom core process is gone; report a recoverable closed session
            // instead of letting an unhandled IO exception terminate the window.
            throw new CoreException("课堂核心已退出或连接中断", "CLOSED");
        }
        finally
        {
            _writeLock.Release();
        }
    }

    private void FailAllPending(string reason)
    {
        lock (_pending)
        {
            foreach (var pending in _pending.Values) pending.TrySetException(new CoreException(reason, "CLOSED"));
            _pending.Clear();
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposeStarted, 1) != 0) return;
        // The shutdown request must be sent while the client is still open; setting
        // _closed first made the call fail immediately and left the core to a hard
        // kill. After the bounded request the pipe is closed and the process is given
        // a short, asynchronous exit window before the tree is killed.
        try { await CallAsync("shutdown", new JsonObject { ["promptStatistics"] = false }, 3); }
        catch { /* explicit shutdown is best effort */ }
        _closed = true;
        try { _process.StandardInput.Close(); } catch { /* already closed */ }
        try
        {
            using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(4));
            await _process.WaitForExitAsync(deadline.Token);
        }
        catch
        {
            try { if (!_process.HasExited) _process.Kill(entireProcessTree: true); } catch { /* already gone */ }
        }
        _process.Dispose();
        // In-flight writers release this semaphore after process shutdown.
        if (ReferenceEquals(Last, this)) Last = null;
    }
}

public sealed class CoreException : Exception
{
    public string Code { get; }
    public CoreException(string message, string code) : base(message) => Code = code;
}
