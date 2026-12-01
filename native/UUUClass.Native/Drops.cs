using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>
/// Real Windows Explorer drag-and-drop for the file kinds the product actually
/// accepts: the teacher's classroom join bundle, local HTML/CSS source and local
/// images. There is no general file sharing: unknown types are rejected with a
/// clear message and nothing is copied or executed.
/// </summary>
public partial class MainWindow
{
    private static readonly string[] SourceExtensions = { ".html", ".htm", ".css" };
    private static readonly string[] ImageExtensions = { ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif" };
    private static readonly string[] JoinExtensions = { ".json", ".txt", ".uuuconfig" };

    private void BuildDropTargets()
    {
        AllowDrop = true;
        PreviewDragOver += OnPreviewDragOver;
        PreviewDrop += OnPreviewDrop;
    }

    private void OnPreviewDragOver(object sender, DragEventArgs e)
    {
        e.Effects = DropKind(e.Data) is null ? DragDropEffects.None : DragDropEffects.Copy;
        e.Handled = true;
    }

    private async void OnPreviewDrop(object sender, DragEventArgs e)
    {
        e.Handled = true;
        var kind = DropKind(e.Data);
        var path = FirstDroppedFile(e.Data);
        if (kind == null || path == null)
        {
            await ShowOperationErrorAsync(
                "不支持的文件类型",
                "可以拖入课堂加入文件（.json/.txt）、本地网页或样式（.html/.css）或图片（.png/.jpg/.webp/.bmp/.gif）。");
            return;
        }
        try
        {
            switch (kind)
            {
                case "join":
                    if (IsTeacher)
                    {
                        await ShowOperationErrorAsync("教师端不导入课堂加入文件", "课堂加入文本由教师生成并发送给学生。");
                        return;
                    }
                    await ImportJoinFileAsync(path);
                    return;
                case "source":
                    await OpenLocalDocumentAsync(path);
                    return;
                case "image":
                    await OpenDroppedImageAsync(path);
                    return;
            }
        }
        catch (Exception error)
        {
            await ShowOperationErrorAsync("处理拖入的文件失败", MapError(error.Message));
        }
    }

    private static string? DropKind(IDataObject data)
    {
        if (!data.GetDataPresent(DataFormats.FileDrop)) return null;
        var files = data.GetData(DataFormats.FileDrop) as string[];
        var path = files?.FirstOrDefault();
        if (string.IsNullOrWhiteSpace(path)) return null;
        var extension = Path.GetExtension(path).ToLowerInvariant();
        if (JoinExtensions.Contains(extension)) return "join";
        if (SourceExtensions.Contains(extension)) return "source";
        if (ImageExtensions.Contains(extension)) return "image";
        return null;
    }

    private static string? FirstDroppedFile(IDataObject data) =>
        (data.GetData(DataFormats.FileDrop) as string[])?.FirstOrDefault();

    private async Task ImportJoinFileAsync(string path)
    {
        var info = new FileInfo(path);
        if (info.Length > 64 * 1024)
        {
            await ShowOperationErrorAsync("加入文件过大", "课堂加入文件必须在 64 KB 以内。");
            return;
        }
        var text = await File.ReadAllTextAsync(path);
        if (string.IsNullOrWhiteSpace(text))
        {
            await ShowOperationErrorAsync("加入文件为空", "该文件不包含课堂加入信息。");
            return;
        }
        var dialog = new JoinWindow(_joinStatus) { Owner = this, DroppedJoinText = text };
        if (dialog.ShowDialog() != true) return;
        await ApplyJoinAsync(dialog.JoinText, dialog.StudentId, dialog.StudentName);
    }

    private async Task OpenDroppedImageAsync(string path)
    {
        if (IsTeacher)
        {
            await SendImagePathAsync(path);
            return;
        }
        if (_core == null) return;
        try
        {
            var result = await _core.CallAsync("read-local-image", new JsonObject { ["filePath"] = path });
            var dataUrl = result.Str("dataUrl");
            if (string.IsNullOrWhiteSpace(dataUrl))
            {
                await ShowOperationErrorAsync("无法打开图片", "该文件不是可识别的图片。");
                return;
            }
            new ImageViewerWindow(dataUrl, result.Str("name", Path.GetFileName(path))) { Owner = this }.ShowDialog();
        }
        catch (CoreException error)
        {
            await ShowOperationErrorAsync("无法打开图片", MapError(error.Message));
        }
    }
}
