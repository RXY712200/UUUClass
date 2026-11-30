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
        var status = await _core.CallAsync("student-maintenance-status");
        var dialog = new StudentMaintenanceWindow(status, _bridge!, _core) { Owner = this };
        dialog.ShowDialog();
    }

    private void ShowImportRosterDialog()
    {
        if (Classroom == null)
        {
            ShowError("请先创建课堂");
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

    internal async Task SetMemberOnTopAsync(bool onTop)
    {
        await ActAsync("windowPolicy", new JsonObject { ["onTop"] = onTop });
    }

    internal Task RefreshMembersAsync() => RefreshAsync();
}

public sealed class AboutWindow : Window
{
    public bool MaintenanceRequested { get; private set; }
    private readonly List<char> _keys = new();

    public AboutWindow(string role, string version, bool isTeacher)
    {
        Title = "关于 UUUCLASS";
        Width = 420;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 20) };
        root.Children.Add(Ui.Heading("关于 UUUCLASS"));
        root.Children.Add(new TextBlock
        {
            Text = $"{role} · 版本 {version} · UUUCLASS",
            FontSize = 14,
            TextWrapping = TextWrapping.Wrap,
        });
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        Content = root;
        if (!isTeacher)
        {
            KeyDown += (_, e) =>
            {
                if (e.Key is >= Key.A and <= Key.Z)
                {
                    _keys.Add(char.ToUpperInvariant((char)e.Key));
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

    public StudentMaintenanceWindow(JsonNode? status, UiBridge bridge, CoreClient core)
    {
        _bridge = bridge;
        _core = core;
        Title = "本机维护";
        Width = 480;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 20) };
        root.Children.Add(Ui.Heading("本机维护"));
        root.Children.Add(Ui.Note(status.Bool("configured")
            ? status.Bool("active")
                ? "本机维护已启用，仅供本机所有者使用；不会修改其他主机的课堂记录。"
                : "本机维护凭据已配置。启用后可在本机执行受限诊断操作。"
            : "本机维护未配置，普通学生入口不可用。"));
        _password.PasswordChar = '●';
        root.Children.Add(_password);
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("启用本机维护", async () =>
        {
            try
            {
                await _core.CallAsync("student-maintenance-authenticate", new JsonObject { ["password"] = _password.Password });
                _status.Text = "本机维护已启用，直到您退出或课堂结束。";
            }
            catch (CoreException error)
            {
                _status.Text = MapError(error.Message);
            }
        }));
        actions.Children.Add(Ui.Button("退出本机维护", async () =>
        {
            try
            {
                await _core.CallAsync("student-maintenance-revoke", new JsonObject { ["password"] = _password.Password });
                _status.Text = "本机维护已退出。";
            }
            catch (CoreException error)
            {
                _status.Text = MapError(error.Message);
            }
        }));
        actions.Children.Add(Ui.Button("导出本机诊断日志", async () =>
        {
            try
            {
                var result = await _core.CallAsync("student-maintenance-export-diagnostics");
                _status.Text = result.Bool("ok") ? "诊断日志已导出：" + result.Str("path") : "已取消导出。";
            }
            catch (CoreException error)
            {
                _status.Text = MapError(error.Message);
            }
        }));
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        root.Children.Add(_status);
        Content = root;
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
            if (dialog.ShowDialog(this) == true) _roster.Text = File.ReadAllText(dialog.FileName);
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
            if (!int.TryParse(_first.Text.Trim(), out var first) || !int.TryParse(_last.Text.Trim(), out var last) || last < first || last - first >= 120)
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
        var excelButton = Ui.Button("导入 Excel 名单", () =>
        {
            var dialog = new Microsoft.Win32.OpenFileDialog { Filter = "Excel 名单|*.xlsx", Title = "导入 Excel 学生名单" };
            if (dialog.ShowDialog(this) != true) return;
            var bytes = File.ReadAllBytes(dialog.FileName);
            _ = Task.Run(async () =>
            {
                try
                {
                    await Dispatcher.InvokeAsync(async () => await save("", bytes));
                }
                catch (Exception error)
                {
                    _excelResult.Text = MainWindow.MapError(error.Message);
                }
            });
        });
        root.Children.Add(excelButton);
        root.Children.Add(_excelResult);
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        Content = new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }
}

public sealed class MembersWindow : Window
{
    private readonly MainWindow _owner;
    private readonly StackPanel _body = new();
    private readonly TextBlock _summary = new() { FontSize = 12, Foreground = Ui.Muted, TextWrapping = TextWrapping.Wrap };
    private readonly CheckBox _history = new() { Content = "显示历史身份与已离开记录", FontSize = 13 };
    private readonly CheckBox _fullscreen = new() { Content = "全班全屏", FontSize = 13 };
    private readonly CheckBox _onTop = new() { Content = "全班置顶", FontSize = 13 };
    private readonly System.Windows.Threading.DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(1) };

    public MembersWindow(MainWindow owner)
    {
        _owner = owner;
        Title = "学生名单与状态";
        Width = 1320;
        Height = 820;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new Grid { Margin = new Thickness(20, 18, 20, 18) };
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        var heading = Ui.Heading("学生名单与状态");
        root.Children.Add(heading);
        Grid.SetRow(heading, 0);

        _summary.Margin = new Thickness(0, 0, 0, 8);
        root.Children.Add(_summary);
        Grid.SetRow(_summary, 1);

        var toolbar = new WrapPanel { Margin = new Thickness(0, 0, 0, 8) };
        toolbar.Children.Add(_history);
        var policy = new WrapPanel { HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(20, 0, 0, 0) };
        policy.Children.Add(_fullscreen);
        policy.Children.Add(_onTop);
        toolbar.Children.Add(policy);
        root.Children.Add(toolbar);
        Grid.SetRow(toolbar, 2);

        _body.Margin = new Thickness(0);
        var scroll = new ScrollViewer { Content = _body, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        root.Children.Add(scroll);
        Grid.SetRow(scroll, 4);

        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        Grid.SetRow(actions, 5);

        _history.Checked += (_, _) => Render();
        _history.Unchecked += (_, _) => Render();
        var classroom = _owner.MembersClassroom();
        if (classroom != null)
        {
            var windowPolicy = classroom.Get("windowPolicy");
            _fullscreen.IsChecked = windowPolicy.Bool("global");
            _onTop.IsChecked = windowPolicy.Bool("onTop");
        }
        _fullscreen.Click += async (_, _) => await _owner.SetMemberWindowPolicyAsync(null, _fullscreen.IsChecked == true ? "enable" : "follow");
        _onTop.Click += async (_, _) => await _owner.SetMemberOnTopAsync(_onTop.IsChecked == true);
        Content = root;
        Loaded += async (_, _) =>
        {
            await _owner.RefreshMembersAsync();
            Render();
            _timer.Tick += async (_, _) =>
            {
                if (IsActive) await _owner.RefreshMembersAsync();
                Render();
            };
            _timer.Start();
        };
        Closed += (_, _) => _timer.Stop();
    }

    private void Render()
    {
        var classroom = _owner.MembersClassroom();
        var state = _owner.MembersSnapshot();
        _body.Children.Clear();
        if (classroom == null)
        {
            _body.Children.Add(new TextBlock
            {
                Text = "尚未创建课堂。创建课堂并导入名单后，这里才会显示学生状态；不会自动产生未知学生。",
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 18, 0, 0),
                Foreground = Ui.Muted,
            });
            return;
        }
        var capacity = classroom.Get("capacity");
        var attendance = classroom.Get("attendance").At(-1);
        var exercise = _owner.CurrentExercise();
        var exerciseSubmissions = exercise?.Get("submissions").Count() ?? 0;
        var exerciseParticipants = exercise?.Get("participants").Count() ?? classroom.Get("roster").Count();
        _summary.Text = $"名单 {capacity.Long("roster")} 人 · 当前在线 {capacity.Long("total")} 人（已知 {capacity.Long("activeKnown")}，未知 {capacity.Long("activeUnknown")}）"
            + $" · 本轮签到 {attendance?.Get("confirmations").Count() ?? 0}/{attendance?.Get("participants").Count() ?? classroom.Get("roster").Count()}"
            + $" · 本次交卷 {exerciseSubmissions}/{exerciseParticipants}";

        var rows = new List<(string Id, JsonNode? Record, bool Live)>();
        var sessions = classroom.Get("sessions");
        var roster = classroom.Get("roster").Arr().Select(item => item?.GetValue<string>() ?? "").Where(item => item.Length > 0).ToHashSet();
        foreach (var (id, record) in _owner.StudentKeys(classroom))
        {
            var live = sessions.Get(id) is not null;
            var known = roster.Contains(id) || classroom.Get("students").Get(id) is not null;
            var unknownLive = !classroom.Bool("ended") && classroom.Get("unmatched").Get(id) is not null;
            if (!_history.IsChecked == true && !live && !known && !unknownLive) continue;
            rows.Add((id, record, live));
        }
        if (rows.Count == 0)
        {
            _body.Children.Add(new TextBlock
            {
                Text = "当前课堂还没有学生加入。名单中的学生会显示在这里；这里不会生成演示或未知学生。",
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 18, 0, 0),
                Foreground = Ui.Muted,
            });
            return;
        }

        var grid = new Grid();
        var headers = new[] { "学生", "状态", "签到", "作答", "手动抽查", "自动抽查", "抽查合计", "窗口策略", "学生端版本", "操作" };
        foreach (var _ in headers) grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        for (var column = 0; column < headers.Length; column++)
        {
            var header = new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(0xEE, 0xF2, 0xEF)),
                Padding = new Thickness(10, 9, 10, 9),
                BorderBrush = Ui.Line,
                BorderThickness = new Thickness(0, 0, 1, 1),
                Child = new TextBlock { Text = headers[column], FontSize = 12, FontWeight = FontWeights.SemiBold },
            };
            Grid.SetColumn(header, column);
            grid.Children.Add(header);
        }
        var rowIndex = 1;
        foreach (var (id, record, live) in rows)
        {
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            string Cell(int column, UIElement content)
            {
                var border = new Border
                {
                    Padding = new Thickness(10, 9, 10, 9),
                    BorderBrush = Ui.Line,
                    BorderThickness = new Thickness(0, 0, 1, 1),
                    Child = content,
                };
                Grid.SetColumn(border, column);
                Grid.SetRow(border, rowIndex);
                grid.Children.Add(border);
                return "";
            }
            var status = live
                ? "在线"
                : classroom.Get("identityArchive").Get(id) != null
                    ? "曾加入，当前离线"
                    : "从未加入";
            var admin = classroom.Get("adminConnection").Get(id);
            if (admin != null) status += admin.Str("status") == "connected" ? "（维护记录：在线）" : "（维护记录：离线）";
            var manual = CheckCell(classroom, id, "manual");
            var automatic = CheckCell(classroom, id, "automatic");
            Cell(0, new TextBlock { Text = _owner.StudentLabel(classroom, id), FontSize = 12, TextWrapping = TextWrapping.Wrap, MaxWidth = 220 });
            Cell(1, new TextBlock { Text = status, FontSize = 12, TextWrapping = TextWrapping.Wrap, MaxWidth = 170 });
            Cell(2, new TextBlock { Text = AttendanceCell(classroom, id), FontSize = 12 });
            Cell(3, new TextBlock { Text = SubmissionCell(classroom, id), FontSize = 12 });
            Cell(4, new TextBlock { Text = manual, FontSize = 12 });
            Cell(5, new TextBlock { Text = automatic, FontSize = 12 });
            Cell(6, new TextBlock { Text = manual == "未抽查" && automatic == "未抽查" ? "未抽查" : manual + " / " + automatic, FontSize = 12 });
            var policyCombo = new ComboBox { Width = 128 };
            policyCombo.Items.Add(new ComboBoxItem { Content = "跟随全班", Tag = "follow" });
            policyCombo.Items.Add(new ComboBoxItem { Content = "强制启用", Tag = "enable" });
            policyCombo.Items.Add(new ComboBoxItem { Content = "明确豁免", Tag = "exempt" });
            var mode = classroom.Get("windowPolicy").Get("overrides").Str(id, "follow");
            policyCombo.SelectedIndex = mode switch { "enable" => 1, "exempt" => 2, _ => 0 };
            var capturedId = id;
            policyCombo.SelectionChanged += async (_, _) =>
            {
                if (policyCombo.SelectedItem is ComboBoxItem item)
                    await _owner.SetMemberWindowPolicyAsync(capturedId, item.Tag?.ToString() ?? "follow");
            };
            Cell(7, policyCombo);
            Cell(8, new TextBlock { Text = classroom.Get("studentVersions").Str(id, "未知"), FontSize = 12 });
            if (live)
            {
                var release = Ui.Button("释放席位", async () =>
                {
                    await _owner.DisconnectStudentAsync(capturedId);
                    Render();
                });
                release.Margin = new Thickness(0);
                release.Padding = new Thickness(8, 4, 8, 4);
                Cell(9, release);
            }
            else Cell(9, new TextBlock { Text = "", FontSize = 12 });
            rowIndex++;
        }
        _body.Children.Add(grid);
    }

    private static string AttendanceCell(JsonNode classroom, string id)
    {
        var total = 0;
        var confirmed = 0;
        foreach (var round in classroom.Get("attendance").Arr())
        {
            if (round.Get("participants").Arr().All(item => item?.GetValue<string>() != id)) continue;
            total++;
            if (round.Get("confirmations").Get(id) != null) confirmed++;
        }
        return total == 0 ? "0/0" : $"{confirmed}/{total}";
    }

    private static string SubmissionCell(JsonNode classroom, string id)
    {
        var total = 0;
        var submitted = 0;
        foreach (var exercise in classroom.Get("exercises").Arr())
        {
            if (exercise.Get("participants").Arr().All(item => item?.GetValue<string>() != id)) continue;
            total++;
            if (exercise.Get("submissions").Get(id) != null) submitted++;
        }
        return total == 0 ? "0/0" : $"{submitted}/{total}";
    }

    private static string CheckCell(JsonNode classroom, string id, string trigger)
    {
        var delivered = 0;
        var confirmed = 0;
        var missed = 0;
        var declined = 0;
        var unknown = 0;
        foreach (var check in classroom.Get("checks").Arr())
        {
            if (check.Str("trigger") != trigger) continue;
            if (check.Get("participants").Arr().All(item => item?.GetValue<string>() != id)) continue;
            if (check.Get("delivered").Get(id) != null) delivered++;
            if (check.Get("confirmed").Get(id) != null) confirmed++;
            if (check.Get("declined").Get(id) != null) declined++;
            else if (check.Get("confirmed").Get(id) == null && check.Long("until") < DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) missed++;
            if (check.Get("delivered").Get(id) == null && check.Long("until") < DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) unknown++;
        }
        if (delivered + confirmed + missed + declined == 0) return "未抽查";
        return $"{delivered}/{confirmed}/{missed}/{declined}/{unknown}";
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
        root.Children.Add(Ui.Note("受保护的本机路径留空表示保留已保存值；只有在勾选清除时才会删除。实验性功能：未经真实服务器测试，不保证实际可用性。"));
        root.Children.Add(Labeled("配置名称", _name));
        root.Children.Add(Labeled("模式", _mode));
        root.Children.Add(Labeled("服务器地址", _endpoint));
        root.Children.Add(Labeled("端口", _port));
        root.Children.Add(Labeled("中继公开路由", _route));
        root.Children.Add(Labeled("AppId 列表（逗号分隔，仅标识）", _appIds));
        root.Children.Add(Labeled("信任/CA 引用", _trust));
        root.Children.Add(Labeled("本机 frpc 配置文件绝对路径（受保护）", _relayConfig));
        root.Children.Add(Labeled("本机 frpc 可执行文件绝对路径（受保护）", _frpc));
        root.Children.Add(Labeled("本机 TLS 证书绝对路径（受保护）", _tlsCert));
        root.Children.Add(Labeled("本机 TLS 私钥绝对路径（受保护）", _tlsKey));
        root.Children.Add(_clearProtected);
        var buttons = new WrapPanel();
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

    private async Task LoadAsync()
    {
        try
        {
            var status = await _core.CallAsync("server-profiles-status");
            _status.Text = status.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true });
            _list.Items.Clear();
            foreach (var profile in status.Get("profiles").Arr())
                _list.Items.Add($"{profile.Str("name")} · {profile.Str("mode")} · {profile.Str("endpoint", "未填写")}");
            if (status.Get("selected") is JsonNode selected)
            {
                _name.Text = selected.Str("name");
                _endpoint.Text = selected.Str("endpoint");
                _port.Text = selected.Long("port") == 0 ? "" : selected.Long("port").ToString();
                _route.Text = selected.Str("route");
                _appIds.Text = string.Join(",", selected.Get("appIdPool").Arr().Select(item => item?.GetValue<string>() ?? ""));
            }
        }
        catch (CoreException error)
        {
            _status.Text = MainWindow.MapError(error.Message);
        }
    }

    private JsonObject Payload() => new()
    {
        ["name"] = _name.Text.Trim(),
        ["mode"] = (_mode.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "volcengine-vps",
        ["endpoint"] = _endpoint.Text.Trim(),
        ["port"] = int.TryParse(_port.Text.Trim(), out var port) ? port : 0,
        ["route"] = _route.Text.Trim(),
        ["appIdPool"] = string.Join(",", _appIds.Text.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)),
        ["trust"] = _trust.Text.Trim(),
        ["clearProtected"] = _clearProtected.IsChecked == true,
        ["relayConfigPath"] = _relayConfig.Text.Trim(),
        ["frpcPath"] = _frpc.Text.Trim(),
        ["tlsCertPath"] = _tlsCert.Text.Trim(),
        ["tlsKeyPath"] = _tlsKey.Text.Trim(),
    };

    private async Task SaveAsync()
    {
        try
        {
            await _core.CallAsync("server-profiles-save", Payload());
            await LoadAsync();
        }
        catch (CoreException error)
        {
            _status.Text = MainWindow.MapError(error.Message);
        }
    }

    private async Task SelectAsync()
    {
        try
        {
            var status = await _core.CallAsync("server-profiles-status");
            var index = _list.SelectedIndex;
            var profile = status.Get("profiles").Arr().At(index);
            if (profile == null)
            {
                _status.Text = "请先保存配置";
                return;
            }
            await _core.CallAsync("server-profiles-select", new JsonObject { ["id"] = profile.Str("id") });
            await LoadAsync();
        }
        catch (CoreException error)
        {
            _status.Text = MainWindow.MapError(error.Message);
        }
    }

    private async Task DeleteAsync()
    {
        var status = await _core.CallAsync("server-profiles-status");
        var profile = status.Get("profiles").Arr().At(_list.SelectedIndex);
        if (profile == null) return;
        await _core.CallAsync("server-profiles-delete", new JsonObject { ["id"] = profile.Str("id") });
        await LoadAsync();
    }

    private async Task CheckAsync()
    {
        try
        {
            var readiness = await _core.CallAsync("server-profiles-check");
            _status.Text = readiness.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true });
        }
        catch (CoreException error)
        {
            _status.Text = MainWindow.MapError(error.Message);
        }
    }
}
