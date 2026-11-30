using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Microsoft.Web.WebView2.Core;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>Authored HTML/CSS editing, strict preview and the local document.</summary>
public partial class MainWindow
{
    private bool _previewReady;
    private bool _suppressCssEvents;
    private string _localPath = "";
    private string _localBaseline = "";
    private string? _reviewOverride;

    public bool IsLocalDirty { get; private set; }

    private async Task InitializePreviewAsync()
    {
        HtmlEditor.TextChanged += (_, _) => OnEditorChanged();
        CssEditor.TextChanged += (_, _) => OnEditorChanged();
        CssFilename.TextChanged += (_, _) => OnEditorChanged();
        try
        {
            var userData = Path.Combine(_core?.DataDirectory ?? Path.GetTempPath(), "webview2");
            Directory.CreateDirectory(userData);
            var environment = await CoreWebView2Environment.CreateAsync(null, userData);
            await Preview.EnsureCoreWebView2Async(environment);
            var settings = Preview.CoreWebView2.Settings;
            settings.IsScriptEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreDevToolsEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.AreHostObjectsAllowed = false;
            settings.IsWebMessageEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            Preview.CoreWebView2.NewWindowRequested += (_, args) => args.Handled = true;
            Preview.CoreWebView2.NavigationStarting += (_, args) =>
            {
                if (!args.Uri.StartsWith("about:") && !args.Uri.StartsWith("data:")) args.Cancel = true;
            };
            _previewReady = true;
        }
        catch (Exception error)
        {
            ShowError("预览组件不可用：" + error.Message);
            PreviewUnavailable.Visibility = Visibility.Visible;
        }
    }

    private void OnEditorChanged()
    {
        if (_suppressCssEvents) return;
        UpdateLocalDirty();
        if (!IsTeacher) MarkNetworkDirty();
        if (PreviewToggle.IsChecked == true) RenderPreview(false);
    }

    private void PreviewToggle_Click(object sender, RoutedEventArgs e)
    {
        UpdatePreviewLayout();
        if (PreviewToggle.IsChecked == true)
        {
            // The WebView2 control is only realized once it is visible; give the
            // layout pass a moment before navigating so the first frame is real.
            Dispatcher.BeginInvoke(async () =>
            {
                await Task.Delay(120);
                await RenderPreviewAsync(true);
            }, System.Windows.Threading.DispatcherPriority.Background);
        }
    }

    private void RefreshPreview_Click(object sender, RoutedEventArgs e)
    {
        _ = RenderPreviewAsync(true);
    }

    private void PreviewHost_SizeChanged(object sender, SizeChangedEventArgs e)
    {
        // Keep the authored preview at the 16:9 shape used by the original app.
        var width = e.NewSize.Width;
        if (width <= 0) return;
        var height = Math.Round(width * 9.0 / 16.0);
        if (Math.Abs(PreviewHost.Height - height) > 1) PreviewHost.Height = height;
    }

    private void UpdatePreviewLayout()
    {
        var expanded = PreviewToggle.IsChecked == true;
        PreviewHost.Visibility = expanded ? Visibility.Visible : Visibility.Collapsed;
        Grid.SetColumnSpan(EditorStack, expanded ? 1 : 2);
        Grid.SetColumnSpan(AnswerActions, 2);
        if (!IsTeacher)
        {
            SaveStateText.Text = expanded ? "作答状态：" + SaveStateLabel() : "作答状态：" + SaveStateLabel();
        }
    }

    private string SaveStateLabel() => IsLocalDirty ? "本地有未保存修改" : "本地已同步";

    private void SelectCssMode(bool external)
    {
        _suppressCssEvents = true;
        ExternalCssRadio.IsChecked = external;
        InternalCssRadio.IsChecked = !external;
        _suppressCssEvents = false;
    }

    private void CssMode_Checked(object sender, RoutedEventArgs e)
    {
        if (_suppressCssEvents || !IsLoaded) return;
        if (InternalCssRadio.IsChecked == true && !string.IsNullOrWhiteSpace(CssEditor.Text))
        {
            SelectCssMode(true);
            ShowError("独立 CSS 中还有内容，不能收起该框。请先备份并清空内容，或继续使用独立 CSS。");
            return;
        }
        ApplyCssLayout();
        RenderPreview(false);
    }

    /// <summary>Applies the teacher's CSS policy and the current mode to the layout.</summary>
    private void ApplyCssLayout()
    {
        if (!IsLoaded && _cssPolicySelect == null) return;
        string policy;
        if (IsTeacher) policy = SelectedTag(_cssPolicySelect);
        else
        {
            var exercise = CurrentExercise();
            policy = exercise.Str("cssPolicy", "choice");
        }
        var locked = policy != "choice";
        var submitted = !IsTeacher && CurrentExercise()?.Get("submissions").Get(_state.Get("identity").Str("id")) != null;
        var noExercise = !IsTeacher && CurrentExercise() == null;

        _suppressCssEvents = true;
        if (policy == "external") SelectCssMode(true);
        else if (policy == "internal") SelectCssMode(false);
        _suppressCssEvents = false;

        var external = ExternalCssRadio.IsChecked == true;
        CssEditorPanel.Visibility = external ? Visibility.Visible : Visibility.Collapsed;
        InternalCssRadio.IsEnabled = !locked && !submitted && !noExercise;
        ExternalCssRadio.IsEnabled = !locked && !submitted && !noExercise;
        CssFilename.IsEnabled = !(submitted || noExercise);
        HtmlEditor.IsReadOnly = submitted || noExercise;
        CssEditor.IsReadOnly = submitted || noExercise;

        var note = policy != "choice" ? "本练习已由教师锁定写法。" : "";
        if (external)
        {
            note += string.IsNullOrWhiteSpace(CssFilename.Text)
                ? "请先为 CSS 文件命名，再在 HTML 中引用该文件。不会自动引用样式。"
                : $"请在 HTML 的 head 中写入 <link rel=\"stylesheet\" href=\"{CssFilename.Text.Trim()}\">；没有对应引用时不会加载 CSS。";
        }
        else note += "CSS 写在 HTML 的 <style> 中。";
        CssModeNote.Text = note;
    }

    private async void LoadStartMode(string mode)
    {
        if (!IsTeacher && mode == "custom") return;
        if (mode == "blank")
        {
            HtmlEditor.Text = "";
            CssEditor.Text = "";
            CssFilename.Text = "";
        }
        else if (mode == "builtin")
        {
            var builtin = await _core!.CallAsync("builtin-html");
            HtmlEditor.Text = builtin.Str("html");
            CssEditor.Text = "";
        }
        RenderPreview(true);
    }

    private async Task<bool> ValidateAuthoredHtmlAsync()
    {
        var result = await _core!.CallAsync("validate-html", new JsonObject { ["html"] = HtmlEditor.Text });
        if (result.Bool("ok")) return true;
        ShowError("预览不可用：" + (result.Str("message") is { Length: > 0 } message ? message : "HTML 文档结构不完整"));
        return false;
    }

    private async void RenderPreview(bool force) => await RenderPreviewAsync(force);

    private async Task RenderPreviewAsync(bool force)
    {
        if (PreviewToggle.IsChecked != true) return;
        if (!force && _previewSuppressed) return;
        if (!_previewReady)
        {
            await InitializePreviewAsync();
            if (!_previewReady) return;
        }
        try
        {
            var result = await _core!.CallAsync("preview-build", new JsonObject
            {
                ["html"] = HtmlEditor.Text,
                ["css"] = CssEditor.Text,
                ["cssMode"] = ExternalCssRadio.IsChecked == true ? "external" : "internal",
                ["cssFilename"] = CssFilename.Text.Trim(),
                ["legacyPreviewCSS"] = false,
            });
            if (!result.Bool("ok"))
            {
                PreviewUnavailable.Text = "预览不可用：" + result.Str("message");
                PreviewUnavailable.Visibility = Visibility.Visible;
                return;
            }
            var view = Preview.CoreWebView2;
            if (view == null)
            {
                PreviewUnavailable.Text = "预览组件尚未就绪，请刷新预览。";
                PreviewUnavailable.Visibility = Visibility.Visible;
                return;
            }
            PreviewUnavailable.Visibility = Visibility.Collapsed;
            view.NavigateToString(result.Str("document"));
        }
        catch (Exception error)
        {
            PreviewUnavailable.Text = "预览载入失败：" + error.Message;
            PreviewUnavailable.Visibility = Visibility.Visible;
        }
    }

    private bool _previewSuppressed;

    // -------------------------------------------------------- local document

    private void UpdateLocalDirty()
    {
        var snapshot = HtmlEditor.Text + "\u0000" + CssEditor.Text + "\u0000" + CssFilename.Text;
        IsLocalDirty = string.IsNullOrEmpty(_localBaseline)
            ? !string.IsNullOrWhiteSpace(HtmlEditor.Text) || !string.IsNullOrWhiteSpace(CssEditor.Text)
            : snapshot != _localBaseline;
        if (!IsTeacher) SaveStateText.Text = "作答状态：" + SaveStateLabel();
    }

    private void MarkNetworkDirty()
    {
        if (_core == null) return;
        _ = _core.CommandAsync("activity", new JsonObject { ["pendingSave"] = IsLocalDirty });
    }

    public async Task OpenLocalDocumentAsync(string? path)
    {
        if (_bridge == null) return;
        if (string.IsNullOrWhiteSpace(path))
        {
            var chosen = await _bridge.HandleAsync("open", new JsonObject
            {
                ["title"] = "打开本地源代码",
                ["filters"] = new JsonArray(new JsonObject { ["name"] = "网页或样式", ["extensions"] = new JsonArray("html", "htm", "css") }),
            });
            path = chosen.Get("filePaths").At(0)?.GetValue<string>();
            if (chosen.Bool("canceled") || string.IsNullOrWhiteSpace(path)) return;
        }
        if (IsLocalDirty)
        {
            var decision = await AskUnsavedLocalAsync();
            if (decision == "cancel") return;
            if (decision == "save" && !await SaveLocalAsync(false)) return;
        }
        try
        {
            var source = await _core!.CallAsync("local-open", new JsonObject { ["filePath"] = path });
            var html = source.Str("html");
            var css = source.Str("css");
            _suppressCssEvents = true;
            if (!string.IsNullOrWhiteSpace(html)) HtmlEditor.Text = html;
            if (!string.IsNullOrWhiteSpace(css))
            {
                CssEditor.Text = css;
                CssFilename.Text = source.Str("cssFilename", Path.GetFileName(path).Replace(".html", ".css"));
                SelectCssMode(true);
            }
            _suppressCssEvents = false;
            _localPath = path;
            _localBaseline = HtmlEditor.Text + "\u0000" + CssEditor.Text + "\u0000" + CssFilename.Text;
            IsLocalDirty = false;
            ApplyCssLayout();
            RenderPreview(true);
            ShowInfo("已打开本地文件：" + path);
        }
        catch (CoreException error)
        {
            ShowError("打开本地文件失败：" + MapError(error.Message));
        }
    }

    public async Task<bool> SaveLocalAsync(bool saveAs)
    {
        if (_core == null || _bridge == null) return false;
        var value = new JsonObject
        {
            ["html"] = HtmlEditor.Text,
            ["css"] = CssEditor.Text,
            ["cssMode"] = ExternalCssRadio.IsChecked == true ? "external" : "internal",
            ["cssFilename"] = CssFilename.Text.Trim(),
            ["suggestedName"] = "exercise-" + (CurrentExercise()?.Str("id") ?? "source"),
        };
        try
        {
            JsonNode? result;
            if (!saveAs && !string.IsNullOrWhiteSpace(_localPath))
            {
                value["filePath"] = _localPath;
                result = await _core.CallAsync("local-save", value);
            }
            else
            {
                result = await _core.CallAsync("local-save-as", value, 120);
            }
            if (result == null) return false;
            var path = result.Str("path");
            if (string.IsNullOrWhiteSpace(path)) return false;
            _localPath = result.Str("htmlPath", path);
            _localBaseline = HtmlEditor.Text + "\u0000" + CssEditor.Text + "\u0000" + CssFilename.Text;
            IsLocalDirty = false;
            var cssPath = result.Str("cssPath");
            ShowInfo("已保存本地文件：" + path + (string.IsNullOrWhiteSpace(cssPath) ? "" : $"（CSS：{cssPath}）"));
            return true;
        }
        catch (CoreException error)
        {
            ShowError("保存本地文件失败：" + MapError(error.Message));
            return false;
        }
    }

    // ------------------------------------------------------ submit / drafts

    private Button? _draftButton;
    private Button? _submitButton;

    private void BuildAnswerActions()
    {
        AnswerActions.Children.Clear();
        if (IsTeacher) return;
        _draftButton = Button2("保存草稿", async () => await SaveAnswerAsync("draft"));
        _submitButton = Button2("提交作答", async () => await SaveAnswerAsync("submit"));
        _submitButton.Style = (Style)FindResource("PrimaryButton");
        AnswerActions.Children.Add(_draftButton);
        AnswerActions.Children.Add(_submitButton);
        AnswerActions.Children.Add(Button2("打开本地文件", async () => await OpenLocalDocumentAsync(null)));
        AnswerActions.Children.Add(Button2("保存到本地", async () => await SaveLocalAsync(false)));
        AnswerActions.Children.Add(Button2("另存为", async () => await SaveLocalAsync(true)));
        AnswerActions.Children.Add(Button2("未确认内容", () => ShowPendingArchiveAsync()));
    }

    private async Task SaveAnswerAsync(string operation)
    {
        var exercise = CurrentExercise();
        if (exercise == null || exercise.Bool("closed"))
        {
            ShowError("练习已结束，无法提交");
            return;
        }
        if (!await ValidateAuthoredHtmlAsync()) return;
        var version = Math.Max(1, (exercise.Get("drafts").Get(_state.Get("identity").Str("id"))?.Long("version") ?? 0) + 1);
        var arguments = new JsonObject
        {
            ["exercise"] = exercise.Str("id"),
            ["html"] = HtmlEditor.Text,
            ["css"] = CssEditor.Text,
            ["cssMode"] = ExternalCssRadio.IsChecked == true ? "external" : "internal",
            ["cssFilename"] = CssFilename.Text.Trim(),
            ["version"] = version,
        };
        await _core!.CommandAsync("activity", new JsonObject
        {
            ["pendingSave"] = operation == "draft",
            ["submitting"] = operation == "submit",
        });
        var result = await ActAsync(operation, arguments);
        if (result == null) return;
        if (operation == "submit")
        {
            ShowInfo("已提交作答。提交后不会再覆盖。");
            await UploadThumbnailAsync(exercise);
        }
        else ShowInfo("草稿已保存。");
    }

    private async Task UploadThumbnailAsync(JsonNode exercise)
    {
        var submission = exercise.Get("submissions").Get(_state.Get("identity").Str("id"));
        if (submission == null) return;
        var png = await ThumbnailRenderer.CaptureAsync(_core!, HtmlEditor.Text, CssEditor.Text, "external");
        if (png == null) return;
        await _core!.CallAsync("submit-thumbnail", new JsonObject
        {
            ["exercise"] = exercise.Str("id"),
            ["version"] = submission.Long("version"),
            ["image"] = png,
            ["width"] = 960,
            ["height"] = 540,
        });
    }
}
