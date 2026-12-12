using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

class Probe
{
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT
    {
        public uint type;
        public MOUSEINPUT mi;
        public KEYBDINPUT ki;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern void mouse_event(uint f, int dx, int dy, uint d, IntPtr e);
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }

    static void Main(string[] args)
    {
        var hwnd = new IntPtr(long.Parse(args[0]));
        SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
        RECT rc; GetClientRect(hwnd, out rc);
        POINT pt; pt.X = (rc.R - rc.L) / 2; pt.Y = (rc.B - rc.T) / 2; ClientToScreen(hwnd, ref pt);
        SetForegroundWindow(hwnd);
        mouse_event(0x0002, 0, 0, 0, IntPtr.Zero); mouse_event(0x0004, 0, 0, 0, IntPtr.Zero);
        System.Threading.Thread.Sleep(200);
        Console.WriteLine("fg-match=" + (GetForegroundWindow() == hwnd));

        for (int i = 0; i < 10; i++)
        {
            var sw = Stopwatch.StartNew();
            var inp = new INPUT[1];
            inp[0].type = 1;
            inp[0].ki.wVk = 65; inp[0].ki.wScan = 30; inp[0].ki.dwFlags = (i % 2 == 0) ? 0u : 2u;
            uint n = SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
            sw.Stop();
            Console.WriteLine("i=" + i + " ret=" + n + " us=" + (sw.ElapsedTicks * 1000000L / Stopwatch.Frequency));
        }
    }
}
