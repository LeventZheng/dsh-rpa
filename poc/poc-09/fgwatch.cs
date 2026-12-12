// POC-09 前台窗口监视（实验代码）。前台窗口一旦不是目标窗口：写一行 CHANGED <elapsedMs> <newHwnd> 并退出。
// 用法: fgwatch.exe <expectedHwnd> <outFile>
using System;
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
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed.TotalMilliseconds < 3600000)
        {
            var cur = GetForegroundWindow();
            if (cur != target)
            {
                File.AppendAllText(outFile, "CHANGED " + sw.Elapsed.TotalMilliseconds.ToString("F0", CultureInfo.InvariantCulture) + " " + cur.ToInt64() + Environment.NewLine);
                return 0;
            }
            Thread.Sleep(100);
        }
        return 0;
    }
}
