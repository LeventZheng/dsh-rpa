// EXPERIMENT - POC-13 cross-check: WH_KEYBOARD_LL hook + TextBox in ONE process.
// If the TextBox receives many more characters than the hook logs, the hook path is lossy.
// args: <outfile> <seconds>
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

public class KbProbe : Form
{
    const int WH_KEYBOARD_LL = 13;
    delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int nCode, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr extra; }

    static readonly List<string> log = new List<string>();
    static readonly Stopwatch sw = Stopwatch.StartNew();
    static HookProc proc; static IntPtr hook;
    static TextBox box;
    static string outFile; static int seconds;

    static IntPtr Hook(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            var s = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
            uint msg = (uint)wParam.ToInt64();
            log.Add((sw.ElapsedTicks * 1000 / Stopwatch.Frequency) + " " + msg + " " + s.vkCode + " " + s.scanCode + " " + s.flags + " " + s.time);
        }
        return CallNextHookEx(hook, nCode, wParam, lParam);
    }

    public KbProbe()
    {
        Text = "DSH POC 键盘交叉验证";
        ClientSize = new System.Drawing.Size(760, 320);
        StartPosition = FormStartPosition.CenterScreen;
        box = new TextBox();
        box.Multiline = true;
        box.Dock = DockStyle.Fill;
        box.Font = new System.Drawing.Font("Consolas", 12f);
        Controls.Add(box);
        Show();
        Activate();
        box.Focus();
        proc = Hook;
        hook = SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(null), 0);
        var t = new Timer(); t.Interval = seconds * 1000;
        t.Tick += (a, b) => { Finish(); };
        t.Start();
    }

    static void Finish()
    {
        try { UnhookWindowsHookEx(hook); } catch { }
        var text = box.Text;
        int aCount = 0, bCount = 0;
        foreach (char c in text) { if (c == 'a' || c == 'A') aCount++; if (c == 'b' || c == 'B') bCount++; }
        var hookA = 0; var hookB = 0; var downs = 0;
        foreach (var l in log)
        {
            var p = l.Split(' ');
            if (p[1] == "256" || p[1] == "260") { downs++; if (p[2] == "65") hookA++; if (p[2] == "66") hookB++; }
        }
        var sb = new StringBuilder();
        sb.Append("{\"seconds\":").Append(seconds).Append(",\"hookLines\":").Append(log.Count).Append(",\"hookDowns\":").Append(downs);
        sb.Append(",\"hookADowns\":").Append(hookA).Append(",\"hookBDowns\":").Append(hookB);
        sb.Append(",\"textLength\":").Append(text.Length).Append(",\"textA\":").Append(aCount).Append(",\"textB\":").Append(bCount);
        sb.Append(",\"textPreview\":\"").Append(text.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", "\\n")).Append("\"}");
        File.WriteAllText(outFile, sb.ToString());
        File.WriteAllLines(outFile + ".log", log);
        Application.Exit();
    }

    [STAThread]
    public static void Main(string[] a)
    {
        outFile = a[0]; seconds = int.Parse(a[1]);
        Application.EnableVisualStyles();
        Application.Run(new KbProbe());
    }
}
