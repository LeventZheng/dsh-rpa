// EXPERIMENT 鈥?POC-14 throwaway tool. Not production.
// geo.exe: reports monitor/DPI/coordinate facts and does SendInput absolute moves.
// Compiled with csc 4.0.30319 (C# 5) + /win32manifest:geo.manifest (PerMonitorV2).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Geo
{
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct MONITORINFOEX { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public MOUSEINPUT mi; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }

    delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdc, ref RECT lprc, IntPtr data);

    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc cb, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX mi);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern bool GetPhysicalCursorPos(out POINT p);
    [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetThreadDpiAwarenessContext();
    [DllImport("user32.dll")] static extern int GetAwarenessFromDpiAwarenessContext(IntPtr ctx);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr hmon, int dpiType, out uint dpiX, out uint dpiY);
    [DllImport("shcore.dll")] static extern int GetProcessDpiAwareness(IntPtr hprocess, out int value);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();

    const int SM_XVIRTUALSCREEN = 76, SM_YVIRTUALSCREEN = 77, SM_CXVIRTUALSCREEN = 78, SM_CYVIRTUALSCREEN = 79;
    const uint INPUT_MOUSE = 0, MOUSEEVENTF_MOVE = 0x0001, MOUSEEVENTF_ABSOLUTE = 0x8000, MOUSEEVENTF_VIRTUALDESK = 0x4000;

    static string A(int awareness)
    {
        switch (awareness)
        {
            case 0: return "UNAWARE";
            case 1: return "SYSTEM_AWARE";
            case 2: return "PER_MONITOR_AWARE";
            case 3: return "PER_MONITOR_AWARE_V2";
            default: return "EFFECTIVELY_DPI_UNAWARE";
        }
    }

    static List<string> Monitors()
    {
        var list = new List<string>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr h, IntPtr hdc, ref RECT r, IntPtr d)
        {
            var mi = new MONITORINFOEX(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
            if (GetMonitorInfo(h, ref mi))
            {
                uint dx = 0, dy = 0;
                int hr = GetDpiForMonitor(h, 0, out dx, out dy);
                string dpi = hr == 0 ? dx + "x" + dy : "err:" + hr;
                string flags = mi.dwFlags == 1 ? "primary" : "secondary";
                list.Add(string.Format("{{\"device\":\"{0}\",\"monitor\":[{1},{2},{3},{4}],\"work\":[{5},{6},{7},{8}],\"dpi\":\"{9}\",\"scale\":{10},\"flags\":\"{11}\"}}",
                    mi.szDevice.Replace("\\", "\\\\"), mi.rcMonitor.Left, mi.rcMonitor.Top, mi.rcMonitor.Right, mi.rcMonitor.Bottom,
                    mi.rcWork.Left, mi.rcWork.Top, mi.rcWork.Right, mi.rcWork.Bottom, dpi,
                    (hr == 0 && dx > 0 ? Math.Round(dx * 100.0 / 96.0, 2) : 0), flags));
            }
            return true;
        }, IntPtr.Zero);
        return list;
    }

    static int SelfAwareness()
    {
        return GetAwarenessFromDpiAwarenessContext(GetThreadDpiAwarenessContext());
    }

    static string Env()
    {
        int procAware = -1; GetProcessDpiAwareness(GetCurrentProcess(), out procAware);
        POINT cp = new POINT(), pp = new POINT();
        GetCursorPos(out cp); GetPhysicalCursorPos(out pp);
        return string.Format(
            "{{\"tool\":\"geo\",\"processDpiAwareness\":{0},\"threadDpiAwareness\":\"{1}\",\"threadDpiAwarenessValue\":{2}," +
            "\"virtualScreen\":{{\"x\":{3},\"y\":{4},\"w\":{5},\"h\":{6}}}," +
            "\"cursor\":{{\"getCursorPos\":[{7},{8}],\"getPhysicalCursorPos\":[{9},{10}]}}," +
            "\"monitors\":[{11}]}}",
            procAware, A(SelfAwareness()), SelfAwareness(),
            GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN),
            cp.X, cp.Y, pp.X, pp.Y, string.Join(",", Monitors().ToArray()));
    }

    static string Move(int x, int y)
    {
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN), vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN), vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        // 褰掍竴鍖栵細铏氭嫙妗岄潰鐗╃悊鍍忕礌 -> 0..65535
        int nx = (int)Math.Round((x - vx) * 65535.0 / Math.Max(1, vw - 1));
        int ny = (int)Math.Round((y - vy) * 65535.0 / Math.Max(1, vh - 1));
        if (nx < 0) nx = 0; if (nx > 65535) nx = 65535;
        if (ny < 0) ny = 0; if (ny > 65535) ny = 65535;
        var inp = new INPUT[1];
        inp[0].type = INPUT_MOUSE;
        inp[0].mi.dx = nx; inp[0].mi.dy = ny;
        inp[0].mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
        uint sent = SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
        Thread.Sleep(30);
        POINT cp = new POINT(), pp = new POINT();
        GetCursorPos(out cp); GetPhysicalCursorPos(out pp);
        int backX = (int)Math.Round(nx * (vw - 1) / 65535.0) + vx;
        int backY = (int)Math.Round(ny * (vh - 1) / 65535.0) + vy;
        return string.Format("{{\"target\":[{0},{1}],\"norm\":[{2},{3}],\"sent\":{4},\"inverse\":[{5},{6}],\"cursor\":[{7},{8}],\"physical\":[{9},{10}],\"dx\":{11},\"dy\":{12}}}",
            x, y, nx, ny, sent, backX, backY, cp.X, cp.Y, pp.X, pp.Y, pp.X - x, pp.Y - y);
    }

    static void RandTest(string countArg)
    {
        int n = int.Parse(countArg);
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN), vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN), vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        var rnd = new Random(20261212);
        var sb = new StringBuilder("{\"roundtrip\":[");
        double sum = 0; int max = 0;
        for (int i = 0; i < n; i++)
        {
            int x = vx + rnd.Next(0, vw), y = vy + rnd.Next(0, vh);
            int nx = (int)Math.Round((x - vx) * 65535.0 / Math.Max(1, vw - 1));
            int ny = (int)Math.Round((y - vy) * 65535.0 / Math.Max(1, vh - 1));
            var inp = new INPUT[1]; inp[0].type = INPUT_MOUSE;
            inp[0].mi.dx = nx; inp[0].mi.dy = ny;
            inp[0].mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
            SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
            Thread.Sleep(8);
            POINT pp; GetPhysicalCursorPos(out pp);
            int dx = pp.X - x, dy = pp.Y - y;
            int err = Math.Max(Math.Abs(dx), Math.Abs(dy));
            sum += err; if (err > max) max = err;
            if (i > 0) sb.Append(",");
            sb.AppendFormat("{{\"t\":[{0},{1}],\"p\":[{2},{3}],\"err\":{4}}}", x, y, pp.X, pp.Y, err);
        }
        sb.AppendFormat("],\"n\":{0},\"meanErr\":{1},\"maxErr\":{2},\"virtualScreen\":[{3},{4},{5},{6}]}}",
            n, Math.Round(sum / n, 3), max, vx, vy, vw, vh);
        Console.WriteLine(sb.ToString());
    }

    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);

    // Foreground from a PM-aware process: TOPMOST + physical click on the window centre.
    static string FocusWin(long hwnd)
    {
        IntPtr h = new IntPtr(hwnd);
        RECT r; GetWindowRect(h, out r);
        int cx = (r.Left + r.Right) / 2, cy = (r.Top + r.Bottom) / 2;
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN), vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN), vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        int nx = (int)Math.Round((cx - vx) * 65535.0 / Math.Max(1, vw - 1));
        int ny = (int)Math.Round((cy - vy) * 65535.0 / Math.Max(1, vh - 1));
        SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
        var inp = new INPUT[3];
        inp[0].type = INPUT_MOUSE; inp[0].mi.dx = nx; inp[0].mi.dy = ny;
        inp[0].mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
        inp[1].type = INPUT_MOUSE; inp[1].mi.dwFlags = 0x0002;
        inp[2].type = INPUT_MOUSE; inp[2].mi.dwFlags = 0x0004;
        SendInput(3, inp, Marshal.SizeOf(typeof(INPUT)));
        Thread.Sleep(120);
        SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
        Thread.Sleep(60);
        IntPtr fg = GetForegroundWindow();
        RECT fr; GetWindowRect(fg, out fr);
        return string.Format("{{\"target\":{0},\"clickAt\":[{1},{2}],\"rect\":[{3},{4},{5},{6}],\"foreground\":{7},\"ok\":{8},\"fgRect\":[{9},{10},{11},{12}]}}",
            hwnd, cx, cy, r.Left, r.Top, r.Right, r.Bottom, fg.ToInt64(), (fg == h ? "true" : "false"), fr.Left, fr.Top, fr.Right, fr.Bottom);
    }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);

    // DPI_AWARENESS_CONTEXT_UNAWARE = -1 : read GetCursorPos in the virtualized (logical) space
    // from a PMv2 process (thread-level override), to separate logical vs physical coordinates.
    static string Logical()
    {
        IntPtr prev = GetThreadDpiAwarenessContext();
        SetThreadDpiAwarenessContext(new IntPtr(-1));
        POINT p; GetCursorPos(out p);
        POINT pp; GetPhysicalCursorPos(out pp);
        SetThreadDpiAwarenessContext(prev);
        return string.Format("{{\"logical\":[{0},{1}],\"physical\":[{2},{3}]}}", p.X, p.Y, pp.X, pp.Y);
    }

    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr hwnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr data);
    delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr data);

    static string Windows()
    {
        var sb = new StringBuilder("{\"windows\":[");
        var first = true;
        EnumWindows(delegate(IntPtr h, IntPtr d)
        {
            if (!IsWindowVisible(h)) return true;
            var t = new StringBuilder(256); GetWindowTextW(h, t, 256);
            if (t.Length == 0) return true;
            RECT r; GetWindowRect(h, out r);
            if (!first) sb.Append(","); first = false;
            uint pid; GetWindowThreadProcessId(h, out pid);
            sb.AppendFormat("{{\"hwnd\":{0},\"pid\":{1},\"title\":\"{2}\",\"rect\":[{3},{4},{5},{6}],\"dpi\":{7}}}",
                h.ToInt64(), pid, t.ToString().Replace("\\", "\\\\").Replace("\"", "\\\""), r.Left, r.Top, r.Right, r.Bottom, GetDpiForWindow(h));
            return true;
        }, IntPtr.Zero);
        sb.AppendFormat("],\"foreground\":{0},\"foregroundDpi\":{1}}}", GetForegroundWindow().ToInt64(), GetDpiForWindow(GetForegroundWindow()));
        return sb.ToString();
    }

    static string Dpi(string arg)
    {
        long h = arg == "fg" ? GetForegroundWindow().ToInt64() : long.Parse(arg);
        RECT r; GetWindowRect(new IntPtr(h), out r);
        uint d = GetDpiForWindow(new IntPtr(h));
        return string.Format("{{\"hwnd\":{0},\"dpi\":{1},\"scale\":{2},\"rect\":[{3},{4},{5},{6}],\"windowDpiAwareness\":{7}}}",
            h, d, Math.Round(d * 100.0 / 96.0, 2), r.Left, r.Top, r.Right, r.Bottom, GetAwarenessFromDpiAwarenessContext(GetThreadDpiAwarenessContext()));
    }

    static void WatchFg(string path, int intervalMs, int durationMs)
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        using (var w = new System.IO.StreamWriter(path, false, System.Text.Encoding.UTF8))
        {
            while (sw.ElapsedMilliseconds < durationMs)
            {
                w.WriteLine(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + " " + GetForegroundWindow().ToInt64());
                w.Flush();
                System.Threading.Thread.Sleep(intervalMs);
            }
        }
    }
    static int Main(string[] args)
    {
        // request PMv2; report whether it actually took effect
        bool v2 = SetProcessDpiAwarenessContext(new IntPtr(-4));
        if (args.Length == 0) { Console.WriteLine("usage: geo info | geo move x y | geo roundtrip n | geo windows | geo dpi <hwnd|fg> (v2set=" + v2 + ")"); return 2; }
        if (args[0] == "info") { Console.WriteLine(Env()); return 0; }
        if (args[0] == "windows") { Console.WriteLine(Windows()); return 0; }
        if (args[0] == "dpi" && args.Length >= 2) { Console.WriteLine(Dpi(args[1])); return 0; }
        if (args[0] == "procaware" && args.Length >= 2) {
            IntPtr h = OpenProcess(0x0400, false, uint.Parse(args[1]));
            int v = -1; int hr = h == IntPtr.Zero ? -1 : GetProcessDpiAwareness(h, out v);
            Console.WriteLine(string.Format("{{\"pid\":{0},\"open\":{1},\"hr\":{2},\"awareness\":{3},\"name\":\"{4}\"}}", args[1], h == IntPtr.Zero ? "false" : "true", hr, v, v >= 0 ? A(v) : "unknown"));
            return 0;
        }
        if (args[0] == "logical") { Console.WriteLine(Logical()); return 0; }
        if (args[0] == "focus" && args.Length >= 2) { Console.WriteLine(FocusWin(long.Parse(args[1]))); return 0; }
        if (args[0] == "move" && args.Length >= 3) { Console.WriteLine(Move(int.Parse(args[1]), int.Parse(args[2]))); return 0; }
        if (args[0] == "roundtrip" && args.Length >= 2) { RandTest(args[1]); return 0; }
        if (args[0] == "watchfg" && args.Length >= 4) { WatchFg(args[1], int.Parse(args[2]), int.Parse(args[3])); return 0; }
        Console.WriteLine("bad args"); return 2;
    }
}
