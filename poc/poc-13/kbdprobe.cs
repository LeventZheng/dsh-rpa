// EXPERIMENT - POC-13 throwaway tool. Not production.
// kbdprobe.exe: reports keyboard facts and probes ToUnicodeEx semantics/perf.
// csc 4.0.30319 (C# 5). ASCII only.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class KbdProbe
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint threadId);
    [DllImport("user32.dll")] static extern int GetKeyboardLayoutList(int n, IntPtr[] list);
    [DllImport("user32.dll")] static extern bool GetKeyboardState(byte[] state);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ToUnicodeEx(uint vk, uint scan, byte[] state, StringBuilder buf, int cc, uint flags, IntPtr hkl);
    [DllImport("user32.dll")] static extern uint MapVirtualKeyEx(uint code, uint mapType, IntPtr hkl);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetThreadDpiAwarenessContext();
    [DllImport("user32.dll")] static extern int GetAwarenessFromDpiAwarenessContext(IntPtr ctx);
    [DllImport("shcore.dll")] static extern int GetProcessDpiAwareness(IntPtr p, out int v);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();

    const uint MAPVK_VK_TO_VSC = 0, MAPVK_VSC_TO_VK = 1, MAPVK_VK_TO_VSC_EX = 4;

    static uint Hash(byte[] b)
    {
        uint h = 2166136261;
        for (int i = 0; i < b.Length; i++) { h ^= b[i]; h *= 16777619; }
        return h;
    }

    static string Hex(StringBuilder sb)
    {
        var o = new StringBuilder();
        for (int i = 0; i < sb.Length; i++) o.Append(((int)sb[i]).ToString("X4"));
        return o.ToString();
    }

    static string LayoutName(IntPtr hkl)
    {
        int lang = (int)(hkl.ToInt64() & 0xFFFF);
        try { return CultureInfo.GetCultureInfo(lang).Name; } catch { return "lang:" + lang; }
    }

    static string Layouts()
    {
        int n = GetKeyboardLayoutList(0, null);
        var arr = new IntPtr[n];
        GetKeyboardLayoutList(n, arr);
        var sb = new StringBuilder("[");
        for (int i = 0; i < arr.Length; i++)
        {
            if (i > 0) sb.Append(",");
            sb.AppendFormat("{{\"hkl\":{0},\"name\":\"{1}\"}}", arr[i].ToInt64(), LayoutName(arr[i]));
        }
        sb.Append("]");
        return sb.ToString();
    }

    static string Env()
    {
        IntPtr fg = GetForegroundWindow();
        uint pid; uint tid = GetWindowThreadProcessId(fg, out pid);
        IntPtr fgHkl = tid != 0 ? GetKeyboardLayout(tid) : IntPtr.Zero;
        IntPtr myHkl = GetKeyboardLayout(0);
        int pa = -1; GetProcessDpiAwareness(GetCurrentProcess(), out pa);
        return string.Format(
            "{{\"tool\":\"kbdprobe\",\"processDpiAwareness\":{0},\"threadAwareness\":{1},\"layouts\":{2}," +
            "\"myThreadHkl\":{3},\"myThreadLayout\":\"{4}\",\"foreground\":{{\"hwnd\":{5},\"pid\":{6},\"tid\":{7},\"hkl\":{8},\"layout\":\"{9}\",\"dpi\":{10}}}}}",
            pa, GetAwarenessFromDpiAwarenessContext(GetThreadDpiAwarenessContext()), Layouts(),
            myHkl.ToInt64(), LayoutName(myHkl), fg.ToInt64(), pid, tid, fgHkl.ToInt64(), LayoutName(fgHkl), GetDpiForWindow(fg));
    }

    static byte[] MakeState(string mods)
    {
        var st = new byte[256];
        GetKeyboardState(st);
        // 清零锁键/修饰位，避免真实状态污染实验
        st[0x14] = 0; st[0x90] = 0; st[0x91] = 0; st[0xA0] = 0; st[0xA1] = 0; st[0xA2] = 0; st[0xA3] = 0; st[0xA4] = 0; st[0xA5] = 0;
        if (mods != null)
        {
            string[] m = mods.Split(',');
            for (int i = 0; i < m.Length; i++)
            {
                string s = m[i].Trim().ToLowerInvariant();
                if (s == "shift") { st[0x10] = 0x80; st[0xA0] = 0x80; }
                else if (s == "ctrl") { st[0x11] = 0x80; st[0xA2] = 0x80; }
                else if (s == "alt") { st[0x12] = 0x80; st[0xA4] = 0x80; }
                else if (s == "caps") st[0x14] = 0x01;
                else if (s == "numlock") st[0x90] = 0x01;
                else if (s == "ctrl2") { st[0x11] = 0x80; st[0xA3] = 0x80; }
                else if (s != "")
                {
                    int vk;
                    if (s.StartsWith("vk")) vk = Convert.ToInt32(s.Substring(2), 16);
                    else continue;
                    st[vk] = 0x80;
                }
            }
        }
        return st;
    }

    static string Probe(uint vk, uint scan, uint flags, string mods, IntPtr hkl, out bool dead, out string ch, out bool changed, out uint before, out uint after)
    {
        var st = MakeState(mods);
        var buf = new StringBuilder(8);
        before = Hash(st);
        int ret = ToUnicodeEx(vk, scan, st, buf, 8, flags, hkl);
        after = Hash(st);
        changed = before != after;
        dead = ret < 0;
        ch = safeHr(buf, ret);
        return string.Format("{{\"vk\":{0},\"scan\":{1},\"flags\":{2},\"layout\":\"{3}\",\"ret\":{4},\"dead\":{5},\"char\":\"{6}\",\"chText\":\"{7}\",\"stateChanged\":{8},\"stateBefore\":{9},\"stateAfter\":{10}}}",
            vk, scan, flags, LayoutName(hkl), ret, dead ? "true" : "false", safeHex(buf), ch, changed ? "true" : "false", before, after);
    }

    static string safeHex(StringBuilder sb)
    {
        var o = new StringBuilder();
        for (int i = 0; i < sb.Length; i++) o.Append(((int)sb[i]).ToString("X4"));
        return o.ToString();
    }

    static string safeHr(StringBuilder sb, int ret)
    {
        var o = new StringBuilder();
        for (int i = 0; i < sb.Length; i++)
        {
            char c = sb[i];
            if (c < 0x20 || c > 0x7E) o.Append("\\u" + ((int)c).ToString("X4"));
            else if (c == '"' || c == '\\') o.Append("\\").Append(c);
            else o.Append(c);
        }
        return o.ToString();
    }

    static IntPtr LayoutFor(string which)
    {
        if (which == null || which == "fg")
        {
            IntPtr fg = GetForegroundWindow();
            uint pid; uint tid = GetWindowThreadProcessId(fg, out pid);
            return tid != 0 ? GetKeyboardLayout(tid) : GetKeyboardLayout(0);
        }
        if (which == "mine") return GetKeyboardLayout(0);
        return new IntPtr(Convert.ToInt64(which, 16));
    }

    // vk:scan pairs for the POC matrix
    static readonly uint[,] MATRIX = new uint[,] {
        {0x41,0x00},{0x53,0x00},{0x44,0x00},{0x31,0x00},{0x39,0x00},
        {0xBA,0x00},{0xBB,0x00},{0xBC,0x00},{0xBD,0x00},{0xBE,0x00},{0xBF,0x00},{0xDE,0x00},{0xC0,0x00},{0xDB,0x00},{0xDC,0x00},{0xDD,0x00},
        {0x20,0x00},{0x0D,0x00},{0x09,0x00},{0x08,0x00},{0x1B,0x00},{0x2E,0x00},
        {0x70,0x00},{0x7B,0x00},{0x25,0x00},{0x27,0x00},{0x24,0x00},{0x23,0x00},
        {0x30,0x00},{0x60,0x00},{0x69,0x00},{0x6A,0x00},{0x6B,0x00},{0x6F,0x00},
        {0xA0,0x00},{0xA1,0x00},{0xA2,0x00},{0xA3,0x00},{0xA4,0x00},{0xA5,0x00},
        {0x5B,0x00},{0x5C,0x00},{0x5D,0x00},{0x5F,0x00},{0xAD,0x00},{0xAE,0x00},{0xAF,0x00},{0xB0,0x00},
        {0xE5,0x00},{0x14,0x00},{0x90,0x00},{0x13,0x00},{0x2C,0x00}
    };

    static string Matrix(uint flags, string mods, string which)
    {
        IntPtr hkl = LayoutFor(which);
        var sb = new StringBuilder("{\"flags\":" + flags + ",\"mods\":\"" + (mods == null ? "" : mods) + "\",\"layout\":\"" + LayoutName(hkl) + "\",\"rows\":[");
        bool first = true; int changed = 0; int deadCount = 0; int noneCount = 0;
        for (int i = 0; i < MATRIX.GetLength(0); i++)
        {
            uint vk = MATRIX[i, 0];
            uint scan = MatrixScan(vk, hkl);
            bool dead; string ch; bool c; uint b, a;
            string row = Probe(vk, scan, flags, mods, hkl, out dead, out ch, out c, out b, out a);
            if (c) changed++;
            if (dead) deadCount++;
            if (ch.Length == 0) noneCount++;
            if (!first) sb.Append(","); first = false;
            sb.Append(row);
        }
        sb.AppendFormat("],\"count\":{0},\"stateChangedCount\":{1},\"deadCount\":{2},\"noCharCount\":{3}}}", MATRIX.GetLength(0), changed, deadCount, noneCount);
        return sb.ToString();
    }

    // scan code from the actual layout (VK_TO_VSC); for extended keys returns |0xE000
    static uint MatrixScan(uint vk, IntPtr hkl)
    {
        return MapVirtualKeyEx(vk, MAPVK_VK_TO_VSC_EX, hkl);
    }

    static string Perf(int n, uint vk, uint scan, uint flags, string mods, string which)
    {
        IntPtr hkl = LayoutFor(which);
        var st = MakeState(mods);
        var buf = new StringBuilder(8);
        var samples = new double[n];
        var sw = new Stopwatch();
        for (int i = 0; i < n; i++)
        {
            sw.Reset(); sw.Start();
            ToUnicodeEx(vk, scan, st, buf, 8, flags, hkl);
            sw.Stop();
            samples[i] = sw.Elapsed.TotalMilliseconds * 1000.0;
        }
        Array.Sort(samples);
        return string.Format("{{\"n\":{0},\"vk\":{1},\"scan\":{2},\"flags\":{3},\"runtime\":\"netfx-{4}\",\"unit\":\"us\"," +
            "\"p50\":{5},\"p95\":{6},\"p99\":{7},\"max\":{8},\"mean\":{9}}}",
            n, vk, scan, flags, Environment.Version.ToString(),
            Math.Round(samples[n / 2], 3), Math.Round(samples[(int)(n * 0.95)], 3), Math.Round(samples[(int)(n * 0.99)], 3),
            Math.Round(samples[n - 1], 3), Math.Round(Avg(samples), 3));
    }

    static double Avg(double[] a) { double s = 0; for (int i = 0; i < a.Length; i++) s += a[i]; return s / a.Length; }

    static string Map(uint vk, string which)
    {
        IntPtr hkl = LayoutFor(which);
        uint vsc = MapVirtualKeyEx(vk, MAPVK_VK_TO_VSC_EX, hkl);
        uint vscPlain = MapVirtualKeyEx(vk, MAPVK_VK_TO_VSC, hkl);
        return string.Format("{{\"vk\":{0},\"layout\":\"{1}\",\"vscEx\":{2},\"vscExHex\":\"{3}\",\"vscPlain\":{4},\"vscPlainHex\":\"{5}\",\"extended\":{6}}}",
            vk, LayoutName(hkl), vsc, vsc.ToString("X4"), vscPlain, vscPlain.ToString("X4"), (vsc >= 0xE000) ? "true" : "false");
    }

    static int Main(string[] args)
    {
        if (args.Length == 0) { Console.WriteLine("usage: env | matrix <flags> <mods|-> <hkl|fg|mine> | char <vk> <scan> <flags> <mods|-> <hkl> | perf <n> <vk> <scan> <flags> <mods|-> <hkl> | map <vk> <hkl>"); return 2; }
        try
        {
            switch (args[0])
            {
                case "env": Console.WriteLine(Env()); return 0;
                case "matrix":
                    Console.WriteLine(Matrix(uint.Parse(args[1]), args[2] == "-" ? null : args[2], args.Length > 3 ? args[3] : "fg")); return 0;
                case "char":
                    {
                        bool dead; string ch; bool c; uint b, a;
                        Console.WriteLine(Probe(uint.Parse(args[1]), uint.Parse(args[2]), uint.Parse(args[3]), args[4] == "-" ? null : args[4], LayoutFor(args.Length > 5 ? args[5] : "fg"), out dead, out ch, out c, out b, out a));
                        return 0;
                    }
                case "perf":
                    Console.WriteLine(Perf(int.Parse(args[1]), uint.Parse(args[2]), uint.Parse(args[3]), uint.Parse(args[4]), args[5] == "-" ? null : args[5], args.Length > 6 ? args[6] : "fg")); return 0;
                case "map": Console.WriteLine(Map(uint.Parse(args[1]), args.Length > 2 ? args[2] : "fg")); return 0;
            }
            Console.WriteLine("bad args"); return 2;
        }
        catch (Exception e) { Console.WriteLine("ERR " + e.Message); return 1; }
    }
}
