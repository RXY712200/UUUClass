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
        _status.MaxWidth = 512;
        _version.MaxWidth = 512;
        _progress.MaxWidth = 512;
        _progress.MinWidth = 420;
        Title = startup ? "UUUCLASS 启动检查" : "UUUCLASS 更新";
        Width = 588;
        SizeToContent = startup ? SizeToContent.Manual : SizeToContent.Height;
        if (startup) Height = 300;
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

        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 18), Width = 512 };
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
        else actions.Children.Add(Ui.Button("稍后再说", () => Close()));
        root.Children.Add(actions);
        Content = root;
        if (startup)
        {
            Closing += (_, e) =>
            {
                // The gate cannot be dismissed before it reached a decision.
                if (!_decided && !StartedUpdate) e.Cancel = true;
            };
        }

        Loaded += async (_, _) => await CheckAsync(startup || automatic);
    }

    private async Task CheckAsync(bool automatic)
    {
        _check.IsEnabled = false;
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
                _status.Text = "已下载并校验 v" + result.Str("version") + " 的完整安装包。安装会关闭当前窗口并在完成后重新打开。" + LastAttemptNote();
                _install.IsEnabled = true;
                // A verified complete update must be installed; the startup gate has
                // no skip action and restarts the same role after the install.
                if (_startup) await InstallAsync();
                return;
            }
            _status.Text = notice.Length > 0
                ? notice
                : result.Bool("current")
                    ? "已是最新版本，正在进入课堂。"
                    : "没有可用更新，正在进入课堂。";
            _install.IsEnabled = false;
            Decide("进入课堂");
        }
        catch (CoreException error)
        {
            _status.Text = "检查更新失败：" + MainWindow.MapError(error.Message) + "。当前版本仍可正常进入课堂。";
            _install.IsEnabled = false;
            Decide("进入课堂");
        }
        finally
        {
            _check.IsEnabled = true;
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

    /// <summary>
    /// Standard Windows install handoff. A complete offline Setup bundle raises its
    /// own UAC prompt; a bare MSI is started through msiexec with the runas verb so
    /// the per-machine install gets its normal elevation instead of failing with
    /// 1603. The result is recorded, the previous version stays usable on failure,
    /// and the same role is restarted only after a successful install.
    /// </summary>
    private async Task InstallAsync()
    {
        var installer = _result?.Get("installer");
        var path = installer?.Str("path") ?? "";
        var kind = installer?.Str("kind") == "msi" ? "msi" : "bundle";
        var version = installer?.Str("version") ?? "";
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
        {
            await _owner.ShowOperationErrorAsync("更新安装包不可用", "请重新检查更新以下载完整安装包。");
            return;
        }
        var start = kind == "msi"
            ? new ProcessStartInfo
            {
                FileName = "msiexec.exe",
                Arguments = $"/i \"{path}\" /qb /norestart",
                UseShellExecute = true,
                Verb = "runas",
            }
            : new ProcessStartInfo
            {
                FileName = path,
                Arguments = "/quiet /norestart",
                UseShellExecute = true,
            };
        try
        {
            _progress.Visibility = Visibility.Visible;
            _status.Text = kind == "msi"
                ? "正在请求管理员权限并安装更新，请不要关闭电脑…"
                : "正在安装更新，请不要关闭电脑…";
            var process = Process.Start(start) ?? throw new InvalidOperationException("无法启动安装程序");
            await process.WaitForExitAsync();
            var code = process.ExitCode;
            RecordAttempt(version, code, kind, path);
            if (code is 0 or 3010 or 1641)
            {
                _status.Text = "更新已安装，正在重新启动客户端…";
                StartedUpdate = true;
                var executable = Environment.ProcessPath;
                if (!string.IsNullOrWhiteSpace(executable) && File.Exists(executable))
                {
                    await Task.Delay(600);
                    Process.Start(new ProcessStartInfo { FileName = executable, UseShellExecute = true });
                }
                Application.Current.Shutdown();
                return;
            }
            _progress.Visibility = Visibility.Collapsed;
            var cancelled = code is 1602 or 1223;
            _status.Text = cancelled
                ? "已取消安装（未取得管理员权限或用户取消）。当前版本仍可正常使用。"
                : "安装未完成（退出码 " + code + "）。当前版本仍可正常使用，可稍后重试。";
            await _owner.ShowOperationErrorAsync(
                cancelled ? "已取消更新安装" : "更新安装未完成",
                cancelled
                    ? "更新需要管理员授权。取消后当前版本和服务端课堂都不受影响。"
                    : "安装程序返回 " + code + "。Windows Installer 已回滚本次安装，当前版本仍可使用；如需修复可运行同一安装包的修复选项。");
        }
        catch (System.ComponentModel.Win32Exception error) when (error.NativeErrorCode == 1223)
        {
            _progress.Visibility = Visibility.Collapsed;
            RecordAttempt(version, 1223, kind, path);
            _status.Text = "已取消管理员授权，当前版本继续可用。";
        }
        catch (Exception error)
        {
            _progress.Visibility = Visibility.Collapsed;
            RecordAttempt(version, -1, kind, path);
            await _owner.ShowOperationErrorAsync("更新安装失败", MainWindow.MapError(error.Message));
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
    private void RecordAttempt(string version, int code, string kind, string path)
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
                ["success"] = code is 0 or 3010 or 1641,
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
