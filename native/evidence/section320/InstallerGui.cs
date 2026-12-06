using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class GuiWindow {public long Handle;public string Text;public string Class;public bool Visible;public bool Enabled;public int Pid;}
public static class InstallerGui {
 public delegate bool EnumProc(IntPtr h,IntPtr p);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc c,IntPtr p);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent,EnumProc c,IntPtr p);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,IntPtr l,uint f,uint t,out IntPtr result);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int Left,Top,Right,Bottom;}
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 static GuiWindow Info(IntPtr h){var s=new StringBuilder(2048);GetWindowText(h,s,s.Capacity);var c=new StringBuilder(128);GetClassName(h,c,c.Capacity);uint p;GetWindowThreadProcessId(h,out p);return new GuiWindow{Handle=h.ToInt64(),Text=s.ToString(),Class=c.ToString(),Visible=IsWindowVisible(h),Enabled=IsWindowEnabled(h),Pid=(int)p};}
 public static GuiWindow[] Top(){var list=new List<GuiWindow>();EnumWindows((h,p)=>{if(IsWindowVisible(h))list.Add(Info(h));return true;},IntPtr.Zero);return list.ToArray();}
 public static GuiWindow[] Children(long parent){var list=new List<GuiWindow>();EnumChildWindows(new IntPtr(parent),(h,p)=>{if(IsWindowVisible(h))list.Add(Info(h));return true;},IntPtr.Zero);return list.ToArray();}
 public static bool Responsive(long h){IntPtr r;return SendMessageTimeout(new IntPtr(h),0,IntPtr.Zero,IntPtr.Zero,2,1000,out r)!=IntPtr.Zero;}
 public static void Click(long h){if(!PostMessage(new IntPtr(h),0xF5,IntPtr.Zero,IntPtr.Zero))throw new Exception("Button click failed");}
}
