using System.Runtime.InteropServices;
using System.Windows.Interop;
using System.Text.Json.Nodes;
namespace UUUClass.Native;
public partial class MainWindow
{
    [ComImport, Guid("A5CD92FF-29BE-454C-8D04-D82879FB3F1B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IVirtualDesktopManager
    {
        [PreserveSig] int IsWindowOnCurrentVirtualDesktop(IntPtr window, [MarshalAs(UnmanagedType.Bool)] out bool current);
        [PreserveSig] int GetWindowDesktopId(IntPtr window, out Guid desktop);
        [PreserveSig] int MoveWindowToDesktop(IntPtr window, ref Guid desktop);
    }
    private IVirtualDesktopManager? _desktopManager;
    private bool OnCurrentDesktop()
    {
        try
        {
            _desktopManager ??= (IVirtualDesktopManager)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("AA509086-5CA9-4C25-8F95-589D3C07B48A"))!)!;
            return _desktopManager.IsWindowOnCurrentVirtualDesktop(new WindowInteropHelper(this).Handle, out var current) != 0 || current;
        }
        catch (COMException) { return true; }
    }
    private long _awaySince;
    private async Task ReportWindowPresenceAsync()
    {
        if(_core==null)return;
        var restricted=_windowPolicyActive || _windowPolicyOnTop;
        var focused=IsActive || OwnedWindows.Cast<System.Windows.Window>().Any(w=>w.IsActive);
        var away=restricted && (!OnCurrentDesktop() || !focused);
        var now=Environment.TickCount64;
        if(!away)_awaySince=0;
        else if(_awaySince==0)_awaySince=now;
        await _core.CommandAsync("activity",new JsonObject {
            ["windowPresent"]=!away || now-_awaySince<3000
        },10);
    }
}
