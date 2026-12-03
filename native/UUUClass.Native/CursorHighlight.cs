using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Threading;

namespace UUUClass.Native;

// Captured with the desktop; never takes focus or intercepts classroom clicks.
internal sealed class CursorHighlight : Window
{
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetWindowLongPtr(IntPtr window, int index);
    [DllImport("user32.dll")] private static extern IntPtr SetWindowLongPtr(IntPtr window, int index, IntPtr value);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(33) };

    internal CursorHighlight(Window owner)
    {
        Owner = owner;
        Width = Height = 40;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        ShowInTaskbar = false;
        ShowActivated = false;
        Topmost = true;
        Focusable = IsHitTestVisible = false;
        Opacity = 0;
        Content = new Ellipse {
            Margin = new Thickness(1),
            Fill = new SolidColorBrush(Color.FromArgb(48, 255, 224, 80)),
            Stroke = new SolidColorBrush(Color.FromArgb(88, 230, 185, 40)),
            StrokeThickness = 1,
        };
        SourceInitialized += (_, _) => {
            var hwnd = new WindowInteropHelper(this).Handle;
            SetWindowLongPtr(hwnd, -20, new IntPtr(GetWindowLongPtr(hwnd, -20).ToInt64() | 0x08000000 | 0x20 | 0x80));
        };
        _timer.Tick += (_, _) => MoveToCursor();
        Loaded += (_, _) => { MoveToCursor(); _timer.Start(); };
        Closed += (_, _) => _timer.Stop();
    }

    private void MoveToCursor()
    {
        if (!GetCursorPos(out var point)) { Opacity = 0; return; }
        // Physical coordinates match DXGI capture, including secondary monitors.
        SetWindowPos(new WindowInteropHelper(this).Handle, new IntPtr(-1), point.X - 20, point.Y - 20, 40, 40, 0x10);
        Opacity = 1;
    }
}
