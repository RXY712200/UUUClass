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

                // Maintenance UI: the correction panel is part of the same gated
                // dialog; a synthetic active status only drives the evidence render.
                var maintenance = new TeacherMaintenanceWindow(
                    this, JsonNode.Parse("""{"provisioned":true,"active":true}""")) { Owner = this };
                maintenance.Show();
                await Task.Delay(600);
                await CaptureAsync(maintenance, Path.Combine(directory, "maintenance-window.png"));
                maintenance.Close();

                // The classroom business lifecycle (attendance, check, publish,
                // student join/submit, materials, review, end and the next class)
                // is certified by core-e2e with the real teacher and student cores.
            }
            else
            {
                var join = await _core!.CallAsync("join-status");
                var media = await _core!.CallAsync("media-state");
                var settings = new StudentSettingsWindow(_core, _state, join, media) { Owner = this };
                settings.Show();
                await Task.Delay(600);
                await CaptureAsync(settings, Path.Combine(directory, "student-settings.png"));
                settings.Close();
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
    /// <summary>
    /// Evidence check for the real presentation path: one BGRA frame is written to
    /// the bounded frame buffer and painted through the same handler the decoder
    /// uses, then the window is captured. Synthetic pixels prove the surface path,
    /// not a live RTC stream.
    /// </summary>
    internal async Task<bool> RunMediaFrameSelfTestAsync(string outputPath)
    {
        if (_core == null) return false;
        MediaFrameSelfTest = true;
        RevealAfterGate();
        await Task.Delay(250);
        const int width = 1920;
        const int height = 1080;
        var directory = _core.DataDirectory;
        Directory.CreateDirectory(directory);
        var file = Path.Combine(directory, "media-frame.bin");
        var realFrame = Environment.GetEnvironmentVariable("UUUCLASS_MEDIA_FRAME_FILE");
        var frame = new byte[width * height * 4];
        if (!string.IsNullOrWhiteSpace(realFrame) && File.Exists(realFrame) && new FileInfo(realFrame).Length == frame.Length)
        {
            // Evidence from an actual packaged capture -> encode -> decode run, not
            // a synthetic pattern: the WPF surface still paints through the same
            // FrameBridge/BGRA path the student receiver uses.
            frame = File.ReadAllBytes(realFrame);
        }
        else
        for (var y = 0; y < height; y++)
        {
            var row = y * width * 4;
            for (var x = 0; x < width; x++)
            {
                var offset = row + x * 4;
                var band = (x / 240) % 6;
                frame[offset + 0] = (byte)(band switch { 0 => 40, 1 => 200, 2 => 30, 3 => 220, 4 => 60, _ => 240 });
                frame[offset + 1] = (byte)(y * 255 / height);
                frame[offset + 2] = (byte)(x * 255 / width);
                frame[offset + 3] = 255;
            }
        }
        var framed = new byte[frame.Length + 8];
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32LittleEndian(framed.AsSpan(0, 4), 1);
        frame.CopyTo(framed, 4);
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32LittleEndian(framed.AsSpan(frame.Length + 4, 4), 1);
        await File.WriteAllBytesAsync(file, framed);
        _mediaState = "ingress-ready";
        await ShowMediaFrameAsync(new JsonObject
        {
            ["seq"] = 1,
            ["file"] = file,
            ["width"] = width,
            ["height"] = height,
            ["stride"] = width * 4,
            ["generation"] = 1,
            ["ordinal"] = 1,
        });
        await Task.Delay(400);
        await CaptureAsync(this, outputPath);
        return ScreenFrameHost.Visibility == Visibility.Visible && ScreenFrame.Source != null;
    }
    /// <summary>Evidence capture of the mandatory startup update gate.</summary>
    internal async Task<bool> RunUpdateGateSelfTestAsync(string outputPath)
    {
        if (_core == null) return false;
        var version = await GetAppVersionAsync();
        var dialog = new UpdateWindow(this, _core, version, automatic: true, startup: true);
        dialog.Show();
        await Task.Delay(2500);
        await CaptureAsync(dialog, outputPath);
        dialog.CloseForEvidence();
        return System.IO.File.Exists(outputPath);
    }
}