// POC-09 前台窗口监视（实验代码）。
// 用法: fgwatch.exe <expectedHwnd> <outFile> [<allowedHwnd,...> | *]
// 严格模式（缺省 / 允许列表）：前台既不是目标窗口也不在允许列表 → 写 "CHANGED <elapsedMs> <newHwnd>" 并退出。
// 宽容模式（第三个参数为 *）：只把窗口切换记为 "SWITCH <elapsedMs> <hwnd>" 继续监视，不退出。
// 宽容模式用于 Phase B 物理输入采集：操作者读实验指令必须切到 DSH 窗口，严格模式会在读指令时误停。
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

static class FgWatch
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

    static int Main(string[] args)
    {
        if (args.Length < 2) return 2;
        var target = new IntPtr(long.Parse(args[0], CultureInfo.InvariantCulture));
        var outFile = args[1];
        var lenient = args.Length >= 3 && args[2].Trim() == "*";
        var allowed = new List<IntPtr>();
        if (args.Length >= 3 && !lenient)
        {
            var parts = args[2].Split(',');
            for (int i = 0; i < parts.Length; i++)
            {
                var s = parts[i].Trim();
                if (s.Length > 0) allowed.Add(new IntPtr(long.Parse(s, CultureInfo.InvariantCulture)));
            }
        }
        var last = target;
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed.TotalMilliseconds < 3600000)
        {
            var cur = GetForegroundWindow();
            if (lenient)
            {
                if (cur != last && cur != target)
                {
                    File.AppendAllText(outFile, "SWITCH " + sw.Elapsed.TotalMilliseconds.ToString("F0", CultureInfo.InvariantCulture) + " " + cur.ToInt64() + Environment.NewLine);
                }
                last = cur;
            }
            else if (cur != target && !allowed.Contains(cur))
            {
                File.AppendAllText(outFile, "CHANGED " + sw.Elapsed.TotalMilliseconds.ToString("F0", CultureInfo.InvariantCulture) + " " + cur.ToInt64() + Environment.NewLine);
                return 0;
            }
            Thread.Sleep(100);
        }
        return 0;
    }
}
