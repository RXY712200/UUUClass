using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using UUUClass.Native.Core;

namespace UUUClass.Native;

internal static class Ui
{
    public static Brush Ink => new SolidColorBrush(Color.FromRgb(0x1D, 0x2B, 0x27));
    public static Brush Muted => new SolidColorBrush(Color.FromRgb(0x44, 0x59, 0x52));
    public static Brush Line => new SolidColorBrush(Color.FromRgb(0xDC, 0xE3, 0xDF));
    public static Brush Mint => new SolidColorBrush(Color.FromRgb(0xC9, 0xE4, 0xD0));

    public static UIElement Heading(string text) => new Border
    {
        BorderBrush = Mint,
        BorderThickness = new Thickness(5, 0, 0, 0),
        Padding = new Thickness(12, 0, 0, 0),
        Margin = new Thickness(0, 0, 0, 14),
        Child = new TextBlock
        {
            Text = text,
            FontSize = 19,
            FontWeight = FontWeights.SemiBold,
            TextWrapping = TextWrapping.Wrap,
        },
    };

    public static TextBlock Note(string text) => new()
    {
        Text = text,
        Foreground = Muted,
        FontSize = 13,
        TextWrapping = TextWrapping.Wrap,
        Margin = new Thickness(0, 6, 0, 10),
    };

    public static Button Button(string text, Action click, bool primary = false)
    {
        var button = new Button { Content = text, Padding = new Thickness(14, 7, 14, 7), Margin = new Thickness(8, 8, 0, 0), MinWidth = 84 };
        if (primary)
        {
            button.Background = (Brush)new BrushConverter().ConvertFrom("#CEF7A0")!;
            button.BorderBrush = button.Background;
        }
        button.Click += (_, _) => click();
        return button;
    }

    public static StackPanel Actions() => new()
    {
        Orientation = Orientation.Horizontal,
        HorizontalAlignment = HorizontalAlignment.Right,
        Margin = new Thickness(0, 10, 0, 0),
    };

    public static TextBlock Label(string text) => new()
    {
        Text = text,
        FontSize = 13,
        Margin = new Thickness(0, 8, 0, 3),
        Foreground = Ink,
    };
}

public sealed class JoinWindow : Window
{
    public string JoinText { get; private set; } = "";
    public string StudentId => _id.Text.Trim();
    public string StudentName => _name.Text.Trim();

    private readonly TextBox _text = new() { AcceptsReturn = true, Height = 96, TextWrapping = TextWrapping.Wrap, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    private readonly TextBox _id = new() { Width = 200 };
    private readonly TextBox _name = new() { Width = 200 };

    /// <summary>Join text dropped onto the window from Explorer, if any.</summary>
    public string DroppedJoinText
    {
        set
        {
            if (string.IsNullOrWhiteSpace(value)) return;
            _text.Text = value;
        }
    }

    public JoinWindow(JsonNode? status)
    {
        Title = "加入课堂";
        Width = 540;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 20) };
        root.Children.Add(Ui.Heading("加入课堂"));
        root.Children.Add(Ui.Note("把老师发来的课堂加入文本粘贴到下面，确认后核对学号与姓名即可加入；加入文本只含课堂连接与限时加入凭据，不含教师服务器私密配置。"));
        root.Children.Add(new TextBlock { Text = "粘贴教师发来的课堂加入文本（完整 JSON）", FontSize = 13 });
        root.Children.Add(_text);
        var importButton = Ui.Button("确认加入信息", () =>
        {
            if (string.IsNullOrWhiteSpace(_text.Text))
                MessageBox.Show(this, "请先粘贴老师发来的课堂加入文本。", "加入课堂");
            else
                _name.Focus();
        });
        root.Children.Add(importButton);
        var advanced = new StackPanel();
        advanced.Children.Add(Ui.Note("也可以导入教师提供的课堂加入信息文件。"));
        advanced.Children.Add(FileDropPicker.Area(this, "导入课堂加入信息文件", "课堂加入信息",
            new[] { ".json", ".txt" }, path =>
            {
                try
                {
                    var size = new FileInfo(path).Length;
                    if (size <= 0 || size > 64 * 1024)
                    {
                        MessageBox.Show(this, "课堂加入文件必须为 64 KB 以内的 JSON 或 TXT 文件。", "加入课堂");
                        return;
                    }
                    _text.Text = File.ReadAllText(path);
                    _name.Focus();
                }
                catch (Exception error)
                {
                    MessageBox.Show(this, "无法读取该加入文件：" + error.Message, "加入课堂");
                }
            }));
        root.Children.Add(Ui.Label("姓名"));
        root.Children.Add(_name);
        root.Children.Add(Ui.Label("学号"));
        root.Children.Add(_id);
        if (status != null && !string.IsNullOrEmpty(status.Str("message")))
            root.Children.Add(new Border
            {
                Background = new SolidColorBrush(Color.FromRgb(0xF4, 0xF6, 0xF4)),
                CornerRadius = new CornerRadius(4),
                Padding = new Thickness(10, 8, 10, 8),
                Margin = new Thickness(0, 12, 0, 0),
                Child = new TextBlock { Text = status.Str("message"), FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Muted },
            });
        root.Children.Add(new Expander
        {
            Header = "高级功能",
            IsExpanded = false,
            Content = advanced,
            Margin = new Thickness(0, 12, 0, 0),
        });
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("加入课堂", () =>
        {
            JoinText = _text.Text.Trim();
            DialogResult = true;
        }, primary: true));
        actions.Children.Add(Ui.Button("关闭", () => DialogResult = false));
        root.Children.Add(actions);
        Content = new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        MaxHeight = 640;
    }
}

public sealed class CountdownWindow : Window
{
    public string Decision { get; private set; } = "later";
    private readonly long _until;
    private readonly TextBlock _countdown = new() { FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = new SolidColorBrush(Color.FromRgb(0x8A, 0x4B, 0x12)), Margin = new Thickness(0, 6, 0, 8) };
    private readonly System.Windows.Threading.DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(250) };

    public CountdownWindow(string title, string note, long until, IReadOnlyList<(string Text, string Decision)> buttons)
    {
        Title = title;
        Width = 520;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        _until = until;
        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 20) };
        root.Children.Add(Ui.Heading(title));
        root.Children.Add(Ui.Note(note));
        root.Children.Add(_countdown);
        var actions = Ui.Actions();
        foreach (var (text, decision) in buttons)
        {
            var value = decision;
            actions.Children.Add(Ui.Button(text, () =>
            {
                Decision = value;
                DialogResult = true;
            }, primary: decision == "confirm"));
        }
        root.Children.Add(actions);
        Content = root;
        _timer.Tick += (_, _) => UpdateCountdown();
        Loaded += (_, _) =>
        {
            _timer.Start();
            UpdateCountdown();
        };
        Closed += (_, _) => _timer.Stop();
    }

    private void UpdateCountdown()
    {
        var remaining = Math.Max(0, (long)Math.Ceiling((_until - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) / 1000.0));
        _countdown.Text = remaining > 0 ? $"剩余 {remaining} 秒" : "已到期";
        if (remaining == 0)
        {
            _timer.Stop();
            DialogResult = false;
        }
    }
}

public sealed class ImageViewerWindow : Window
{
    private readonly Image _image = new() { Stretch = Stretch.None };
    private readonly ScaleTransform _scale = new(1, 1);
    private readonly RotateTransform _rotate = new(0);

    public ImageViewerWindow(string dataUrl, string title)
    {
        Title = title;
        Width = 900;
        Height = 700;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        _image.Source = Decode(dataUrl);
        _image.LayoutTransform = new TransformGroup { Children = { _scale, _rotate } };
        var tools = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 8) };
        tools.Children.Add(Ui.Button("放大", () => _scale.ScaleX = _scale.ScaleY = Math.Min(5, _scale.ScaleX + 0.2)));
        tools.Children.Add(Ui.Button("缩小", () => _scale.ScaleX = _scale.ScaleY = Math.Max(0.2, _scale.ScaleX - 0.2)));
        var scroll = new ScrollViewer { Content = _image };
        tools.Children.Add(Ui.Button("适应窗口", () =>
        {
            if (_image.Source == null || scroll.ViewportWidth <= 0 || scroll.ViewportHeight <= 0) return;
            var sideways = _rotate.Angle is 90 or 270;
            var width = sideways ? _image.Source.Height : _image.Source.Width;
            var height = sideways ? _image.Source.Width : _image.Source.Height;
            _scale.ScaleX = _scale.ScaleY = Math.Min(scroll.ViewportWidth / width, scroll.ViewportHeight / height);
        }));
        tools.Children.Add(Ui.Button("实际大小", () => _scale.ScaleX = _scale.ScaleY = 1));
        tools.Children.Add(Ui.Button("旋转", () => _rotate.Angle = (_rotate.Angle + 90) % 360));
        tools.Children.Add(Ui.Button("关闭", () => Close()));
        var root = new DockPanel { Margin = new Thickness(16) };
        DockPanel.SetDock(tools, Dock.Top);
        root.Children.Add(tools);
        root.Children.Add(scroll);
        Content = root;
    }

    internal static ImageSource? Decode(string dataUrl)
    {
        var comma = dataUrl.IndexOf(',');
        if (comma < 0) return null;
        try
        {
            var bytes = Convert.FromBase64String(dataUrl[(comma + 1)..]);
            var bitmap = new BitmapImage();
            bitmap.BeginInit();
            bitmap.CacheOption = BitmapCacheOption.OnLoad;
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
}

public sealed class ImagePreviewWindow : Window
{
    public ImagePreviewWindow(string dataUrl, string name)
    {
        Title = "发送课堂图片";
        Width = 760;
        Height = 600;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var image = new Image { Source = ImageViewerWindow.Decode(dataUrl), Stretch = Stretch.Uniform };
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("确认发送", () => DialogResult = true, primary: true));
        actions.Children.Add(Ui.Button("取消", () => DialogResult = false));
        var root = new DockPanel { Margin = new Thickness(16) };
        DockPanel.SetDock(actions, Dock.Bottom);
        root.Children.Add(actions);
        var heading = new TextBlock { Text = name, FontSize = 13, Margin = new Thickness(0, 0, 0, 8) };
        DockPanel.SetDock(heading, Dock.Top);
        root.Children.Add(heading);
        root.Children.Add(new ScrollViewer { Content = image });
        Content = root;
    }
}

public sealed class StatisticsWindow : Window
{
    public StatisticsWindow(string html)
    {
        Title = "学生统计（只读）";
        Width = 1080;
        Height = 720;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        var view = new WebView2();
        Loaded += async (_, _) =>
        {
            try
            {
                var folder = Path.Combine(CoreClient.ResolveDataDirectory("teacher"), "webview2-statistics");
                var environment = await CoreWebView2Environment.CreateAsync(null, folder);
                await view.EnsureCoreWebView2Async(environment);
                view.CoreWebView2.Settings.IsScriptEnabled = false;
                view.CoreWebView2.Settings.AreDevToolsEnabled = false;
                view.NavigateToString(html);
            }
            catch (Exception error)
            {
                view.Dispose();
                Content = Ui.Note("无法显示学生统计：" + error.Message);
            }
        };
        Closed += (_, _) => view.Dispose();
        Content = view;
    }
}

public sealed class PendingArchiveWindow : Window
{
    public PendingArchiveWindow(JsonNode? items, Func<string, Task> dismiss)
    {
        Title = "未确认内容（系统不会自动重发）";
        Width = 720;
        Height = 620;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(20) };
        root.Children.Add(Ui.Heading("未确认内容（系统不会自动重发）"));
        root.Children.Add(Ui.Note("以下操作未能确认结果，已原样保留。请复制需要的内容后删除；超过重试时限或属于其他身份的内容不会自动重发。"));
        var list = new StackPanel();
        var array = items.Arr();
        if (array.Count == 0) list.Children.Add(Ui.Note("没有未确认内容。"));
        foreach (var item in array)
        {
            var id = item.Str("id");
            var envelope = item.Get("entry").Get("envelope");
            var args = envelope.Get("args");
            var row = new StackPanel();
            list.Children.Add(row);
            row.Children.Add(new TextBlock
            {
                Text = $"原因：{item.Str("reason", "未知")} · {item.Str("at", "")} · {envelope.Str("operation", "操作")}",
                FontWeight = FontWeights.SemiBold,
                Margin = new Thickness(0, 10, 0, 4),
                TextWrapping = TextWrapping.Wrap,
            });
            row.Children.Add(new TextBlock
            {
                Text = $"练习：{args.Str("exercise", "未知")} · 版本：{args.Str("version", "未知")}",
                FontSize = 12,
                Foreground = Ui.Muted,
                TextWrapping = TextWrapping.Wrap,
            });
            foreach (var key in new[] { "html", "css" })
            {
                var value = args.Str(key);
                if (string.IsNullOrWhiteSpace(value)) continue;
                row.Children.Add(new TextBlock { Text = key.ToUpperInvariant(), FontSize = 12, Margin = new Thickness(0, 6, 0, 2) });
                row.Children.Add(new TextBox
                {
                    Text = value,
                    IsReadOnly = true,
                    AcceptsReturn = true,
                    Height = 70,
                    TextWrapping = TextWrapping.Wrap,
                    VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                });
            }
            row.Children.Add(Ui.Button("删除此条", async () =>
            {
                try
                {
                    await dismiss(id);
                    list.Children.Remove(row);
                    if (list.Children.Count == 0) list.Children.Add(Ui.Note("没有未确认内容。"));
                }
                catch (Exception error)
                {
                    MessageBox.Show(this, error.Message, "删除未确认内容失败");
                }
            }));
        }
        root.Children.Add(list);
        var actions = Ui.Actions();
        actions.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(actions);
        Content = new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }
}

/// <summary>Bounded off-screen renderer for artwork thumbnails.</summary>
internal static class ThumbnailRenderer
{
    private static readonly SemaphoreSlim Gate = new(1, 1);

    private static readonly Dictionary<string, Task<string?>> Captures = new();
    public static Task<string?> CaptureAsync(CoreClient core, string html, string css, string cssMode, string cssFilename = "", Func<bool>? current = null, JsonNode? resources = null)
    {
        var key = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(core.DataDirectory + "\0" + html + "\0" + css + "\0" + cssMode + "\0" + cssFilename + "\0" + resources?.ToJsonString())));
        if (Captures.TryGetValue(key, out var capture) && !(capture.IsCompletedSuccessfully && capture.Result == null)) return capture;
        foreach (var old in Captures.Where(pair => pair.Value.IsCompleted).Select(pair => pair.Key).ToArray()) { if (Captures.Count < 128) break; Captures.Remove(old); }
        if (Captures.Count >= 128) return Task.FromResult<string?>(null);
        return Captures[key] = CaptureCoreAsync(core, html, css, cssMode, cssFilename, current, resources);
    }
    private static async Task<string?> CaptureCoreAsync(CoreClient core, string html, string css, string cssMode, string cssFilename, Func<bool>? current, JsonNode? resources)
    {
        await Gate.WaitAsync();
        Window? host = null;
        WebView2? view = null;
        try
        {
            if (current?.Invoke() == false) return null;
            var document = await core.CallAsync("preview-build", new JsonObject
            {
                ["html"] = html,
                ["css"] = css,
                ["cssMode"] = cssMode,
                ["cssFilename"] = cssFilename,
                ["resources"] = resources?.DeepClone(),
            });
            if (!document.Bool("ok")) return null;
            view = new WebView2 { Width = 960, Height = 540 };
            host = new Window
            {
                Width = 960,
                Height = 540,
                ShowInTaskbar = false,
                WindowStyle = WindowStyle.None,
                Left = -4000,
                Top = -4000,
                Content = view,
            };
            host.Show();
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(core.DataDirectory, "webview2-thumbnail"));
            await view.EnsureCoreWebView2Async(environment);
            view.CoreWebView2.Settings.IsScriptEnabled = false;
            view.CoreWebView2.Settings.AreDevToolsEnabled = false;
            var loaded = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            view.CoreWebView2.NavigationCompleted += (_, args) => loaded.TrySetResult(args.IsSuccess);
            view.CoreWebView2.NavigateToString(document.Str("document"));
            if (!await loaded.Task.WaitAsync(TimeSpan.FromSeconds(8))) return null;
            await Task.Delay(150);
            using var stream = new MemoryStream();
            await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
            var bytes = stream.ToArray();
            if (bytes.Length == 0 || "data:image/png;base64,".Length + 4 * ((bytes.Length + 2) / 3) > 180 * 1024) return null;
            return "data:image/png;base64," + Convert.ToBase64String(bytes);
        }
        catch
        {
            return null;
        }
        finally
        {
            view?.Dispose();
            host?.Close();
            Gate.Release();
        }
    }

    public static Task<string?> RenderAsync(ICSharpCode.AvalonEdit.TextEditor _, WebView2 __, string html, string css, string cssMode, string cssFilename, Func<bool>? current = null, JsonNode? resources = null) =>
        CurrentCore() is { } core ? CaptureAsync(core, html, css, cssMode, cssFilename, current, resources) : Task.FromResult<string?>(null);

    private static CoreClient? CurrentCore() => CoreClient.Last;
}

/// <summary>
/// Student settings surface: identity and join state, classroom media receiver
/// state, local folders, diagnostics export and the student-local maintenance
/// entry. Everything shown is read from the core, nothing is a placeholder.
/// </summary>
public sealed class StudentSettingsWindow : Window
{
    private readonly CoreClient _core;
    private readonly TextBlock _join = new() { FontSize = 13, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Ink };
    private readonly TextBlock _media = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Muted, Margin = new Thickness(0, 4, 0, 8) };
    private readonly TextBlock _paths = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Muted };
    private readonly TextBlock _status = new() { FontSize = 12, TextWrapping = TextWrapping.Wrap, Foreground = Ui.Muted, Margin = new Thickness(0, 8, 0, 0) };

    public StudentSettingsWindow(CoreClient core, JsonNode? state, JsonNode? join, JsonNode? media)
    {
        _core = core;
        Title = "学生端设置";
        Width = 600;
        SizeToContent = SizeToContent.Height;
        ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = Brushes.White;

        var root = new StackPanel { Margin = new Thickness(24, 22, 24, 18) };
        root.Children.Add(Ui.Heading("学生端设置"));
        root.Children.Add(_join);
        root.Children.Add(_media);
        root.Children.Add(Ui.Label("本机数据"));
        root.Children.Add(_paths);
        var actions = new WrapPanel { Margin = new Thickness(0, 10, 0, 0) };
        actions.Children.Add(Ui.Button("打开资料缓存文件夹", () => OpenFolder(Path.Combine(_core.DataDirectory, "materials"))));
        actions.Children.Add(Ui.Button("打开诊断日志文件夹", async () => await OpenDiagnosticsAsync()));
        actions.Children.Add(Ui.Button("导出诊断日志", async () => await ExportDiagnosticsAsync()));
        root.Children.Add(actions);
        root.Children.Add(_status);
        var footer = Ui.Actions();
        footer.Children.Add(Ui.Button("关闭", () => Close()));
        root.Children.Add(footer);
        Content = root;

        Fill(state, join, media);
    }

    private void Fill(JsonNode? state, JsonNode? join, JsonNode? media)
    {
        var identity = state.Get("identity");
        var phase = join.Str("phase", "idle");
        var joined = !string.IsNullOrEmpty(identity.Str("id"));
        _join.Text = joined
            ? $"已加入课堂：{identity.Str("studentId", identity.Str("id"))} {identity.Str("name")}（连接状态：{PhaseLabel(phase)}）"
            : $"尚未加入课堂（连接状态：{PhaseLabel(phase)}）。加入课堂需要教师发出的课堂加入文本。";
        var mode = media.Str("mode", "no-room");
        var mediaState = media.Str("receiverStatus") switch {
            "playing" or "playing-synthetic" => "playing",
            "retirement-uncertain" or "media-failed" or "error" => "media-failed",
            "grant-pending" or "helper-starting" or "helper-ready" or "room-joined" or "stream-bound" or "stream-unbound" => "starting",
            _ => media.Str("state", "stopped"),
        };
        _media.Text = "屏幕广播：" + (mediaState switch
        {
            "starting" => "正在连接",
            "playing" => "正在播放",
            "ingress-ready" => "教师正在广播，尚未播放或正在连接",
            "stopped" => "未播放" + (media.Str("reason") is { Length: > 0 } reason ? "（" + reason + "）" : ""),
            "media-failed" => "播放失败（" + media.Str("reason") + "）",
            _ => mediaState,
        }) + $" · 媒体模式：{(mode == "formal" ? "正式媒体" : "未配置正式媒体")}";
        _paths.Text = "数据目录：" + _core.DataDirectory + "\n课堂图片缓存：materials 子目录（自动下载，点击查看）";
        _status.Text = "";
    }

    private static string PhaseLabel(string phase) => phase switch
    {
        "ready" => "已连接",
        "connecting" => "连接中",
        "reconnecting" => "重连中",
        "expired" => "连接已过期",
        _ => "未连接",
    };

    private void OpenFolder(string path)
    {
        try
        {
            Directory.CreateDirectory(path);
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo { FileName = path, UseShellExecute = true });
        }
        catch (Exception error)
        {
            _status.Text = "打开文件夹失败：" + MainWindow.MapError(error.Message);
        }
    }

    private async Task OpenDiagnosticsAsync()
    {
        try
        {
            var folder = (await _core.CallAsync("diagnostics-folder"))?.GetValue<string>() ?? "";
            if (folder.Length > 0) OpenFolder(folder);
        }
        catch (CoreException error)
        {
            _status.Text = "打开日志文件夹失败：" + MainWindow.MapError(error.Message);
        }
    }

    private async Task ExportDiagnosticsAsync()
    {
        var dialog = new Microsoft.Win32.SaveFileDialog
        {
            Title = "导出诊断日志",
            FileName = "uuuclass-student-diagnostics.json",
            Filter = "诊断日志|*.json",
        };
        if (dialog.ShowDialog(this) != true) return;
        try
        {
            await _core.CallAsync("diagnostics-export", new JsonObject { ["filePath"] = dialog.FileName });
            _status.Text = "诊断日志已导出：" + dialog.FileName;
        }
        catch (CoreException error)
        {
            _status.Text = "导出诊断日志失败：" + MainWindow.MapError(error.Message);
        }
    }
}
