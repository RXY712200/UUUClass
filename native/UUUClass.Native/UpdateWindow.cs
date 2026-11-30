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

    public UpdateWindow(MainWindow owner, CoreClient core, string currentVersion, bool automatic)
    {
        _owner = owner;
        _core = core;
        Title = "UUUCLASS 更新";
        Width = 520;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        ShowInTaskbar = false;

        _install = Ui.Button("安装更新并重启", async () => await InstallAsync(), primary: true);
        _install.IsEnabled = false;
        _check = Ui.Button("重新检查", async () => await CheckAsync(false));

        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 18) };
        root.Children.Add(Ui.Heading("检查更新"));
        root.Children.Add(_version);
        _version.Text = "当前版本：" + currentVersion;
        root.Children.Add(_status);
        root.Children.Add(_progress);
        var actions = Ui.Actions();
        actions.Children.Add(_check);
        actions.Children.Add(_install);
        actions.Children.Add(Ui.Button("稍后再说", () => Close()));
        root.Children.Add(actions);
        Content = root;

        Loaded += async (_, _) => await CheckAsync(automatic);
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
                return;
            }
            if (result.Str("action") == "restart" && result.Get("installer") != null)
            {
                _status.Text = "已下载并校验 v" + result.Str("version") + " 的完整安装包。安装会关闭当前窗口并在完成后重新打开。";
                _install.IsEnabled = true;
                return;
            }
            _status.Text = notice.Length > 0
                ? notice
                : result.Bool("current")
                    ? "已是最新版本。"
                    : "没有可用更新，已可正常进入课堂。";
            _install.IsEnabled = false;
        }
        catch (CoreException error)
        {
            _status.Text = "检查更新失败：" + MainWindow.MapError(error.Message) + "。可继续使用当前版本。";
            _install.IsEnabled = false;
        }
        finally
        {
            _check.IsEnabled = true;
        }
    }

    private async Task InstallAsync()
    {
        var installer = _result?.Get("installer");
        var path = installer?.Str("path") ?? "";
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
        {
            await _owner.ShowOperationErrorAsync("更新安装包不可用", "请重新检查更新以下载完整安装包。");
            return;
        }
        try
        {
            var process = Process.Start(new ProcessStartInfo
            {
                FileName = "msiexec.exe",
                Arguments = $"/i \"{path}\" /qb /norestart",
                UseShellExecute = false,
            });
            if (process == null) throw new InvalidOperationException("无法启动 Windows Installer");
            _progress.Visibility = Visibility.Visible;
            _status.Text = "正在安装更新，请不要关闭电脑…";
            await process.WaitForExitAsync();
            if (process.ExitCode != 0 && process.ExitCode != 3010)
            {
                _progress.Visibility = Visibility.Collapsed;
                _status.Text = "安装未完成（msiexec 退出码 " + process.ExitCode + "）。当前版本仍可使用，可稍后重试。";
                await _owner.ShowOperationErrorAsync("更新安装未完成",
                    "Windows Installer 返回 " + process.ExitCode + "。当前版本仍可继续使用。");
                return;
            }
            StartedUpdate = true;
            var executable = Environment.ProcessPath;
            if (!string.IsNullOrWhiteSpace(executable) && File.Exists(executable))
            {
                Process.Start(new ProcessStartInfo { FileName = executable, UseShellExecute = true });
            }
            Application.Current.Shutdown();
        }
        catch (Exception error)
        {
            _progress.Visibility = Visibility.Collapsed;
            await _owner.ShowOperationErrorAsync("更新安装失败", MainWindow.MapError(error.Message));
        }
    }
}
