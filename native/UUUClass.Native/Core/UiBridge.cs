using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace UUUClass.Native.Core;

/// <summary>
/// Implements the core's OS-facing requests with real WPF/Microsoft.Win32
/// facilities: file dialogs, message boxes with the existing button texts,
/// clipboard, image decoding and window policy.
/// </summary>
public sealed class UiBridge
{
    private readonly Window _owner;
    public UiBridge(Window owner) => _owner = owner;

    public async Task<JsonNode?> HandleAsync(string kind, JsonObject options)
    {
        return kind switch
        {
            "save" => await SaveAsync(options),
            "open" => await OpenAsync(options),
            "message" => await MessageAsync(options),
            "clipboard.write" => WriteClipboard(options),
            "clipboard.read" => ReadClipboard(),
            "image.readPng" => await ReadPngAsync(options),
            "window.policy" => ApplyPolicy(options),
            "shell.openPath" => OpenPath(options),
            _ => null,
        };
    }

    private Task<JsonNode?> SaveAsync(JsonObject options)
    {
        var dialog = new SaveFileDialog
        {
            Title = options["title"]?.GetValue<string>() ?? "保存文件",
            FileName = Path.GetFileName(options["defaultPath"]?.GetValue<string>() ?? ""),
            Filter = BuildFilter(options["filters"] as JsonArray),
            OverwritePrompt = true,
        };
        var initial = options["defaultPath"]?.GetValue<string>();
        if (!string.IsNullOrWhiteSpace(initial))
        {
            var directory = Path.GetDirectoryName(initial);
            if (!string.IsNullOrWhiteSpace(directory) && Directory.Exists(directory)) dialog.InitialDirectory = directory;
        }
        var accepted = dialog.ShowDialog(_owner) == true;
        return Task.FromResult<JsonNode?>(new JsonObject
        {
            ["canceled"] = !accepted,
            ["filePath"] = accepted ? dialog.FileName : null,
        });
    }

    private Task<JsonNode?> OpenAsync(JsonObject options)
    {
        var dialog = new OpenFileDialog
        {
            Title = options["title"]?.GetValue<string>() ?? "打开文件",
            Filter = BuildFilter(options["filters"] as JsonArray),
            Multiselect = options["multiple"]?.GetValue<bool>() ?? false,
            CheckFileExists = true,
        };
        if (options["directory"]?.GetValue<bool>() == true)
        {
            var folder = new OpenFolderDialog { Title = dialog.Title };
            var folderOk = folder.ShowDialog(_owner) == true;
            var folderPaths = new JsonArray();
            if (folderOk) folderPaths.Add(folder.FolderName);
            return Task.FromResult<JsonNode?>(new JsonObject
            {
                ["canceled"] = !folderOk,
                ["filePaths"] = folderPaths,
            });
        }
        var accepted = dialog.ShowDialog(_owner) == true;
        var paths = new JsonArray();
        if (accepted) foreach (var file in dialog.FileNames) paths.Add(file);
        return Task.FromResult<JsonNode?>(new JsonObject
        {
            ["canceled"] = !accepted,
            ["filePaths"] = paths,
        });
    }

    private Task<JsonNode?> MessageAsync(JsonObject options)
    {
        var buttons = new List<string>();
        if (options["buttons"] is JsonArray array)
            foreach (var item in array) buttons.Add(item?.GetValue<string>() ?? "");
        if (buttons.Count == 0) buttons.Add("确定");

        var icon = (options["type"]?.GetValue<string>() ?? "info") switch
        {
            "warning" => MessageBoxImage.Warning,
            "error" => MessageBoxImage.Error,
            "question" => MessageBoxImage.Question,
            _ => MessageBoxImage.Information,
        };
        if (buttons.Count == 1 && string.IsNullOrEmpty(options["detail"]?.GetValue<string>()))
        {
            MessageBox.Show(_owner,
                options["message"]?.GetValue<string>() ?? "",
                options["title"]?.GetValue<string>() ?? "UUUCLASS",
                MessageBoxButton.OK, icon);
            return Task.FromResult<JsonNode?>(new JsonObject { ["response"] = 0 });
        }

        var dialog = new MessageDialogWindow(
            options["title"]?.GetValue<string>() ?? "UUUCLASS",
            options["message"]?.GetValue<string>() ?? "",
            options["detail"]?.GetValue<string>() ?? "",
            buttons,
            options["defaultId"]?.GetValue<int>() ?? 0,
            options["cancelId"]?.GetValue<int>() ?? buttons.Count - 1,
            icon)
        { Owner = _owner };
        var response = dialog.ShowDialog() == true ? dialog.Response : options["cancelId"]?.GetValue<int>() ?? buttons.Count - 1;
        return Task.FromResult<JsonNode?>(new JsonObject { ["response"] = response });
    }

    private static JsonNode? WriteClipboard(JsonObject options)
    {
        var text = options["text"]?.GetValue<string>() ?? "";
        for (var attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                Clipboard.SetText(text);
                return true;
            }
            catch (Exception) when (attempt < 2)
            {
                Thread.Sleep(40);
            }
        }
        return false;
    }

    private static JsonNode? ReadClipboard()
    {
        try
        {
            return Clipboard.ContainsText() ? Clipboard.GetText() : "";
        }
        catch
        {
            return "";
        }
    }

    private static Task<JsonNode?> ReadPngAsync(JsonObject options)
    {
        var path = options["path"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return Task.FromResult<JsonNode?>(null);
        try
        {
            var bytes = File.ReadAllBytes(path);
            using var stream = new MemoryStream(bytes);
            var decoder = BitmapDecoder.Create(stream, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            var frame = decoder.Frames[0];
            var encoder = new PngBitmapEncoder();
            encoder.Frames.Add(BitmapFrame.Create(frame));
            using var output = new MemoryStream();
            encoder.Save(output);
            return Task.FromResult<JsonNode?>("data:image/png;base64," + Convert.ToBase64String(output.ToArray()));
        }
        catch
        {
            return Task.FromResult<JsonNode?>(null);
        }
    }

    private JsonNode? ApplyPolicy(JsonObject options)
    {
        var active = options["active"]?.GetValue<bool>() ?? false;
        var onTop = options["onTop"]?.GetValue<bool>() ?? false;
        _owner.Dispatcher.Invoke(() =>
        {
            if (_owner is MainWindow main) main.ApplyWindowPolicy(active, onTop);
            else
            {
                _owner.Topmost = onTop;
                _owner.WindowState = active ? WindowState.Maximized : WindowState.Normal;
            }
        });
        return true;
    }

    private static JsonNode? OpenPath(JsonObject options)
    {
        var target = options["path"]?.GetValue<string>();
        if (string.IsNullOrWhiteSpace(target)) return "path missing";
        try
        {
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
            {
                FileName = target,
                UseShellExecute = true,
            });
            return "";
        }
        catch (Exception error)
        {
            return error.Message;
        }
    }

    private static string BuildFilter(JsonArray? filters)
    {
        if (filters == null || filters.Count == 0) return "所有文件|*.*";
        var parts = new List<string>();
        foreach (var item in filters)
        {
            if (item is not JsonObject filter) continue;
            var name = filter["name"]?.GetValue<string>() ?? "文件";
            var patterns = new List<string>();
            if (filter["extensions"] is JsonArray extensions)
                foreach (var extension in extensions)
                {
                    var value = extension?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(value)) patterns.Add("*." + value.TrimStart('.'));
                }
            if (patterns.Count == 0) continue;
            parts.Add($"{name}|{string.Join(";", patterns)}");
        }
        parts.Add("所有文件|*.*");
        return string.Join("|", parts);
    }
}

/// <summary>Message box with the exact button labels the product uses.</summary>
public sealed class MessageDialogWindow : Window
{
    public int Response { get; private set; }
    private readonly TextBlock _message;

    /// <summary>Updates the main message text (used by the idle countdown).</summary>
    public void SetMessage(string text) => _message.Text = text;

    public MessageDialogWindow(string title, string message, string detail, IReadOnlyList<string> buttons,
        int defaultId, int cancelId, MessageBoxImage icon)
    {
        Title = title;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        SizeToContent = SizeToContent.WidthAndHeight;
        MinWidth = 360;
        MaxWidth = 620;
        ResizeMode = ResizeMode.NoResize;
        ShowInTaskbar = false;
        Background = Brushes.White;
        var root = new StackPanel { Margin = new Thickness(22, 20, 22, 18) };
        var heading = new StackPanel { Orientation = Orientation.Horizontal };
        var glyph = new TextBlock
        {
            Text = icon switch { MessageBoxImage.Warning => "⚠", MessageBoxImage.Error => "⛔", MessageBoxImage.Question => "？", _ => "i" },
            FontSize = 18,
            Margin = new Thickness(0, 0, 12, 0),
            Foreground = icon == MessageBoxImage.Error ? Brushes.Firebrick : new SolidColorBrush(Color.FromRgb(0x38, 0x5C, 0x65)),
        };
        heading.Children.Add(glyph);
        heading.Children.Add(_message = new TextBlock
        {
            Text = message,
            TextWrapping = TextWrapping.Wrap,
            FontSize = 14,
            FontWeight = FontWeights.SemiBold,
            MaxWidth = 520,
        });
        root.Children.Add(heading);
        if (!string.IsNullOrWhiteSpace(detail))
            root.Children.Add(new TextBlock
            {
                Text = detail,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(30, 10, 0, 0),
                Foreground = new SolidColorBrush(Color.FromRgb(0x44, 0x59, 0x52)),
                FontSize = 12,
            });
        var actions = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            HorizontalAlignment = HorizontalAlignment.Right,
            Margin = new Thickness(0, 18, 0, 0),
        };
        for (var index = 0; index < buttons.Count; index++)
        {
            var value = index;
            var button = new Button
            {
                Content = buttons[index],
                Padding = new Thickness(14, 6, 14, 6),
                Margin = new Thickness(8, 0, 0, 0),
                MinWidth = 86,
                IsDefault = index == defaultId,
                IsCancel = index == cancelId,
            };
            button.Click += (_, _) =>
            {
                Response = value;
                DialogResult = true;
            };
            actions.Children.Add(button);
        }
        root.Children.Add(actions);
        Content = root;
    }
}
