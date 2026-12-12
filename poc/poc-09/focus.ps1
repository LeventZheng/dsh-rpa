param([Parameter(Mandatory=$true)][string]$Hwnd)
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Focus3 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x, y; }
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LII p);
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cbSize; public uint dwTime; }

  const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_SHOWWINDOW = 0x40, SWP_NOACTIVATE = 0x10;
  static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  const uint DOWN = 0x0002, UP = 0x0004;

  public static uint IdleMs() { var l = new LII(); l.cbSize = 8; GetLastInputInfo(ref l); return GetTickCount() - l.dwTime; }

  public static string Focus(long h, int mode) {
    var p = new IntPtr(h);
    ShowWindow(p, 9);
    if (mode >= 1) SetWindowPos(p, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW | SWP_NOACTIVATE);
    SetForegroundWindow(p);
    System.Threading.Thread.Sleep(200);
    if (GetForegroundWindow().ToInt64() == h) return "RESULT ok mode=" + mode;
    RECT rc;
    if (!GetClientRect(p, out rc)) return "RESULT noclient";
    POINT pt;
    pt.x = rc.right / 2;
    pt.y = rc.bottom / 3;
    ClientToScreen(p, ref pt);
    SetCursorPos(pt.x, pt.y);
    System.Threading.Thread.Sleep(100);
    mouse_event(DOWN, 0, 0, 0, IntPtr.Zero);
    System.Threading.Thread.Sleep(80);
    mouse_event(UP, 0, 0, 0, IntPtr.Zero);
    System.Threading.Thread.Sleep(400);
    if (GetForegroundWindow().ToInt64() == h) return "RESULT ok-click mode=" + mode;
    var sb = new StringBuilder(256);
    GetWindowText(GetForegroundWindow(), sb, 256);
    return "RESULT mismatch " + GetForegroundWindow().ToInt64() + " title=" + sb;
  }
}
'@
"IDLE=" + [Focus3]::IdleMs()
[Focus3]::Focus([long]$Hwnd, 1)
