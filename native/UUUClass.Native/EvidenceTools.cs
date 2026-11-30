using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using UUUClass.Native.Core;

namespace UUUClass.Native;

/// <summary>
/// Environment-gated evidence helpers. They drive real product operations and
/// render the real windows to PNG for acceptance records; ordinary runs never
/// touch them.
/// </summary>
public partial class MainWindow
{
    internal async Task<bool> RunWindowSelfTestAsync(string directory)
    {
        try
        {
            Directory.CreateDirectory(directory);
            if (IsTeacher && Classroom == null)
            {
                await ActAsync("create", new JsonObject { ["title"] = "课堂界面自检" });
                await RefreshAsync();
            }
            if (IsTeacher && Classroom?.Get("roster").Count() == 0)
            {
                // Real roster import through the ordinary teacher operation.
                await ActAsync("roster", new JsonObject { ["text"] = "001 002 003" });
                await RefreshAsync();
            }
            await Task.Delay(400);
            await CaptureAsync(this, Path.Combine(directory, IsTeacher ? "teacher-main.png" : "student-main.png"));
            if (IsTeacher)
            {
                var members = new MembersWindow(this) { Owner = this, IncludeHistory = true };
                members.Show();
                await Task.Delay(900);
                await CaptureAsync(members, Path.Combine(directory, "members-window.png"));
                members.Close();
            }
            return true;
        }
        catch (Exception error)
        {
            App.Trace("window self-test failed: " + error);
            return false;
        }
    }

    private static async Task CaptureAsync(Window window, string path)
    {
        window.UpdateLayout();
        await window.Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Loaded);
        var width = (int)Math.Ceiling(window.ActualWidth);
        var height = (int)Math.Ceiling(window.ActualHeight);
        if (width <= 0 || height <= 0) throw new InvalidOperationException("window has no layout");
        var bitmap = new RenderTargetBitmap(width, height, 96, 96, PixelFormats.Pbgra32);
        bitmap.Render(window);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bitmap));
        await using var stream = File.Create(path);
        encoder.Save(stream);
        await stream.FlushAsync();
    }
}
