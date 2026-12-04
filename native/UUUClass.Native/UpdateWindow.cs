using System.Diagnostics;
using System.IO;

using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>
/// Native update window: it reports the verified channel state and installs the
/// downloaded MSI. Failures (offline, unconfigured, verification) never block the
/// classroom: the window closes and the client keeps working on this version.
/// </summary>
public sealed class UpdateWindow : Window
{
    private readonly MainWindow _owner;
    private readonly CoreClient _core;
    private readonly TextBlock _version = new() { FontSize = 13, Foreground = Ui.Muted, TextWrapping = TextWrapping.Wrap };
    private readonly TextBlock _status = new() { FontSize = 13, Foreground = Ui.Ink, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 8, 0, 6) };
    private readonly ProgressBar _progress = new() { Height = 6, Margin = new Thickness(0, 6, 0, 10), Visibility = Visibility.Collapsed, IsIndeterminate = true };
    private readonly Button _install;
    private readonly Button _check;
    private JsonNode? _result;

    public bool StartedUpdate { get; private set; }

    private readonly bool _startup;
    private readonly Button _enter;
    private bool _decided;
    private bool _checking;
    private bool _handoffUnknown;
    private readonly Button _later;
    private bool _transferActive;

    /// <param name="startup">
    /// Startup mode is the mandatory pre-class gate: the classroom window stays
    /// hidden, a verified update is installed automatically with no skip button, and
    /// the gate only allows entry when no update applies or the check failed.
    /// </param>
    public UpdateWindow(MainWindow owner, CoreClient core, string currentVersion, bool automatic, bool startup = false)
    {
        _owner = owner;
        _core = core;
        _startup = startup;
        _status.MaxWidth = 560;
        _status.TextWrapping = TextWrapping.Wrap;
        _version.MaxWidth = 560;
        _version.TextWrapping = TextWrapping.Wrap;
        _progress.MaxWidth = 560;
        _progress.MinWidth = 420;
        Title = startup ? "UUU课堂 启动检查" : "UUU课堂 更新";
        Width = 640;
        MinWidth = 560;
        SizeToContent = SizeToContent.Height;
        if (startup) MinHeight = 260;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = Brushes.White;
        ShowInTaskbar = true;

        _install = Ui.Button("安装更新并重启", async () => await InstallAsync(), primary: true);
        _install.IsEnabled = false;
        _install.Visibility = startup ? Visibility.Collapsed : Visibility.Visible;
        _check = Ui.Button("重新检查", async () => await CheckAsync(false));
        _check.Visibility = startup ? Visibility.Collapsed : Visibility.Visible;
        _enter = Ui.Button("进入课堂", () => { _decided = true; DialogResult = true; }, primary: startup);
        _enter.IsEnabled = false;
        _enter.IsDefault = startup;
        _enter.Visibility = startup ? Visibility.Visible : Visibility.Collapsed;

        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 18), Width = 560 };
        root.Children.Add(Ui.Heading(startup ? "启动更新检查" : "检查更新"));
        root.Children.Add(_version);
        _version.Text = "当前版本：" + currentVersion;
        root.Children.Add(_status);
        root.Children.Add(_progress);
        var actions = Ui.Actions();
        actions.Margin = new Thickness(0, 10, 10, 0);
        actions.Children.Add(_check);
        actions.Children.Add(_install);
        if (startup) actions.Children.Add(_enter);
        _later=Ui.Button("稍后再说",()=>Close());
        if(!startup)actions.Children.Add(_later);
        root.Children.Add(actions);
        Content = root;
        Closing += (_, e) =>
        {
            if (!StartedUpdate && !_installFailed && (_transferActive || _checking && !_decided || _startup && !_decided))
                e.Cancel = true;
        };

        _core.Event += OnUpdateEvent;
        Closed += (_, _) => _core.Event -= OnUpdateEvent;
        Loaded += async (_, _) => await CheckAsync(startup || automatic);
    }

    private void OnUpdateEvent(string name, JsonNode? data)
    {
        if (name is not ("update.progress" or "update.status")) return;
        _ = Dispatcher.InvokeAsync(() =>
        {
            if (!IsVisible || !_checking) return;
            if(name=="update.progress"||data.Str("phase")=="downloading"){
                _transferActive=true;_later.Visibility=Visibility.Collapsed;
                WindowStyle=WindowStyle.None;
            }
            if (name == "update.status")
            {
                if (data.Str("phase") == "downloading") _status.Text = "正在下载更新…";
                _progress.Visibility = Visibility.Visible;
                return;
            }
            var phase=data.Str("phase");
            var label=phase switch { "detect"=>"正在校验已安装组件…", "download"=>"正在下载缺少的更新组件…", "verify"=>"正在验证更新签名与文件…", _=>"正在下载并校验更新…" };
            var total = data.Long("total");
            _status.Text = label + (total > 0 ? $" {data.Long("received")/1048576.0:F1} / {total/1048576.0:F1} MB" : "");
            _progress.IsIndeterminate = total <= 0;
            if (total > 0) _progress.Value = Math.Clamp(100.0 * data.Long("received") / total, 0, 100);
            _progress.Visibility = Visibility.Visible;
        });
    }

    private async Task CheckAsync(bool automatic)
    {
        if (_checking || _handoffUnknown) return;
        _checking = true;
        _check.IsEnabled = false;
        _progress.IsIndeterminate = true;
        _status.Text = automatic ? "正在检查更新，检查期间课堂功能不受影响…" : "正在重新检查…";
        try
        {
            var result = await _core.CallAsync("update-check", new JsonObject { ["manual"] = !automatic }, 180);
            _result = result;
            var configured = result.Bool("configured");
            var notice = result.Str("notice");
            if (!configured)
            {
                _status.Text = notice.Length > 0 ? notice : "当前版本未配置更新通道。";
                _install.IsEnabled = false;
                Decide("进入课堂");
                return;
            }
            if (result.Str("action") == "restart" && result.Get("installer") != null)
            {
                var version = result.Str("version");
                var failed = FailedAttempt(version);
                _status.Text = "已下载并校验 v" + version + " 的完整安装包。安装会关闭当前窗口并在完成后重新打开。" + LastAttemptNote();
                _install.IsEnabled = true;
                if (_startup && failed)
                {
                    // Do not repeat the same failed install on a recovery start.
                    _status.Text = "上次安装 v" + version + " 未完成。本次先进入当前可用版本；进入后可在“检查更新”中重试。";
                    Decide("进入课堂");
                    return;
                }
                // A verified complete update must be installed; the startup gate has
                // no skip action and restarts the same role after the install.
                await InstallAsync();
                return;
            }
            _status.Text = notice.Length > 0
                ? notice
                : result.Bool("current")
                    ? "已是最新版本，正在进入课堂。"
                    : "没有可用更新，正在进入课堂。";
            _install.IsEnabled = false;
            if (_startup && result.Bool("current"))
            {
                _decided = true;
                DialogResult = true;
            }
            else Decide("进入课堂");
        }
        catch (CoreException error)
        {
            _status.Text = "检查更新失败：" + MainWindow.MapError(error.Message) + "。当前版本仍可正常进入课堂。";
            _install.IsEnabled = false;
            Decide("进入课堂");
        }
        finally
        {
            _transferActive=false;
            if(!StartedUpdate){WindowStyle=WindowStyle.SingleBorderWindow;_later.Visibility=Visibility.Visible;}
            _checking = false;
            _check.IsEnabled = !_handoffUnknown;
            if (!StartedUpdate) _progress.Visibility = Visibility.Collapsed;
            LogLayout();
        }
    }

    /// <summary>Evidence helper: closes the gate after a capture, bypassing the modal guard.</summary>
    internal void CloseForEvidence()
    {
        _decided = true;
        Close();
    }

    private void LogLayout()
    {
        var root = Content as FrameworkElement;
        App.Trace($"update window layout: window={ActualWidth}x{ActualHeight} root={root?.ActualWidth}x{root?.ActualHeight} status={_status.ActualWidth}x{_status.ActualHeight}");
    }

    private void Decide(string label)
    {
        if (!_startup) return;
        _enter.IsEnabled = true;
        _enter.Content = label;
        _status.Text += " 可点击“" + label + "”继续。";
    }

    private bool _installFailed;

    private async Task InstallAsync()
    {
        try {
            var stateFile = Path.Combine(_core.DataDirectory, "update-state.json");
            var previous = File.Exists(stateFile) ? JsonNode.Parse(File.ReadAllText(stateFile)) : null;
            if (previous.Bool("pending")) {
                _handoffUnknown = true; _install.IsEnabled = false;
                _status.Text = "上一份更新交接仍未确认，请先完成或取消现有安装程序。当前版本保持可用。";
                Decide("进入课堂"); return;
            }
        } catch { }
        var installer = _result?.Get("installer");
        var path = installer?.Str("path") ?? "";
        var kind = installer?.Str("kind") == "msi" ? "msi" : "setup";
        var version = installer?.Str("version") ?? "";
        if (!File.Exists(path))
        {
            await FailInstallAsync("更新安装包不可用", "请重新检查更新以下载完整安装包。", version, kind, path, 2);
            return;
        }

        _install.IsEnabled = false;
        _progress.Visibility = Visibility.Visible;
        try
        {
            var current = await _core.CallAsync("update-installer");
            if (current == null || current.Str("path") != path || current.Str("version") != version || current.Str("role") != _core.Role)
            {
                _progress.Visibility = Visibility.Collapsed;
                _status.Text = "当前无法安装更新，请结束课堂后重新检查。";
                Decide("进入课堂");
                return;
            }
            _status.Text = "正在请求管理员授权并启动更新安装程序…";
            var helper = Path.Combine(AppContext.BaseDirectory, "UpdateHandoff.exe");
            var folder = Directory.CreateTempSubdirectory("uuuclass-update-");
            var detached = Path.Combine(folder.FullName, "UpdateHandoff.exe");
            File.Copy(helper, detached);
            var start = new ProcessStartInfo(detached)
            {
                UseShellExecute = false,
                RedirectStandardOutput = true,
                CreateNoWindow = true,
            };
            foreach (var arg in new[] {
                Environment.ProcessId.ToString(), path, kind, version,
                Environment.ProcessPath!, _core.DataDirectory, current.Str("sha512"), current.Long("size").ToString(), _core.Role, current.Str("componentCache"),
            }) start.ArgumentList.Add(arg);
            using var process = Process.Start(start) ?? throw new InvalidOperationException("无法启动更新助手");
            using var acknowledgementDeadline = new CancellationTokenSource(TimeSpan.FromSeconds(120));
            string? ready;
            try { ready = await process.StandardOutput.ReadLineAsync(acknowledgementDeadline.Token); }
            catch (OperationCanceledException) {
                _handoffUnknown = true; _installFailed = true; _progress.Visibility = Visibility.Collapsed;
                _status.Text = "管理员授权或更新交接尚未确认，当前版本保持打开。请先完成或取消现有授权窗口，再重新启动客户端检查。";
                _check.IsEnabled = false; _install.IsEnabled = false; Decide("进入课堂");
                return;
            }
            if (ready != "started")
            {
                var code = int.TryParse(ready, out var reported) ? reported : -1;
                await FailInstallAsync(code == 1223 ? "已取消管理员授权" : "无法启动更新安装程序",
                    "当前版本可继续使用。", version, kind, path, code);
                return;
            }
        }
        catch (Exception error)
        {
            var code = error is System.ComponentModel.Win32Exception win32 ? win32.NativeErrorCode : -1;
            await FailInstallAsync("无法启动更新助手", MainWindow.MapError(error.Message), version, kind, path, code);
            return;
        }
        StartedUpdate = true;
        _decided = true;
        _status.Text = "安装程序已启动。客户端将退出，安装结束后重新打开。";
        await _owner.ExitForUpdateAsync();
    }

    private async Task FailInstallAsync(string title, string detail, string version, string kind, string path, int code)
    {
        _installFailed = true;
        _progress.Visibility = Visibility.Collapsed;
        _status.Text = title + "。当前版本仍可正常使用。";
        RecordAttempt(version, code, kind, path, pending: code == 1460);
        if (code == 1460) { _handoffUnknown = true; _install.IsEnabled = false; _check.IsEnabled = false; }
        Decide("进入课堂");
        _enter.IsEnabled = true;
        if (_startup) _install.IsEnabled = false;
        await _owner.ShowOperationErrorAsync(title, detail, "安装失败不会影响已安装的版本和课堂数据。");
    }

    private bool FailedAttempt(string version)
    {
        try
        {
            var file = Path.Combine(_core.DataDirectory, "update-state.json");
            if (!File.Exists(file)) return false;
            var node = JsonNode.Parse(File.ReadAllText(file));
            if (node == null || node.Bool("success")) return false;
            if (node.Str("version") != version) return false;
            var at = node.Str("at");
            if (DateTimeOffset.TryParse(at, out var when) && DateTimeOffset.UtcNow - when > TimeSpan.FromHours(12))
                return false;
            return node.Bool("pending") != true;
        }
        catch
        {
            return false;
        }
    }

    private string LastAttemptNote()
    {
        try
        {
            var file = Path.Combine(_core.DataDirectory, "update-state.json");
            if (!File.Exists(file)) return "";
            var node = JsonNode.Parse(File.ReadAllText(file));
            if (node == null || node.Bool("success")) return "";
            return "\n上次安装 v" + node.Str("version") + " 未完成（退出码 " + node.Long("exitCode") + "），可重试。";
        }
        catch
        {
            return "";
        }
    }
    /// <summary>Records the attempt so the next start can report it honestly.</summary>
    private void RecordAttempt(string version, int code, string kind, string path, bool pending = false)
    {
        try
        {
            var directory = _core.DataDirectory;
            Directory.CreateDirectory(directory);
            var record = new JsonObject
            {
                ["at"] = DateTimeOffset.UtcNow.ToString("O"),
                ["version"] = version,
                ["kind"] = kind,
                ["exitCode"] = code,
                ["success"] = !pending && code is 0 or 3010 or 1641,
                ["pending"] = pending,
                ["installer"] = path,
            };
            File.WriteAllText(Path.Combine(directory, "update-state.json"), record.ToJsonString());
        }
        catch
        {
            /* bookkeeping must not mask the install result */
        }
    }
}
