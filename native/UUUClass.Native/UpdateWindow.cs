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
        else actions.Children.Add(Ui.Button("稍后再说", () => Close()));
        root.Children.Add(actions);
        Content = root;
        if (startup)
        {
            Closing += (_, e) =>
            {
                // The gate cannot be dismissed before it reached a decision.
                if (!_decided && !StartedUpdate && !_installFailed) e.Cancel = true;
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
                var version = result.Str("version");
                var failed = FailedAttempt(version);
                _status.Text = "已下载并校验 v" + version + " 的完整安装包。安装会关闭当前窗口并在完成后重新打开。" + LastAttemptNote();
                _install.IsEnabled = true;
                if (_startup && failed)
                {
                    // Do not repeat the same failed install on a recovery start.
                    _status.Text = "上次安装 v" + version + " 未完成。本次先进入当前可用版本；可点击“安装更新并重启”重试。";
                    Decide("进入课堂");
                    return;
                }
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

    private bool _installFailed;

    /// <summary>
    /// Verified update handoff.
    ///
    /// The installer is started first. A small detached helper (PowerShell) waits
    /// for the installer to exit, checks its exit code and the installed role
    /// version in Windows Installer/Inno registration, and relaunches the new
    /// version on success or the still-intact old executable on failure/cancellation.
    /// The current window then stops its core and exits so the installer can replace
    /// the binaries. A failed or cancelled *start* (UAC 1223, exception) keeps this
    /// window usable instead.
    /// </summary>
    private async Task InstallAsync()
    {
        var installer = _result?.Get("installer");
        var path = installer?.Str("path") ?? "";
        var kind = installer?.Str("kind") == "msi" ? "msi" : "setup";
        var version = installer?.Str("version") ?? "";
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
        {
            await FailInstallAsync("更新安装包不可用", "请重新检查更新以下载完整安装包。", version, kind, path);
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
                Arguments = "/SILENT /NORESTART /SUPPRESSMSGBOXES",
                UseShellExecute = true,
            };
        _progress.Visibility = Visibility.Visible;
        _status.Text = "正在请求管理员授权并启动更新安装程序…";
        Process? process;
        try
        {
            process = Process.Start(start);
            if (process == null) throw new InvalidOperationException("无法启动安装程序");
        }
        catch (System.ComponentModel.Win32Exception error) when (error.NativeErrorCode == 1223)
        {
            await FailInstallAsync("已取消管理员授权", "更新需要 Windows 管理员授权。取消后当前版本继续可用，课堂数据不受影响。", version, kind, path);
            return;
        }
        catch (Exception error)
        {
            await FailInstallAsync("无法启动更新安装程序", MainWindow.MapError(error.Message), version, kind, path);
            return;
        }

        try
        {
            StartHandoffHelper(process.Id, path, kind, version);
        }
        catch (Exception error)
        {
            App.Trace("update handoff helper failed: " + error.Message);
        }
        RecordAttempt(version, 0, kind, path, pending: true);
        StartedUpdate = true;
        _decided = true;
        _status.Text = "安装程序已启动，客户端将退出以完成更新；安装完成后会自动重新打开。";
        try
        {
            if (_core != null) await _core.CallAsync("shutdown", new JsonObject { ["promptStatistics"] = false }, 30);
        }
        catch (CoreException)
        {
            /* the installer can close the core process itself */
        }
        await Task.Delay(400);
        Application.Current.Shutdown();
    }

    /// <summary>
    /// Writes and starts the detached handoff helper. This is one small PowerShell
    /// file, not a general updater framework: wait for the installer, read the
    /// installed role version, relaunch the right executable and record the result.
    /// </summary>
    private void StartHandoffHelper(int installerPid, string installerPath, string kind, string version)
    {
        var executable = Environment.ProcessPath ?? "";
        var role = _owner.IsTeacher ? "teacher" : "student";
        var data = _core.DataDirectory;
        var script = Path.Combine(Path.GetTempPath(), "uuuclass-update-handoff.ps1");
        File.WriteAllText(script, HandoffScript);
        var arguments =
            $"-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"{script}\" " +
            $"-InstallerPid {installerPid} -Installer \"{installerPath}\" -Kind {kind} -Role {role} " +
            $"-TargetVersion \"{version}\" -AppPath \"{executable}\" -DataDir \"{data}\"";
        Process.Start(new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = arguments,
            UseShellExecute = false,
            CreateNoWindow = true,
        });
    }

    private const string HandoffScript = """
        param(
          [Parameter(Mandatory=$true)][int]$InstallerPid,
          [Parameter(Mandatory=$true)][string]$Installer,
          [string]$Kind = 'setup',
          [string]$Role = 'teacher',
          [string]$TargetVersion = '',
          [string]$AppPath = '',
          [string]$DataDir = ''
        )
        $log = Join-Path $DataDir 'update-handoff.log'
        function Note([string]$text) {
          try { Add-Content -Path $log -Value ((Get-Date).ToString('o') + ' ' + $text) -Encoding UTF8 } catch { }
        }
        try {
          $process = Get-Process -Id $InstallerPid -ErrorAction SilentlyContinue
          $code = $null
          $finished = $false
          if ($process) {
            $finished = $process.WaitForExit(1800000)
            if ($finished) { try { $code = $process.ExitCode } catch { $code = $null } }
          } else {
            $finished = $true
          }
          Note "installer finished=$finished code=$code kind=$Kind target=$TargetVersion role=$Role"

          $installedVersion = ''
          $installLocation = ''
          $roots = @(
            'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
            'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
            'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
          )
          foreach ($root in $roots) {
            foreach ($entry in (Get-ItemProperty $root -ErrorAction SilentlyContinue)) {
              if ($entry.DisplayName -notlike '*UUU课堂*') { continue }
              if ($entry.DisplayName -like '*测试*') { continue }
              if ($Role -eq 'teacher' -and ($entry.InstallLocation -match 'Teacher' -or $entry.DisplayName -match '教师')) {
                $installedVersion = [string]$entry.DisplayVersion
                $installLocation = [string]$entry.InstallLocation
              } elseif ($Role -eq 'student' -and ($entry.InstallLocation -match 'Student' -or $entry.DisplayName -match '学生')) {
                $installedVersion = [string]$entry.DisplayVersion
                $installLocation = [string]$entry.InstallLocation
              }
            }
          }

          $success = $finished -and ($code -in @(0, 3010, 1641)) -and $installLocation -and ($installedVersion -ne '')
          if ($success) {
            try { $success = ([version]$installedVersion -ge [version]$TargetVersion) } catch { $success = $false }
          }
          $candidate = ''
          if ($installLocation) { $candidate = Join-Path $installLocation 'UUUClass.Native.exe' }
          if (-not ($success -and (Test-Path $candidate))) { $success = $false; $candidate = $AppPath }
          if (-not (Test-Path $candidate)) { $candidate = '' }

          $stateFile = Join-Path $DataDir 'update-state.json'
          $state = @{}
          if (Test-Path $stateFile) {
            try { $state = Get-Content $stateFile -Raw | ConvertFrom-Json -AsHashtable } catch { $state = @{} }
          }
          $state['success'] = [bool]$success
          $state['pending'] = $false
          $state['installedVersion'] = $installedVersion
          $state['installedLocation'] = $installLocation
          $state['handoffExitCode'] = $code
          $state['relaunched'] = $candidate
          $state['at'] = (Get-Date).ToUniversalTime().ToString('o')
          $state['handoffFinished'] = $finished
          try { $state | ConvertTo-Json -Depth 4 | Set-Content -Path $stateFile -Encoding UTF8 } catch { }
          if ($candidate) {
            try { Start-Process -FilePath $candidate -WorkingDirectory (Split-Path -Parent $candidate) }
            catch { Note ("relaunch failed: " + $_.Exception.Message) }
            Note "relaunched $candidate success=$success installed=$installedVersion"
          } else {
            Note "no executable to relaunch success=$success installed=$installedVersion"
          }
        } catch {
          Note ("handoff failed: " + $_.Exception.Message)
          if ($AppPath -and (Test-Path $AppPath)) {
            try { Start-Process -FilePath $AppPath } catch { }
          }
        }
        """;

    private async Task FailInstallAsync(string title, string detail, string version, string kind, string path)
    {
        _installFailed = true;
        _progress.Visibility = Visibility.Collapsed;
        _status.Text = title + "。当前版本仍可正常使用。";
        RecordAttempt(version, 1223, kind, path);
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
