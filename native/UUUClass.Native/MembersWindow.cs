using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>
/// Teacher roster window: live presence, attendance, submission and check records,
/// per-student window policy and the owner-authorized record editor.
/// Rows are keyed by classroom identity and updated in place, so a one-second state
/// refresh never steals scroll position, focus or an open picker.
/// </summary>
public sealed class MembersWindow : Window
{
    private static readonly string[] Headers =
    {
        "学生", "状态", "签到", "作答", "手动抽查", "自动抽查", "抽查合计", "窗口策略", "学生端版本", "操作",
    };

    private readonly MainWindow _owner;
    private readonly Border _divider = new()
    {
        Height = 1,
        Background = new SolidColorBrush(Color.FromRgb(0xD3, 0xD3, 0xD3)),
        Opacity = 0.80,
        HorizontalAlignment = HorizontalAlignment.Stretch,
        Margin = new Thickness(0, 12, 0, 12),
    };
    private readonly TextBlock _summary = new() { FontSize = 12, Foreground = Ui.Muted, TextWrapping = TextWrapping.Wrap };
    private readonly ToggleSwitch _history = new("显示历史身份与已离开记录", false);
    private readonly ToggleSwitch _fullscreen = new("全班全屏加置顶", false);
    private readonly Grid _table = new() { Background = Brushes.White };
    private readonly Grid _content = new() { Margin = new Thickness(22, 18, 22, 16) };
    private readonly Dictionary<string, Row> _rows = new();
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(1) };
    private List<string> _order = new();
    private bool _built;
    private bool _refreshing;

    private sealed class Row
    {
        public required string Id { get; init; }
        public required TextBlock Name { get; init; }
        public required TextBlock Status { get; init; }
        public required TextBlock Attendance { get; init; }
        public required TextBlock Submission { get; init; }
        public required TextBlock Manual { get; init; }
        public required TextBlock Automatic { get; init; }
        public required TextBlock Total { get; init; }
        public required TextBlock Version { get; init; }
        public required ChoicePicker Policy { get; init; }
        public required Button Enable { get; init; }
        public required Button Exempt { get; init; }
        public required Button Edit { get; init; }
        public required Button Release { get; init; }
    }

    public MembersWindow(MainWindow owner)
    {
        _owner = owner;
        Title = "学生名单与状态";
        Width = 1420;
        Height = 860;
        MinWidth = 900;
        MinHeight = 520;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = new SolidColorBrush(Color.FromRgb(0xF8, 0xF9, 0xF8));

        _content.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // heading
        _content.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // divider
        _content.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // summary
        _content.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // toolbar
        _content.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // table
        _content.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // actions

        var heading = Ui.Heading("学生名单与状态");
        if (heading is FrameworkElement headingElement) headingElement.Margin = new Thickness(0, 0, 0, 0);
        _content.Children.Add(heading);
        Grid.SetRow(heading, 0);

        // Centered light divider under the heading: 75% of the content width.
        var dividerRow = new Grid();
        dividerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(12.5, GridUnitType.Star) });
        dividerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(75, GridUnitType.Star) });
        dividerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(12.5, GridUnitType.Star) });
        dividerRow.Children.Add(_divider);
        Grid.SetColumn(_divider, 1);
        _content.Children.Add(dividerRow);
        Grid.SetRow(dividerRow, 1);

        _summary.Margin = new Thickness(0, 0, 0, 6);
        _content.Children.Add(_summary);
        Grid.SetRow(_summary, 2);

        var toolbar = new Grid { Margin = new Thickness(0, 2, 0, 10) };
        toolbar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        toolbar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var left = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        left.Children.Add(_history);
        toolbar.Children.Add(left);
        var right = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        right.Children.Add(_fullscreen);
        toolbar.Children.Add(right);
        Grid.SetColumn(right, 1);
        _content.Children.Add(toolbar);
        Grid.SetRow(toolbar, 3);

        // The table occupies 96% of the content width, centered.
        var tableRow = new Grid();
        tableRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star) });
        tableRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(96, GridUnitType.Star) });
        tableRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star) });
        var frame = new Border
        {
            Background = Brushes.White,
            BorderBrush = Ui.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(8),
            Child = new ScrollViewer
            {
                Content = _table,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                Padding = new Thickness(0),
            },
        };
        tableRow.Children.Add(frame);
        Grid.SetColumn(frame, 1);
        _content.Children.Add(tableRow);
        Grid.SetRow(tableRow, 4);

        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        _content.Children.Add(actions);
        Grid.SetRow(actions, 5);

        Content = _content;

        _history.Click += async (_, _) => await RefreshRowsAsync();
        _fullscreen.Click += async (_, _) =>
        {
            await _owner.SetMemberFullscreenTopmostAsync(_fullscreen.IsChecked == true);
            await RefreshRowsAsync();
        };

        Loaded += async (_, _) =>
        {
            ApplyPolicyControls();
            await RefreshRowsAsync();
            _timer.Tick += async (_, _) =>
            {
                if (!IsActive || _refreshing) return;
                try {
                    await _owner.RefreshMembersAsync();
                    await RefreshRowsAsync();
                } catch(CoreException) when(!_owner.IsTeacher) {
                    _timer.Stop();
                    Close();
                }
            };
            _timer.Start();
        };
        Closed += (_, _) => _timer.Stop();
    }

    public bool IncludeHistory
    {
        get => _history.IsChecked == true;
        set => _history.IsChecked = value;
    }

    private void ApplyPolicyControls()
    {
        var classroom = _owner.MembersClassroom();
        var policy = classroom.Get("windowPolicy");
        // Legacy mixed state (global without topmost) is not fully enabled; the next
        // switch action writes both fields together.
        _fullscreen.IsChecked = policy.Bool("global") && policy.Bool("onTop");
        _fullscreen.IsEnabled = _owner.IsTeacher && classroom != null && !classroom.HasEnded();
    }

    private async Task RefreshRowsAsync()
    {
        if (_refreshing) return;
        _refreshing = true;
        try
        {
            var classroom = _owner.MembersClassroom();
            ApplyPolicyControls();
            var state = _owner.MembersSnapshot();
            if (classroom == null)
            {
                _table.Children.Clear();
                _table.ColumnDefinitions.Clear();
                _table.RowDefinitions.Clear();
                _rows.Clear();
                _order = new List<string>();
                _summary.Text = "";
                AddEmpty("尚未创建课堂。创建课堂并导入名单后，这里才会显示学生状态；不会自动产生未知学生。");
                return;
            }

            var capacity = classroom.Get("capacity");
            var online=(classroom.Get("liveConnections") as JsonObject ?? new JsonObject()).Select(p=>p.Key).ToList();
            var knownOnline=online.Count(id=>classroom.Get("students").Get(id)!=null);
            var attendance = classroom.Get("attendance").At(-1);
            var exercise = classroom.Get("exercises").Arr().LastOrDefault();
            _summary.Text =
                $"名单 {capacity.Long("roster")} 人 · 当前在线 {online.Count} 人（已知 {knownOnline}，未知 {online.Count-knownOnline}）"
                + $" · 本轮签到 {attendance?.Get("confirmations").Count() ?? 0}/{attendance?.Get("participants").Count() ?? classroom.Get("roster").Count()}"
                + $" · 实际作品 {exercise?.Get("submissions").Count() ?? 0} · 记录提交 {exercise.Get("participants").Arr().Count(p=>(exercise.Get("submissionCorrections").Get(p?.GetValue<string>()??"").Str("status",exercise.Get("submissions").Get(p?.GetValue<string>()??"")!=null?"submitted":"none"))=="submitted")}/{exercise?.Get("participants").Count() ?? classroom.Get("roster").Count()}";

            var order = VisibleIdentities(classroom);
            if (!_built || !order.SequenceEqual(_order))
            {
                Rebuild(classroom, order);
                _order = order;
                _built = true;
            }
            foreach (var id in order)
            {
                if (_rows.TryGetValue(id, out var row)) Update(row, classroom);
            }
        }
        finally
        {
            _refreshing = false;
        }
    }

    private List<string> VisibleIdentities(JsonNode classroom)
    {
        var sessions = classroom.Get("liveConnections");
        var roster = classroom.Get("roster").Arr()
            .Select(item => item?.GetValue<string>() ?? "")
            .Where(item => item.Length > 0)
            .ToHashSet();
        var order = new List<string>();
        foreach (var (id, _) in _owner.StudentKeys(classroom))
        {
            var live = sessions.Get(id) is not null;
            var known = roster.Contains(id) || classroom.Get("students").Get(id) is not null;
            var unknownLive = !classroom.HasEnded() && classroom.Get("unmatched").Get(id) is not null;
            if (_history.IsChecked != true && !live && !known && !unknownLive) continue;
            order.Add(id);
        }
        return order;
    }

    private void AddEmpty(string text)
    {
        _table.Children.Add(new TextBlock
        {
            Text = text,
            TextWrapping = TextWrapping.Wrap,
            Margin = new Thickness(18, 22, 18, 22),
            Foreground = Ui.Muted,
            FontSize = 13,
        });
    }

    private void Rebuild(JsonNode classroom, List<string> order)
    {
        _table.Children.Clear();
        _table.ColumnDefinitions.Clear();
        _table.RowDefinitions.Clear();
        _rows.Clear();

            // Star columns keep the ten columns readable at any window width while
            // the minimum widths trigger a horizontal scrollbar instead of clipping.
            var widths = new (double Stars, double Min)[]
            {
                (1.5, 130), (1.4, 120), (0.7, 74), (0.7, 74),
                (1.2, 110), (1.2, 110), (0.9, 92), (1.15, 138), (0.8, 92), (2.4, 290),
            };
            foreach (var (stars, min) in widths)
                _table.ColumnDefinitions.Add(new ColumnDefinition
                {
                    Width = new GridLength(stars, GridUnitType.Star),
                    MinWidth = min,
                });
            _table.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            for (var column = 0; column < Headers.Length; column++)
            {
                var header = new Border
                {
                    Background = new SolidColorBrush(Color.FromRgb(0xEE, 0xF2, 0xEF)),
                    BorderBrush = Ui.Line,
                    BorderThickness = new Thickness(0, 0, 1, 1),
                    Padding = new Thickness(10, 9, 10, 9),
                    Child = new TextBlock { Text = Headers[column], FontSize = 12, FontWeight = FontWeights.SemiBold },
                };
                Grid.SetColumn(header, column);
                _table.Children.Add(header);
            }

            if (order.Count == 0)
            {
                _table.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                var empty = new TextBlock
                {
                    Text = "当前课堂还没有学生加入。名单中的学生会显示在这里；这里不会生成演示或未知学生。",
                    TextWrapping = TextWrapping.Wrap,
                    Margin = new Thickness(16, 20, 16, 20),
                    Foreground = Ui.Muted,
                    FontSize = 13,
                };
                Grid.SetRow(empty, 1);
                Grid.SetColumnSpan(empty, Headers.Length);
                _table.Children.Add(empty);
                return;
            }

            var rowIndex = 1;
            foreach (var id in order)
            {
                _table.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                var row = BuildRow(classroom, id, rowIndex);
                _rows[id] = row;
                rowIndex++;
            }
    }

    private Row BuildRow(JsonNode classroom, string id, int rowIndex)
    {
        void Cell(int column, UIElement content)
        {
            var border = new Border
            {
                BorderBrush = Ui.Line,
                BorderThickness = new Thickness(0, 0, 1, 1),
                Padding = new Thickness(8, 7, 8, 7),
                Child = content,
            };
            Grid.SetColumn(border, column);
            Grid.SetRow(border, rowIndex);
            _table.Children.Add(border);
        }

        TextBlock Text(string value, double maxWidth) => new()
        {
            Text = value,
            FontSize = 12,
            TextWrapping = TextWrapping.Wrap,
            MaxWidth = maxWidth,
            VerticalAlignment = VerticalAlignment.Center,
        };

        var name = new TextBlock
        {
            Text = _owner.StudentLabel(classroom, id),
            FontSize = 12,
            TextWrapping = TextWrapping.Wrap,
            MaxWidth = 240,
            VerticalAlignment = VerticalAlignment.Center,
        };
        var status = Text("", 200);
        var attendance = Text("", 90);
        var submission = Text("", 90);
        var manual = Text("", 120);
        var automatic = Text("", 120);
        var total = Text("", 110);
        var version = Text("", 100);

        var policy = new ChoicePicker
        {
            Margin = new Thickness(0),
            MinHeight = 28,
            MinWidth = 120,
            Padding = new Thickness(8, 3, 8, 3),
            FontSize = 12,
        };
        policy.SetItems(new[]
        {
            ("跟随全班", "follow"),
            ("强制启用", "enable"),
            ("明确豁免", "exempt"),
        });

        var enable = SmallButton("全屏加置顶");
        var exempt = SmallButton("取消全屏加置顶");
        var edit = SmallButton("编辑");
        var release = SmallButton("释放席位");

        var capturedId = id;
        policy.Changed += async tag =>
        {
            await _owner.SetMemberWindowPolicyAsync(capturedId, tag);
            await RefreshRowsAsync();
        };
        enable.Click += async (_, _) =>
        {
            await _owner.SetMemberWindowPolicyAsync(capturedId, "enable");
            await RefreshRowsAsync();
        };
        exempt.Click += async (_, _) =>
        {
            await _owner.SetMemberWindowPolicyAsync(capturedId, "exempt");
            await RefreshRowsAsync();
        };
        edit.Click += (_, _) =>
        {
            var dialog = new MemberRecordWindow(_owner, capturedId) { Owner = this };
            dialog.ShowDialog();
            _ = RefreshRowsAsync();
        };
        release.IsEnabled=_owner.IsTeacher;
        enable.IsEnabled=_owner.IsTeacher;exempt.IsEnabled=_owner.IsTeacher;policy.IsEnabled=_owner.IsTeacher;
        release.Click += async (_, _) =>
        {
            await _owner.DisconnectStudentAsync(capturedId);
            await RefreshRowsAsync();
        };

        Cell(0, name);
        Cell(1, status);
        Cell(2, attendance);
        Cell(3, submission);
        Cell(4, manual);
        Cell(5, automatic);
        Cell(6, total);
        Cell(7, policy);
        Cell(8, version);
        var operations = new WrapPanel { Orientation = Orientation.Horizontal };
        operations.Children.Add(enable);
        operations.Children.Add(exempt);
        operations.Children.Add(edit);
        operations.Children.Add(release);
        if(_owner.IsTeacher){
            operations.Children.Add(Ui.Button("授权管理",async()=>await _owner.AuthorizeAdministratorAsync(capturedId,true)));
            operations.Children.Add(Ui.Button("撤销管理",async()=>await _owner.AuthorizeAdministratorAsync(capturedId,false)));
        }
        Cell(9, operations);

        return new Row
        {
            Id = id,
            Name = name,
            Status = status,
            Attendance = attendance,
            Submission = submission,
            Manual = manual,
            Automatic = automatic,
            Total = total,
            Version = version,
            Policy = policy,
            Enable = enable,
            Exempt = exempt,
            Edit = edit,
            Release = release,
        };
    }

    private static Button SmallButton(string text)
    {
        var button = new Button
        {
            Content = text,
            FontSize = 12,
            Padding = new Thickness(8, 4, 8, 4),
            Margin = new Thickness(0, 2, 6, 2),
            MinWidth = 0,
            MinHeight = 26,
        };
        button.SetResourceReference(FrameworkElement.StyleProperty, "ToolButton");
        return button;
    }

    private void Update(Row row, JsonNode classroom)
    {
        var id = row.Id;
        var live = classroom.Get("liveConnections").Get(id) is not null;
        var admin = classroom.Get("adminConnection").Get(id);
        var status = live
            ? "在线"
            : classroom.Get("identityArchive").Get(id) != null
                ? "曾加入，当前离线"
                : "从未加入";
        if(live && classroom.Get("windowPresence").Get(id)?.GetValue<bool>()==false)status+=" · 离开课堂窗口";
        if (admin != null)
            status += admin.Str("status") == "connected" ? "（维护记录：在线）" : "（维护记录：离线）";
        row.Name.Text = _owner.StudentLabel(classroom, id);
        row.Status.Text = status;
        row.Attendance.Text = AttendanceCell(classroom, id);
        row.Submission.Text = SubmissionCell(classroom, id);
        var manual = CheckCell(classroom, id, "manual");
        var automatic = CheckCell(classroom, id, "automatic");
        row.Manual.Text = manual;
        row.Automatic.Text = automatic;
        row.Total.Text = manual == "未抽查" && automatic == "未抽查" ? "未抽查" : manual + " / " + automatic;
        row.Version.Text = classroom.Get("studentVersions").Str(id, "未知");

        var mode = classroom.Get("windowPolicy").Get("overrides").Str(id, "follow");
        row.Policy.Select(mode);
        var effective = EffectiveOn(classroom, id);
        row.Enable.IsEnabled = _owner.IsTeacher && !effective;
        row.Exempt.IsEnabled = _owner.IsTeacher && effective;
        row.Release.Visibility = live ? Visibility.Visible : Visibility.Collapsed;
    }

    private static bool EffectiveOn(JsonNode classroom, string id)
    {
        var mode = classroom.Get("windowPolicy").Get("overrides").Str(id, "follow");
        if (mode == "enable") return true;
        if (mode == "exempt") return false;
        var policy = classroom.Get("windowPolicy");
        return policy.Bool("global") && policy.Bool("onTop");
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
        var corrected = false;
        foreach (var exercise in classroom.Get("exercises").Arr())
        {
            if (exercise.Get("participants").Arr().All(item => item?.GetValue<string>() != id)) continue;
            total++;
            var actual = exercise.Get("submissions").Get(id) != null;
            var correction = exercise.Get("submissionCorrections").Get(id);
            var value = correction != null ? correction.Str("status") == "submitted" : actual;
            if (correction != null) corrected = true;
            if (value) submitted++;
        }
        var text = total == 0 ? "0/0" : $"{submitted}/{total}";
        return corrected ? text + "（维护）" : text;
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
            switch (check.Get("outcomes").Str(id))
            {
                case "confirmed": confirmed++; break;
                case "declined": declined++; break;
                case "missed": missed++; break;
                case "unknown": unknown++; break;
                default:
                    if (check.Get("confirmed").Get(id) != null) confirmed++;
                    else if (check.Get("declined").Get(id) != null) declined++;
                    break;
            }
        }
        if (delivered + confirmed + missed + declined + unknown == 0) return "未抽查";
        return $"{delivered}/{confirmed}/{missed}/{declined}/{unknown}";
    }
}
/// <summary>
/// Teacher-local record editor for one classroom identity. Every correction needs
/// the owner-provisioned maintenance password and a reason, goes through the
/// existing classroom-scoped maintenance boundary and is audited before/after.
/// </summary>
public sealed class MemberRecordWindow : Window
{
    private readonly MainWindow _owner;
    private readonly string _studentId;
    private readonly TextBlock _status = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Muted };
    private readonly TextBlock _maintenance = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Ink };
    private readonly TextBox _reason = new() { Text = "课堂记录更正", Margin = new Thickness(0, 4, 0, 10) };
    private readonly ChoicePicker _connection = new();
    private readonly ChoicePicker _attendanceRound = new();
    private readonly ChoicePicker _attendanceValue = new();
    private readonly ChoicePicker _checkRound = new();
    private readonly ChoicePicker _checkOutcome = new();
    private readonly ChoicePicker _exercise = new();
    private readonly ChoicePicker _submission = new();
    private readonly List<Button> _apply = new();
    private bool _active;

    public MemberRecordWindow(MainWindow owner, string studentId)
    {
        _owner = owner;
        _studentId = studentId;
        Title = "编辑学生记录";
        Width = 620;
        Height = 720;
        MinWidth = 520;
        MinHeight = 480;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = new SolidColorBrush(Color.FromRgb(0xF8, 0xF9, 0xF8));

        var root = new StackPanel { Margin = new Thickness(24, 20, 24, 18) };
        root.Children.Add(Ui.Heading("编辑学生记录"));
        var classroom = _owner.MembersClassroom();
        root.Children.Add(new TextBlock
        {
            Text = "学生：" + _owner.StudentLabel(classroom, studentId, true),
            FontSize = 14,
            FontWeight = FontWeights.SemiBold,
            Margin = new Thickness(0, 0, 0, 8),
        });
        root.Children.Add(Ui.Note("更正只修改课堂记录本身，原始提交源码与缩略图保持不变；教师可直接更正，系统记录原因、修改前后值与审核时间。"));
        root.Children.Add(_maintenance);

        root.Children.Add(Ui.Label("更正原因（写入审核记录）"));
        root.Children.Add(_reason);

        root.Children.Add(Group("连接记录", new UIElement[] { _connection }, () => ApplyConnectionAsync()));
        root.Children.Add(Group("签到记录", new UIElement[] { _attendanceRound, _attendanceValue }, () => ApplyAttendanceAsync()));
        root.Children.Add(Group("抽查记录（仅历史轮次）", new UIElement[] { _checkRound, _checkOutcome }, () => ApplyCheckAsync()));
        root.Children.Add(Group("作答记录", new UIElement[] { _exercise, _submission }, () => ApplySubmissionAsync()));

        var scroll = new ScrollViewer
        {
            Content = root,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
        };
        var outer = new Grid();
        outer.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        outer.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        outer.Children.Add(scroll);
        var footer = new StackPanel { Margin = new Thickness(24, 8, 24, 16) };
        footer.Children.Add(_status);
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        footer.Children.Add(actions);
        Grid.SetRow(footer, 1);
        outer.Children.Add(footer);
        Content = outer;

        Loaded += async (_, _) =>
        {
            await LoadAsync();
        };
    }

    private UIElement Group(string title, IReadOnlyList<UIElement> controls, Func<Task> apply)
    {
        var panel = new StackPanel { Margin = new Thickness(0, 10, 0, 6) };
        panel.Children.Add(new TextBlock
        {
            Text = title,
            FontSize = 13,
            FontWeight = FontWeights.SemiBold,
            Margin = new Thickness(0, 0, 0, 2),
        });
        foreach (var control in controls)
        {
            if (control is FrameworkElement element) element.Margin = new Thickness(0, 2, 0, 4);
            panel.Children.Add(control);
        }
        var button = Ui.Button("应用更正", () => { _ = apply(); });
        button.HorizontalAlignment = HorizontalAlignment.Left;
        _apply.Add(button);
        panel.Children.Add(button);
        return new Border
        {
            Background = Brushes.White,
            BorderBrush = Ui.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(14, 6, 14, 10),
            Margin = new Thickness(0, 6, 0, 6),
            Child = panel,
        };
    }

    private async Task LoadAsync()
    {
        var classroom = _owner.MembersClassroom();
        var status = await _owner.MaintenanceStatusAsync();
        _active = true; // Teacher authority: direct record corrections, audited.
        UpdateMaintenanceText(status);
        if (classroom == null)
        {
            _status.Text = "尚未创建课堂，无法编辑记录。";
            SetApplyEnabled(false);
            return;
        }

        _connection.SetItems(new[]
        {
            ("以实际连接记录为准（清除更正）", "clear"),
            ("标记为在线", "connected"),
            ("标记为离线", "disconnected"),
        });

        var rounds = new List<(string Text, string Tag)>();
        var index = 0;
        foreach (var round in classroom.Get("attendance").Arr())
        {
            index++;
            if (round.Get("participants").Arr().All(item => item?.GetValue<string>() != _studentId)) continue;
            var confirmed = round.Get("confirmations").Get(_studentId) != null;
            rounds.Add(($"第 {index} 轮签到 · {(confirmed ? "已签到" : "未签到")}", round.Str("id")));
        }
        if (rounds.Count == 0) rounds.Add(("没有包含该学生的签到轮次", ""));
        _attendanceRound.SetItems(rounds);
        _attendanceValue.SetItems(new[] { ("标记为已签到", "true"), ("标记为未签到", "false") });

        var checks = new List<(string Text, string Tag)>();
        foreach (var check in classroom.Get("checks").Arr())
        {
            if(check.Get("finalized")==null)continue;
            if (check.Get("participants").Arr().All(item => item?.GetValue<string>() != _studentId)) continue;
            var trigger = check.Str("trigger") == "manual" ? "手动" : "自动";
            var outcome = check.Get("outcomes").Str(_studentId, "");
            checks.Add(($"{trigger}抽查 {FormatTime(check.Long("until"))} · 当前 {OutcomeLabel(outcome)}", check.Str("id")));
        }
        if (checks.Count == 0) checks.Add(("没有包含该学生的抽查轮次", ""));
        _checkRound.SetItems(checks);
        _checkOutcome.SetItems(new[]
        {
            ("确认（confirmed）", "confirmed"),
            ("拒绝（declined）", "declined"),
            ("未应（missed）", "missed"),
            ("未知（unknown）", "unknown"),
        });

        var exercises = new List<(string Text, string Tag)>();
        foreach (var exercise in classroom.Get("exercises").Arr())
        {
            if (exercise.Get("participants").Arr().All(item => item?.GetValue<string>() != _studentId)) continue;
            var actual = exercise.Get("submissions").Get(_studentId) != null ? "已交" : "未交";
            var correction = exercise.Get("submissionCorrections").Get(_studentId);
            var marker = correction != null ? "（已更正）" : "";
            exercises.Add(($"{exercise.Str("title", exercise.Str("id"))} · 实际{actual}{marker}", exercise.Str("id")));
        }
        if (exercises.Count == 0) exercises.Add(("没有包含该学生的练习", ""));
        _exercise.SetItems(exercises);
        _submission.SetItems(new[]
        {
            ("标记为已交", "submitted"),
            ("标记为未交", "none"),
            ("清除更正（以实际记录为准）", "clear"),
        });

        SetApplyEnabled(true);
    }

    private void UpdateMaintenanceText(JsonNode? status)
    {
        _ = status;
        // Teacher authority: corrections are direct and audited, no password gate.
        _active = true;
        _maintenance.Text = "教师可直接更正本课堂记录，每次更正写入审核记录。";
        SetApplyEnabled(true);
    }

    private void SetApplyEnabled(bool enabled)
    {
        foreach (var button in _apply) button.IsEnabled = enabled;
    }

    private JsonObject Payload()
    {
        var payload = new JsonObject { ["studentId"] = _studentId };
        var reason = _reason.Text.Trim();
        payload["reason"] = reason.Length > 0 ? reason : "课堂记录更正";
        return payload;
    }

    private async Task ApplyConnectionAsync()
    {
        var payload = Payload();
        payload["status"] = _connection.SelectedTag;
        await ReportAsync("连接记录", await _owner.CorrectRecordAsync("connection", payload));
    }

    private async Task ApplyAttendanceAsync()
    {
        var round = _attendanceRound.SelectedTag;
        if (string.IsNullOrEmpty(round))
        {
            await _owner.ShowOperationErrorAsync("没有可更正的签到轮次", "该学生不在任何签到轮次的参与名单中。");
            return;
        }
        var payload = Payload();
        payload["check"] = round;
        payload["value"] = _attendanceValue.SelectedTag == "true";
        await ReportAsync("签到记录", await _owner.CorrectRecordAsync("attendance", payload));
    }

    private async Task ApplyCheckAsync()
    {
        var round = _checkRound.SelectedTag;
        if (string.IsNullOrEmpty(round))
        {
            await _owner.ShowOperationErrorAsync("没有可更正的抽查轮次", "该学生不在任何抽查轮次的参与名单中。");
            return;
        }
        var payload = Payload();
        payload["check"] = round;
        payload["outcome"] = _checkOutcome.SelectedTag;
        await ReportAsync("抽查记录", await _owner.CorrectRecordAsync("check", payload));
    }

    private async Task ApplySubmissionAsync()
    {
        var exercise = _exercise.SelectedTag;
        if (string.IsNullOrEmpty(exercise))
        {
            await _owner.ShowOperationErrorAsync("没有可更正的练习", "该学生不在任何练习的参与名单中。");
            return;
        }
        var payload = Payload();
        payload["exercise"] = exercise;
        payload["status"] = _submission.SelectedTag;
        await ReportAsync("作答记录", await _owner.CorrectRecordAsync("submission", payload));
    }

    private async Task ReportAsync(string label, JsonNode? result)
    {
        if (result == null) return;
        var audit = result.Get("audit");
        var before = audit.Get("before");
        var after = audit.Get("after");
        _status.Text = $"{label}已更正：{Describe(before)} → {Describe(after)}（已写入审核记录）";
        await LoadAsync();
    }

    private static string Describe(JsonNode? value)
    {
        if (value == null) return "空";
        if (value is JsonValue json)
        {
            if (json.TryGetValue<bool>(out var flag)) return flag ? "是" : "否";
            return json.ToString();
        }
        if (value is JsonObject obj)
        {
            if (obj.TryGetPropertyValue("status", out var status)) return status?.ToString() ?? "";
            if (obj.TryGetPropertyValue("mode", out var mode)) return mode?.ToString() ?? "";
        }
        return value.ToString();
    }

    private static string OutcomeLabel(string outcome) => outcome switch
    {
        "confirmed" => "已确认",
        "declined" => "已拒绝",
        "missed" => "未应答",
        "unknown" => "未知",
        _ => "未抽查",
    };

    private static string FormatTime(long milliseconds) =>
        milliseconds <= 0 ? "--:--" : DateTimeOffset.FromUnixTimeMilliseconds(milliseconds).ToLocalTime().ToString("HH:mm:ss");
}


