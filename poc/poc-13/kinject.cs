// EXPERIMENT - POC-13 throwaway tool. Not production.
// kinject.exe <hwnd> <token,...>
// tokens: d:<vk>:<scan> keydown | u:<vk>:<scan> keyup | s:<vk>:<scan> scancode-down | S:<vk>:<scan> scancode-up | w:<ms>
// scan >= 0xE000 -> strip prefix and set KEYEVENTF_EXTENDEDKEY (extended flag provenance probe).
// Output single JSON line: focus/sent/accepted/per.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

static class KInject
{
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct HARDWAREINPUT { public uint uMsg; public ushort wParamL, wParamH; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion U; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x, y; }

    [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern void mouse_event(uint f, uint dx, uint dy, uint d, IntPtr e);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();

    const uint INPUT_KEYBOARD = 1, KEYEVENTF_EXTENDEDKEY = 0x0001, KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_SCANCODE = 0x0008;

    static bool FocusEnsure(IntPtr hwnd)
    {
        ShowWindow(hwnd, 9);
        SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x40 | 0x10);
        uint fgPid; uint fgTid = GetWindowThreadProcessId(GetForegroundWindow(), out fgPid);
        uint me = GetCurrentThreadId();
        AttachThreadInput(me, fgTid, true);
        SetForegroundWindow(hwnd);
        SetWindowPos(hwnd, new IntPtr(-1), 0, 0, 0, 0, 0x1 | 0x2);
        AttachThreadInput(me, fgTid, false);
        System.Threading.Thread.Sleep(250);
        if (GetForegroundWindow() == hwnd) return true;
        RECT rc;
        if (!GetClientRect(hwnd, out rc)) return false;
        POINT pt;
        pt.x = rc.right / 2; pt.y = rc.bottom / 3;
        ClientToScreen(hwnd, ref pt);
        SetCursorPos(pt.x, pt.y);
        System.Threading.Thread.Sleep(100);
        mouse_event(0x0002, 0, 0, 0, IntPtr.Zero);
        System.Threading.Thread.Sleep(80);
        mouse_event(0x0004, 0, 0, 0, IntPtr.Zero);
        System.Threading.Thread.Sleep(350);
        return GetForegroundWindow() == hwnd;
    }

    static INPUT Key(ushort vk, ushort scan, uint flags)
    {
        var i = new INPUT();
        i.type = INPUT_KEYBOARD;
        i.U.ki.wVk = vk;
        i.U.ki.wScan = scan;
        i.U.ki.dwFlags = flags;
        return i;
    }

    static int Main(string[] args)
    {
        if (args.Length < 2) { Console.WriteLine("{\"error\":\"usage\"}"); return 2; }
        IntPtr hwnd = new IntPtr(long.Parse(args[1], CultureInfo.InvariantCulture));
        bool focused = FocusEnsure(hwnd);
        int sent = 0, accepted = 0, aborted = 0, down = 0, up = 0, fgMismatch = 0;
        string reason = "";
        var sw = Stopwatch.StartNew();
        foreach (string raw in args[0].Split(','))
        {
            string tok = raw.Trim();
            if (tok.Length == 0) continue;
            if (!focused) { aborted = 1; reason = "focus"; break; }
            string[] p = tok.Split(':');
            if (p[0] == "w") { System.Threading.Thread.Sleep(int.Parse(p[1])); continue; }
            if (p.Length < 3) { aborted = 1; reason = "bad-token:" + tok; break; }
            ushort vk = ushort.Parse(p[1]);
            uint rawScan = uint.Parse(p[2]);
            uint flags = 0;
            ushort scan = (ushort)(rawScan & 0xFF);
            if ((rawScan & 0xE000) == 0xE000) flags |= KEYEVENTF_EXTENDEDKEY;
            string kind = p[0];
            if (kind == "s" || kind == "S") flags |= KEYEVENTF_SCANCODE;
            if (kind == "u" || kind == "S") { flags |= KEYEVENTF_KEYUP; up++; } else down++;
            if (GetForegroundWindow() != hwnd) { focused = FocusEnsure(hwnd); if (!focused) { aborted = 1; reason = "focus-lost"; break; } }
            var inp = new INPUT[1];
            inp[0] = Key(vk, scan, flags);
            int ok = (int)SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
            sent++; accepted += ok;
            if (ok != 1) { aborted = 1; reason = "sendinput-failed:" + tok; break; }
            if (GetForegroundWindow() != hwnd) { focused = FocusEnsure(hwnd); if (!focused) { aborted = 1; reason = "focus-lost-after-send"; break; } fgMismatch++; }
            System.Threading.Thread.Sleep(50);
        }
        sw.Stop();
        Console.WriteLine(string.Format(
            "{{\"focused\":{0},\"sent\":{1},\"accepted\":{2},\"aborted\":{3},\"reason\":\"{4}\",\"fgMismatch\":{8},\"elapsedMs\":{5},\"per\":{{\"DOWN\":{6},\"UP\":{7}}}}}",
            focused ? "true" : "false", sent, accepted, aborted, reason,
            Math.Round(sw.Elapsed.TotalMilliseconds, 1).ToString(CultureInfo.InvariantCulture), down, up, fgMismatch));
        return aborted == 0 ? 0 : 3;
    }
}
