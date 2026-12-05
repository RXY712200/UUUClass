param([string]$Action = "capture", [int]$ProcId = 0, [string]$Out = "", [int]$X = 0, [int]$Y = 0, [int]$MinWidth = 400, [int]$MinHeight = 300)
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class UIA {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, uint d, IntPtr e);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
  [DllImport("user32.dll")] static extern short VkKeyScan(char ch);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public static int MinW = 400; public static int MinH = 300;
  public static IntPtr Find(uint wanted) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == wanted) {
        RECT r; GetWindowRect(h, out r);
        if (IsWindowVisible(h) && (r.Right - r.Left) > MinW && (r.Bottom - r.Top) > MinH) found = h;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static void Click(IntPtr h, int x, int y) {
    RECT r; GetWindowRect(h, out r);
    ShowWindow(h, 9); SetForegroundWindow(h);
    SetCursorPos(r.Left + x, r.Top + y);
    System.Threading.Thread.Sleep(150);
    mouse_event(0x0002, 0, 0, 0, IntPtr.Zero);
    mouse_event(0x0004, 0, 0, 0, IntPtr.Zero);
    System.Threading.Thread.Sleep(300);
  }
  public static void Type(string text) {
    foreach (var ch in text) {
      short scan = VkKeyScan(ch);
      byte vk = (byte)(scan & 0xFF);
      keybd_event(vk, 0, 0, IntPtr.Zero);
      keybd_event(vk, 0, 2, IntPtr.Zero);
      System.Threading.Thread.Sleep(12);
    }
  }
  public static void Capture(IntPtr h, string path) {
    RECT r; GetWindowRect(h, out r);
    int w = r.Right - r.Left, ht = r.Bottom - r.Top;
    var bmp = new System.Drawing.Bitmap(w, ht);
    using (var g = System.Drawing.Graphics.FromImage(bmp)) {
      IntPtr hdc = g.GetHdc();
      PrintWindow(h, hdc, 2);
      g.ReleaseHdc(hdc);
    }
    bmp.Save(path, System.Drawing.Imaging.ImageFormat.Png);
    bmp.Dispose();
  }
}
"@ -ReferencedAssemblies System.Drawing

[UIA]::MinW = $MinWidth; [UIA]::MinH = $MinHeight
$h = [UIA]::Find([uint32]$ProcId)
if ($h -eq [IntPtr]::Zero) { Write-Output 'window not found'; exit 1 }
switch ($Action) {
  'capture' { [UIA]::Capture($h, $Out); Write-Output "captured" }
  'teacher-create' {
    [UIA]::Click($h, 230, 318)
    [UIA]::Type('Acceptance Class')
    [UIA]::Click($h, 225, 489)
    Start-Sleep -Seconds 2
    [UIA]::Capture($h, $Out); Write-Output "created"
  }
  'check-preview' { [UIA]::Click($h, 497, 449); Start-Sleep -Seconds 2; [UIA]::Click($h, 620, 820); Start-Sleep -Seconds 2; [UIA]::Capture($h, $Out); Write-Output 'checked' }
  'clickxy' { [UIA]::Click($h, $X, $Y); Start-Sleep -Seconds 3; [UIA]::Capture($h, $Out); Write-Output 'clicked' }
  'click' { [UIA]::Click($h, 225, 489); Start-Sleep -Seconds 1; [UIA]::Capture($h, $Out); Write-Output "clicked" }
}



