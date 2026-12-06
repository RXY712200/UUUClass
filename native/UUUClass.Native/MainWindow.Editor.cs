using System.IO;
using System.Xml;
using ICSharpCode.AvalonEdit.Highlighting;
using ICSharpCode.AvalonEdit.Highlighting.Xshd;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>Authored HTML/CSS editing, strict preview and the local document.</summary>
public partial class MainWindow
{
    private ICSharpCode.AvalonEdit.TextEditor? _lastFocusedEditor;
    private bool _previewReady;
    private bool _suppressCssEvents;
    private string _localPath = "";
    private string _resourcePath = "";
    private string _localBaseline = "";
    private string? _reviewOverride;
    private Task? _previewInit;
    private bool _previewRecovered;
    private bool _previewInvalid;
    private string? _validationBanner;
    
    private JsonNode? _resources;

    private void InsertImageResource(JsonNode? result)
    {
        if (HtmlEditor.IsReadOnly) return;

        var reference = result.Str("ref");
        var entry = result.Get("entry");

        if (string.IsNullOrWhiteSpace(reference) || entry == null)
            throw new InvalidOperationException("图片资源导入失败");

        _resources ??= new JsonObject
        {
            ["version"] = 1,
            ["entries"] = new JsonArray()
        };

        var entries = (JsonArray)_resources["entries"]!;

        for (int i = entries.Count - 1; i >= 0; i--)
        {
            if (entries[i].Str("ref") == reference)
                entries.RemoveAt(i);
        }

        entries.Add(entry.DeepClone());

        var tag = $"<img src=\"{System.Net.WebUtility.HtmlEncode(reference)}\" alt=\"\">";
        var offset = HtmlEditor.CaretOffset;

        HtmlEditor.Document.Insert(offset, tag);
        HtmlEditor.CaretOffset = offset + tag.Length;
        HtmlEditor.Focus();
    }


    private async Task<bool> InsertLocalImageAsync(Window owner)
    {
        if (_core == null || HtmlEditor.IsReadOnly)
            return false;

        var dialog = new Microsoft.Win32.OpenFileDialog
        {
            Title = "插入本地图片",
            Filter = "图片文件|*.png;*.jpg;*.jpeg;*.gif;*.webp",
            Multiselect = false
        };

        if (dialog.ShowDialog(owner) != true)
            return false;

        try
        {
            var result = await _core.CallAsync("resource-import", new JsonObject
            {
                ["filePath"] = dialog.FileName,
                ["resources"] = _resources?.DeepClone()
            });

            InsertImageResource(result);
            return true;
        }
        catch (Exception error)
        {
            await ShowOperationErrorAsync("插入图片失败", MapError(error.Message));
            return false;
        }
    }


    private async Task<ImageSource?> LoadMaterialPreviewAsync(JsonNode? material)
    {
        if (_core == null || material == null)
            return null;

        var id = material.Str("id");

        try
        {
            if (_materialCache.TryGetValue(id, out var cached))
                return ImageViewerWindow.Decode(cached);

            var result = await _core.CallAsync("retrieve-material", new JsonObject
            {
                ["id"] = id,
                ["type"] = material.Str("type"),
                ["name"] = material.Str("name"),
                ["sha256"] = material.Str("sha256")
            }, 120);

            return ImageViewerWindow.Decode(result.Str("dataUrl"));
        }
        catch
        {
            return null;
        }
    }


    private void ShowInsertImageDialog()
    {
        if (_core == null || HtmlEditor.IsReadOnly) return;

        var window = new Window
        {
            Title = "插入图片",
            Width = 560,
            Height = 620,
            MinHeight = 520,
            Owner = this,
            WindowStartupLocation = WindowStartupLocation.CenterOwner,
            Background = Brushes.White
        };

        var root = new DockPanel { Margin = new Thickness(16) };

        var top = new StackPanel();
        DockPanel.SetDock(top, Dock.Top);
        root.Children.Add(top);

        top.Children.Add(Ui.Button("插入本地图片", async () =>
        {
            if (await InsertLocalImageAsync(window) && window.IsVisible)
                window.DialogResult = true;
        }));

        top.Children.Add(new TextBlock
        {
            Text = "老师发送的图片",
            FontWeight = FontWeights.SemiBold,
            Margin = new Thickness(0, 12, 0, 6)
        });

        var list = new ListBox
        {
            Height = 160,
            Margin = new Thickness(0, 0, 0, 12)
        };
        top.Children.Add(list);

        var thumbnails = new Dictionary<ListBoxItem, Image>();

        foreach (var material in Classroom.Get("materials").Arr())
        {
            var thumbnail = new Image
            {
                Width = 72,
                Height = 48,
                Stretch = Stretch.Uniform,
                Margin = new Thickness(0, 0, 12, 0)
            };

            var row = new StackPanel
            {
                Orientation = Orientation.Horizontal
            };

            row.Children.Add(thumbnail);
            row.Children.Add(new TextBlock
            {
                Text = material.Str("name", "课堂图片"),
                VerticalAlignment = VerticalAlignment.Center
            });

            var item = new ListBoxItem
            {
                Content = row,
                Tag = material
            };

            thumbnails[item] = thumbnail;
            list.Items.Add(item);
        }

        if (list.Items.Count == 0)
        {
            top.Children.Add(new TextBlock
            {
                Text = "老师暂未发送图片",
                Foreground = Brushes.Gray
            });
        }

        var selectedName = new TextBlock
        {
            Text = "请选择图片",
            Margin = new Thickness(0, 0, 0, 8)
        };
        top.Children.Add(selectedName);

        var preview = new Image
        {
            Stretch = Stretch.Uniform,
            Margin = new Thickness(4)
        };

        var bottom = new StackPanel();
        DockPanel.SetDock(bottom, Dock.Bottom);
        root.Children.Add(bottom);

        var referenceText = new TextBlock
        {
            Text = "图片引用：",
            TextWrapping = TextWrapping.Wrap,
            Margin = new Thickness(0, 10, 0, 10)
        };
        bottom.Children.Add(referenceText);

        JsonNode? selectedResource = null;

        var actions = Ui.Actions();

        var insertButton = Ui.Button("插入图片", () =>
        {
            if (selectedResource == null) return;

            InsertImageResource(selectedResource);
            window.DialogResult = true;
        }, primary: true);

        insertButton.IsEnabled = false;

        actions.Children.Add(insertButton);
        actions.Children.Add(Ui.Button("关闭", () => window.Close()));
        bottom.Children.Add(actions);

        root.Children.Add(new Border
        {
            BorderBrush = Brushes.LightGray,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(4),
            Child = preview
        });

        list.SelectionChanged += async (_, _) =>
        {
            selectedResource = null;
            insertButton.IsEnabled = false;
            preview.Source = null;

            if (list.SelectedItem is not ListBoxItem item ||
                item.Tag is not JsonNode material)
                return;

            selectedName.Text = "当前选择：" + material.Str("name");
            referenceText.Text = "正在读取图片引用…";
            preview.Source = thumbnails[item].Source;

            try
            {
                var result = await _core!.CallAsync(
                    "resource-material",
                    new JsonObject
                    {
                        ["material"] = material.DeepClone()
                    },
                    120);

                if (list.SelectedItem != item || !window.IsVisible)
                    return;

                selectedResource = result;
                referenceText.Text = "图片引用：" + result.Str("ref");
                insertButton.IsEnabled =
                    !string.IsNullOrWhiteSpace(result.Str("ref"));
            }
            catch (Exception error)
            {
                if (list.SelectedItem == item && window.IsVisible)
                    referenceText.Text = "图片读取失败：" + MapError(error.Message);
            }
        };

        window.Loaded += async (_, _) =>
        {
            foreach (var pair in thumbnails)
            {
                if (!window.IsVisible) break;

                pair.Value.Source =
                    await LoadMaterialPreviewAsync(pair.Key.Tag as JsonNode);

                if (list.SelectedItem == pair.Key)
                    preview.Source = pair.Value.Source;
            }
        };

        window.Content = root;
        window.ShowDialog();
        HtmlEditor.Focus();
    }


    public bool IsLocalDirty { get; private set; }


    /// <summary>Attaches the editor handlers exactly once, independent of WebView2.</summary>
    private void WireEditorEvents()
    {
        if (_editorWired) return;
        _editorWired = true;
        var highlighting = HighlightingManager.Instance;
        CssEditor.SyntaxHighlighting = highlighting.GetDefinition("CSS");
        // The built-in HTML definition handles markup but has no embedded CSS span.
        // Match style blocks before falling back to its ordinary markup rules.
        using var htmlDefinition = XmlReader.Create(new StringReader("""
            <SyntaxDefinition name="Classroom HTML" xmlns="http://icsharpcode.net/sharpdevelop/syntaxdefinition/2008">
              <Color name="StyleTag" foreground="DarkMagenta" />
              <RuleSet>
                <Span ruleSet="CSS/" multiline="true">
                  <Begin color="StyleTag">(?i:&lt;style\b[^&gt;]*&gt;)</Begin>
                  <End color="StyleTag">(?i:&lt;/style\s*&gt;)</End>
                </Span>
                <Import ruleSet="HTML/" />
              </RuleSet>
            </SyntaxDefinition>
            """));
        HtmlEditor.SyntaxHighlighting = HighlightingLoader.Load(htmlDefinition, highlighting);
        HtmlEditor.TextChanged += (_, _) => OnEditorChanged();
        CssEditor.TextChanged += (_, _) => OnEditorChanged();
        CssFilename.TextChanged += (_, _) => OnEditorChanged();
        
        if (!IsTeacher)
        {
            EditorTools.Children.Add(
                Ui.Button("插入图片", ShowInsertImageDialog));

            foreach (var editor in new[] { HtmlEditor, CssEditor })
            {
                editor.CommandBindings.Add(new System.Windows.Input.CommandBinding(System.Windows.Input.ApplicationCommands.Paste,
                    (_, e) => { e.Handled = true; }, (_, e) => { e.CanExecute = false; e.Handled = true; }));
                DataObject.AddPastingHandler(editor, (_, e) => e.CancelCommand());
            }
        }
        HtmlEditor.GotKeyboardFocus += (_, _) => _lastFocusedEditor = HtmlEditor;
        CssEditor.GotKeyboardFocus += (_, _) => _lastFocusedEditor = CssEditor;
        // The editor boxes are tall, so a wheel over them used to trap the page.
        // Plain wheel now scrolls the whole page; Ctrl+wheel scrolls the code.
        HtmlEditor.PreviewMouseWheel += PageWheel;
        CssEditor.PreviewMouseWheel += PageWheel;
        _previewDebounce.Tick += (_, _) =>
        {
            _previewDebounce.Stop();
            RenderPreview(false);
        };
    }

    private bool _editorWired;

    private Task InitializePreviewAsync()
    {
        if (_previewReady) return Task.CompletedTask;
        if (_previewInit?.IsCompleted == true) _previewInit = null;
        return _previewInit ??= CreatePreviewAsync();
    }

    private void ReplacePreviewControl()
    {
        var parent = (Panel)Preview.Parent;
        var position = parent.Children.IndexOf(Preview);
        parent.Children.Remove(Preview);
        Preview.Dispose();
        Preview = new Microsoft.Web.WebView2.Wpf.WebView2();
        parent.Children.Insert(position, Preview);
    }

    private async Task CreatePreviewAsync()
    {
        try
        {
            var software = Environment.GetEnvironmentVariable("UUUCLASS_PREVIEW_SOFTWARE") == "1";
            var userData = Path.Combine(_core?.DataDirectory ?? Path.GetTempPath(), software ? "webview2-software" : "webview2");
            Directory.CreateDirectory(userData);
            // Ordinary runs use the default (hardware accelerated) runtime. The
            // software flag exists as a supported fallback for hosts whose display
            // driver cannot composite the WebView2 surface, and for evidence runs.
            var options = new CoreWebView2EnvironmentOptions(
                software ? "--disable-gpu --disable-gpu-compositing --disable-features=msWebOOUI" : null);
            try
            {
                var environment = await CoreWebView2Environment.CreateAsync(null, userData, options);
                await Preview.EnsureCoreWebView2Async(environment);
            }
            catch (Exception error) when (error.HResult == unchecked((int)0x800700AA))
            {
                // An existing browser process can hold the normal profile open.
                // Preview has no user content to migrate into a fresh profile.
                ReplacePreviewControl();
                var environment = await CoreWebView2Environment.CreateAsync(null, userData + "-retry", options);
                await Preview.EnsureCoreWebView2Async(environment);
            }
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
            Preview.CoreWebView2.NavigationCompleted += (_, args) =>
            {
                if (args.IsSuccess)
                {
                    if (!_previewInvalid) PreviewUnavailable.Visibility = Visibility.Collapsed;
                    return;
                }
                PreviewUnavailable.Text = "预览载入失败：浏览器未完成渲染（" + args.WebErrorStatus + "）。编辑与保存仍然可用。";
                PreviewUnavailable.Visibility = Visibility.Visible;
            };
            // A crashed preview process must not take the classroom window with it:
            // recreate the control once and render again, otherwise keep the editor.
            Preview.CoreWebView2.ProcessFailed += (_, args) =>
            {
                App.Trace("preview process failed: " + args.ProcessFailedKind);
                _previewReady = false;
                _previewInit = null;
                if (_previewRecovered) return;
                _previewRecovered = true;
                Dispatcher.InvokeAsync(async () =>
                {
                    PreviewUnavailable.Text = "预览组件已重启，正在重新载入。";
                    PreviewUnavailable.Visibility = Visibility.Visible;
                    ReplacePreviewControl();
                    await RenderPreviewAsync(true);
                });
            };
            _previewReady = true;
        }
        catch (Exception error)
        {
            PreviewUnavailable.Text = "预览组件不可用：" + error.Message + "（编辑、保存与课堂功能不受影响）";
            PreviewUnavailable.Visibility = Visibility.Visible;
            _previewInit = null;
            if (error is WebView2RuntimeNotFoundException) await ShowWebView2RepairAsync(error.Message);
        }
    }

    private void OnEditorChanged()
    {
        if (_suppressCssEvents) return;
        ++_previewVersion;
        UpdateLocalDirty();
        if (!IsTeacher) MarkNetworkDirty();
        if (PreviewToggle.IsChecked != true) return;
        // Typing must not queue a preview build per keystroke, and a later edit must
        // never be overwritten by an older build result.
        _previewDebounce.Stop();
        _previewDebounce.Start();
    }

    private readonly DispatcherTimer _previewDebounce = new() { Interval = TimeSpan.FromMilliseconds(320) };
    private int _previewVersion;

    private void PageWheel(object sender, System.Windows.Input.MouseWheelEventArgs e)
    {
        if ((System.Windows.Input.Keyboard.Modifiers & System.Windows.Input.ModifierKeys.Control) != 0)
        {
            var editor = (ICSharpCode.AvalonEdit.TextEditor)sender;
            editor.ScrollToVerticalOffset(editor.VerticalOffset - e.Delta / 3.0);
            e.Handled = true;
            return;
        }
        PageScroll.ScrollToVerticalOffset(PageScroll.VerticalOffset - e.Delta / 2.0);
        e.Handled = true;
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
        if (double.IsNaN(PreviewHost.Height) || Math.Abs(PreviewHost.Height - height) > 1) PreviewHost.Height = height;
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

    private string SaveStateLabel() => !IsTeacher && _loadedExerciseId.Length>0 && _localPath.Length==0 ? "尚未选择本地保存位置" : IsLocalDirty ? "本地有未保存修改" : "本地已同步";

    private void SelectCssMode(bool external)
    {
        var wasSuppressed = _suppressCssEvents;
        _suppressCssEvents = true;
        ExternalCssRadio.IsChecked = external;
        InternalCssRadio.IsChecked = !external;
        _suppressCssEvents = wasSuppressed;
    }

    /// <summary>
    /// Legacy records predate the cssMode field: their saved stylesheet belongs to
    /// the exercise even when the HTML has no link, exactly as the original preview
    /// handled it. Choosing a mode in the editor ends that fallback.
    /// </summary>
    private bool _legacyPreviewCss;

    private void CssMode_Checked(object sender, RoutedEventArgs e)
    {
        if (_suppressCssEvents || !IsLoaded) return;
        if (InternalCssRadio.IsChecked == true && !string.IsNullOrWhiteSpace(CssEditor.Text))
        {
            SelectCssMode(true);
            ShowError("独立 CSS 中还有内容，不能收起该框。请先备份并清空内容，或继续使用独立 CSS。");
            return;
        }
        _legacyPreviewCss = false;
        ApplyCssLayout();
        UpdateLocalDirty();
        if (!IsTeacher) MarkNetworkDirty();
        RenderPreview(false);
    }

    /// <summary>Applies the teacher's CSS policy and the current mode to the layout.</summary>
    private void ApplyCssLayout()
    {
        if (!IsLoaded && _cssPolicySelect == null) return;
        string policy;
        if (IsTeacher) policy = _cssPolicySelect.SelectedTag;
        else
        {
            var policyExercise = CurrentExercise();
            policy = policyExercise.Str("id") == _loadedExerciseId ? policyExercise.Str("cssPolicy", "choice") : _loadedCssPolicy;
        }
        var locked = policy != "choice";
        var exercise = CurrentExercise();
        var submission = exercise.Get("submissions").Get(_state.Get("identity").Str("id"));
        var submitted = !IsTeacher && submission != null && !(exercise.Bool("closed") && submission.Bool("automatic"));
        var noExercise = !IsTeacher && exercise == null && string.IsNullOrEmpty(_localBaseline);
        var collecting = !IsTeacher && exercise.Get("collecting") != null && !exercise.Bool("closed");

        _suppressCssEvents = true;
        if (policy == "external") SelectCssMode(true);
        else if (policy == "internal") SelectCssMode(false);
        _suppressCssEvents = false;

        var external = ExternalCssRadio.IsChecked == true;
        CssEditorPanel.Visibility = external ? Visibility.Visible : Visibility.Collapsed;
        var readOnly = submitted || noExercise || collecting;
        InternalCssRadio.IsEnabled = !locked && !readOnly;
        ExternalCssRadio.IsEnabled = !locked && !readOnly;
        CssFilename.IsEnabled = !readOnly;
        HtmlEditor.IsReadOnly = readOnly;
        CssEditor.IsReadOnly = readOnly;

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

    private async void LoadStartMode(string mode, bool initial = false)
    {
        if (!IsTeacher && mode == "custom") return;
        // Replacing the whole document also protects unsaved work.
        if (mode != "custom" && IsLocalDirty)
        {
            var decision = await AskUnsavedLocalAsync();
            if (decision == "cancel") return;
            if (decision == "save" && !await SaveLocalAsync(false)) return;
        }
        if (mode is "blank" or "builtin") { _resources=null; _localPath=""; _resourcePath=""; }
        if (mode == "blank")
        {
            HtmlEditor.Text = "";
            CssEditor.Text = "";
            CssFilename.Text = "";
        }
        else if (mode == "builtin")
        {
            var builtin = await _core!.CallAsync("builtin-html");
            // A classroom exercise loaded from state wins over the startup template.
            if (IsTeacher && !string.IsNullOrEmpty(_loadedExerciseId)) return;
            if (initial && IsLocalDirty) return;
            var wasSuppressed = _suppressCssEvents;
            _suppressCssEvents = true;
            HtmlEditor.Text = builtin.Str("html");
            CssEditor.Text = "";
            CssFilename.Text = "";
            _suppressCssEvents = wasSuppressed;
            if (initial) _localBaseline = LocalEditorSnapshot();
            UpdateLocalDirty();
            _legacyPreviewCss = false;
            // The shipped template is a multiline document; record the real editor
            // line count so a line-break regression is visible in the diagnostic log.
            Observe(_core!.CallAsync("diagnostics-log", new JsonObject
            {
                ["level"] = "info",
                ["area"] = "editor",
                ["message"] = "builtin-template-loaded",
                ["data"] = new JsonObject
                {
                    ["lines"] = HtmlEditor.Document.LineCount,
                    ["chars"] = HtmlEditor.Text.Length,
                    ["transportLines"] = builtin.Str("html").Split('\n').Length,
                },
            }));
        }
        RenderPreview(true);
    }

    private async Task<bool> ValidateAuthoredHtmlAsync()
    {
        var result = await _core!.CallAsync("validate-html", new JsonObject { ["html"] = HtmlEditor.Text });
        if (result.Bool("ok")) { ClearValidationBanner(); return true; }
        _validationBanner = "预览不可用：" + (result.Str("message") is { Length: > 0 } message ? message : "HTML 文档结构不完整");
        ShowError(_validationBanner);
        return false;
    }

    private void ClearValidationBanner()
    {
        if (_validationBanner != null && ErrorLine.Text == _validationBanner) { ErrorLine.Text = ""; ErrorLine.Visibility = Visibility.Collapsed; }
        _validationBanner = null;
    }

    private async void RenderPreview(bool force) => await RenderPreviewAsync(force);

    /// <summary>
    /// Environment-gated evidence check: authors a known document, renders it
    /// through the ordinary preview pipeline and captures the pixels the renderer
    /// actually painted. Packaging/acceptance scripts use it; ordinary runs never
    /// call it.
    /// </summary>
    internal async Task<bool> RunPreviewSelfTestAsync(string outputPath)
    {
        try
        {
            PreviewToggle.IsChecked = true;
            UpdatePreviewLayout();
            _suppressCssEvents = true;
            HtmlEditor.Text =
                "<!doctype html>\n<html>\n  <head>\n    <meta charset=\"utf-8\">\n    <title>预览自检</title>\n" +
                "    <link rel=\"stylesheet\" href=\"lesson.css\">\n  </head>\n  <body>\n" +
                "    <h1>预览渲染自检</h1>\n    <p class=\"note\">这是 WebView2 实际渲染的教师网页内容。</p>\n" +
                "    <ul>\n      <li>外部 CSS 已按引用内联</li>\n      <li>脚本与外部资源保持禁用</li>\n    </ul>\n  </body>\n</html>";
            CssEditor.Text =
                "body{font-family:'Microsoft YaHei UI';padding:28px;color:#1d2b27}" +
                "h1{color:#1d4b3a;border-bottom:3px solid #a9d8b8;padding-bottom:8px}" +
                ".note{color:#3b5a4d;font-size:18px}li{font-size:15px;line-height:1.9}";
            CssFilename.Text = "lesson.css";
            SelectCssMode(true);
            _suppressCssEvents = false;
            await Task.Delay(200);
            await InitializePreviewAsync();
            if (!_previewReady || Preview.CoreWebView2 == null) return false;

            var navigation = new TaskCompletionSource<bool>();
            void Completed(object? sender, CoreWebView2NavigationCompletedEventArgs args)
            {
                Preview.CoreWebView2!.NavigationCompleted -= Completed;
                navigation.TrySetResult(args.IsSuccess);
            }
            Preview.CoreWebView2.NavigationCompleted += Completed;
            await RenderPreviewAsync(true);
            var finished = await Task.WhenAny(navigation.Task, Task.Delay(TimeSpan.FromSeconds(10)));
            if (finished != navigation.Task || !await navigation.Task) return false;
            Preview.UpdateLayout();
            await Task.Delay(900);

            // The renderer's own screenshot proves what the authored document paints;
            // the device metrics make it independent of window occlusion.
            var evaluated = await Preview.CoreWebView2.CallDevToolsProtocolMethodAsync(
                "Runtime.evaluate",
                "{\"expression\":\"document.title + '|' + document.body.innerText + '|' + document.documentElement.outerHTML.length\",\"returnByValue\":true}");
            App.Trace("preview self-test dom=" + evaluated);
            await Preview.CoreWebView2.CallDevToolsProtocolMethodAsync(
                "Emulation.setDeviceMetricsOverride",
                "{\"width\":900,\"height\":620,\"deviceScaleFactor\":1,\"mobile\":false}");
            var cdp = await Preview.CoreWebView2.CallDevToolsProtocolMethodAsync(
                "Page.captureScreenshot",
                "{\"format\":\"png\",\"captureBeyondViewport\":true}");
            var base64 = JsonNode.Parse(cdp)?.Get("data")?.GetValue<string>() ?? "";
            if (base64.Length == 0) return false;
            Directory.CreateDirectory(Path.GetDirectoryName(outputPath)!);
            await File.WriteAllBytesAsync(outputPath, Convert.FromBase64String(base64));
            return true;
        }
        catch (Exception error)
        {
            App.Trace("preview self-test failed: " + error);
            return false;
        }
    }

    /// <summary>
    /// WebView2 failure isolation: the classroom keeps working and the teacher gets a
    /// native dialog with the official Microsoft repair entry point.
    /// </summary>
    private async Task ShowWebView2RepairAsync(string reason)
    {
        if (_bridge == null) return;
        var dialog = new MessageDialogWindow(
            "网页预览组件不可用",
            "Microsoft Edge WebView2 Runtime 不可用或已损坏，网页预览无法显示。",
            reason + "\n课堂、签到、编辑与保存不受影响。可前往微软官网安装或修复该运行库后重新打开预览。",
            new[] { "前往微软官网", "继续使用" },
            1,
            1,
            MessageBoxImage.Warning);
        var answer = dialog.ShowDialog();
        if (answer == true && dialog.Response == 0)
        {
            try
            {
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                {
                    FileName = "https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section",
                    UseShellExecute = true,
                });
            }
            catch (Exception error)
            {
                await ShowOperationErrorAsync("无法打开浏览器", error.Message,
                    "请手动访问 https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section");
            }
        }
    }

    private async Task RenderPreviewAsync(bool force)
    {
        if (PreviewToggle.IsChecked != true) return;
        if (!force && _previewSuppressed) return;
        if (!_previewReady)
        {
            await InitializePreviewAsync();
            if (!_previewReady) return;
        }
        var version = ++_previewVersion;
        try
        {
            var result = await _core!.CallAsync("preview-build", new JsonObject
            {
                ["html"] = HtmlEditor.Text,
                ["css"] = CssEditor.Text,
                ["cssMode"] = _legacyPreviewCss
                    ? "legacy"
                    : ExternalCssRadio.IsChecked == true ? "external" : "internal",
                ["cssFilename"] = CssFilename.Text.Trim(),
                ["legacyPreviewCSS"] = false,
                ["resources"] = _resources?.DeepClone(),
                ["localPath"] = _localPath.Length > 0 ? _localPath : _resourcePath,
            });
            if (!result.Bool("ok"))
            {
                if (version != _previewVersion) return;
                _previewInvalid = true;
                Preview.Visibility = Visibility.Hidden;
                Preview.CoreWebView2?.NavigateToString("<!doctype html><html><body></body></html>");
                PreviewUnavailable.Text = "预览不可用：" + result.Str("message") + "（编辑与保存不受影响）";
                PreviewUnavailable.Visibility = Visibility.Visible;
                _ = _core!.CallAsync("diagnostics-log", new JsonObject
                {
                    ["level"] = "warn",
                    ["area"] = "preview",
                    ["message"] = "preview-build-rejected",
                    ["data"] = new JsonObject
                    {
                        ["code"] = result.Str("code"),
                        ["htmlChars"] = HtmlEditor.Text.Length,
                    },
                });
                return;
            }
            if (version != _previewVersion) return;
            var view = Preview.CoreWebView2;
            if (view == null)
            {
                PreviewUnavailable.Text = "预览组件尚未就绪，请刷新预览。";
                PreviewUnavailable.Visibility = Visibility.Visible;
                return;
            }
            _previewInvalid = false;
            Preview.Visibility = Visibility.Visible;
            ClearValidationBanner();
            PreviewUnavailable.Visibility = Visibility.Collapsed;
            view.NavigateToString(result.Str("document"));
        }
        catch (Exception error)
        {
            if (version != _previewVersion) return;
            _previewInvalid=true;
            Preview.Visibility=Visibility.Hidden;
            PreviewUnavailable.Text = "预览载入失败：" + error.Message;
            PreviewUnavailable.Visibility = Visibility.Visible;
        }
    }

    private bool _previewSuppressed;

    // -------------------------------------------------------- local document

    private string LocalEditorSnapshot() => System.Text.Json.JsonSerializer.Serialize(new[]
    {
        ExternalCssRadio.IsChecked == true ? "external" : "internal", HtmlEditor.Text, CssEditor.Text, CssFilename.Text, _resources?.ToJsonString() ?? "",
    });

    private void UpdateLocalDirty()
    {
        var snapshot = LocalEditorSnapshot();
        IsLocalDirty = string.IsNullOrEmpty(_localBaseline)
            ? !string.IsNullOrWhiteSpace(HtmlEditor.Text) || !string.IsNullOrWhiteSpace(CssEditor.Text)
            : snapshot != _localBaseline;
        if (!IsTeacher) SaveStateText.Text = "作答状态：" + SaveStateLabel();
    }

    private void MarkNetworkDirty()
    {
        if (_core == null) return;
        Observe(_core.CommandAsync("activity", new JsonObject { ["pendingSave"] = IsLocalDirty }));
        QueueNetworkDraft();
    }

    private DispatcherTimer? _draftTimer;
    private bool _draftSaving;
    private int _draftFailures;
    private bool _draftPending;
    private string _lastAutoDraft = "";

    /// <summary>
    /// Bounded classroom draft synchronization (separate from local disk saving).
    /// A short debounce pushes the current answer to the authoritative classroom so a
    /// teacher collection or a reconnect still has the acknowledged draft.
    /// </summary>
    private void QueueNetworkDraft()
    {
        if (IsTeacher || _core == null || _state == null) return;
        _draftPending = true;
        _draftFailures = 0;
        if (_draftTimer == null)
        {
            _draftTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
            _draftTimer.Tick += async (_, _) =>
            {
                _draftTimer!.Stop();
                if(_localPath.Length>0 && IsLocalDirty && _localSaveTask==null)_ = SaveLocalAsync(false,quiet:true);
                await AutoDraftAsync();
            };
        }
        _draftTimer.Stop();
        _draftTimer.Start();
    }

    private async Task AutoDraftAsync()
    {
        if (IsTeacher || _core == null || _state == null || _draftSaving || _collectingSubmit) return;
        var exercise = CurrentExercise();
        if (exercise == null || exercise.Bool("closed") || exercise.Get("collecting") != null) return;
        if (exercise.Str("id") != _loadedExerciseId) return;
        var identity = _state.Get("identity")?.Str("id");
        if (string.IsNullOrEmpty(identity)) return;
        if (exercise.Get("submissions").Get(identity) != null) return;
        var snapshot = System.Text.Json.JsonSerializer.Serialize(new[] { exercise.Str("id"), identity, LocalEditorSnapshot() });
        if (snapshot == _lastAutoDraft) return;
        _draftSaving = true;
        _draftPending = false;
        var saved = false;
        try
        {
            saved = await SaveAnswerAsync("draft", quiet: true);
            if (saved) { _lastAutoDraft = snapshot; _draftFailures = 0; }
            else _draftFailures++;
        }
        finally
        {
            _draftSaving = false;
            if (_draftPending || (!saved && _draftFailures <= 3))
            {
                _draftTimer!.Interval = TimeSpan.FromSeconds(saved ? 2 : 5);
                _draftTimer.Start();
            }
        }
    }

    public async Task OpenLocalDocumentAsync(string? path)
    {
        if (_bridge == null) return;
        if (!IsTeacher && string.IsNullOrWhiteSpace(path))
        {
            path = FileDropPicker.Pick(this, "打开本地源代码", "网页或样式", SourceExtensions);
            if (path == null) return;
        }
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
            _suppressCssEvents = true;
            if (source.Str("kind") == "css")
            {
                HtmlEditor.Text = "";
                CssEditor.Text = source.Str("content");
                CssFilename.Text = source.Str("name");
                SelectCssMode(true);
            }
            else
            {
                HtmlEditor.Text = source.Str("content");
                CssEditor.Text = source.Str("css");
                CssFilename.Text = source.Str("cssFilename");
                SelectCssMode(source.Str("cssMode") == "external");
            }
            _legacyPreviewCss = false;
            _suppressCssEvents = false;
            _resources = null;
            _resourcePath = path;
            _localPath = source.Str("kind") == "css" ? "" : path;
            _localBaseline = LocalEditorSnapshot();
            ApplyCssLayout();
            UpdateLocalDirty();
            RenderPreview(true);
            QueueNetworkDraft();
            ShowInfo("已打开本地文件：" + path);
        }
        catch (CoreException error)
        {
            ShowError("打开本地文件失败：" + MapError(error.Message));
        }
    }

    private Task<bool>? _localSaveTask;
    public async Task<bool> SaveLocalAsync(bool saveAs, bool quiet=false)
    {
        if(saveAs && _localSaveTask!=null)return false;
        while(_localSaveTask!=null)await _localSaveTask;
        var task=WriteLocalAsync(saveAs,quiet);
        _localSaveTask=task;
        try{return await task;}finally{_localSaveTask=null;}
    }

    private async Task<bool> WriteLocalAsync(bool saveAs, bool quiet)
    {
        if (_core == null || _bridge == null) return false;
        var exerciseId=_loadedExerciseId;
        var snapshot = LocalEditorSnapshot();
        var value = new JsonObject
        {
            ["html"] = HtmlEditor.Text,
            ["css"] = CssEditor.Text,
            ["cssMode"] = ExternalCssRadio.IsChecked == true ? "external" : "internal",
            ["cssFilename"] = CssFilename.Text.Trim(),
            ["resources"] = _resources?.DeepClone(),
            ["localPath"] = _localPath.Length > 0 ? _localPath : _resourcePath,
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
            if(!IsTeacher && exerciseId!=_loadedExerciseId)return false;
            var path = result.Str("path");
            if (string.IsNullOrWhiteSpace(path)) return false;
            _localPath = result.Str("htmlPath", path);
            if (LocalEditorSnapshot() == snapshot)
            {
                if (value.Str("cssMode") == "external") CssFilename.Text = result.Str("cssFilename", CssFilename.Text);
                
                    var savedHtml = result.Str("html", HtmlEditor.Text);

                    if (HtmlEditor.Text != savedHtml)
                    {
                        var caret = HtmlEditor.CaretOffset;
                        HtmlEditor.Text = savedHtml;
                        HtmlEditor.CaretOffset = Math.Min(caret, HtmlEditor.Document.TextLength);
                    }

                _localBaseline = LocalEditorSnapshot();
            }
            else _localBaseline = snapshot;
            UpdateLocalDirty();
            var cssPath = result.Str("cssPath");
            if(!quiet)ShowInfo("已保存本地文件：" + path + (string.IsNullOrWhiteSpace(cssPath) ? "" : $"（CSS：{cssPath}）"));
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
        // Explicit switch action after a declined prompt; it never auto-prompts.
        _switchExercise = Button2("切换到当前练习", async () => SwitchToPendingExerciseAsync());
        _switchExercise.Visibility = Visibility.Collapsed;
        EditorTools.Children.Add(_switchExercise);
    }

    private async Task<bool> SaveAnswerAsync(string operation, bool quiet = false, string? html = null, string? css = null, bool? external = null, string? filename = null)
    {
        var exercise = CurrentExercise();
        if (exercise == null || exercise.Bool("closed"))
        {
            if (!quiet) ShowError("练习已结束，无法提交");
            return false;
        }
        if (!IsTeacher && exercise.Str("id") != _loadedExerciseId)
        {
            // Never send the previous exercise document as the new exercise answer.
            if (!quiet) ShowError("编辑区当前仍是上一份练习的内容，请先点击“切换到当前练习”再保存或提交。");
            UpdateSwitchAction();
            return false;
        }
        // Collection must not reject unfinished HTML; ordinary saves still validate.
        if (!quiet && !await ValidateAuthoredHtmlAsync()) return false;
        var version = Math.Max(1, (exercise.Get("drafts").Get(_state.Get("identity").Str("id"))?.Long("version") ?? 0) + 1);
        var isExternal = external ?? ExternalCssRadio.IsChecked == true;
        var cssName = (filename ?? CssFilename.Text).Trim();
        var collecting = quiet && operation == "submit" && exercise.Get("collecting") != null;
        var arguments = new JsonObject
        {
            ["exercise"] = exercise.Str("id"),
            ["html"] = html ?? HtmlEditor.Text,
            ["css"] = css ?? CssEditor.Text,
            ["cssMode"] = isExternal ? "external" : "internal",
            ["cssFilename"] = cssName,
            ["version"] = version,
            ["collect"] = collecting,
            ["resources"] = _resources?.DeepClone(),
            ["localPath"] = _localPath.Length > 0 ? _localPath : _resourcePath,
        };
        var localSave=operation=="submit" && _localPath.Length>0 ? SaveLocalAsync(false,quiet:true) : Task.FromResult(false);
        if (!quiet)
        {
            await _core!.CommandAsync("activity", new JsonObject
            {
                ["pendingSave"] = operation == "draft",
                ["submitting"] = operation == "submit",
            });
        }
        var result = await ActAsync(operation, arguments, quiet);
        if (result == null) return false;
        if (operation == "submit")
        {
            var localSaved=await localSave;
            if (!quiet) ShowInfo(localSaved?"已提交作答并保存本地文件。提交后不会再覆盖。":"已提交作答；本地文件尚未保存，请点击“保存到本地”重试。");
            // The submit response is the submission record, not a full classroom
            // snapshot; pull the authoritative state before using its version.
            await RefreshAsync();
            var acknowledged = CurrentExercise();
            if (acknowledged != null) await UploadThumbnailAsync(acknowledged);
        }
        else if (!quiet) ShowInfo("草稿已保存。");
        return true;
    }

    private string _collectedExercise = "";
    private bool _collectingSubmit;

    /// <summary>
    /// The authority freezes an exercise for a bounded collection window. A student
    /// that is still online pushes a snapshot of the current editor exactly once; the
    /// submission is immutable afterwards and offline students keep their last draft.
    /// Failure is retried on the next state refresh while the grace is still open.
    /// </summary>
    private void UpdateAnswerButtons(JsonNode? exercise)
    {
        var identity = _state.Get("identity").Str("id");
        var enabled = exercise != null && Classroom != null && !Classroom.HasEnded()
            && exercise.Str("id") == _loadedExerciseId && identity.Length > 0
            && !exercise.Bool("closed") && exercise.Get("collecting") == null
            && exercise.Get("submissions").Get(identity) == null;
        if (_submitButton != null) _submitButton.IsEnabled = enabled;
        if (_draftButton != null) _draftButton.IsEnabled = enabled;
    }

    private void CollectIfClosing()
    {
        if (IsTeacher || _core == null) return;
        var exercise = CurrentExercise();
        var collecting = exercise != null && !exercise.Bool("closed") && exercise.Get("collecting") != null;
        ApplyCssLayout();
        UpdateAnswerButtons(exercise);
        if (!collecting)
        {
            _collectingSubmit = false;
            return;
        }
        var id = exercise!.Str("id");
        if (string.IsNullOrEmpty(id) || id != _loadedExerciseId || id == _collectedExercise || _collectingSubmit) return;
        var identity = _state.Get("identity").Str("id");
        if (identity.Length == 0 || exercise.Get("submissions").Get(identity) != null) return;
        var html = HtmlEditor.Text;
        var css = CssEditor.Text;
        var external = ExternalCssRadio.IsChecked == true;
        var filename = CssFilename.Text.Trim();
        _collectingSubmit = true;
        _ = CollectSnapshotAsync(id, html, css, external, filename);
    }

    private async Task CollectSnapshotAsync(string id, string html, string css, bool external, string filename)
    {
        var ok = await SaveAnswerAsync("submit", quiet: true, html, css, external, filename);
        _collectingSubmit = false;
        if (ok) _collectedExercise = id;
    }

    private async Task UploadThumbnailAsync(JsonNode exercise)
    {
        var identity = _state.Get("identity").Str("id");
        var submission = exercise.Get("submissions").Get(identity);
        App.Trace($"thumbnail: identity={identity} submission={(submission != null)} version={submission?.Long("version") ?? -1}");
        if (submission == null) return;
        // The thumbnail must depict the immutable submitted snapshot with its exact CSS
        // mode/filename, not the live editor contents or a hard-coded mode.
        var png = await ThumbnailRenderer.CaptureAsync(
            _core!,
            submission.Str("html"),
            submission.Str("css"),
            submission.Str("cssMode", "external"),
            submission.Str("cssFilename"), resources: submission.Get("resources"));
        App.Trace($"thumbnail: png={png?.Length ?? -1} mode={submission.Str("cssMode")}");
        if (png == null) return;
        var captured = await _core!.CallAsync("submit-thumbnail", new JsonObject
        {
            ["exercise"] = exercise.Str("id"),
            ["version"] = submission.Long("version"),
            ["image"] = png,
            ["width"] = 960,
            ["height"] = 540,
        });
        if (!captured.Bool("ok")) App.Trace("thumbnail upload declined: " + captured.Str("reason"));
    }
}
