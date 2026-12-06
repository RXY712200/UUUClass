using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>Teacher workbench: the original sidebar control groups, gallery, records.</summary>
public partial class MainWindow
{
    private TextBox _titleInput = null!;
    private TextBox _minutesInput = null!;
    private ChoicePicker _initialContent = null!;
    private ChoicePicker _cssPolicySelect = null!;
    private ChoicePicker _librarySelect = null!;
    private TextBox _checkDurationInput = null!;
    private TextBlock _countdowns = null!;
    private Button _publishButton = null!;
    private Button _stopExerciseButton = null!;
    private Button _attendanceButton = null!;
    private Button _endClassButton = null!;
    private Button _importExcelButton = null!;
    private readonly List<string> _libraryTitles = new();
    private JsonNode? _correctionSource;

    private readonly ToggleSwitch _classWindowToggle = new("全班全屏加置顶", false);
    private bool _syncingClassWindow;

    private void BuildTeacherSidebar()
    {
        var sidebar = SidebarPanel;
        sidebar.Children.Clear();

        // Group 1: 课堂与名单
        var group1 = Group("课堂与名单", "名称、时长、名单、创建与查看学生信息");
        _titleInput = Field("课堂名称 / 练习要求");
        group1.Children.Add(_titleInput);
        group1.Children.Add(Caption("练习时长（分钟）"));
        _minutesInput = Field("3", "练习时长（分钟）");
        _minutesInput.HorizontalAlignment = HorizontalAlignment.Stretch;
        _minutesInput.TextAlignment = TextAlignment.Right;
        group1.Children.Add(_minutesInput);
        group1.Children.Add(Button2("创建课堂", async () => await CreateClassroomAsync()));
        group1.Children.Add(Button2("查看学生信息", () => { ShowMembersDialog(); return Task.CompletedTask; }));
        group1.Children.Add(Caption("全班窗口限制（与学生信息窗口同步）"));
        group1.Children.Add(_classWindowToggle);
        sidebar.Children.Add(group1);

        _classWindowToggle.Click += async (_, _) =>
        {
            if (_syncingClassWindow) return;
            await SetMemberFullscreenTopmostAsync(_classWindowToggle.IsChecked == true);
            await RefreshAsync();
        };

        // Group 2: 练习与模板
        var group2 = Group("练习与模板", "题库、起始代码、CSS 要求、发布与结束");
        group2.Children.Add(Caption("学生起始代码"));
        _initialContent = new ChoicePicker();
        _initialContent.SetItems(new (string Text, string Tag)[]
        {
            ("教师当前模板（可保存到题库）", "custom"),
            ("空白，由学生完整编写", "blank"),
            ("内置完整 HTML 结构", "builtin"),
        }, "custom");
        _initialContent.Changed += tag => LoadStartMode(tag);
        group2.Children.Add(_initialContent);
        group2.Children.Add(Caption("CSS 写法要求"));
        _cssPolicySelect = new ChoicePicker();
        _cssPolicySelect.SetItems(new (string Text, string Tag)[]
        {
            ("学生自选（默认内部 CSS）", "choice"),
            ("仅内部 CSS（HTML 中的 style）", "internal"),
            ("仅独立 CSS 文件（自行命名）", "external"),
        }, "choice");
        _cssPolicySelect.Changed += _ => ApplyCssLayout();
        group2.Children.Add(_cssPolicySelect);
        group2.Children.Add(Button2("保存到题库", async () => await SaveDefinitionAsync()));
        _publishButton = Button2("发布练习", async () => await PublishAsync());
        _publishButton.Style = (Style)FindResource("PrimaryButton");
        group2.Children.Add(_publishButton);
        _stopExerciseButton = Button2("提前结束练习", async () =>
        {
            var exercise = CurrentExercise();
            if (exercise != null) await ActAsync("stop", new JsonObject { ["exercise"] = exercise.Str("id") });
        });
        _stopExerciseButton.Style = (Style)FindResource("DangerButton");
        group2.Children.Add(_stopExerciseButton);
        group2.Children.Add(Caption("题库练习"));
        _librarySelect = new ChoicePicker();
        _librarySelect.SetItems(new[] { ("题库暂无练习", "") });
        _librarySelect.IsEnabled = false;
        group2.Children.Add(_librarySelect);
        group2.Children.Add(Button2("载入选中练习", LoadLibrarySelectionAsync));
        group2.Children.Add(Button2("删除选中练习", async () =>
        {
            var selected = _librarySelect.SelectedIndex;
            if (selected < 0 || selected >= _libraryTitles.Count) return;
            var library = _state.Get("library").Arr();
            var definition = library.At(selected).Str("id");
            await ActAsync("deleteDefinition", new JsonObject { ["definition"] = definition });
        }));
        sidebar.Children.Add(group2);

        // Group 3: 签到、抽查与图片
        var group3 = Group("签到、抽查与图片", "签到、课堂抽查、图片和成员状态");
        _attendanceButton = Button2("发起签到", async () => await ActAsync("attendance"));
        group3.Children.Add(_attendanceButton);
        group3.Children.Add(Button2("课堂抽查", async () => await ActAsync("check", new JsonObject { ["trigger"] = "manual" })));
        group3.Children.Add(Button2("发送课堂图片", async () => await PickAndSendImageAsync()));
        group3.Children.Add(Button2("结束签到", async () =>
        {
            var attendance = Classroom.Get("attendance").At(-1);
            if (attendance != null && attendance.Get("closed") == null)
                await ActAsync("closeAttendance", new JsonObject { ["check"] = attendance.Str("id") });
        }));
        group3.Children.Add(Button2("查看学生名单与状态", () =>
        {
            ShowMembersDialog();
            return Task.CompletedTask;
        }));
        sidebar.Children.Add(group3);

        // Group 4: 课堂历史与其他
        var group4 = Group("课堂历史与其他", "课堂历史、加入信息与结束课堂");
        group4.Children.Add(new TextBlock { Text = "课堂与练习", Style = (Style)FindResource("SectionTitle") });
        _checkDurationInput = Field("10", "签到/抽查倒计时秒数");
        _checkDurationInput.HorizontalAlignment = HorizontalAlignment.Stretch;
        _checkDurationInput.TextAlignment = TextAlignment.Right;
        _checkDurationInput.LostFocus += async (_, _) => await ApplyCheckDurationAsync();
        group4.Children.Add(_checkDurationInput);
        _countdowns = new TextBlock { FontSize = 12, Foreground = (Brush)FindResource("Muted"), TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 8) };
        group4.Children.Add(_countdowns);
        _endClassButton = Button2("结束课堂", async () =>
        {
            await ActAsync("end");
            await RefreshAsync();
        });
        _endClassButton.Style = (Style)FindResource("DangerButton");
        group4.Children.Add(_endClassButton);
        group4.Children.Add(Button2("导出课堂加入信息", async () => await ExportJoinAsync()));
        group4.Children.Add(Button2("复制课堂加入文本", async () => await CopyJoinTextAsync()));
        group4.Children.Add(Button2("导出课堂 ZIP 归档", async () => await ExportClassroomZipAsync()));
        group4.Children.Add(Button2("导入课堂 ZIP 归档", async () => await ImportClassroomZipAsync()));
        group4.Children.Add(Button2("浏览课堂历史", () =>
        {
            RenderHistory();
            return Task.CompletedTask;
        }));
        sidebar.Children.Add(group4);
    }

    /// <summary>Exports the finished classroom as one archive; the core owns the file dialogs.</summary>
    private async Task ExportClassroomZipAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("classroom-export", null, 180);
            if (result.Bool("saved") != true) return;
            var summary = result.Get("summary");
            ShowInfo(
                "已导出课堂归档：" + result.Str("path")
                + $"（{summary.Long("roster")} 人 · {summary.Long("exercises")} 个练习 · {summary.Long("submissions")} 份提交，{Math.Round(result.Long("bytes") / 1024.0)} KB）");
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("导出课堂归档失败", MapError(error.Message));
        }
    }

    /// <summary>Imports one archive as a finished historical classroom.</summary>
    private async Task ImportClassroomZipAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("classroom-import", null, 180);
            if (result.Bool("imported") != true) return;
            var summary = result.Get("summary");
            await ShowMessageAsync(
                "课堂归档已导入",
                "已导入为历史课堂：",
                $"{summary.Str("title")} · 名单 {summary.Long("roster")} 人 · {summary.Long("exercises")} 个练习 · {summary.Long("submissions")} 份提交。当前课堂不会被替换。");
            await RefreshAsync();
            RenderHistory();
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("导入课堂归档失败", MapError(error.Message));
        }
    }

    private StackPanel Group(string title, string hint)
    {
        var panel = new StackPanel { Margin = new Thickness(0, 0, 0, 12) };
        panel.Children.Add(new TextBlock { Text = title, Style = (Style)FindResource("GroupTitle") });
        panel.Children.Add(new TextBlock { Text = hint, Style = (Style)FindResource("GroupHint") });
        panel.Children.Add(new Border { BorderBrush = (Brush)FindResource("Line"), BorderThickness = new Thickness(0, 0, 0, 1), Margin = new Thickness(0, 2, 0, 8) });
        return panel;
    }

    private static TextBlock Caption(string text) => new()
    {
        Text = text,
        FontSize = 12,
        Foreground = new SolidColorBrush(Color.FromRgb(0x44, 0x59, 0x52)),
        Margin = new Thickness(0, 6, 0, 2),
        TextWrapping = TextWrapping.Wrap,
    };

    private TextBox Field(string placeholder, string? automation = null)
    {
        var box = new TextBox { Style = (Style)FindResource("FieldInput"), Text = placeholder, ToolTip = automation };
        box.GotFocus += (_, _) =>
        {
            if (box.Text == placeholder) box.Text = "";
        };
        box.LostFocus += (_, _) =>
        {
            if (string.IsNullOrWhiteSpace(box.Text)) box.Text = placeholder;
        };
        return box;
    }

    private Button Button2(string text, Func<Task> action)
    {
        var button = new Button { Content = text, Style = (Style)FindResource("ToolButton") };
        button.Click += async (_, _) =>
        {
            try
            {
                await action();
            }
            catch (Exception error)
            {
                ShowError(MapError(error.Message));
            }
        };
        return button;
    }

    private string TitleValue() => _titleInput.Text == "课堂名称 / 练习要求" ? "" : _titleInput.Text.Trim();

    private int MinutesValue() => int.TryParse(_minutesInput.Text, out var value) ? Math.Clamp(value, 1, 240) : 3;

    private JsonObject Definition()
    {
        var definition = new JsonObject
        {
            ["title"] = TitleValue(),
            ["minutes"] = MinutesValue(),
            ["html"] = HtmlEditor.Text,
            ["css"] = CssEditor.Text,
            ["cssPolicy"] = _cssPolicySelect.SelectedTag,
            ["cssFilename"] = CssFilename.Text.Trim(),
            ["startMode"] = _initialContent.SelectedTag,
            ["resources"] = _resources?.DeepClone(),
            ["localPath"] = _localPath.Length > 0 ? _localPath : _resourcePath,
        };
        if (_correctionSource != null) definition["source"] = _correctionSource.DeepClone();
        return definition;
    }

    private async Task CreateClassroomAsync()
    {
        var title = TitleValue();
        if (string.IsNullOrWhiteSpace(title))
        {
            ShowError("请填写课堂名称");
            return;
        }
        if (await ActAsync("create", new JsonObject { ["title"] = title }) != null)
            ShowInfo("课堂已创建。请复制课堂加入信息并发送给本班学生。");
    }

    private async Task OpenStudentWindowAsync()
    {
        try
        {
            var executable = Environment.ProcessPath ?? "";
            var directory = Path.GetDirectoryName(executable);
            var student = Path.Combine(directory ?? "", "..", "student", "UUUClass.Native.exe");
            if (!File.Exists(student))
            {
                ShowError("未找到学生端程序。请先安装学生端，或从开始菜单打开学生端。");
                return;
            }
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
            {
                FileName = Path.GetFullPath(student),
                UseShellExecute = true,
            });
        }
        catch (Exception error)
        {
            ShowError("打开学生端失败：" + error.Message);
        }
    }

    private async Task PublishAsync()
    {
        if (Classroom == null)
        {
            ShowError("请先创建课堂");
            return;
        }
        if (_initialContent.SelectedTag == "custom" && !await ValidateAuthoredHtmlAsync()) return;
        var result = await ActAsync("publish", Definition());
        if (result != null && result.Bool("ok", true))
        {
            ShowInfo("练习已发布。");
            _correctionSource = null;
        }
    }

    private async Task SaveDefinitionAsync()
    {
        await ActAsync("prepare", Definition());
        var library=_state.Get("library").Arr();
        if(library.Count>0)_librarySelect.SelectIndex(library.Count-1);
    }

    private async Task ApplyCheckDurationAsync()
    {
        if (!int.TryParse(_checkDurationInput.Text, out var seconds) || seconds < 1 || seconds > 86400)
        {
            ShowError("倒计时秒数无效");
            return;
        }
        await ActAsync("setCheckDuration", new JsonObject { ["seconds"] = seconds });
    }

    private async Task<bool> CanReplaceEditorAsync()
    {
        if (!IsLocalDirty) return true;
        var choice = await AskUnsavedLocalAsync();
        return choice == "discard" || choice == "save" && await SaveLocalAsync(false);
    }

    private void SetLoadedEditorBaseline()
    {
        _localPath = "";
        _resourcePath = "";
        _localBaseline = LocalEditorSnapshot();
        UpdateLocalDirty();
    }

    private async Task LoadLibrarySelectionAsync()
    {
        var index = _librarySelect.SelectedIndex;
        if (index < 0) return;
        var library = _state.Get("library").Arr();
        var definition = library.At(index);
        if (definition == null || !await CanReplaceEditorAsync()) return;
        _titleInput.Text = definition.Str("title");
        _minutesInput.Text = definition.Long("minutes", 3).ToString();
        _resources=definition.Get("resources")?.DeepClone();
        HtmlEditor.Text = definition.Str("html");
        CssEditor.Text = definition.Str("css");
        CssFilename.Text = definition.Str("cssFilename");
        _initialContent.Select(definition.Str("startMode", "custom"));
        _cssPolicySelect.Select(definition.Str("cssPolicy", "choice"));
        ClearReview();
        ApplyCssLayout();
        SetLoadedEditorBaseline();
        RenderPreview(true);
    }

    private async Task ExportJoinAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("export-join", null, 120);
            if (result.Bool("saved")) ShowInfo("已保存课堂加入信息：" + result.Str("path"));
        }
        catch (CoreException error)
        {
            ShowError(MapError(error.Message));
        }
    }

    private async Task CopyJoinTextAsync()
    {
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("copy-join-text", null, 120);
            if (result.Bool("copied"))
                ShowInfo("已复制课堂加入文本，可直接粘贴到班级群。请只发给本班学生，勿公开发布；课堂结束后邀请即失效。");
            else ShowError("复制课堂加入文本失败。");
        }
        catch (CoreException error)
        {
            ShowError("复制课堂加入文本失败：" + MapError(error.Message));
        }
    }

    /// <summary>
    /// Sends one classroom image. The bitmap is read natively (clipboard first when
    /// present), scaled to the original 1600x1200 bound and reduced until the
    /// packaged PNG fits the existing 900 000 character classroom limit, shown for
    /// confirmation and only then handed to the authoritative material command.
    /// </summary>
    private async Task PickAndSendImageAsync(bool clipboardOnly = false)
    {
        System.Windows.Media.Imaging.BitmapSource? bitmap = null;
        var name = "剪贴板图片";
        if (Clipboard.ContainsImage())
        {
            bitmap = Clipboard.GetImage();
            if (bitmap != null && !clipboardOnly)
            {
                var decision = await AskImageSourceAsync();
                if (decision == 2) return;
                if (decision == 1) bitmap = null;
                else name = "剪贴板图片";
            }
        }
        else if (clipboardOnly)
        {
            await ShowOperationErrorAsync("剪贴板里没有图片", "请先复制一张图片，或使用“发送课堂图片”选择图片文件。");
            return;
        }

        if (bitmap == null)
        {
            var dialog = new Microsoft.Win32.OpenFileDialog
            {
                Title = "选择课堂图片",
                Filter = "图片|*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif|所有文件|*.*",
            };
            if (dialog.ShowDialog(this) != true) return;
            await SendImagePathAsync(dialog.FileName);
            return;
        }

        await SendBitmapAsync(bitmap, name);
    }

    /// <summary>
    /// Sends one image file through the approved teacher image path (size/type
    /// checks, proportional PNG packaging, preview, authoritative material send).
    /// Shared by the button, clipboard, file dialog and drag-and-drop entry points.
    /// </summary>
    internal async Task SendImagePathAsync(string path)
    {
        var info = new FileInfo(path);
        if (info.Length > 25 * 1024 * 1024)
        {
            await ShowOperationErrorAsync("图片过大", "课堂图片最大 25 MB，请先压缩后再发送。");
            return;
        }
        System.Windows.Media.Imaging.BitmapSource bitmap;
        try
        {
            bitmap = await Task.Run(() => LoadBitmap(path));
        }
        catch (Exception error)
        {
            await ShowOperationErrorAsync("无法读取该图片", "该文件不是可识别的图片：" + error.Message);
            return;
        }
        await SendBitmapAsync(bitmap, Path.GetFileName(path));
    }

    private async Task SendBitmapAsync(System.Windows.Media.Imaging.BitmapSource bitmap, string name)
    {
        string dataUrl;
        try
        {
            if (!bitmap.IsFrozen)
            {
                bitmap = (System.Windows.Media.Imaging.BitmapSource)bitmap.CloneCurrentValue();
                bitmap.Freeze();
            }
            dataUrl = await Task.Run(() => EncodeMaterialPng(bitmap));
        }
        catch (Exception error)
        {
            await ShowOperationErrorAsync("图片打包失败", "图片缩放后仍超过课堂图片上限：" + error.Message);
            return;
        }
        var preview = new ImagePreviewWindow(dataUrl, name) { Owner = this };
        if (preview.ShowDialog() != true) return;
        try
        {
            await _core!.CallAsync("send-image", new JsonObject { ["name"] = name, ["dataUrl"] = dataUrl });
            ShowInfo("课堂图片已发送");
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("发送失败", MapError(error.Message));
        }
    }

    private async Task<long> AskImageSourceAsync()
    {
        if (_bridge == null) return 0;
        var result = await _bridge.HandleAsync("message", new JsonObject
        {
            ["title"] = "发送课堂图片",
            ["type"] = "question",
            ["message"] = "剪贴板中已有图片，要发送剪贴板图片还是选择图片文件？",
            ["buttons"] = new JsonArray("发送剪贴板图片", "选择图片文件…", "取消"),
            ["defaultId"] = 0,
            ["cancelId"] = 2,
        });
        return result.Long("response");
    }

    private static System.Windows.Media.Imaging.BitmapSource LoadBitmap(string path)
    {
        using var stream = File.OpenRead(path);
        var decoder = System.Windows.Media.Imaging.BitmapDecoder.Create(
            stream,
            System.Windows.Media.Imaging.BitmapCreateOptions.PreservePixelFormat,
            System.Windows.Media.Imaging.BitmapCacheOption.OnLoad);
        var frame = decoder.Frames[0];
        frame.Freeze();
        return frame;
    }

    /// <summary>Mirrors the original packaging: fit 1600x1200, then shrink by 0.85 until the base64 PNG fits.</summary>
    private static string EncodeMaterialPng(System.Windows.Media.Imaging.BitmapSource source)
    {
        const int limit = 900000;
        var width = source.PixelWidth;
        var height = source.PixelHeight;
        var scale = Math.Min(1d, Math.Min(1600d / width, 1200d / height));
        var image = scale < 1 ? Resize(source, Math.Max(1, (int)Math.Round(width * scale)), Math.Max(1, (int)Math.Round(height * scale))) : source;
        var encoded = EncodePng(image);
        while (encoded.Length > limit && Math.Max(image.PixelWidth, image.PixelHeight) > 400)
        {
            image = Resize(image, Math.Max(1, (int)Math.Round(image.PixelWidth * 0.85)), Math.Max(1, (int)Math.Round(image.PixelHeight * 0.85)));
            encoded = EncodePng(image);
        }
        if (encoded.Length > limit) throw new InvalidOperationException("打包后仍超过 900000 字符上限");
        return "data:image/png;base64," + encoded;
    }

    private static System.Windows.Media.Imaging.BitmapSource Resize(System.Windows.Media.Imaging.BitmapSource source, int width, int height)
    {
        var transformed = new System.Windows.Media.Imaging.TransformedBitmap(source, new ScaleTransform(
            (double)width / source.PixelWidth,
            (double)height / source.PixelHeight));
        transformed.Freeze();
        return transformed;
    }

    private static string EncodePng(System.Windows.Media.Imaging.BitmapSource source)
    {
        var encoder = new System.Windows.Media.Imaging.PngBitmapEncoder();
        encoder.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(source));
        using var buffer = new MemoryStream();
        encoder.Save(buffer);
        return Convert.ToBase64String(buffer.ToArray());
    }

    /// <summary>Renders the teacher-only panels after each authoritative state update.</summary>
    private void RenderTeacherPanels()
    {
        var classroom = Classroom;
        var recordsClass = classroom == null || classroom.HasEnded() ? "" : classroom.Str("id");
        if (_recordsClassroom != recordsClass) { _recordsClassroom = recordsClass; CurrentRecordsToggle.IsChecked = false; CurrentRecordsPanel.Children.Clear(); }
        var exercise = CurrentExercise();
        // One authoritative state: the sidebar switch mirrors the members-window switch.
        var windowPolicy = classroom?.Get("windowPolicy");
        _syncingClassWindow = true;
        _classWindowToggle.IsChecked = windowPolicy != null && windowPolicy.Bool("global") && windowPolicy.Bool("onTop");
        _syncingClassWindow = false;
        _classWindowToggle.IsEnabled = classroom != null && !classroom.HasEnded();
        if (classroom == null)
        {
            ExerciseTitle.Text = _state.Bool("recoveryWarning") ? "上一课堂已结束；可在“浏览课堂历史”查看" : "请先创建课堂";
        }
        else
        {
            ExerciseTitle.Text = classroom.HasEnded() ? "上一课堂已结束；可在“浏览课堂历史”查看" : "尚未发布练习";
        }
        if (_reviewTitle.Length > 0) ExerciseTitle.Text = _reviewTitle;

        if (classroom != null)
        {
            var duration = classroom.Long("checkDurationSeconds", 10);
            if (!_checkDurationInput.IsFocused) _checkDurationInput.Text = duration.ToString();
            if (string.IsNullOrWhiteSpace(_titleInput.Text) || _titleInput.Text == "课堂名称 / 练习要求")
                _titleInput.Text = classroom.Str("title", _titleInput.Text);
        }

        var live = classroom != null && !classroom.HasEnded();
        _publishButton.IsEnabled = live;
        _attendanceButton.IsEnabled = live;
        _endClassButton.IsEnabled = live;
        _stopExerciseButton.IsEnabled = exercise != null && !exercise.Bool("closed") && live;
        if (_importExcelButton != null) _importExcelButton.IsEnabled = live;

        RenderLibrary();
        RenderGallery();
        RefreshCountdowns();
    }

    private void RenderLibrary()
    {
        var library = _state.Get("library").Arr();
        var titles = new List<string>();
        foreach (var item in library) titles.Add(item.Str("title", "未命名练习"));
        _librarySelect.IsEnabled = titles.Count > 0;
        if (titles.Count == 0) { _librarySelect.SetItems(new[] { ("题库暂无练习", "") }); _libraryTitles.Clear(); return; }
        if (titles.SequenceEqual(_libraryTitles)) return;
        _libraryTitles.Clear();
        _libraryTitles.AddRange(titles);
        var selected = _librarySelect.SelectedIndex;
        _librarySelect.SetItems(titles.Select((title, index) => (title, index.ToString())));
        if (selected >= 0 && selected < titles.Count) _librarySelect.SelectIndex(selected);
    }

    private void RefreshCountdowns()
    {
        if (!IsTeacher || _countdowns == null) return;
        var parts = new List<string>();
        var now = Now();
        var classroom = Classroom;
        var attendance = classroom.Get("attendance").At(-1);
        if (attendance != null)
        {
            if (attendance.Get("closed") != null) parts.Add("签到已结束");
            else
            {
                var remaining = Math.Max(0, (long)Math.Ceiling((attendance.Long("until") - now) / 1000.0));
                parts.Add(remaining > 0 ? $"签到剩余 {remaining} 秒" : "签到已结束");
            }
        }
        var check = classroom.Get("checks").At(-1);
        if (check != null && check.Long("until") > now)
        {
            var remaining = Math.Max(0, (long)Math.Ceiling((check.Long("until") - now) / 1000.0));
            parts.Add(check.Str("trigger") == "automatic" ? $"随机抽查剩余 {remaining} 秒" : $"抽查剩余 {remaining} 秒");
        }
        _countdowns.Text = string.Join(" | ", parts);
        UpdateStatus();
    }

    // ------------------------------------------------------------- gallery

    private readonly Dictionary<string, string> _thumbnailCache = new();
    private string _galleryKey = "";

    private void RenderGallery()
    {
        var classroom = Classroom;
        var exercise = CurrentExercise();
        // The gallery must refresh when a submission or draft arrives, not only when a
        // thumbnail is uploaded: the submission signature is part of the key.
        var key = classroom.Str("id") + ":" + exercise.Str("id") + ":" + classroom.Long("thumbnailRevision") + ":" + GallerySignature(exercise) + ":" + string.Join(",", StudentKeys(classroom).Select(item => item.Id + ":" + StudentLabel(classroom, item.Id, true)));
        if (key == _galleryKey) return;
        _galleryKey = key;
        GalleryPanel.Children.Clear();
        if (classroom == null || exercise == null) return;
        GalleryPanel.Children.Add(new TextBlock
        {
            Text = "作品墙",
            FontSize = 15,
            FontWeight = FontWeights.SemiBold,
            Margin = new Thickness(0, 0, 0, 10),
        });
        var grid = new WrapPanel { Orientation = Orientation.Horizontal };
        GalleryPanel.Children.Add(grid);
        foreach (var (studentId, _) in StudentKeys(classroom))
        {
            var submission = exercise.Get("submissions").Get(studentId);
            var draft = exercise.Get("drafts").Get(studentId);
            var card = new Border
            {
                Width = 248,
                Margin = new Thickness(0, 0, 16, 16),
                Padding = new Thickness(12),
                Background = Brushes.White,
                BorderBrush = (Brush)FindResource("Line"),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(3),
            };
            var stack = new StackPanel();
            var state = submission != null ? "已提交" : draft != null ? "草稿" : "缺失 / 无可用内容";
            stack.Children.Add(new TextBlock
            {
                Text = StudentLabel(classroom, studentId, true) + " · " + state,
                FontSize = 12,
                TextWrapping = TextWrapping.Wrap,
            });
            if (submission != null)
            {
                var note = new TextBlock
                {
                    Text = "缩略图等待生成",
                    FontSize = 12,
                    Foreground = (Brush)FindResource("Muted"),
                    Margin = new Thickness(0, 6, 0, 4),
                };
                stack.Children.Add(note);
                var image = new Image { Width = 224, Height = 126, Stretch = Stretch.Uniform };
                stack.Children.Add(image);
                var buttons = new WrapPanel { Margin = new Thickness(0, 6, 0, 0) };
                buttons.Children.Add(Button2("查看源码与网页", async () =>
                {
                    await ReviewSubmissionAsync(classroom, exercise, studentId);
                }));
                
                stack.Children.Add(buttons);
                _ = LoadThumbnailAsync(classroom, exercise, studentId, image, note);
            }
            card.Child = stack;
            grid.Children.Add(card);
        }
    }

    private static string GallerySignature(JsonNode? exercise)
    {
        if (exercise == null) return "";
        var parts = new List<string>();
        foreach (var (id, value) in exercise.Get("submissions").Entries())
            parts.Add("s" + id + ":" + value.Long("version"));
        foreach (var (id, value) in exercise.Get("drafts").Entries())
            parts.Add("d" + id + ":" + value.Long("version"));
        parts.Sort(StringComparer.Ordinal);
        return string.Join(",", parts);
    }

    private async Task LoadThumbnailAsync(JsonNode classroom, JsonNode exercise, string studentId, Image image, TextBlock note, int attempt = 0)
    {
        var galleryEpoch = _galleryKey;
        try
        {
            var submission = exercise.Get("submissions").Get(studentId);
            var cacheKey = $"{classroom.Str("id")}:{exercise.Str("id")}:{studentId}:{submission.Long("version")}";
            var uploaded = false;
            if (!_thumbnailCache.TryGetValue(cacheKey, out var dataUrl))
            {
                var result = await _core!.CallAsync("thumbnail", new JsonObject
                {
                    ["classroom"] = classroom.Str("id"),
                    ["exercise"] = exercise.Str("id"),
                    ["student"] = studentId,
                });
                if (galleryEpoch != _galleryKey) return;
                if (result.Str("status") == "uploaded")
                {
                    dataUrl = result.Str("image");
                    uploaded = true;
                    note.Text = "学生端缩略图已接收";
                }
                else
                {
                    var rendered = await ThumbnailRenderer.RenderAsync(
                        HtmlEditor, Preview, submission.Str("html"), submission.Str("css"),
                        submission.Str("cssMode"), submission.Str("cssFilename"), () => galleryEpoch == _galleryKey, submission.Get("resources"));
                    dataUrl = rendered ?? "";
                    note.Text = dataUrl.Length > 0 ? "网页缩略图已渲染" : "缩略图生成失败；仍可查看源码与网页";
                }
                // Only a real upload is cached. A rendered fallback or a failure must not
                // hide a later uploaded thumbnail for the same submission version.
                if (uploaded) _thumbnailCache[cacheKey] = dataUrl;
            }
            if (galleryEpoch != _galleryKey) return;
            if (dataUrl.Length > 0) image.Source = ImageSourceFromDataUrl(dataUrl);
            else if (attempt < 1 && !uploaded)
            {
                await Task.Delay(2500);
                if (galleryEpoch == _galleryKey) await LoadThumbnailAsync(classroom, exercise, studentId, image, note, attempt + 1);
            }
        }
        catch
        {
            note.Text = "缩略图生成失败；仍可查看源码与网页";
            if (attempt < 1)
            {
                await Task.Delay(2500);
                if (galleryEpoch == _galleryKey) await LoadThumbnailAsync(classroom, exercise, studentId, image, note, attempt + 1);
            }
        }
    }

    private static ImageSource? ImageSourceFromDataUrl(string dataUrl)
    {
        var comma = dataUrl.IndexOf(',');
        if (comma < 0) return null;
        try
        {
            var bytes = Convert.FromBase64String(dataUrl[(comma + 1)..]);
            var bitmap = new System.Windows.Media.Imaging.BitmapImage();
            bitmap.BeginInit();
            bitmap.CacheOption = System.Windows.Media.Imaging.BitmapCacheOption.OnLoad;
            bitmap.StreamSource = new MemoryStream(bytes);
            bitmap.EndInit();
            bitmap.Freeze();
            return bitmap;
        }
        catch
        {
            return null;
        }
    }

    private async Task ReviewSubmissionAsync(JsonNode classroom, JsonNode exercise, string? studentId)
    {
        var submission = exercise.Get("submissions").Get(studentId);
        if (submission == null)
        {
            ShowError("该学生尚未提交，暂无可批阅内容");
            return;
        }
        if (!await CanReplaceEditorAsync()) return;
        _cssPolicySelect.Select(exercise.Str("cssPolicy", "choice"));
        LoadSubmissionIntoEditor(submission);
        _correctionSource = new JsonObject { ["classroom"] = classroom.Str("id"), ["exercise"] = exercise.Str("id"), ["student"] = studentId };
        _titleInput.Text = "纠错练习";
        _reviewTitle = "批阅 " + StudentLabel(classroom, studentId, true);
        ExerciseTitle.Text = _reviewTitle;
        var diagnostics = await _core!.CallAsync("review", new JsonObject
        {
            ["classroom"] = classroom.Str("id"),
            ["exercise"] = exercise.Str("id"),
            ["student"] = studentId,
        });
        ReviewDiagnostics.Text = $"来源：{classroom.Str("title")} / {exercise.Str("title")} / {StudentLabel(classroom, studentId, true)}；CSS：{exercise.Str("cssPolicy", "choice")}。 " + BuildDiagnostics(diagnostics);
        ReviewDiagnostics.Visibility = Visibility.Visible;
        PreviewToggle.IsChecked = true;
        UpdatePreviewLayout();
        RenderPreview(true);
        ShowInfo("已载入该提交的源码与网页预览，可直接核对或修改。");
    }

    private static string BuildDiagnostics(JsonNode? diagnostics)
    {
        var segments = new List<string>();
        foreach (var item in diagnostics.Get("diagnostics").Arr())
        {
            var label = item.Str("level") == "error" ? "问题：" : "提示：";
            var message = item.Str("message");
            if (message.Length > 0) segments.Add(label + message);
        }
        foreach (var item in diagnostics.Get("problems").Arr()) segments.Add("问题：" + item?.GetValue<string>() + "；");
        foreach (var item in diagnostics.Get("warnings").Arr()) segments.Add("提示：" + item?.GetValue<string>() + "；");
        foreach (var item in diagnostics.Get("notes").Arr()) segments.Add("说明：" + item?.GetValue<string>() + "；");
        var text = segments.Count == 0
            ? "未发现可诊断的问题。"
            : string.Join(" ", segments) + " 学生脚本在预览沙箱中被禁用，跨域预览文档内容不可读取，脚本运行期错误不在诊断范围。";
        return text;
    }

    private string _reviewTitle = "";

    private void ClearReview()
    {
        _reviewTitle = "";
        ReviewDiagnostics.Text = "";
        ReviewDiagnostics.Visibility = Visibility.Collapsed;
        _correctionSource = null;
    }

    private void LoadSubmissionIntoEditor(JsonNode submission)
    {
        _resources=submission.Get("resources")?.DeepClone();
        HtmlEditor.Text = submission.Str("html");
        CssEditor.Text = submission.Str("css");
        CssFilename.Text = submission.Str("cssFilename");
        if (submission.Str("cssMode") is "external" or "internal") SelectCssMode(submission.Str("cssMode") == "external");
        _initialContent.Select("custom");
        ApplyCssLayout();
        SetLoadedEditorBaseline();
    }

    private string _recordsClassroom = "";
    private void CurrentRecordsToggle_Changed(object sender, RoutedEventArgs e) { if (IsTeacher && CurrentRecordsPanel != null) RenderAttendanceDetails(); }
    private void RefreshCurrentRecords_Click(object sender, RoutedEventArgs e) { if (IsTeacher) RenderAttendanceDetails(); }
    private void RenderAttendanceDetails()
    {
        CurrentRecordsPanel.Children.Clear();
        if (CurrentRecordsToggle.IsChecked != true) return;
        var classroom = Classroom;
        if (classroom == null) return;
        CurrentRecordsPanel.Children.Add(new TextBlock { Text = "签到与作答明细", FontSize = 15, FontWeight = FontWeights.SemiBold });
        var exercise = CurrentExercise();
        foreach (var round in classroom.Get("attendance").Arr())
        {
            CurrentRecordsPanel.Children.Add(new TextBlock
            {
                Text = $"签到 {FormatTime(round.Long("started"))} · {(round.Get("closed") != null ? "已结束" : "进行中")}",
                FontWeight = FontWeights.SemiBold,
                Margin = new Thickness(0, 12, 0, 4),
            });
            foreach (var (studentId, _) in StudentKeys(classroom))
            {
                var confirmed = round.Get("confirmations").Get(studentId);
                var submission = exercise.Get("submissions").Get(studentId);
                var draft = exercise.Get("drafts").Get(studentId);
                var answer = submission != null ? "已提交" : draft != null ? "草稿已保存" : "无作答记录";
                var text = $"{StudentLabel(classroom, studentId)} | {(confirmed != null ? "已签到 " + FormatTime(confirmed.Long()) : "未签到")} | {answer}";
                CurrentRecordsPanel.Children.Add(new TextBlock { Text = text, Padding = new Thickness(0, 6, 0, 6) });
            }
        }
        if (CurrentRecordsPanel.Children.Count == 1) ShowInfo("当前没有可显示的签到记录");
    }

    private void RenderHistory()
    {
        RecordsPanel.Children.Clear();
        RecordsPanel.Children.Add(new TextBlock { Text = "课堂历史", FontSize = 15, FontWeight = FontWeights.SemiBold });
        foreach (var classroom in _state.Get("classes").Arr())
        {
            RecordsPanel.Children.Add(new TextBlock
            {
                Text = $"{classroom.Str("title")} | {(classroom.HasEnded() ? "已结束" : "进行中")}",
                FontWeight = FontWeights.SemiBold,
                Margin = new Thickness(0, 12, 0, 4),
            });
            foreach (var exercise in classroom.Get("exercises").Arr())
            {
                var submissions = exercise.Get("submissions");
                RecordsPanel.Children.Add(new TextBlock
                {
                    Text = $"{exercise.Str("title")} | {submissions.Count()} 份提交",
                    Margin = new Thickness(0, 4, 0, 4),
                });
                foreach (var (studentId, _) in submissions.Entries())
                {
                    var row = new WrapPanel();
                    row.Children.Add(new TextBlock
                    {
                        Text = StudentLabel(classroom, studentId, true) + " ",
                        VerticalAlignment = VerticalAlignment.Center,
                        Margin = new Thickness(0, 0, 8, 0),
                    });
                    row.Children.Add(Button2("批阅／纠错", async () => await ReviewSubmissionAsync(classroom, exercise, studentId)));
                    
                    RecordsPanel.Children.Add(row);
                }
            }
        }
        if (RecordsPanel.Children.Count == 1) ShowInfo("暂无课堂历史");
    }

    private static string FormatTime(long milliseconds) =>
        milliseconds <= 0 ? "-" : DateTimeOffset.FromUnixTimeMilliseconds(milliseconds).LocalDateTime.ToString("HH:mm:ss");
}
