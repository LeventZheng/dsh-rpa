// POC-09 注入器（实验代码，非生产）。用 SendInput 精确发送预定义事件序列，并回报插入计数。
// 用法: inject.exe <plan.txt> <expectedHwnd>
// plan 行: "delayMs type args..."   type: KEY vk scan up:0/1 | MOVEPX x y | CLICK 0/1 | WHEEL delta
// 输出: RESULT requested=N accepted=N per=KEYDOWN:n,KEYUP:n,... aborted=0/1 reason=... elapsedMs=... hz=...
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

static class Injector
{
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct HARDWAREINPUT { public uint uMsg; public ushort wParamL, wParamH; }
    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public InputUnion U; }

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_SCANCODE = 0x0008;
    const uint MOUSEEVENTF_MOVE = 0x0001, MOUSEEVENTF_ABSOLUTE = 0x8000, MOUSEEVENTF_VIRTUALDESK = 0x4000;
    const uint MOUSEEVENTF_LEFTDOWN = 0x0002, MOUSEEVENTF_LEFTUP = 0x0004, MOUSEEVENTF_WHEEL = 0x0800;

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int idx);
    [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int idx, uint dpi);

    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }    static int SM_XVIRTUALSCREEN = 76, SM_YVIRTUALSCREEN = 77, SM_CXVIRTUALSCREEN = 78, SM_CYVIRTUALSCREEN = 79;

    static INPUT Key(ushort vk, ushort scan, bool up)
    {
        var i = new INPUT { type = INPUT_KEYBOARD };
        i.U.ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = (uint)(up ? KEYEVENTF_KEYUP : 0) };
        return i;
    }
    static INPUT Move(int x, int y)
    {
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN), vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = GetSystemMetrics(SM_CXVIRTUALSCREEN), vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
        int nx = (int)Math.Round((x - vx) * 65535.0 / Math.Max(1, vw - 1));
        int ny = (int)Math.Round((y - vy) * 65535.0 / Math.Max(1, vh - 1));
        var i = new INPUT { type = INPUT_MOUSE };
        i.U.mi = new MOUSEINPUT { dx = nx, dy = ny, dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK };
        return i;
    }
    static INPUT Click(bool up)
    {
        var i = new INPUT { type = INPUT_MOUSE };
        i.U.mi = new MOUSEINPUT { dwFlags = up ? MOUSEEVENTF_LEFTUP : MOUSEEVENTF_LEFTDOWN };
        return i;
    }
    static INPUT Wheel(int delta)
    {
        var i = new INPUT { type = INPUT_MOUSE };
        i.U.mi = new MOUSEINPUT { mouseData = unchecked((uint)delta), dwFlags = MOUSEEVENTF_WHEEL };
        return i;
    }

    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idA, uint idB, bool f);
    static bool ForceForeground(IntPtr hwnd)
    {
        uint fgPid; uint fgTid = GetWindowThreadProcessId(GetForegroundWindow(), out fgPid);
        uint me = GetCurrentThreadId();
        AttachThreadInput(me, fgTid, true);
        ShowWindow(hwnd, 9);
        bool ok = SetForegroundWindow(hwnd);
        SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002);
        AttachThreadInput(me, fgTid, false);
        System.Threading.Thread.Sleep(120);
        return ok || GetForegroundWindow() == hwnd;
    }
    static bool FocusEnsure(IntPtr hwnd)
    {
        ShowWindow(hwnd, 9);
        SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x40 | 0x10);
        SetForegroundWindow(hwnd);
        System.Threading.Thread.Sleep(200);
        if (GetForegroundWindow() == hwnd) return true;
        RECT rc;
        if (!GetClientRect(hwnd, out rc)) return false;
        POINT pt;
        pt.x = rc.right / 2;
        pt.y = rc.bottom / 3;
        ClientToScreen(hwnd, ref pt);
        SetCursorPos(pt.x, pt.y);
        System.Threading.Thread.Sleep(100);
        mouse_event(0x0002, 0, 0, 0, IntPtr.Zero);
        System.Threading.Thread.Sleep(80);
        mouse_event(0x0004, 0, 0, 0, IntPtr.Zero);
        System.Threading.Thread.Sleep(400);
        return GetForegroundWindow() == hwnd;
    }

    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    static void InjectFallback(ref INPUT i, string kind)
    {
        if (kind == "KEY")
        {
            bool up = i.U.ki.dwFlags == 0x0002;
            keybd_event((byte)i.U.ki.wVk, (byte)i.U.ki.wScan, up ? 0x0002u : 0u, UIntPtr.Zero);
        }
        else
        {
            mouse_event(i.U.mi.dwFlags, (uint)i.U.mi.dx, (uint)i.U.mi.dy, i.U.mi.mouseData, IntPtr.Zero);
        }
    }

    static string HeldKeys()
    {
        var sb = new StringBuilder();
        int n = 0;
        for (int vk = 8; vk < 255; vk++)
        {
            if ((GetAsyncKeyState(vk) & 0x8000) != 0) { if (n++ > 0) sb.Append(","); sb.Append(vk); }
        }
        return sb.ToString();
    }

    static void Bump(Dictionary<string, int> counts, string k)
    {
        int v = 0;
        counts.TryGetValue(k, out v);
        counts[k] = v + 1;
    }

    static int Main(string[] args)
    {
        if (args.Length < 2) { Console.WriteLine("RESULT requested=0 accepted=0 aborted=1 reason=usage"); return 2; }
        var plan = File.ReadAllLines(args[0], Encoding.UTF8);
        var hwnd = new IntPtr(long.Parse(args[1], CultureInfo.InvariantCulture));
        var counts = new Dictionary<string, int>();

        string preheld = HeldKeys();
        if (!FocusEnsure(hwnd)) { Console.WriteLine("RESULT requested=0 accepted=0 aborted=1 reason=foreground-mismatch preheld=" + preheld); return 3; }

        int requested = 0, accepted = 0;
        string reason = "";
        var sw = Stopwatch.StartNew();
        double nextDue = 0;
        var inputs = new INPUT[1];
        foreach (var raw in plan)
        {
            var line = raw.Trim();
            if (line.Length == 0) continue;
            var p = line.Split(' ');
            nextDue += double.Parse(p[0], CultureInfo.InvariantCulture);
            // 精确 pacing：忙等
            while (true)
            {
                double remaining = nextDue - sw.Elapsed.TotalMilliseconds;
                if (remaining <= 0) break;
                if (remaining > 6) System.Threading.Thread.Sleep(1); else System.Threading.Thread.SpinWait(120);
            }
            if (GetAsyncKeyState(0x1B) < 0) { reason = "esc-emergency-stop"; break; }
            if ((requested % 200) == 0 && GetForegroundWindow() != hwnd) { reason = "target-window-changed"; break; }

            string kind = p[1];
            switch (kind)
            {
                case "KEY":
                    {
                        bool up = p[4] == "1";
                        inputs[0] = Key(ushort.Parse(p[2]), ushort.Parse(p[3]), up);
                        Bump(counts, up ? "KEYUP" : "KEYDOWN");
                        break;
                    }
                case "MOVEPX": inputs[0] = Move(int.Parse(p[2]), int.Parse(p[3])); Bump(counts, "MOVE"); break;
                case "CLICK": { bool up = p[2] == "1"; inputs[0] = Click(up); Bump(counts, up ? "MOUSEUP" : "MOUSEDOWN"); break; }
                case "WHEEL": inputs[0] = Wheel(int.Parse(p[2])); Bump(counts, "WHEEL"); break;
                default: continue;
            }
            requested++;
            if (Environment.GetEnvironmentVariable("POC09_API") == "kbd") { InjectFallback(ref inputs[0], kind); accepted++; }
            else if (Environment.GetEnvironmentVariable("POC09_APIMS") == "1")
            {
                long t0 = Stopwatch.GetTimestamp();
                int ok = (int)SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
                double api = (Stopwatch.GetTimestamp() - t0) * 1000.0 / Stopwatch.Frequency;
                Console.Error.WriteLine("API " + requested + " " + api.ToString("F3", CultureInfo.InvariantCulture));
                accepted += ok;
            }
            else accepted += (int)SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT)));
            if (Environment.GetEnvironmentVariable("POC09_TRACE") == "1") Console.Error.WriteLine("EVT " + requested + " " + sw.Elapsed.TotalMilliseconds.ToString("F1"));
        }
        sw.Stop();
        string postheld = HeldKeys();
        var per = new StringBuilder();
        foreach (var kv in counts) per.Append(kv.Key).Append(':').Append(kv.Value).Append(',');
        Console.WriteLine(string.Format(CultureInfo.InvariantCulture,
            "RESULT requested={0} accepted={1} per={2} aborted={3} reason={4} elapsedMs={5:F1} hz={6:F2}",
            requested, accepted, per.ToString().TrimEnd(','), reason.Length == 0 ? 0 : 1, reason.Length == 0 ? "none" : reason,
            sw.Elapsed.TotalMilliseconds, requested / Math.Max(0.001, sw.Elapsed.TotalSeconds)));
        return reason.Length == 0 ? 0 : 4;
    }
}









