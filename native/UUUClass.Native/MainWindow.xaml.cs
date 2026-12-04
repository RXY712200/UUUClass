using System.Diagnostics;
using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;
using UUUClass.Native.Core;

namespace UUUClass.Native;

public partial class MainWindow : Window
{
    private readonly DispatcherTimer _stateTimer = new() { Interval = TimeSpan.FromSeconds(1) };
    private readonly DispatcherTimer _countdownTimer = new() { Interval = TimeSpan.FromMilliseconds(250) };
    private CoreClient? _core;
    private UiBridge? _bridge;
    private JsonNode? _state;
    private string _notice = "";
    private double _zoom = 1.0;
    private bool _fullscreen;
    private bool _closingCommitted;
    private bool _closeInProgress;
    private bool _busy;

    public bool IsTeacher { get; private set; }
    public JsonNode? State => _state;
    public JsonNode? Classroom => _state.Get("classes").At(-1);
    public JsonNode? Exercise => CurrentExercise();
    public CoreClient? Core => _core;

    public MainWindow()
    {
        SourceInitialized += (_,_) => SetShellAlpha(_revealed?(byte)255:(byte)0);
        InitializeComponent();
        IsTeacher = RoleSelection.IsTeacher;
        ApplyRoleChrome();
        Loaded += MainWindow_Loaded;
        Closing += MainWindow_Closing;
        PreviewKeyDown += OnShortcutKey;
    }

    /// <summary>
    /// Ordinary editor and classroom shortcuts. Text editors keep their own
    /// clipboard and undo handling; only shortcuts that are not text editing are
    /// intercepted here, and Ctrl+V only sends a clipboard *image* when no text
    /// editor has focus.
    /// </summary>
    private async void OnShortcutKey(object sender, KeyEventArgs e)
    {
        var ctrl = (Keyboard.Modifiers & ModifierKeys.Control) != 0;
        var shift = (Keyboard.Modifiers & ModifierKeys.Shift) != 0;
        var focused = Keyboard.FocusedElement;
        var inText = HtmlEditor.IsKeyboardFocusWithin || CssEditor.IsKeyboardFocusWithin
            || focused is TextBox or PasswordBox;
        switch (e.Key)
        {
            case Key.S when ctrl:
                e.Handled = true;
                await SaveLocalAsync(shift);
                return;
            case Key.O when ctrl:
                e.Handled = true;
                await OpenLocalDocumentAsync(null);
                return;
            case Key.F5:
                e.Handled = true;
                RenderPreview(true);
                return;
            case Key.V when ctrl && !inText && IsTeacher:
                e.Handled = true;
                await PickAndSendImageAsync(clipboardOnly: true);
                return;
        }
    }

    private void ApplyRoleChrome()
    {
        Title = IsTeacher ? "UUU课堂（教师端）" : "UUU课堂（学生端）";
        RoleText.Text = IsTeacher ? "教师端" : "学生端";
        RoleChip.Background = (Brush)FindResource("Mint");
        SaveStateText.Text = IsTeacher ? "练习编辑与作品预览" : "作答状态：未保存";
        if (!IsTeacher)
        {
            Sidebar.Visibility = Visibility.Collapsed;
            SidebarColumn.Width = new GridLength(0);
            StudentBar.Visibility = Visibility.Visible;
            GalleryPanel.Visibility = Visibility.Collapsed;
            RecordsPanel.Visibility = Visibility.Collapsed;
            CurrentRecordsSection.Visibility = Visibility.Collapsed;
            PreviewToggle.IsChecked = false;
        }
        else
        {
            StudentBar.Visibility = Visibility.Collapsed;
            PreviewToggle.IsChecked = false;
        }
        BuildMenu();
    }

    private bool _startupInitialized;
    internal void InitializeBeforeShow()=>MainWindow_Loaded(this,new RoutedEventArgs());
    private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
    {
        if(_startupInitialized)return;_startupInitialized=true;
        App.Trace("window loaded");
        var userEntered = false;
        var selfTest = Environment.GetEnvironmentVariable("UUUCLASS_PREVIEW_SELFTEST");
        // The classroom window stays hidden until the startup update gate allows
        // entry, so the first thing an ordinary user sees is the update gate.
        var headless = !string.IsNullOrWhiteSpace(selfTest)
            || !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("UUUCLASS_WINDOW_SELFTEST"));
        if (!headless)
        {
            Visibility = Visibility.Hidden;
            ShowInTaskbar = false;
        }
        Window? initializing = null;
        if (!headless) {
            initializing = new Window { Title="UUU课堂 启动检查", Width=640, Height=260, ResizeMode=ResizeMode.NoResize,
                WindowStartupLocation=WindowStartupLocation.CenterScreen, Background=System.Windows.Media.Brushes.White,
                Content=new System.Windows.Controls.TextBlock { Text="正在初始化课堂并准备检查更新…", Margin=new Thickness(24), FontSize=16 } };
            initializing.Closing += (_, args) => { if (initializing != null) args.Cancel=true; };
            initializing.Show();
        }
        void CloseInitializing() { var window=initializing; initializing=null; window?.Close(); }
        _bridge = new UiBridge(this);
        try
        {
            App.Trace("starting core role=" + (IsTeacher ? "teacher" : "student"));
            _core = CoreClient.Start(
                IsTeacher ? "teacher" : "student",
                typeof(MainWindow).Assembly.GetName().Version?.ToString(3) ?? "0.2.0",
                RoleSelection.ExtraCoreArguments);
            App.Trace("core started pid=" + _core.Pid + " data=" + _core.DataDirectory);
        }
        catch (Exception error)
        {
            CloseInitializing();
            App.Trace("core start failed: " + error);
            // The classroom window is still hidden here, so the failure must be a
            // visible native dialog rather than a status line nobody can see.
            ErrorLine.Text = "课堂核心启动失败：" + error.Message;
            ErrorLine.Visibility = Visibility.Visible;
            Opacity = 1;
            SetShellAlpha(255);
            ShowInTaskbar = true;
            Visibility = Visibility.Visible;
            MessageBox.Show(this, "课堂核心启动失败：" + error.Message, "UUUCLASS 无法启动课堂",
                MessageBoxButton.OK, MessageBoxImage.Error);
            Application.Current.Shutdown(1);
            return;
        }
        _core.UiHandler = (_, kind, options) =>
            // Clipboard and dialog APIs require the window's STA dispatcher; the core
            // reader thread must never call them directly.
            Dispatcher.InvokeAsync(() => _bridge.HandleAsync(kind, options as JsonObject ?? new JsonObject())).Task.Unwrap();
        _core.Log += line => Debug.WriteLine("[core] " + line);
        _core.Event += OnCoreEvent;
        _core.Fatal += message => Dispatcher.InvokeAsync(() => ShowError("课堂核心异常：" + message));
        _ = InitializeWhenReadyAsync();
        async Task InitializeWhenReadyAsync()
        {
            try
            {
                await _core.WhenReady.WaitAsync(TimeSpan.FromSeconds(30));
                App.Trace("core ready");
                try {
                    var proof = await _core.CallAsync("update-started", null, 90);
                    var request = Environment.GetCommandLineArgs().FirstOrDefault(arg => arg.StartsWith("--update-ack=", StringComparison.Ordinal));
                    if (proof.Bool("verified") && request != null && Guid.TryParse(request[13..], out var token)) {
                        var receipt = new System.Text.Json.Nodes.JsonObject {
                            ["token"] = token.ToString("N"), ["role"] = IsTeacher ? "teacher" : "student",
                            ["version"] = typeof(MainWindow).Assembly.GetName().Version?.ToString(3), ["pid"] = Environment.ProcessId,
                        };
                        File.WriteAllText(Path.Combine(_core.DataDirectory, "update-started-" + token.ToString("N") + ".json"), receipt.ToJsonString());
                    }
                } catch (Exception error) { App.Trace("update start verification: " + error.Message); }

                if (!headless && !userEntered)
                {
                    CloseInitializing();
                    var allowed = await RunStartupUpdateGateAsync();
                    if (!allowed) return;
                }
                await RefreshAsync();
                RevealAfterGate();
                App.Trace("state loaded: " + (_state != null));
                if (IsTeacher) await LoadMediaSourcesAsync();
                _stateTimer.Tick += async (_, _) => await RefreshAsync();
                _stateTimer.Start();
                _countdownTimer.Tick += (_, _) => RefreshCountdowns();
                _countdownTimer.Start();
                // The watchdog starts only after the startup gate. Waiting on the
                // gate is not a dead core, so it can never raise a false alert.
                StartCoreWatchdog();
            }
            catch (Exception error)
            {
                CloseInitializing();
                App.Trace("ready handler failed: " + error);
                RevealAfterGate();
                ShowError("课堂初始化失败：" + error.Message);
            }
        }

        if (IsTeacher) BuildTeacherSidebar();
        else BuildStudentBar();
        BuildMediaControls();
        BuildDropTargets();
        BuildAnswerActions();
        // The teaching default is the shipped, indented complete HTML document; it
        // is loaded before the change handlers attach so it never looks unsaved.
        if (IsTeacher && string.IsNullOrWhiteSpace(selfTest)) LoadStartMode("builtin", initial: true);
        WireEditorEvents();
        UpdatePreviewLayout();
        if (headless) await InitializePreviewAsync();

        var selfTestPath = Environment.GetEnvironmentVariable("UUUCLASS_PREVIEW_SELFTEST");
        if (!string.IsNullOrWhiteSpace(selfTestPath))
        {
            var ok = await RunPreviewSelfTestAsync(selfTestPath);
            App.Trace("preview self-test: " + ok);
            Observe(_core!.CallAsync("diagnostics-log", new JsonObject
            {
                ["level"] = ok ? "info" : "error",
                ["area"] = "preview",
                ["message"] = "preview-selftest",
                ["data"] = new JsonObject { ["ok"] = ok, ["path"] = selfTestPath },
            }));
            if (Environment.GetEnvironmentVariable("UUUCLASS_PREVIEW_SELFTEST_EXIT") == "1") Close();
        }

        var gateSelfTest = Environment.GetEnvironmentVariable("UUUCLASS_UPDATE_GATE_SELFTEST");
        if (!string.IsNullOrWhiteSpace(gateSelfTest))
        {
            var captured = await RunUpdateGateSelfTestAsync(gateSelfTest);
            App.Trace("update gate self-test: " + captured);
            if (Environment.GetEnvironmentVariable("UUUCLASS_UPDATE_GATE_SELFTEST_EXIT") == "1") Close();
        }

        var frameSelfTest = Environment.GetEnvironmentVariable("UUUCLASS_MEDIA_FRAME_SELFTEST");
        if (!string.IsNullOrWhiteSpace(frameSelfTest))
        {
            var shown = await RunMediaFrameSelfTestAsync(frameSelfTest);
            App.Trace("media frame self-test: " + shown);
            if (Environment.GetEnvironmentVariable("UUUCLASS_MEDIA_FRAME_SELFTEST_EXIT") == "1") Close();
        }

        var windowSelfTest = Environment.GetEnvironmentVariable("UUUCLASS_WINDOW_SELFTEST");
        if (!string.IsNullOrWhiteSpace(windowSelfTest))
        {
            var ok = await RunWindowSelfTestAsync(windowSelfTest);
            App.Trace("window self-test: " + ok);
            if (Environment.GetEnvironmentVariable("UUUCLASS_WINDOW_SELFTEST_EXIT") == "1") Close();
        }
    }

    // ---------------------------------------------------------------- menu

    private void BuildMenu()
    {
        MenuItem Item(string header, RoutedEventHandler handler)
        {
            var item = new MenuItem { Header = header };
            item.Click += handler;
            return item;
        }

        AppMenu.Items.Clear();
        var classroom = new MenuItem { Header = "课堂" };
        if (IsTeacher)
        {
            classroom.Items.Add(Item("导入学生名单", (_, _) => ShowImportRosterDialog()));
            classroom.Items.Add(Item("学生名单与状态", (_, _) => ShowMembersDialog()));
            classroom.Items.Add(new Separator());
            classroom.Items.Add(Item("导出课堂 ZIP 归档…", async (_, _) => await ExportClassroomZipAsync()));
            classroom.Items.Add(Item("导入课堂 ZIP 归档…", async (_, _) => await ImportClassroomZipAsync()));
            classroom.Items.Add(new Separator());
        }
        classroom.Items.Add(Item("关闭窗口", (_, _) => Close()));
        AppMenu.Items.Add(classroom);

        var edit = new MenuItem { Header = "编辑" };
        edit.Items.Add(Item("撤销", (_, _) => EditorCommand("undo")));
        edit.Items.Add(Item("重做", (_, _) => EditorCommand("redo")));
        edit.Items.Add(new Separator());
        edit.Items.Add(Item("剪切", (_, _) => EditorCommand("cut")));
        edit.Items.Add(Item("复制", (_, _) => EditorCommand("copy")));
        edit.Items.Add(Item("粘贴", (_, _) => EditorCommand("paste")));
        edit.Items.Add(Item("全选", (_, _) => EditorCommand("selectAll")));
        edit.Items.Add(new Separator());
        var open = Item("打开本地文件…", async (_, _) => await OpenLocalDocumentAsync(null));
        open.InputGestureText = "Ctrl+O";
        edit.Items.Add(open);
        var save = Item("保存到本地", async (_, _) => await SaveLocalAsync(false));
        save.InputGestureText = "Ctrl+S";
        edit.Items.Add(save);
        var saveAs = Item("另存为…", async (_, _) => await SaveLocalAsync(true));
        saveAs.InputGestureText = "Ctrl+Shift+S";
        edit.Items.Add(saveAs);
        var refresh = Item("刷新预览", (_, _) => RenderPreview(true));
        refresh.InputGestureText = "F5";
        edit.Items.Add(refresh);
        if (IsTeacher)
        {
            edit.Items.Add(new Separator());
            var image = Item("发送课堂图片…", async (_, _) => await PickAndSendImageAsync());
            image.InputGestureText = "Ctrl+V（剪贴板图片）";
            edit.Items.Add(image);
        }
        AppMenu.Items.Add(edit);

        var view = new MenuItem { Header = "查看" };
        view.Items.Add(Item("放大", (_, _) => SetZoom(_zoom + 0.1)));
        view.Items.Add(Item("缩小", (_, _) => SetZoom(_zoom - 0.1)));
        view.Items.Add(Item("恢复原始大小", (_, _) => SetZoom(1.0)));
        view.Items.Add(Item("全屏", (_, _) => ToggleFullscreen()));
        AppMenu.Items.Add(view);

        var settings = new MenuItem { Header = "设置" };
        if (IsTeacher)
        {
            settings.Items.Add(Item("服务器配置…", (_, _) => ShowServerProfileDialog()));
            settings.Items.Add(Item("更正课堂记录…", (_, _) => ShowTeacherMaintenance()));
        }
        else
        {
            settings.Items.Add(Item("学生端设置…", async (_, _) => await ShowStudentSettingsAsync()));
        }
        AppMenu.Items.Add(settings);

        var diagnostics = new MenuItem { Header = "诊断" };
        diagnostics.Items.Add(Item("打开日志文件夹", async (_, _) => await OpenLogFolderAsync()));
        diagnostics.Items.Add(Item("导出诊断日志", async (_, _) => await ExportDiagnosticsAsync()));
        AppMenu.Items.Add(diagnostics);

        if (IsTeacher)
        {
            var statistics = new MenuItem { Header = "统计" };
            statistics.Items.Add(Item("保存统计文件…", async (_, _) => await SaveStatisticsAsync()));
            statistics.Items.Add(Item("打开统计文件（只读）…", async (_, _) => await OpenStatisticsAsync()));
            AppMenu.Items.Add(statistics);
        }

        var help = new MenuItem { Header = "帮助" };
        if(!IsTeacher&&_administratorEnabled)help.Items.Add(Item("学生信息",async(_,_)=>await ShowAdministratorMembersAsync()));
        help.Items.Add(Item("关于 UUUCLASS", async (_, _) => await ShowAboutAsync()));
        help.Items.Add(Item("检查更新…", (_, _) => ShowUpdateStatus()));
        AppMenu.Items.Add(help);

        var window = new MenuItem { Header = "窗口" };
        if(IsTeacher)window.Items.Add(Item("最小化", (_, _) => WindowState = WindowState.Minimized));
        window.Items.Add(Item("关闭", (_, _) => Close()));
        AppMenu.Items.Add(window);
    }

    private void EditorCommand(string command)
    {
        var editor = _lastFocusedEditor ?? HtmlEditor;
        if (!IsTeacher && command == "paste") return;
        switch (command)
        {
            case "undo": editor.Undo(); break;
            case "redo": editor.Redo(); break;
            case "cut": editor.Cut(); break;
            case "copy": editor.Copy(); break;
            case "paste": editor.Paste(); break;
            case "selectAll": editor.SelectAll(); break;
        }
    }

    private void SetZoom(double zoom)
    {
        _zoom = Math.Clamp(Math.Round(zoom, 2), 0.5, 2.0);
        var host = (FrameworkElement)Content;
        host.LayoutTransform = new ScaleTransform(_zoom, _zoom);
    }

    private void ToggleFullscreen()
    {
        if (!IsTeacher && _windowPolicyActive)
        {
            ShowError("教师已启用课堂全屏。请在窗口限制解除后调整。");
            return;
        }
        _fullscreen = !_fullscreen;
        ApplyFullscreen();
    }

    private void ApplyFullscreen()
    {
        WindowStyle = _fullscreen ? WindowStyle.None : WindowStyle.SingleBorderWindow;
        ResizeMode = _fullscreen ? ResizeMode.NoResize : ResizeMode.CanResize;
        WindowState = WindowState.Maximized; // released fullscreen stays maximized
    }

    public void ApplyWindowPolicy(bool active, bool onTop)
    {
        if (IsTeacher) return;
        Topmost = onTop;
        if (_fullscreen != active)
        {
            _fullscreen = active;
            WindowStyle = _fullscreen ? WindowStyle.None : WindowStyle.SingleBorderWindow;
            ResizeMode = _fullscreen ? ResizeMode.NoResize : ResizeMode.CanResize;
            WindowState = WindowState.Maximized; // released fullscreen stays maximized
        }
    }

    // --------------------------------------------------------------- state

    private bool _refreshInProgress;
    private long _renderGeneration;

    private Mutex? _classroomUpdateFence;
    private void UpdateClassroomFence()
    {
        var active = Classroom != null && !Classroom.HasEnded() && (IsTeacher || !string.IsNullOrEmpty(_state.Get("identity").Str("id")));
        if (active && _classroomUpdateFence == null) {
            try { _classroomUpdateFence = new Mutex(false, "Global\\UUUCLASS-classroom-" + (IsTeacher ? "teacher" : "student")); }
            catch (Exception error) { App.Trace("classroom update fence: " + error.Message); }
        } else if (!active) { _classroomUpdateFence?.Dispose(); _classroomUpdateFence = null; }
    }

    private async Task RefreshAsync()
    {
        if (_core == null || _busy || _refreshInProgress) return;
        _refreshInProgress = true;
        var observedGeneration = _renderGeneration;
        try
        {
            if(!IsTeacher)await ReportWindowPresenceAsync();
            var result = await _core.CommandAsync("state", null, 30);
            if (result != null && observedGeneration == _renderGeneration)
            {
                _state = result;
                UpdateClassroomFence();
                _notice = result.Str("notice");
                if(!IsTeacher)await RefreshMaintenanceReleaseAsync();
                Render();
            }
        }
        catch (CoreException error)
        {
            ShowError(MapError(error.Message));
        }
        finally { _refreshInProgress = false; }
    }

    private void Render()
    {
        UpdateStatus();
        RenderError();
        RenderClassroomNotices();
        RenderEditorFromState();
        if (IsTeacher) RenderTeacherPanels();
        else RenderStudentPanels();
        RenderMedia();
        RefreshCountdowns();
        ApplyStudentWindowPolicy();
        CollectIfClosing();
    }

    private void RenderError()
    {
        if (!string.IsNullOrEmpty(_notice)) ShowError(_notice);
        else if (ErrorLine.Text.StartsWith("操作失败") || ErrorLine.Text.StartsWith("课堂加入"))
        {
            ErrorLine.Visibility = Visibility.Collapsed;
        }
    }

    private void RenderClassroomNotices()
    {
        if (!IsTeacher) return;
        var recovery = _state.Bool("recoveryWarning");
        RecoveryWarning.Visibility = recovery ? Visibility.Visible : Visibility.Collapsed;
        var events = Classroom.Get("events").Arr();
        var lines = new List<string>();
        foreach (var item in events)
        {
            if (lines.Count >= 5) break;
            var studentId = item.Str("recordId");
            lines.Add($"{StudentLabel(Classroom, studentId)}：会话已释放（{ReleaseReason(item.Str("reason"))}），历史记录保留");
        }
        ParticipantNotices.Text = string.Join("；", lines);
        ParticipantNotices.Visibility = lines.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    private static string ReleaseReason(string reason) => reason switch
    {
        "inactive-unknown" => "长期不活跃",
        "released" => "教师释放",
        "window-closed" => "窗口关闭",
        "classroom-ended" => "课堂结束",
        _ => "已释放",
    };

    public void ShowError(string message)
    {
        ErrorLine.Text = message;
        ErrorLine.Visibility = Visibility.Visible;
    }

    public void ShowInfo(string message)
    {
        ErrorLine.Text = message;
        ErrorLine.Visibility = Visibility.Visible;
    }

    public void ClearError()
    {
        ErrorLine.Text = "";
        ErrorLine.Visibility = Visibility.Collapsed;
    }

    public async Task<JsonNode?> ActAsync(string operation, JsonObject? arguments = null, bool quiet = false)
    {
        if (_core == null) return null;
        try
        {
            var result = await _core.CommandAsync(operation, arguments);
            if (result.Bool("ok", true) == false)
            {
                var reason = MapError(result.Get("error").Str("message", "操作失败"));
                if (quiet) ShowError(reason);
                else await ShowOperationErrorAsync("操作失败", reason);
                return null;
            }
            if (!quiet) ClearError();
            if (result != null && result.Get("classes") != null)
            {
                _renderGeneration++;
                _state = result;
                UpdateClassroomFence();
                Render();
            }
            else if (operation is "end" or "create")
            {
                await RefreshAsync();
            }
            return result;
        }
        catch (CoreException error)
        {
            if (quiet) ShowError(MapError(error.Message));
            else await ShowOperationErrorAsync("操作失败", MapError(error.Message));
            return null;
        }
    }

    /// <summary>
    /// Feedback for an action the teacher or student just started: a centered,
    /// owner-bound native dialog plus the status line. Background polling, timers
    /// and reconnects keep using <see cref="ShowError"/> so they never interrupt.
    /// </summary>
    public async Task ShowOperationErrorAsync(string title, string message, string detail = "")
    {
        ShowError(message);
        if (_bridge == null)
        {
            MessageBox.Show(this, message, title, MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        var dialog = new MessageDialogWindow(
            title,
            message,
            detail,
            new[] { "确定" },
            0,
            0,
            MessageBoxImage.Warning)
        {
            Owner = IsLoaded && IsVisible ? this : null,
        };
        dialog.ShowDialog();
        await Task.CompletedTask;
    }

    public static string MapError(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "操作失败";
        foreach (var (key, text) in ErrorMap)
            if (raw.Contains(key, StringComparison.OrdinalIgnoreCase)) return text;
        return "操作失败：" + raw;
    }

    private static readonly (string Key, string Text)[] ErrorMap =
    {
        ("Administrator identity is not authorized", "当前教师部署未启用所有者管理"),
        ("Administrator authentication required", "请重新输入管理员密码"),
        ("Media retirement unconfirmed", "上次观看尚未完成退出确认，请稍后重新连接"),
        ("Provider access revoked", "上次观看访问已撤销，正在完成回收，可重新连接"),
        ("Grant refused", "当前画面授权未成功，请稍后重新连接；实际额度不足时需等待可用额度"),
        ("Private media receiver start refused", "画面连接未成功，请重新连接"),
        ("Media demand refused", "当前无法分配观看连接，请稍后重试"),
        ("Media host", "媒体服务器暂未连接，请稍后重试"),
        ("Maintenance is not provisioned", "未初始化维护凭据，请使用所有者的私有学生安装包"),
        ("Maintenance authentication failed", "维护密码不正确，请重新输入"),
        ("Too many maintenance attempts", "尝试次数过多，请一分钟后重试"),
        ("Local maintenance session is not active", "请先启用本机维护"),
        ("CSS filename required", "请先为独立 CSS 文件命名（例如 lesson.css）"),
        ("Invalid CSS filename", "CSS 文件名须以 .css 结尾，可用中文、字母、数字、短横线和下划线，不含路径或空格"),
        ("Invalid CSS policy", "CSS 写法设置无效"),
        ("Invalid CSS mode", "CSS 写法无效"),
        ("CSS mode required by teacher", "请按教师指定的 CSS 写法作答；锁定独立 CSS 时不能在 HTML 中混入 style 标签或 style 属性。"),
        ("Classroom changed during import", "导入期间课堂已切换，请在目标课堂重新导入名单"),
        ("Roster name unavailable; ask teacher to complete roster", "名单缺少姓名，请联系教师补全后再加入"),
        ("Student ID and name do not match", "学号与姓名不匹配，请核对教师名单"),
        ("Unsafe numeric student ID; store long IDs as text", "Excel 中的长学号已失去精度，请将原始学号按文本保存后重新导入"),
        ("Roster cells must contain text or numbers, not formulas", "名单请填写文字或数字，不使用公式"),
        ("Invalid student name", "姓名内容无效"),
        ("Roster file exceeds 5 MB", "名单文件不能超过 5 MB"),
        ("Roster file is empty", "名单文件为空"),
        ("Excel workbook has no worksheet", "Excel 文件中没有工作表"),
        ("Classroom title required", "请填写课堂名称"),
        ("No active classroom", "当前没有进行中的课堂"),
        ("End current classroom first", "请先结束当前课堂"),
        ("Invalid arguments", "操作参数无效"),
        ("Unknown operation", "不支持的操作"),
        ("Exercise instructions required", "请填写练习要求"),
        ("Invalid duration", "时长必须大于 0 且不超过 240 分钟"),
        ("Invalid template", "模板内容无效或超过大小限制"),
        ("Roster must be text", "名单必须为文本"),
        ("Invalid or duplicate student IDs", "名单包含无效或重复学号"),
        ("Maximum 120", "名单最多支持 120 名学生"),
        ("Classroom full", "课堂已满（120 人），暂无可回收席位。请稍后重试或请教师释放会话"),
        ("Attendance confirmation pending", "已向不活跃会话发出在场确认，请稍后重试加入"),
        ("Invalid resume credential", "恢复凭据已失效，请重新加入；原记录仍保留"),
        ("Identity already active", "此恢复身份正在另一窗口使用，请先关闭原窗口"),
        ("Invalid presence challenge", "在场确认已过期，请刷新后重试"),
        ("Invalid correction source", "纠错来源必须为真实的已提交作品"),
        ("Invalid session token", "会话凭据无效"),
        ("ID is not on roster", "学号不在课堂名单中"),
        ("ID already has a session", "此学号已有会话，请教师先释放原会话"),
        ("Invalid session", "会话已失效，请重新加入课堂"),
        ("请先导入", "请先导入教师提供的课堂加入信息（JSON 文件）"),
        ("教师证书", "教师证书校验失败，已拒绝连接；请向教师索取新的课堂加入信息"),
        ("Admission retry claims", "课堂加入信息与当前填报身份不一致，请核对学号姓名后重新加入"),
        ("课堂加入信息已过期", "课堂加入信息已过期，请向教师索取新的加入信息"),
        ("课堂加入信息版本", "课堂加入信息版本不受支持，请更新学生端"),
        ("Unknown attendance check", "找不到该签到记录"),
        ("No open attendance check", "当前没有开放的签到"),
        ("End active exercise first", "请先结束当前练习"),
        ("Duration must be 0–240 minutes", "时长必须大于 0 且不超过 240 分钟"),
        ("Exercise unavailable", "练习不可用"),
        ("Exercise closed; no saved content available", "练习已结束，没有可收取的已保存内容"),
        ("Invalid or oversized answer", "作答内容无效或超过大小限制"),
        ("Stale draft version", "草稿版本已过期，请恢复最新草稿后重试"),
        ("Teacher operation", "此操作仅限教师使用"),
        ("Unknown role", "角色无效"),
        ("Leave current identity before switching", "当前窗口已绑定学号，请关闭窗口后重新加入"),
        ("Session mismatch", "身份与当前会话不匹配"),
        ("Frame access denied", "预览内容不能访问课堂接口"),
        ("Teacher only", "此操作仅限教师使用"),
        ("Cannot remove IDs with participation records", "不能删除已有签到或作答记录的学号"),
        ("not permitted", "此操作仅限教师使用"),
        ("Unauthorized", "身份校验失败，请重新加入课堂"),
    };

    private void UpdateStatus()
    {
        var parts = new List<string>();
        var classroom = Classroom;
        if (classroom != null)
        {
            parts.Add(classroom.Str("title"));
            parts.Add(classroom.HasEnded() ? "已结束" : "进行中");
            var capacity = classroom.Get("capacity");
            if (IsTeacher && capacity != null)
            {
                parts.Add($"名单 {capacity.Long("roster")} 人");
                parts.Add($"历史未知记录 {capacity.Long("historicalUnknown")}");
                parts.Add($"当前在线 {classroom.Get("liveConnections").Count()} 人");
                parts.Add($"占用名额 {capacity.Long("total")}/{capacity.Long("limit", 120)} · 余量 {capacity.Long("remaining")}");
            }
            var attendance = classroom.Get("attendance").At(-1);
            if (attendance != null && IsTeacher)
            {
                var confirmed = attendance.Get("confirmations").Count();
                var participants = attendance.Get("participants").Count();
                parts.Add($"签到 {confirmed}/{participants}（本轮应签到）");
            }
            var exercise = CurrentExercise();
            if (exercise != null)
            {
                if (exercise.Bool("closed")) parts.Add("练习已结束");
                else parts.Add($"{Math.Max(0, (long)Math.Ceiling((exercise.Long("deadline") - Now()) / 1000.0))} 秒剩余");
                if (IsTeacher)
                    parts.Add($"实际作品 {exercise.Get("submissions").Count()} 份");
            }
            if (!IsTeacher)
            {
                var identity = _state.Get("identity");
                var label = identity.Str("label");
                parts.Add(!string.IsNullOrEmpty(label) ? "身份 " + label : identity.Str("id", "") is { Length: > 0 } id ? "学号 " + id : "学号 尚未加入");
                var openAttendance = attendance;
                if (openAttendance != null && openAttendance.Get("closed") == null)
                    parts.Add(openAttendance.Get("confirmed") != null ? "签到 已确认" : "签到 未确认");
                var own = exercise?.Get("submissions").Get(_state.Get("identity").Str("id"));
                if (own != null) parts.Add("已提交");
                parts.Add("教师版本 " + (_state.Str("teacherVersion") is { Length: > 0 } teacherVersion ? teacherVersion : "未知"));
            }
        }
        else
        {
            parts.Add(IsTeacher ? "请先创建课堂" : "请先加入课堂");
        }
        if (!string.IsNullOrEmpty(AppVersion)) parts.Add("本机版本 " + AppVersion);
        if (IsTeacher && _transportNote.Length > 0) parts.Add(_transportNote);
        StatusText.Text = string.Join(" | ", parts);
    }

    private string _transportNote = "";
    public string AppVersion { get; private set; } = "";

    public void SetTransportNote(string note)
    {
        _transportNote = note;
        TransportNote.Text = string.IsNullOrEmpty(note) ? "教师端课堂连接" : note;
    }

    public void SetAppVersion(string version)
    {
        AppVersion = version;
    }

    protected static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    private void MainWindow_Closing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (_closingCommitted) return;
        e.Cancel = true;
        if (!_closeInProgress) _ = CommitCloseAsync();
    }

    public void RestartApplication()
    {
        if (!_closeInProgress) _ = CommitCloseAsync(restart: true);
    }

    internal async Task ExitForUpdateAsync()
    {
        _broadcastBorder?.Close(); _broadcastBorder=null;
        _cursorHighlight?.Close(); _cursorHighlight=null;
        _closingCommitted = true;
        _stateTimer.Stop();
        _countdownTimer.Stop();
        if (_core != null) await _core.DisposeAsync();
        Application.Current.Shutdown();
    }

    private async Task CommitCloseAsync(bool restart = false)
    {
        _closeInProgress = true;
        try
        {
            if (IsLocalDirty)
            {
                var decision = await AskUnsavedLocalAsync();
                if (decision == "cancel") return;
                if (decision == "save" && !await SaveLocalAsync(false)) return;
            }
            if (IsTeacher && _core != null)
            {
                var result = await _core.CallAsync("shutdown", timeoutSeconds: 610);
                if (result.Get("quit")?.GetValue<bool>() == false) return;
            }
        }
        catch (Exception error)
        {
            Debug.WriteLine("close: " + error.Message);
        }
        finally
        {
            _closeInProgress = false;
        }
        _broadcastBorder?.Close(); _broadcastBorder=null;
        _cursorHighlight?.Close(); _cursorHighlight=null;
        _closingCommitted = true;
        _stateTimer.Stop();
        _countdownTimer.Stop();
        if (_core != null) await _core.DisposeAsync();
        if (restart && Environment.ProcessPath is { } exe)
        {
            try { Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true }); }
            catch (Exception error)
            {
                MessageBox.Show(this, "请手动打开 UUU课堂以应用新设置。" + error.Message, "重启失败");
            }
        }
        Application.Current.Shutdown();
    }

    private async Task<string> AskUnsavedLocalAsync()
    {
        var dialog = new MessageDialogWindow("未保存的本地修改", "当前文档有未保存的本地修改。", "", new[] { "保存", "不保存", "取消" }, 0, 2, MessageBoxImage.Question)
        { Owner = this };
        var response = dialog.ShowDialog() == true ? dialog.Response : 2;
        return response switch { 0 => "save", 1 => "discard", _ => "cancel" };
    }

    // -------------------------------------------------------- diagnostics

    private async Task OpenLogFolderAsync()
    {
        if (_core == null) return;
        try
        {
            var folder = await _core.CallAsync("diagnostics-folder");
            await _bridge!.HandleAsync("shell.openPath", new JsonObject { ["path"] = folder?.GetValue<string>() ?? "" });
        }
        catch (Exception error)
        {
            ShowError("打开日志文件夹失败：" + error.Message);
        }
    }

    private async Task ExportDiagnosticsAsync()
    {
        if (_core == null || _bridge == null) return;
        var chosen = await _bridge.HandleAsync("save", new JsonObject
        {
            ["title"] = "导出诊断日志",
            ["defaultPath"] = "uuuclass-diagnostics.log",
            ["filters"] = new JsonArray(new JsonObject { ["name"] = "日志文件", ["extensions"] = new JsonArray("log") }),
        });
        var path = chosen.Str("filePath");
        if (chosen.Bool("canceled") || string.IsNullOrWhiteSpace(path)) return;
        try
        {
            await _core.CallAsync("diagnostics-export", new JsonObject { ["filePath"] = path });
            ShowInfo("诊断日志已导出：" + path);
        }
        catch (Exception error)
        {
            ShowError("导出诊断日志失败：" + error.Message);
        }
    }

    private async Task SaveStatisticsAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("statistics-save");
            if (result.Bool("saved")) ShowInfo("已保存学生统计文件：" + result.Str("path"));
        }
        catch (CoreException error)
        {
            await ShowMessageAsync("保存失败", "统计文件保存失败：" + MapError(error.Message));
        }
    }

    private async Task OpenStatisticsAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("statistics-open");
            if (!result.Bool("opened")) return;
            new StatisticsWindow(result.Str("html")) { Owner = this }.ShowDialog();
        }
        catch (CoreException error)
        {
            await ShowMessageAsync("打开失败", "统计文件打开失败：" + MapError(error.Message));
        }
    }

    /// <summary>
    /// Fire-and-forget diagnostics must observe their own failures; an unobserved
    /// task exception would otherwise surface as a process-level warning.
    /// </summary>
    internal static void Observe(Task task) =>
        _ = task.ContinueWith(
            failed => App.Trace("background command failed: " + failed.Exception?.GetBaseException().Message),
            TaskContinuationOptions.OnlyOnFaulted);

    /// <summary>
    /// After the gate and after the first state request, a core that never produced
    /// state is reported with a visible native dialog.
    /// </summary>
    private void StartCoreWatchdog()
    {
        _ = Task.Delay(TimeSpan.FromSeconds(15)).ContinueWith(_ => Dispatcher.Invoke(async () =>
        {
            if (_state != null || _core == null) return;
            var reason = _core.LastError.Length > 0 ? _core.LastError : "未知原因";
            App.Trace("core state never loaded: " + reason);
            ShowError("课堂核心未能启动：" + reason);
            await ShowOperationErrorAsync("课堂核心未能启动", "课堂核心没有返回状态：" + reason,
                "请重新启动应用；若持续出现，请导出诊断日志。");
        }));
    }

    private void ShowUpdateStatus()
    {
        _ = ShowUpdateAsync(false);
    }

    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")]
    private static extern IntPtr ShellStyle(IntPtr window,int index);
    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SetWindowLongPtrW")]
    private static extern IntPtr ShellStyleSet(IntPtr window,int index,IntPtr style);
    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SetLayeredWindowAttributes")]
    private static extern bool ShellAlpha(IntPtr window,uint key,byte alpha,uint flags);
    private void SetShellAlpha(byte alpha)
    {
        var window=new System.Windows.Interop.WindowInteropHelper(this).Handle;
        if(window==IntPtr.Zero)return;
        ShellStyleSet(window,-20,new IntPtr(ShellStyle(window,-20).ToInt64()|0x80000));
        ShellAlpha(window,0,alpha,2);
    }
    private bool _revealed;

    /// <summary>Shows the classroom window once the startup gate allowed entry.</summary>
    private void RevealAfterGate()
    {
        if (_revealed) return;
        _revealed = true;
        Opacity = 1;
        SetShellAlpha(255);
        ShowInTaskbar = true;
        WindowState=WindowState.Maximized;
        Visibility = Visibility.Visible;
        Application.Current.ShutdownMode=ShutdownMode.OnMainWindowClose;
        Activate();
        if (PreviewToggle.IsChecked == true) _ = InitializePreviewAsync();
    }

    /// <summary>
    /// Mandatory pre-class update gate. The gate window owns the bounded check; a
    /// verified complete update installs and restarts without a skip action, while
    /// offline, unconfigured or failed checks allow entry so the classroom is never
    /// blocked by the network. Closing the gate returns control to the caller.
    /// </summary>
    private async Task<bool> RunStartupUpdateGateAsync()
    {
        if (_core == null) return true;
        var version = await GetAppVersionAsync();
        var dialog = new UpdateWindow(this, _core, version, automatic: true, startup: true);
        return dialog.ShowDialog() == true && !dialog.StartedUpdate;
    }

    /// <summary>
    /// Manual update check. It is only allowed while no classroom is live, so a
    /// teacher cannot start an installer in the middle of a lesson.
    /// </summary>
    public async Task ShowUpdateAsync(bool automatic)
    {
        if (_core == null) return;
        if (_state == null || Classroom != null && !Classroom.HasEnded())
        {
            await ShowOperationErrorAsync("暂时不能检查更新", "请等课堂状态加载或结束当前课堂，再手动检查更新。");
            return;
        }
        if (IsLocalDirty)
        {
            var decision = await AskUnsavedLocalAsync();
            if (decision == "cancel" || decision == "save" && !await SaveLocalAsync(false)) return;
        }
        var version = await GetAppVersionAsync();
        var dialog = new UpdateWindow(this, _core, version, automatic, startup: false) { Owner = this };
        dialog.ShowDialog();
    }

    public async Task ShowMessageAsync(string title, string message, string detail = "")
    {
        if (_bridge == null) return;
        await _bridge.HandleAsync("message", new JsonObject
        {
            ["title"] = title,
            ["message"] = message,
            ["detail"] = detail,
            ["buttons"] = new JsonArray("确定"),
        });
    }
}

public static class RoleSelection
{
    public static bool IsTeacher { get; } = ResolveTeacher();
    public static List<string> ExtraCoreArguments { get; } = BuildArguments();

    private static bool ResolveTeacher()
    {
#if ROLE_STUDENT
        return false;
#else
        return true;
#endif
    }

    private static List<string> BuildArguments()
    {
        var arguments = new List<string>();
        foreach (var value in Environment.GetCommandLineArgs().Skip(1))
        {
            if (value.StartsWith("--join-file=", StringComparison.OrdinalIgnoreCase))
                arguments.Add(value);
        }
        return arguments;
    }
}
