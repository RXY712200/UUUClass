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
    private ComboBox _initialContent = null!;
    private ComboBox _cssPolicySelect = null!;
    private ComboBox _librarySelect = null!;
    private TextBox _checkDurationInput = null!;
    private TextBlock _countdowns = null!;
    private Button _publishButton = null!;
    private Button _stopExerciseButton = null!;
    private Button _attendanceButton = null!;
    private Button _endClassButton = null!;
    private Button _importExcelButton = null!;
    private readonly List<string> _libraryTitles = new();
    private JsonNode? _correctionSource;

    private void BuildTeacherSidebar()
    {
        var sidebar = SidebarPanel;
        sidebar.Children.Clear();

        // Group 1: 课堂与名单
        var group1 = Group("课堂与名单", "名称、时长、名单、创建与打开学生端");
        _titleInput = Field("课堂名称 / 练习要求");
        group1.Children.Add(_titleInput);
        group1.Children.Add(Caption("练习时长（分钟）"));
        _minutesInput = Field("3", "练习时长（分钟）");
        _minutesInput.Width = 76;
        group1.Children.Add(_minutesInput);
        group1.Children.Add(Button2("创建课堂", async () => await CreateClassroomAsync()));
        group1.Children.Add(Button2("打开学生端", async () => await OpenStudentWindowAsync()));
        sidebar.Children.Add(group1);

        // Group 2: 练习与模板
        var group2 = Group("练习与模板", "题库、起始代码、CSS 要求、发布与结束");
        group2.Children.Add(Caption("学生起始代码"));
        _initialContent = new ComboBox();
        _initialContent.Items.Add(new ComboBoxItem { Content = "教师当前模板（可保存到题库）", Tag = "custom" });
        _initialContent.Items.Add(new ComboBoxItem { Content = "空白，由学生完整编写", Tag = "blank" });
        _initialContent.Items.Add(new ComboBoxItem { Content = "内置完整 HTML 结构", Tag = "builtin" });
        _initialContent.SelectedIndex = 0;
        _initialContent.SelectionChanged += (_, _) => LoadStartMode(SelectedTag(_initialContent));
        group2.Children.Add(_initialContent);
        group2.Children.Add(Caption("CSS 写法要求"));
        _cssPolicySelect = new ComboBox();
        _cssPolicySelect.Items.Add(new ComboBoxItem { Content = "学生自选（默认内部 CSS）", Tag = "choice" });
        _cssPolicySelect.Items.Add(new ComboBoxItem { Content = "仅内部 CSS（HTML 中的 style）", Tag = "internal" });
        _cssPolicySelect.Items.Add(new ComboBoxItem { Content = "仅独立 CSS 文件（自行命名）", Tag = "external" });
        _cssPolicySelect.SelectedIndex = 0;
        _cssPolicySelect.SelectionChanged += (_, _) => ApplyCssLayout();
        group2.Children.Add(_cssPolicySelect);
        group2.Children.Add(Button2("保存到题库", async () => await SaveDefinitionAsync()));
        group2.Children.Add(Button2("空白模板", () =>
        {
            LoadStartMode("blank");
            return Task.CompletedTask;
        }));
        group2.Children.Add(Button2("完整 HTML 模板", () =>
        {
            LoadStartMode("builtin");
            return Task.CompletedTask;
        }));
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
        _librarySelect = new ComboBox();
        group2.Children.Add(_librarySelect);
        group2.Children.Add(Button2("载入选中练习", () =>
        {
            LoadLibrarySelection();
            return Task.CompletedTask;
        }));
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
        group3.Children.Add(Button2("签到与作答明细", () =>
        {
            RenderAttendanceDetails();
            return Task.CompletedTask;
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
        _checkDurationInput.Width = 80;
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
        group4.Children.Add(Button2("浏览课堂历史", () =>
        {
            RenderHistory();
            return Task.CompletedTask;
        }));
        sidebar.Children.Add(group4);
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

    private static string SelectedTag(ComboBox combo) =>
        (combo.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "custom";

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
            ["cssPolicy"] = SelectedTag(_cssPolicySelect),
            ["cssFilename"] = CssFilename.Text.Trim(),
            ["startMode"] = SelectedTag(_initialContent),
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
        await ActAsync("create", new JsonObject { ["title"] = title });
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
        if (!await ValidateAuthoredHtmlAsync()) return;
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

    private void LoadLibrarySelection()
    {
        var index = _librarySelect.SelectedIndex;
        var library = _state.Get("library").Arr();
        var definition = library.At(index);
        if (definition == null) return;
        _titleInput.Text = definition.Str("title");
        _minutesInput.Text = definition.Long("minutes", 3).ToString();
        HtmlEditor.Text = definition.Str("html");
        CssEditor.Text = definition.Str("css");
        CssFilename.Text = definition.Str("cssFilename");
        SelectTag(_initialContent, definition.Str("startMode", "custom"));
        SelectTag(_cssPolicySelect, definition.Str("cssPolicy", "choice"));
        _correctionSource = null;
        ClearReview();
        ApplyCssLayout();
        RenderPreview(true);
    }

    private static void SelectTag(ComboBox combo, string tag)
    {
        for (var index = 0; index < combo.Items.Count; index++)
            if ((combo.Items[index] as ComboBoxItem)?.Tag?.ToString() == tag)
            {
                combo.SelectedIndex = index;
                return;
            }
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
        catch (CoreException)
        {
            ShowError("复制课堂加入文本失败。");
        }
    }

    private async Task PickAndSendImageAsync()
    {
        if (_bridge == null) return;
        var chosen = await _bridge.HandleAsync("open", new JsonObject
        {
            ["title"] = "选择课堂图片",
            ["filters"] = new JsonArray(new JsonObject
            {
                ["name"] = "图片",
                ["extensions"] = new JsonArray("png", "jpg", "jpeg", "webp", "bmp", "gif"),
            }),
        });
        var path = chosen.Get("filePaths").At(0)?.GetValue<string>();
        if (chosen.Bool("canceled") || string.IsNullOrWhiteSpace(path)) return;
        var info = new FileInfo(path);
        if (info.Length > 25 * 1024 * 1024)
        {
            ShowError("图片过大");
            return;
        }
        var dataUrl = await _bridge.HandleAsync("image.readPng", new JsonObject { ["path"] = path });
        var url = dataUrl?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(url))
        {
            ShowError("无法读取该图片");
            return;
        }
        var preview = new ImagePreviewWindow(url, Path.GetFileName(path)) { Owner = this };
        if (preview.ShowDialog() != true) return;
        try
        {
            await _core!.CallAsync("send-image", new JsonObject { ["name"] = Path.GetFileName(path), ["dataUrl"] = url });
            ShowInfo("课堂图片已发送");
        }
        catch (CoreException error)
        {
            ShowError("发送失败：" + MapError(error.Message));
        }
    }

    /// <summary>Renders the teacher-only panels after each authoritative state update.</summary>
    private void RenderTeacherPanels()
    {
        var classroom = Classroom;
        var exercise = CurrentExercise();
        if (classroom == null)
        {
            ExerciseTitle.Text = _state.Bool("recoveryWarning") ? "上一课堂已结束；可在“浏览课堂历史”查看" : "请先创建课堂";
        }
        else
        {
            ExerciseTitle.Text = classroom.Bool("ended") ? "上一课堂已结束；可在“浏览课堂历史”查看" : "尚未发布练习";
        }
        if (_reviewTitle.Length > 0) ExerciseTitle.Text = _reviewTitle;

        if (classroom != null)
        {
            var duration = classroom.Long("checkDurationSeconds", 10);
            if (!_checkDurationInput.IsFocused) _checkDurationInput.Text = duration.ToString();
            if (string.IsNullOrWhiteSpace(_titleInput.Text) || _titleInput.Text == "课堂名称 / 练习要求")
                _titleInput.Text = classroom.Str("title", _titleInput.Text);
        }

        var live = classroom != null && !classroom.Bool("ended");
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
        if (titles.SequenceEqual(_libraryTitles)) return;
        _libraryTitles.Clear();
        _libraryTitles.AddRange(titles);
        var selected = _librarySelect.SelectedIndex;
        _librarySelect.Items.Clear();
        foreach (var title in titles) _librarySelect.Items.Add(title);
        if (selected >= 0 && selected < titles.Count) _librarySelect.SelectedIndex = selected;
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
        var key = classroom.Str("id") + ":" + exercise.Str("id") + ":" + classroom.Long("thumbnailRevision");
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
                Width = 240,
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
                var image = new Image { Height = 135, Stretch = Stretch.Uniform };
                stack.Children.Add(image);
                var buttons = new WrapPanel { Margin = new Thickness(0, 6, 0, 0) };
                buttons.Children.Add(Button2("查看源码与网页", async () =>
                {
                    await ReviewSubmissionAsync(classroom, exercise, studentId);
                }));
                buttons.Children.Add(Button2("复制为纠错练习", () =>
                {
                    CopyAsCorrection(classroom, exercise, studentId);
                    return Task.CompletedTask;
                }));
                stack.Children.Add(buttons);
                _ = LoadThumbnailAsync(classroom, exercise, studentId, image, note);
            }
            card.Child = stack;
            grid.Children.Add(card);
        }
    }

    private async Task LoadThumbnailAsync(JsonNode classroom, JsonNode exercise, string studentId, Image image, TextBlock note)
    {
        try
        {
            var cacheKey = $"{classroom.Str("id")}:{exercise.Str("id")}:{studentId}:{exercise.Get("submissions").Get(studentId).Long("version")}";
            if (!_thumbnailCache.TryGetValue(cacheKey, out var dataUrl))
            {
                var result = await _core!.CallAsync("thumbnail", new JsonObject
                {
                    ["classroom"] = classroom.Str("id"),
                    ["exercise"] = exercise.Str("id"),
                    ["student"] = studentId,
                });
                if (result.Str("status") == "uploaded")
                {
                    dataUrl = result.Str("image");
                    note.Text = "学生端缩略图已接收";
                }
                else
                {
                    var submission = exercise.Get("submissions").Get(studentId);
                    var rendered = await ThumbnailRenderer.RenderAsync(
                        HtmlEditor, Preview, submission.Str("html"), submission.Str("css"),
                        submission.Str("cssMode"), submission.Str("cssFilename"));
                    dataUrl = rendered ?? "";
                    note.Text = dataUrl.Length > 0 ? "网页缩略图已渲染" : "缩略图生成失败；仍可查看源码与网页";
                }
                _thumbnailCache[cacheKey] = dataUrl;
            }
            if (dataUrl.Length > 0) image.Source = ImageSourceFromDataUrl(dataUrl);
        }
        catch
        {
            note.Text = "缩略图生成失败；仍可查看源码与网页";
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
        LoadSubmissionIntoEditor(submission);
        _reviewTitle = "批阅 " + StudentLabel(classroom, studentId, true);
        ExerciseTitle.Text = _reviewTitle;
        var diagnostics = await _core!.CallAsync("review", new JsonObject
        {
            ["classroom"] = classroom.Str("id"),
            ["exercise"] = exercise.Str("id"),
            ["student"] = studentId,
        });
        ReviewDiagnostics.Text = BuildDiagnostics(diagnostics);
        ReviewDiagnostics.Visibility = Visibility.Visible;
        PreviewToggle.IsChecked = true;
        UpdatePreviewLayout();
        RenderPreview(true);
        ShowInfo("已载入该提交的源码与网页预览，可直接核对或修改。");
    }

    private static string BuildDiagnostics(JsonNode? diagnostics)
    {
        var segments = new List<string>();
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

    private void CopyAsCorrection(JsonNode classroom, JsonNode exercise, string studentId)
    {
        var submission = exercise.Get("submissions").Get(studentId);
        if (submission == null) return;
        LoadSubmissionIntoEditor(submission);
        _correctionSource = new JsonObject
        {
            ["classroom"] = classroom.Str("id"),
            ["exercise"] = exercise.Str("id"),
            ["student"] = studentId,
        };
        _titleInput.Text = "纠错练习";
        ClearReview();
        _correctionSource = new JsonObject
        {
            ["classroom"] = classroom.Str("id"),
            ["exercise"] = exercise.Str("id"),
            ["student"] = studentId,
        };
        ShowInfo("已创建独立代码副本。请修改要求，在当前练习结束后发布。");
    }

    private void LoadSubmissionIntoEditor(JsonNode submission)
    {
        HtmlEditor.Text = submission.Str("html");
        CssEditor.Text = submission.Str("css");
        CssFilename.Text = submission.Str("cssFilename");
        if (submission.Str("cssMode") is "external" or "internal") SelectCssMode(submission.Str("cssMode") == "external");
        SelectTag(_initialContent, "custom");
        ApplyCssLayout();
    }

    private void RenderAttendanceDetails()
    {
        RecordsPanel.Children.Clear();
        var classroom = Classroom;
        if (classroom == null) return;
        RecordsPanel.Children.Add(new TextBlock { Text = "签到与作答明细", FontSize = 15, FontWeight = FontWeights.SemiBold });
        var exercise = CurrentExercise();
        foreach (var round in classroom.Get("attendance").Arr())
        {
            RecordsPanel.Children.Add(new TextBlock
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
                RecordsPanel.Children.Add(new TextBlock { Text = text, Padding = new Thickness(0, 6, 0, 6) });
            }
        }
        if (RecordsPanel.Children.Count == 1) ShowInfo("当前没有可显示的签到记录");
    }

    private void RenderHistory()
    {
        RecordsPanel.Children.Clear();
        RecordsPanel.Children.Add(new TextBlock { Text = "课堂历史", FontSize = 15, FontWeight = FontWeights.SemiBold });
        foreach (var classroom in _state.Get("classes").Arr())
        {
            RecordsPanel.Children.Add(new TextBlock
            {
                Text = $"{classroom.Str("title")} | {(classroom.Bool("ended") ? "已结束" : "进行中")}",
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
                    row.Children.Add(Button2("批阅", async () => await ReviewSubmissionAsync(classroom, exercise, studentId)));
                    row.Children.Add(Button2("复制为纠错练习", () =>
                    {
                        CopyAsCorrection(classroom, exercise, studentId);
                        return Task.CompletedTask;
                    }));
                    RecordsPanel.Children.Add(row);
                }
            }
        }
        if (RecordsPanel.Children.Count == 1) ShowInfo("暂无课堂历史");
    }

    private static string FormatTime(long milliseconds) =>
        milliseconds <= 0 ? "-" : DateTimeOffset.FromUnixTimeMilliseconds(milliseconds).LocalDateTime.ToString("HH:mm:ss");
}
