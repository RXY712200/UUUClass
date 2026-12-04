using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>Teacher dialogs: about, roster, members, server profile, import roster.</summary>
public partial class MainWindow
{
    private async Task ShowAboutAsync()
    {
        var role = IsTeacher ? "教师端" : "学生端";
        var version = await GetAppVersionAsync();
        var dialog = new AboutWindow(role, version, IsTeacher) { Owner = this };
        dialog.ShowDialog();
        if (!IsTeacher && dialog.MaintenanceRequested) await ShowStudentMaintenanceAsync();
    }

    private async Task<string> GetAppVersionAsync()
    {
        if (string.IsNullOrEmpty(AppVersion) && _core != null)
        {
            try
            {
                var version = await _core.CallAsync("app-version");
                SetAppVersion(version?.GetValue<string>() ?? "未知");
            }
            catch
            {
                SetAppVersion("未知");
            }
        }
        return string.IsNullOrEmpty(AppVersion) ? "未知" : AppVersion;
    }

    private async Task ShowStudentMaintenanceAsync()
    {
        if (_core == null) return;
        JsonNode? status=null;
        try{status=await _core.CallAsync("student-maintenance-status");}
        catch(CoreException error){ShowError("维护状态读取失败，可重新打开重试："+MapError(error.Message));return;}
        var dialog = new StudentMaintenanceWindow(status, _bridge!, _core, RefreshMaintenanceReleaseAsync) { Owner = this };
        dialog.ShowDialog();
        await RefreshMaintenanceReleaseAsync();
    }

    private async Task ShowStudentSettingsAsync()
    {
        if (_core == null) return;
        var join = await _core.CallAsync("join-status");
        var media = await _core.CallAsync("media-state");
        var dialog = new StudentSettingsWindow(_core, _state, join, media) { Owner = this };
        dialog.ShowDialog();
    }

    private void ShowTeacherMaintenance()
    {
        var dialog = new TeacherMaintenanceWindow(this) { Owner = this };
        dialog.ShowDialog();
    }

    private void ShowImportRosterDialog()
    {
        if (Classroom == null || Classroom.HasEnded())
        {
            ShowError("请先创建正在使用的课堂");
            return;
        }
        var dialog = new ImportRosterWindow(Classroom, async (text, bytes) =>
        {
            if (bytes != null)
            {
                var result = await _core!.CallAsync("import-roster", new JsonObject { ["bytesBase64"] = Convert.ToBase64String(bytes) }, 120);
                if (result.Bool("ok", true) == false) ShowError(MapError(result.Get("error").Str("message", "导入失败")));
                else ShowInfo("已导入 Excel 名单");
            }
            else
            {
                await ActAsync("roster", new JsonObject { ["text"] = text });
            }
            await RefreshAsync();
        }) { Owner = this };
        dialog.ShowDialog();
    }

    private void ShowMembersDialog()
    {
        var dialog = new MembersWindow(this) { Owner = this };
        dialog.ShowDialog();
    }

    private void ShowServerProfileDialog()
    {
        if (_core == null) return;
        var dialog = new ServerProfileWindow(_core) { Owner = this };
        dialog.ShowDialog();
    }

    /// <summary>Snapshot used by the members dialog: capacity, rounds and labels.</summary>
    internal JsonNode? MembersSnapshot() => _state;
    internal JsonNode? MembersClassroom() => Classroom;

    internal async Task DisconnectStudentAsync(string studentId)
    {
        var classroom = Classroom;
        if (classroom == null) return;
        var session = classroom.Get("sessions").Get(studentId);
        var arguments = new JsonObject
        {
            ["id"] = studentId,
            ["classroom"] = classroom.Str("id"),
            ["token"] = session?.GetValue<string>() ?? "",
        };
        await ActAsync("disconnect", arguments);
        await RefreshAsync();
    }

    internal async Task SetMemberWindowPolicyAsync(string? studentId, string mode)
    {
        var arguments = new JsonObject();
        if (string.IsNullOrEmpty(studentId)) arguments["global"] = mode == "enable";
        else
        {
            arguments["studentId"] = studentId;
            arguments["mode"] = mode;
        }
        await ActAsync("windowPolicy", arguments);
    }

    /// <summary>
    /// One class-wide action for fullscreen and topmost together. Both wire fields
    /// are always written, so a legacy mixed state is resolved by the next action.
    /// </summary>
    internal async Task SetMemberFullscreenTopmostAsync(bool enabled)
    {
        await ActAsync("windowPolicy", new JsonObject
        {
            ["global"] = enabled,
            ["onTop"] = enabled,
        });
    }

    internal async Task SetMemberOnTopAsync(bool onTop)
    {
        await ActAsync("windowPolicy", new JsonObject { ["onTop"] = onTop });
    }

    /// <summary>Owner-authorized maintenance correction through the gated boundary.</summary>
    internal async Task<JsonNode?> CorrectRecordAsync(string action, JsonObject payload)
    {
        if (_core == null) return null;
        try
        {
            var result=await _core.CallAsync("maintenance-correct", new JsonArray(action, payload));
            await RefreshAsync();return result;
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("记录更正失败", MapError(error.Message));
            return null;
        }
    }

    /// <summary>Owner-authorized maintenance gate; returns the current status.</summary>
    internal async Task<JsonNode?> ToggleMaintenanceAsync(string password, bool enable)
    {
        if (_core == null) return null;
        try
        {
            return await _core.CallAsync("maintenance-toggle", new JsonArray(password, enable));
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync(enable ? "维护模式未能启用" : "维护模式未能退出", MapError(error.Message));
            return null;
        }
    }

    internal async Task<JsonNode?> MaintenanceStatusAsync()
    {
        if (_core == null) return null;
        try
        {
            return await _core.CallAsync("maintenance-status");
        }
        catch (CoreException)
        {
            return null;
        }
    }

    internal Task RefreshMembersAsync() => RefreshAsync();
}

public sealed class AboutWindow : Window
{
    public bool MaintenanceRequested { get; private set; }
    private readonly List<char> _keys = new();

    public AboutWindow(string role, string version, bool isTeacher)
    {
        Title = "关于 UUU课堂";
        Width = 420;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 20) };
        root.Children.Add(Ui.Heading("关于 UUU课堂"));
        root.Children.Add(new TextBlock
        {
            Text = $"{role} · 版本 {version} · UUU课堂",
            FontSize = 14,
            TextWrapping = TextWrapping.Wrap,
        });
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        Content = root;
        if (!isTeacher)
        {
            InputMethod.SetIsInputMethodEnabled(root,false);
            PreviewKeyDown += (_, e) =>
            {
                var key=e.Key==Key.ImeProcessed?e.ImeProcessedKey:e.Key==Key.System?e.SystemKey:e.Key;
                if (key is >= Key.A and <= Key.Z)
                {
                    _keys.Add((char)('A' + (key - Key.A)));
                    if (_keys.Count > 7) _keys.RemoveAt(0);
                    if (new string(_keys.ToArray()) == "QUIVELD")
                    {
                        MaintenanceRequested = true;
                        Close();
                    }
                }
            };
        }
        Loaded += (_, _) => Focus();
    }
}

public sealed class StudentMaintenanceWindow : Window
{
    private readonly PasswordBox _password = new() { Width = 240, Margin = new Thickness(0, 6, 0, 6) };
    private readonly TextBlock _status = new() { TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 10, 0, 0), Foreground = Ui.Muted };
    private readonly UiBridge _bridge;
    private readonly CoreClient _core;

    public StudentMaintenanceWindow(JsonNode? status, UiBridge bridge, CoreClient core, Func<Task>? onChanged=null)
    {
        _bridge = bridge;
        _core = core;
        _onChanged=onChanged;
        Title = "本机维护";
        Width = 480;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 20) };
        root.Children.Add(Ui.Heading("本机维护"));
        _note = Ui.Note("");
        root.Children.Add(_note);
        _password.PasswordChar = '●';
        root.Children.Add(_password);
        var actions = new WrapPanel { Margin = new Thickness(0, 6, 0, 0) };
        actions.Children.Add(Ui.Button("启用本机维护", async () =>
        {
            if(_pending)return;_pending=true;Apply(_lastStatus);
            try
            {
                var result = await _core.CallAsync("student-maintenance-authenticate", JsonValue.Create(_password.Password));
                _password.Clear();
                _status.Text = "本机维护已启用，直到您退出或课堂结束。";
                Apply(result);
                if(_onChanged!=null)await _onChanged();
            }
            catch (CoreException error)
            {
                _status.Text = "启用失败：" + MapError(error.Message);
            }
            finally{_pending=false;Apply(_lastStatus);}
        }));
        actions.Children.Add(Ui.Button("解除本机窗口限制（10 分钟）", async () =>
        {
            if(_pending)return;_pending=true;Apply(_lastStatus);
            try
            {
                var result = await _core.CallAsync("student-maintenance-release-window", JsonValue.Create(10));
                _status.Text = result.Bool("active")
                    ? "本机窗口限制已解除，到期或退出维护后自动恢复。"
                    : "窗口限制解除未生效。";
                Apply(await _core.CallAsync("student-maintenance-status"));
                if(_onChanged!=null)await _onChanged();
            }
            catch (CoreException error)
            {
                _status.Text = "解除窗口限制失败：" + MapError(error.Message);
            }
            finally{_pending=false;Apply(_lastStatus);}
        }));
        actions.Children.Add(Ui.Button("退出本机维护", async () =>
        {
            if(_pending)return;_pending=true;Apply(_lastStatus);
            try
            {
                var result = await _core.CallAsync("student-maintenance-revoke", JsonValue.Create(_password.Password));
                _password.Clear();
                _status.Text = "本机维护已退出，窗口限制恢复。";
                Apply(result);
                if(_onChanged!=null)await _onChanged();
            }
            catch (CoreException error)
            {
                _status.Text = "退出失败：" + MapError(error.Message);
            }
            finally{_pending=false;Apply(_lastStatus);}
        }));
        actions.Children.Add(Ui.Button("导出本机诊断日志", async () =>
        {
            if(_pending)return;_pending=true;Apply(_lastStatus);
            try
            {
                var result = await _core.CallAsync("student-maintenance-export-diagnostics");
                _status.Text = result.Bool("ok") ? "诊断日志已导出：" + result.Str("path") : "已取消导出。";
            }
            catch (CoreException error)
            {
                _status.Text = MapError(error.Message);
            }
            finally{_pending=false;Apply(_lastStatus);}
        }));
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        root.Children.Add(_status);
        Content = root;
        _actions=actions;
        foreach(var button in actions.Children.OfType<Button>().Take(4)){
            button.PreviewMouseLeftButtonDown+=(_,e)=>{if(_pending)e.Handled=true;};
        }
        Apply(status);
    }

    private TextBlock _note = null!;
    private readonly Func<Task>? _onChanged;
    private WrapPanel _actions=null!;
    private bool _pending;
    private JsonNode? _lastStatus;

    /// <summary>Shows the authoritative local-maintenance state including the window release.</summary>
    private void Apply(JsonNode? status)
    {
        _lastStatus=status;
        var provisioned = status.Bool("provisioned");
        var localActive = status.Bool("localActive");
        var release = status.Get("windowRelease");
        var released = release.Bool("active");
        var buttons=_actions.Children.OfType<Button>().ToArray();
        buttons[0].IsEnabled=provisioned&&!localActive&&!_pending;
        foreach(var button in buttons.Skip(1).Take(3))button.IsEnabled=provisioned&&localActive&&!_pending;
        _note.Text = !provisioned
            ? "本机未配置维护凭据：学生本机维护不可用。请使用所有者提供的私有学生安装包。"
            : localActive
                ? "本机维护已启用，仅供本机所有者使用；不会修改其他主机的课堂记录。"
                : "本机维护凭据已配置。启用后可执行受限诊断操作和本机窗口限制解除。";
        if(status.Str("initializationError").Length>0)_note.Text=status.Str("initializationError");
        if (released)
        {
            var until = DateTimeOffset.FromUnixTimeMilliseconds(release.Long("releasedUntil")).ToLocalTime();
            _note.Text += " 窗口限制解除至 " + until.ToString("HH:mm:ss") + "。";
        }
    }

    private static string MapError(string message) => MainWindow.MapError(message);
}

public sealed class ImportRosterWindow : Window
{
    private readonly TextBox _roster = new() { Height = 110, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    private readonly TextBox _first = new() { Text = "001", Width = 110 };
    private readonly TextBox _last = new() { Text = "120", Width = 110 };
    private readonly TextBlock _excelResult = new() { TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 8, 0, 0), Foreground = Ui.Muted };

    public ImportRosterWindow(JsonNode classroom, Func<string, byte[]?, Task> save)
    {
        Title = "导入学生名单";
        Width = 640;
        Height = 640;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 20) };
        root.Children.Add(Ui.Heading("导入学生名单"));
        root.Children.Add(new TextBlock { Text = "学生名单与学号范围", FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 0, 0, 6) });
        root.Children.Add(new TextBlock { Text = "学号列表：用换行或逗号分隔", FontSize = 12, Foreground = Ui.Muted });
        root.Children.Add(_roster);
        var fileButton = Ui.Button("导入文本/CSV 名单…", () =>
        {
            var dialog = new Microsoft.Win32.OpenFileDialog { Filter = "文本名单|*.txt;*.csv|所有文件|*.*" };
            if (dialog.ShowDialog(this) != true) return;
            try
            {
                _roster.Text = File.ReadAllText(dialog.FileName);
            }
            catch (Exception error)
            {
                MessageBox.Show(this, "无法读取名单文件：" + error.Message, "导入学生名单");
            }
        });
        root.Children.Add(fileButton);
        var range = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 8, 0, 0) };
        range.Children.Add(new TextBlock { Text = "起始学号", FontSize = 12, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 6, 0) });
        range.Children.Add(_first);
        range.Children.Add(new TextBlock { Text = "结束学号", FontSize = 12, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(14, 0, 6, 0) });
        range.Children.Add(_last);
        root.Children.Add(range);
        root.Children.Add(Ui.Button("生成学号范围（追加）", () =>
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(_first.Text.Trim(), "^[0-9]{1,128}$") || !System.Text.RegularExpressions.Regex.IsMatch(_last.Text.Trim(), "^[0-9]{1,128}$") || !System.Numerics.BigInteger.TryParse(_first.Text.Trim(), out var first) || !System.Numerics.BigInteger.TryParse(_last.Text.Trim(), out var last) || first < 0 || last < first || last - first >= 120)
            {
                MessageBox.Show(this, "学号范围无效", "导入学生名单");
                return;
            }
            var width = Math.Max(_first.Text.Trim().Length, _last.Text.Trim().Length);
            var lines = new List<string>();
            for (var value = first; value <= last; value++) lines.Add(value.ToString(new string('0', width)));
            _roster.Text = string.Join(Environment.NewLine, _roster.Text.Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(line => line.Trim()).Concat(lines));
        }));
        var saveButton = Ui.Button("保存名单", async () =>
        {
            await save(_roster.Text, null);
        }, primary: true);
        root.Children.Add(saveButton);
        root.Children.Add(new TextBlock { Text = "Excel 学生名单", Style = (Style)new TextBlock().Style, FontSize = 14, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 18, 0, 4) });
        root.Children.Add(Ui.Note("创建课堂后导入。仅支持 .xlsx：第一行直接填写，不要表头；A 列为学号，B 列为姓名。长学号和带前导零的学号请按文本保存。缺失学号或姓名会明确标记为未知。每次最多导入 120 条记录。"));
        var excelButton = Ui.Button("导入 Excel 名单", async () =>
        {
            var dialog = new Microsoft.Win32.OpenFileDialog { Filter = "Excel 名单|*.xlsx", Title = "导入 Excel 学生名单" };
            if (dialog.ShowDialog(this) != true) return;
            try
            {
                var size = new FileInfo(dialog.FileName).Length;
                if (size <= 0 || size > 5 * 1024 * 1024)
                {
                    _excelResult.Text = "名单文件必须为 5 MB 以内的 .xlsx 文件。";
                    return;
                }
                var bytes = await File.ReadAllBytesAsync(dialog.FileName);
                await save("", bytes);
            }
            catch (Exception error)
            {
                _excelResult.Text = MainWindow.MapError(error.Message);
            }
        });
        root.Children.Add(excelButton);
        root.Children.Add(_excelResult);
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        Content = new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }
}

public sealed class ServerProfileWindow : Window
{
    private readonly CoreClient _core;
    private readonly TextBox _name = new() { Text = "" };
    private readonly ComboBox _mode = new();
    private readonly TextBox _endpoint = new();
    private readonly TextBox _port = new();
    private readonly TextBox _route = new();
    private readonly TextBox _appIds = new();
    private readonly TextBox _trust = new();
    private readonly TextBox _relayConfig = new();
    private readonly TextBox _frpc = new();
    private readonly TextBox _tlsCert = new();
    private readonly TextBox _tlsKey = new();
    private readonly CheckBox _clearProtected = new() { Content = "清除已保存的受保护本机路径" };
    private readonly TextBlock _status = new() { TextWrapping = TextWrapping.Wrap, FontFamily = new FontFamily("Consolas"), FontSize = 12 };
    private readonly ListBox _list = new() { Height = 90 };
    private string _loadedId = "";
    private bool _restartPrompted;

    public ServerProfileWindow(CoreClient core)
    {
        _core = core;
        Title = "服务器配置";
        Width = 700;
        Height = 760;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        _mode.Items.Add(new ComboBoxItem { Content = "Volcengine RTC + 自有 VPS/中继", Tag = "volcengine-vps" });
        _mode.Items.Add(new ComboBoxItem { Content = "实验性自托管分发", Tag = "self-hosted-experimental" });
        _mode.SelectedIndex = 0;
        var root = new StackPanel { Margin = new Thickness(24, 20, 24, 18) };
        root.Children.Add(Ui.Heading("服务器配置"));
        var advanced = new StackPanel();
        advanced.Children.Add(Ui.Note("受保护的本机路径留空表示保留已保存值；只有在勾选清除时才会删除。实验性功能：未经真实服务器测试，不保证实际可用性。"));
        advanced.Children.Add(Labeled("配置名称", _name));
        advanced.Children.Add(Labeled("模式", _mode));
        advanced.Children.Add(Labeled("服务器地址", _endpoint));
        advanced.Children.Add(Labeled("端口", _port));
        advanced.Children.Add(Labeled("中继公开路由", _route));
        advanced.Children.Add(Labeled("AppId 列表（逗号分隔，仅标识）", _appIds));
        advanced.Children.Add(Labeled("信任/CA 引用", _trust));
        advanced.Children.Add(Labeled("本机 frpc 配置文件绝对路径（受保护）", _relayConfig));
        advanced.Children.Add(Labeled("本机 frpc 可执行文件绝对路径（受保护）", _frpc));
        advanced.Children.Add(Labeled("本机 TLS 证书绝对路径（受保护）", _tlsCert));
        advanced.Children.Add(Labeled("本机 TLS 私钥绝对路径（受保护）", _tlsKey));
        advanced.Children.Add(_clearProtected);
        root.Children.Add(new Expander { Header = "高级维护（通常无需修改）", IsExpanded = false, Content = advanced });
        var buttons = new WrapPanel();
        buttons.Children.Add(Ui.Button("导入部署配置…", async () => await ImportConfigAsync(), primary: true));
        buttons.Children.Add(Ui.Button("保存配置", async () => await SaveAsync()));
        buttons.Children.Add(Ui.Button("选择配置", async () => await SelectAsync()));
        buttons.Children.Add(Ui.Button("删除配置", async () => await DeleteAsync()));
        buttons.Children.Add(Ui.Button("连接检查", async () => await CheckAsync()));
        buttons.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(buttons);
        root.Children.Add(new TextBlock { Text = "已保存配置", FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 14, 0, 4) });
        root.Children.Add(_list);
        _status.Margin = new Thickness(0, 8, 0, 0);
        root.Children.Add(_status);
        Content = new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        Loaded += async (_, _) => await LoadAsync();
    }

    private static StackPanel Labeled(string label, Control control)
    {
        var panel = new StackPanel { Margin = new Thickness(0, 0, 0, 4) };
        panel.Children.Add(new TextBlock { Text = label, FontSize = 12, Foreground = Ui.Muted });
        control.Margin = new Thickness(0, 2, 0, 4);
        panel.Children.Add(control);
        return panel;
    }

    /// <summary>
    /// Import a teacher `.uuuconfig` file: choose, review the validated profiles and
    /// then merge or replace. The protected local paths stay on this host.
    /// </summary>
    private async Task ImportConfigAsync()
    {
        try
        {
            var result = await _core.CallAsync("provision-import", null, 600);
            if (result == null) return;
            await LoadAsync();
            _status.Text = result.Str("message") + " " + _status.Text;
            if(result.Bool("restartRequired")) await PromptRestartIfNeededAsync();
        }
        catch (CoreException error)
        {
            _status.Text = "导入失败：" + MainWindow.MapError(error.Message);
        }
    }

    private async Task<string?> AskImportModeAsync(int count, string names, long bytes)
    {
        var import = new MessageDialogWindow(
            "导入服务器配置",
            $"已校验 {count} 个配置：{names}（{Math.Max(1, bytes / 1024)} KB）",
            "合并不会覆盖同名已保存配置；替换会以文件内容替换本机配置。本机受保护路径不会从文件导入。",
            new[] { "合并导入", "替换现有配置", "取消" },
            0,
            2,
            MessageBoxImage.Question)
        {
            Owner = this,
        };
        if (import.ShowDialog() != true) return null;
        return import.Response switch
        {
            0 => "merge",
            1 => "replace",
            _ => null,
        };
    }

    private async Task LoadAsync()
    {
        try
        {
            var status = await _core.CallAsync("server-profiles-status");
            var profiles = status.Get("profiles").Arr();
            _list.Items.Clear();
            foreach (var profile in profiles)
                _list.Items.Add($"{profile.Str("name")} · {profile.Str("mode")} · {profile.Str("endpoint", "未填写")}");
            // Protected paths are intentionally omitted from the public profile.
            // Clear the edit buffers after reload so switching profiles cannot
            // copy the previous profile's newly entered paths into another one.
            foreach (var field in new[] { _relayConfig, _frpc, _tlsCert, _tlsKey }) field.Clear();
            _clearProtected.IsChecked = false;
            var selected = status.Get("selected") as JsonNode;
            _loadedId = selected?.Str("id") ?? "";
            if (selected != null)
            {
                _name.Text = selected.Str("name");
                _mode.SelectedIndex = selected.Str("mode") == "self-hosted-experimental" ? 1 : 0;
                _endpoint.Text = selected.Str("endpoint");
                _port.Text = selected.Long("port") == 0 ? "" : selected.Long("port").ToString();
                _route.Text = selected.Str("route");
                _trust.Text = selected.Str("trust");
                _appIds.Text = string.Join(",", selected.Get("appIdPool").Arr().Select(item => item?.GetValue<string>() ?? ""));
            }
            var selectedIndex = profiles.ToList().FindIndex(item => item.Str("id") == _loadedId);
            if (selectedIndex >= 0) _list.SelectedIndex = selectedIndex;
            var readiness = status.Get("readiness");
            _status.Text =
                (selected == null ? "尚未选择服务器配置。可导入 .uuuconfig 或选择已有配置。" : "当前配置：" + selected.Str("name")) +
                "\n状态：" + readiness.Str("reason", "未知") +
                (status.Bool("restartRequired") ? "\n已保存的更改需要重启应用后才会生效。" : "");
        }
        catch (CoreException error)
        {
            _status.Text = MainWindow.MapError(error.Message);
        }
    }

    private JsonObject Payload()
    {
        var payload = new JsonObject
        {
            ["name"] = _name.Text.Trim(),
            ["mode"] = (_mode.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "volcengine-vps",
            ["endpoint"] = _endpoint.Text.Trim(),
            ["port"] = int.TryParse(_port.Text.Trim(), out var port) ? port : 0,
            ["route"] = _route.Text.Trim(),
            ["appIdPool"] = new JsonArray(_appIds.Text.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(value => (JsonNode?)JsonValue.Create(value)).ToArray()),
            ["trust"] = _trust.Text.Trim(),
            ["relayConfigPath"] = _relayConfig.Text.Trim(),
            ["frpcPath"] = _frpc.Text.Trim(),
            ["tlsCertPath"] = _tlsCert.Text.Trim(),
            ["tlsKeyPath"] = _tlsKey.Text.Trim(),
        };
        if (!string.IsNullOrEmpty(_loadedId)) payload["id"] = _loadedId;
        if (_clearProtected.IsChecked == true)
            payload["clearProtected"] = new JsonArray("relayConfigPath", "frpcPath", "tlsCertPath", "tlsKeyPath", "hostCapability", "liveIngress");
        return payload;
    }

    private async Task SaveAsync()
    {
        try
        {
            await _core.CallAsync("server-profiles-save", Payload());
            await LoadAsync();
            _status.Text = "服务器配置已保存。\n" + _status.Text;
            await PromptRestartIfNeededAsync();
        }
        catch (CoreException error)
        {
            _status.Text = "保存失败：" + MainWindow.MapError(error.Message);
        }
    }

    private async Task SelectAsync()
    {
        try
        {
            var status = await _core.CallAsync("server-profiles-status");
            var index = _list.SelectedIndex;
            var profile = index < 0 ? null : status.Get("profiles").Arr().At(index);
            if (profile == null)
            {
                _status.Text = "请先保存配置";
                return;
            }
            await _core.CallAsync("server-profiles-select", JsonValue.Create(profile.Str("id")));
            await LoadAsync();
            await PromptRestartIfNeededAsync();
        }
        catch (CoreException error)
        {
            _status.Text = MainWindow.MapError(error.Message);
        }
    }

    private async Task DeleteAsync()
    {
        try
        {
            var status = await _core.CallAsync("server-profiles-status");
            var profile = _list.SelectedIndex < 0 ? null : status.Get("profiles").Arr().At(_list.SelectedIndex);
            if (profile == null)
            {
                _status.Text = "请先选择要删除的服务器配置。";
                return;
            }
            await _core.CallAsync("server-profiles-delete", JsonValue.Create(profile.Str("id")));
            await LoadAsync();
            _status.Text = "服务器配置已删除。\n" + _status.Text;
        }
        catch (CoreException error)
        {
            _status.Text = "删除失败：" + MainWindow.MapError(error.Message);
        }
    }

    private async Task CheckAsync()
    {
        try
        {
            _status.Text = "正在检查服务器连接…";
            var check = await _core.CallAsync("server-profiles-check", null, 45);
            var state = check.Str("state");
            var reason = check.Str("reason");
            _status.Text = "连接检查：" + (string.IsNullOrEmpty(reason) ? state : reason);
            if (state == "restart-required") await PromptRestartAsync();
        }
        catch (CoreException error)
        {
            _status.Text = "连接检查失败：" + MainWindow.MapError(error.Message);
        }
    }

    private async Task PromptRestartIfNeededAsync()
    {
        if (_restartPrompted) return;
        try
        {
            var status = await _core.CallAsync("server-profiles-status");
            if (!status.Bool("restartRequired")) return;
        }
        catch
        {
            return;
        }
        await PromptRestartAsync();
    }

    private async Task PromptRestartAsync()
    {
        if (_restartPrompted) return;
        _restartPrompted = true;
        var dialog = new MessageDialogWindow(
            "需要重启应用",
            "服务器配置已保存或切换，需要重启应用后才会使用新的服务器配置。",
            "未重启时课堂与作业仍可使用，但不会连接新的媒体服务器。",
            new[] { "立即重启", "稍后" },
            0,
            1,
            MessageBoxImage.Information)
        {
            Owner = this,
        };
        var restart = dialog.ShowDialog() == true && dialog.Response == 0;
        if (restart)
        {
            Close();
            (Application.Current.MainWindow as MainWindow)?.RestartApplication();
        }
        else
        {
            _restartPrompted = false;
        }
        await Task.CompletedTask;
    }
}

public sealed class TeacherMaintenanceWindow : Window
{
    private readonly MainWindow _owner;
    private readonly TextBlock _status = new() { FontSize = 13, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Ink };
    private readonly TextBlock _detail = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Muted, Margin = new Thickness(0, 8, 0, 0) };
    private readonly TextBlock _correctionResult = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Muted, Margin = new Thickness(0, 8, 0, 0) };
    private readonly ComboBox _action = new() { Width = 190 };
    private readonly ComboBox _student = new() { Width = 220 };
    private readonly ComboBox _scope = new() { Width = 220 };
    private readonly ComboBox _value = new() { Width = 190 };
    private readonly TextBox _reason = new() { Margin = new Thickness(0, 4, 0, 8) };
    private readonly Button _apply;
    private readonly StackPanel _scopeRow;
    private readonly StackPanel _correctionPanel;

    public TeacherMaintenanceWindow(MainWindow owner)
    {
        _owner = owner;
        Title = "记录更正";
        Width = 620;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        _apply = Ui.Button("应用更正", async () => await ApplyCorrectionAsync(), primary: true);

        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 18) };
        root.Children.Add(Ui.Heading("记录更正"));
        root.Children.Add(Ui.Note("教师可直接更正签到、抽查、作答与连接记录，无需维护模式或密码。更正只改课堂记录本身，原始提交与缩略图保持可查，每次更正都会写入审核记录。"));
        root.Children.Add(_status);
        root.Children.Add(_detail);

        _correctionPanel = new StackPanel { Margin = new Thickness(0, 14, 0, 0), Visibility = Visibility.Visible };
        _correctionPanel.Children.Add(Ui.Label("更正课堂记录（教师权限，写入审核记录）"));
        foreach (var action in new[]
                 {
                     ("签到记录", "attendance"), ("课堂抽查", "check"), ("窗口策略", "window"),
                     ("连接记录", "connection"), ("作答记录", "submission"),
                 })
            _action.Items.Add(new ComboBoxItem { Content = action.Item1, Tag = action.Item2 });
        _action.SelectedIndex = 0;
        _action.SelectionChanged += (_, _) => RefreshCorrectionTargets();
        _student.SelectionChanged += (_, _) => RefreshCorrectionTargets();
        var actionRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 6, 0, 0) };
        actionRow.Children.Add(_action);
        actionRow.Children.Add(Ui.Note("  对象："));
        actionRow.Children.Add(_student);
        _correctionPanel.Children.Add(actionRow);

        _scopeRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 6, 0, 0) };
        _scopeRow.Children.Add(Ui.Note("记录："));
        _scopeRow.Children.Add(_scope);
        _correctionPanel.Children.Add(_scopeRow);

        var valueRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 6, 0, 0) };
        valueRow.Children.Add(Ui.Note("更正为："));
        valueRow.Children.Add(_value);
        valueRow.Children.Add(_apply);
        _correctionPanel.Children.Add(valueRow);
        _correctionPanel.Children.Add(Ui.Label("更正原因"));
        _correctionPanel.Children.Add(_reason);
        _correctionPanel.Children.Add(_correctionResult);
        root.Children.Add(_correctionPanel);

        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        Content = root;
        RefreshCorrectionTargets();
    }

    private string SelectedTag(ComboBox box) =>
        (box.SelectedItem as ComboBoxItem)?.Tag as string ?? "";

    private bool _refreshingCorrections;
    private void RefreshCorrectionTargets()
    {
        if(_refreshingCorrections)return;_refreshingCorrections=true;
        try{
        var selected=SelectedTag(_student);
        var classroom = _owner.Classroom;
        _student.Items.Clear();
        foreach (var (id, record) in _owner.StudentKeys(classroom))
        {
            var name = record.Str("name", id);
            _student.Items.Add(new ComboBoxItem { Content = name + "（" + id + "）", Tag = id });
        }
        _student.SelectedItem=_student.Items.OfType<ComboBoxItem>().FirstOrDefault(x=>(string?)x.Tag==selected);
        if (_student.Items.Count > 0 && _student.SelectedIndex < 0) _student.SelectedIndex = 0;
        var target=SelectedTag(_student);

        var action = SelectedTag(_action);
        _scope.Items.Clear();
        _value.Items.Clear();
        _scopeRow.Visibility = Visibility.Visible;
        void AddScope(string text, string tag) => _scope.Items.Add(new ComboBoxItem { Content = text, Tag = tag });
        void AddValue(string text, string tag) => _value.Items.Add(new ComboBoxItem { Content = text, Tag = tag });

        if (action == "attendance")
        {
            foreach (var round in classroom.Get("attendance").Arr().Where(x=>x.Get("participants").Arr().Any(p=>p?.GetValue<string>()==target)))
                AddScope("签到 " + round.Str("id"), round.Str("id"));
            AddValue("已签到", "true");
            AddValue("未签到", "false");
        }
        else if (action == "check")
        {
            foreach (var check in classroom.Get("checks").Arr().Where(x=>x.Get("finalized")!=null&&x.Get("participants").Arr().Any(p=>p?.GetValue<string>()==target)))
                AddScope("抽查 " + check.Str("id"), check.Str("id"));
            AddValue("已确认", "confirmed");
            AddValue("已拒绝", "declined");
            AddValue("未响应", "missed");
            AddValue("未知", "unknown");
        }
        else if (action == "submission")
        {
            foreach (var exercise in classroom.Get("exercises").Arr().Where(x=>x.Get("participants").Arr().Any(p=>p?.GetValue<string>()==target)))
                AddScope("练习 " + exercise.Str("title", exercise.Str("id")), exercise.Str("id"));
            AddValue("按已提交计", "submitted");
            AddValue("按未提交计", "none");
            AddValue("清除更正", "clear");
        }
        else if (action == "window")
        {
            _scopeRow.Visibility = Visibility.Collapsed;
            AddValue("跟随教师", "follow");
            AddValue("强制启用", "enable");
            AddValue("豁免", "exempt");
        }
        else
        {
            _scopeRow.Visibility = Visibility.Collapsed;
            AddValue("已连接", "connected");
            AddValue("已断开", "disconnected");
            AddValue("清除记录", "clear");
        }
        if (_scope.Items.Count > 0) _scope.SelectedIndex = 0;
        if (_value.Items.Count > 0) _value.SelectedIndex = 0;
        _apply.IsEnabled=target.Length>0&&(_scopeRow.Visibility!=Visibility.Visible||_scope.Items.Count>0);
        }finally{_refreshingCorrections=false;}
    }

    private async Task ApplyCorrectionAsync()
    {
        var action = SelectedTag(_action);
        var studentId = SelectedTag(_student);
        var reason = _reason.Text.Trim();
        if (reason.Length == 0)
        {
            _correctionResult.Text = "请填写更正原因。";
            return;
        }
        var payload = new JsonObject { ["studentId"] = studentId, ["reason"] = reason };
        string value;
        if (action == "attendance")
        {
            payload["check"] = SelectedTag(_scope);
            value = SelectedTag(_value);
            payload["value"] = value == "true";
        }
        else if (action == "check")
        {
            payload["check"] = SelectedTag(_scope);
            payload["outcome"] = SelectedTag(_value);
        }
        else if (action == "submission")
        {
            payload["exercise"] = SelectedTag(_scope);
            payload["status"] = SelectedTag(_value);
        }
        else if (action == "window")
        {
            payload["mode"] = SelectedTag(_value);
        }
        else
        {
            payload["status"] = SelectedTag(_value);
        }
        var result = await _owner.CorrectRecordAsync(action, payload);
        if (result == null) return;
        var audit = result.Get("audit");
        _correctionResult.Text = "已更正：" + action + " " + studentId + " → " +
            (audit.Get("after")?.ToString() ?? "（已记录）");
        RefreshCorrectionTargets();
    }


}
