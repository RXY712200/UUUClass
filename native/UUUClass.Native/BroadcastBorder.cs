using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;

namespace UUUClass.Native;

// An owned non-interactive indicator, positioned in physical monitor coordinates.
internal sealed class BroadcastBorder : Window
{
    [StructLayout(LayoutKind.Sequential)] internal struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] private struct MonitorInfo {
        public int Size; public Rect Monitor, Work; public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string Device;
    }
    private delegate bool MonitorCallback(IntPtr monitor,IntPtr dc,ref Rect bounds,IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr clip,MonitorCallback callback,IntPtr data);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
    [DllImport("user32.dll")] private static extern IntPtr GetWindowLongPtr(IntPtr window,int index);
    [DllImport("user32.dll")] private static extern IntPtr SetWindowLongPtr(IntPtr window,int index,IntPtr value);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int width,int height,uint flags);
    [DllImport("user32.dll")] private static extern bool SetWindowDisplayAffinity(IntPtr window,uint affinity);
    public string Device { get; }
    private BroadcastBorder(string device,Rect bounds)
    {
        Opacity=0;
        Device=device; WindowStyle=WindowStyle.None; ResizeMode=ResizeMode.NoResize;
        AllowsTransparency=true; Background=Brushes.Transparent; ShowInTaskbar=false;
        ShowActivated=false; Topmost=true; Focusable=false; IsHitTestVisible=false;
        Content=new Border{BorderBrush=Brushes.Red,BorderThickness=new Thickness(4),IsHitTestVisible=false};
        SourceInitialized+=(_,_)=>{
            var hwnd=new WindowInteropHelper(this).Handle;
            SetWindowLongPtr(hwnd,-20,new IntPtr(GetWindowLongPtr(hwnd,-20).ToInt64()|0x08000000|0x20|0x80));
            var excluded=OperatingSystem.IsWindowsVersionAtLeast(10,0,19041) && SetWindowDisplayAffinity(hwnd,0x11);
            App.Trace("broadcast border capture exclusion="+excluded);
        };
        Loaded+=(_,_)=>{
            var hwnd=new WindowInteropHelper(this).Handle;
            SetWindowPos(hwnd,new IntPtr(-1),bounds.Left,bounds.Top,bounds.Right-bounds.Left,bounds.Bottom-bounds.Top,0x10);
            Opacity=1;
        };
    }
    public static BroadcastBorder? Open(string device)
    {
        Rect? match=null;
        EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,(IntPtr monitor,IntPtr dc,ref Rect rect,IntPtr data)=>{
            var info=new MonitorInfo{Size=Marshal.SizeOf<MonitorInfo>(),Device=""};
            if(GetMonitorInfo(monitor,ref info)&&string.Equals(device,info.Device,StringComparison.OrdinalIgnoreCase))match=info.Monitor;
            return true;
        },IntPtr.Zero);
        if(match is not Rect bounds)return null;
        var window=new BroadcastBorder(device,bounds);window.Show();return window;
    }
}
