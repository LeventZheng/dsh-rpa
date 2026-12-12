using System;
using System.IO;
using System.Text;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

// 剪贴板助手（POC-03 A 阶段）。只输出结构信息与 hash，绝不输出剪贴板正文。
// 用法：
//   clip.exe snapshot            输出 seq / 格式列表 / 是否含文本 / 文本长度+hash
//   clip.exe backup <file>       纯文本备份到文件（无文本则 refuse）
//   clip.exe write  <file>       用文件内容覆盖剪贴板（copy=true 持久化）
//   clip.exe restore <file>      恢复文件内容
//   clip.exe nontext             非文本格式检测（用于拒绝覆盖场景）
//   clip.exe seq                 只输出序列号
//   clip.exe poll <seq> <ms>     轮询序列号是否变化（外部修改检测）
class ClipHelper
{
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetOpenClipboardWindow();

    static string Hash(string s)
    {
        if (s == null) s = "";
        using (SHA256 sha = SHA256.Create())
        {
            byte[] b = sha.ComputeHash(Encoding.UTF8.GetBytes(s));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 4; i++) sb.Append(b[i].ToString("x2"));
            return sb.ToString();
        }
    }

    static string Esc(string s)
    {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        foreach (char c in s)
        {
            if (c == '"' || c == '\\') { sb.Append('\\'); sb.Append(c); }
            else if (c < ' ') sb.Append(' ');
            else sb.Append(c);
        }
        return sb.ToString();
    }

    static bool HasText()
    {
        try { return Clipboard.ContainsText(TextDataFormat.UnicodeText); } catch { return false; }
    }

    static string SnapshotJson()
    {
        string[] fmts = new string[0];
        try { fmts = Clipboard.GetDataObject() == null ? new string[0] : Clipboard.GetDataObject().GetFormats(); } catch { }
        StringBuilder fb = new StringBuilder();
        for (int i = 0; i < fmts.Length; i++)
        {
            if (i > 0) fb.Append(",");
            fb.Append("\"" + Esc(fmts[i]) + "\"");
        }
        bool hasText = HasText();
        int len = -1; string hash = "";
        if (hasText)
        {
            try { string t = Clipboard.GetText(TextDataFormat.UnicodeText); len = t.Length; hash = Hash(t); } catch { }
        }
        return "{\"seq\":" + GetClipboardSequenceNumber()
            + ",\"formats\":[" + fb.ToString() + "]"
            + ",\"hasText\":" + (hasText ? "true" : "false")
            + ",\"textLen\":" + len
            + (hasText ? ",\"textHash\":\"" + hash + "\"" : "")
            + ",\"openWindow\":" + (GetOpenClipboardWindow() == IntPtr.Zero ? "false" : "true")
            + "}";
    }

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            if (args.Length == 0) { Console.WriteLine("{\"error\":\"usage\"}"); return 2; }
            string cmd = args[0];
            if (cmd == "snapshot") { Console.WriteLine(SnapshotJson()); return 0; }
            if (cmd == "seq") { Console.WriteLine("{\"seq\":" + GetClipboardSequenceNumber() + "}"); return 0; }
            if (cmd == "nontext")
            {
                string[] fmts = new string[0];
                try { IDataObject d = Clipboard.GetDataObject(); if (d != null) fmts = d.GetFormats(); } catch { }
                int textFmt = 0;
                bool textOnly = true;
                foreach (string f in fmts)
                {
                    if (f == "Text" || f == "UnicodeText" || f == "OEMText" || f == "Locale") textFmt++;
                    else textOnly = false;
                }
                bool hasText = HasText();
                Console.WriteLine("{\"hasText\":" + (hasText ? "true" : "false") + ",\"formats\":" + fmts.Length
                    + ",\"textFormats\":" + textFmt + ",\"textOnly\":" + (textOnly ? "true" : "false")
                    + ",\"refuse\":" + ((textOnly || fmts.Length == 0) ? "false" : "true") + "}");
                return 0;
            }
            if (cmd == "backup")
            {
                if (args.Length < 2) { Console.WriteLine("{\"error\":\"usage-backup\"}"); return 2; }
                if (!HasText()) { Console.WriteLine("{\"ok\":false,\"reason\":\"no-text\"}"); return 4; }
                string t = Clipboard.GetText(TextDataFormat.UnicodeText);
                File.WriteAllText(args[1], t, new UTF8Encoding(false));
                Console.WriteLine("{\"ok\":true,\"len\":" + t.Length + ",\"hash\":\"" + Hash(t) + "\"}");
                return 0;
            }
            if (cmd == "write" || cmd == "restore")
            {
                if (args.Length < 2) { Console.WriteLine("{\"error\":\"usage-write\"}"); return 2; }
                if (cmd == "restore" && args.Length >= 3)
                {
                    uint expected = uint.Parse(args[2]);
                    uint cur = GetClipboardSequenceNumber();
                    if (cur != expected)
                    {
                        Console.WriteLine("{\"ok\":false,\"refused\":true,\"reason\":\"clipboard-changed\",\"expectedSeq\":" + expected + ",\"seq\":" + cur + "}");
                        return 6;
                    }
                }
                string t = File.ReadAllText(args[1], Encoding.UTF8);
                uint before = GetClipboardSequenceNumber();
                try { Clipboard.SetDataObject(t, true); }
                catch (Exception ex) { Console.WriteLine("{\"ok\":false,\"error\":\"" + Esc(ex.GetType().Name) + "\"}"); return 5; }
                uint after = GetClipboardSequenceNumber();
                Console.WriteLine("{\"ok\":true,\"seqBefore\":" + before + ",\"seqAfter\":" + after
                    + ",\"len\":" + t.Length + ",\"hash\":\"" + Hash(t) + "\"}");
                return 0;
            }
            if (cmd == "poll")
            {
                if (args.Length < 3) { Console.WriteLine("{\"error\":\"usage-poll\"}"); return 2; }
                uint baseline = uint.Parse(args[1]);
                int ms = int.Parse(args[2]);
                DateTime end = DateTime.Now.AddMilliseconds(ms);
                bool changed = false;
                uint last = baseline;
                while (DateTime.Now < end)
                {
                    last = GetClipboardSequenceNumber();
                    if (last != baseline) { changed = true; break; }
                    System.Threading.Thread.Sleep(20);
                }
                Console.WriteLine("{\"changed\":" + (changed ? "true" : "false") + ",\"seq\":" + last + ",\"baseline\":" + baseline + "}");
                return 0;
            }
            Console.WriteLine("{\"error\":\"unknown-cmd\"}");
            return 2;
        }
        catch (Exception ex)
        {
            Console.WriteLine("{\"error\":\"" + Esc(ex.GetType().Name + ": " + ex.Message) + "\"}");
            return 1;
        }
    }
}
