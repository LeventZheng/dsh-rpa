using System;
using System.Text;
using System.Security.Cryptography;
using System.Windows.Automation;
using System.Collections.Generic;

// UIA 探测助手（POC-03 A 阶段）。只输出「结构性信息 + 长度 + 文本 hash 前 8 位」，绝不输出文本正文。
// 用法：
//   uia.exe probe   <hwnd>            枚举控件树（最多 60 个），输出每项能力
//   uia.exe text    <hwnd>            目标窗口内首个 TextPattern 可读元素：长度 + hash
//   uia.exe value   <hwnd>            ValuePattern 值：长度 + hash
//   uia.exe password <hwnd>           焦点元素（或首个可编辑元素）的 IsPassword
//   uia.exe focus   <hwnd>            焦点元素身份 + 能力
//   uia.exe tap     <hwnd> <x> <y>    ElementFromPoint
class UiaProbe
{
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool EnumChildWindows(IntPtr parent, EnumChildProc proc, IntPtr lparam);
    delegate bool EnumChildProc(IntPtr hwnd, IntPtr lparam);
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd, StringBuilder sb, int max);
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hwnd, StringBuilder sb, int max);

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
            else if (c == '\n') sb.Append("\\n");
            else if (c == '\r') sb.Append("\\r");
            else if (c == '\t') sb.Append("\\t");
            else if (c < ' ') sb.Append(' ');
            else sb.Append(c);
        }
        return sb.ToString();
    }

    static string Info(AutomationElement e, int depth)
    {
        if (e == null) return null;
        string ct = "";
        try { ct = e.Current.ControlType.ProgrammaticName.Replace("ControlType.", ""); } catch { }
        string name = "";
        try { name = e.Current.Name; } catch { }
        if (name != null && name.Length > 40) name = name.Substring(0, 40);
        string aid = "";
        try { aid = e.Current.AutomationId; } catch { }
        string cls = "";
        try { cls = e.Current.ClassName; } catch { }
        bool pw = false;
        try { pw = e.Current.IsPassword; } catch { }
        bool offscreen = false;
        try { offscreen = e.Current.IsOffscreen; } catch { }

        int textLen = -1, textHashKnown = 0;
        string textHash = "";
        object pat;
        if (e.TryGetCurrentPattern(TextPattern.Pattern, out pat))
        {
            try
            {
                TextPattern tp = (TextPattern)pat;
                string t = tp.DocumentRange.GetText(-1);
                textLen = t == null ? 0 : t.Length;
                textHash = Hash(t);
                textHashKnown = 1;
            }
            catch { textLen = -2; }
        }
        int valLen = -1;
        string valHash = "";
        int valKnown = 0;
        object vpat;
        if (e.TryGetCurrentPattern(ValuePattern.Pattern, out vpat))
        {
            try
            {
                ValuePattern vp = (ValuePattern)vpat;
                string v = vp.Current.Value;
                bool ro = false;
                try { ro = vp.Current.IsReadOnly; } catch { }
                valLen = v == null ? 0 : v.Length;
                valHash = Hash(v);
                valKnown = ro ? 2 : 1;
            }
            catch { valLen = -2; }
        }
        System.Windows.Rect r = new System.Windows.Rect(0, 0, 0, 0);
        try { r = e.Current.BoundingRectangle; } catch { }

        StringBuilder sb = new StringBuilder();
        sb.Append("{");
        sb.Append("\"depth\":" + depth);
        sb.Append(",\"ct\":\"" + Esc(ct) + "\"");
        sb.Append(",\"name\":\"" + Esc(name) + "\"");
        sb.Append(",\"aid\":\"" + Esc(aid) + "\"");
        sb.Append(",\"cls\":\"" + Esc(cls) + "\"");
        sb.Append(",\"pw\":" + (pw ? "true" : "false"));
        sb.Append(",\"offscreen\":" + (offscreen ? "true" : "false"));
        sb.Append(",\"textLen\":" + textLen);
        if (textHashKnown == 1) sb.Append(",\"textHash\":\"" + textHash + "\"");
        sb.Append(",\"valLen\":" + valLen);
        sb.Append(",\"valMode\":" + valKnown);
        if (valKnown > 0) sb.Append(",\"valHash\":\"" + valHash + "\"");
        sb.Append(",\"rect\":[" + (int)r.X + "," + (int)r.Y + "," + (int)r.Width + "," + (int)r.Height + "]");
        sb.Append("}");
        return sb.ToString();
    }

    static void Walk(AutomationElement root, List<string> outList, int max, ref bool truncated)
    {
        WalkRec(root, 1, outList, max, ref truncated);
    }

    static void WalkRec(AutomationElement parent, int depth, List<string> outList, int max, ref bool truncated)
    {
        if (depth > 8) { truncated = true; return; }
        AutomationElement child = TreeWalker.ControlViewWalker.GetFirstChild(parent);
        while (child != null)
        {
            if (outList.Count >= max) { truncated = true; return; }
            string info = Info(child, depth);
            if (info != null) outList.Add(info);
            WalkRec(child, depth + 1, outList, max, ref truncated);
            child = TreeWalker.ControlViewWalker.GetNextSibling(child);
        }
    }

    static AutomationElement FirstTextCapable(AutomationElement root)
    {
        if (root == null) return null;
        List<AutomationElement> all = new List<AutomationElement>();
        all.Add(root);
        Queue<AutomationElement> q = new Queue<AutomationElement>();
        q.Enqueue(root);
        int n = 0;
        while (q.Count > 0 && n < 200)
        {
            AutomationElement cur = q.Dequeue(); n++;
            object p;
            if (cur.TryGetCurrentPattern(TextPattern.Pattern, out p)) return cur;
            AutomationElement c = TreeWalker.ControlViewWalker.GetFirstChild(cur);
            while (c != null) { q.Enqueue(c); c = TreeWalker.ControlViewWalker.GetNextSibling(c); }
        }
        return null;
    }

    static AutomationElement FirstValueCapable(AutomationElement root)
    {
        if (root == null) return null;
        Queue<AutomationElement> q = new Queue<AutomationElement>();
        q.Enqueue(root);
        int n = 0;
        while (q.Count > 0 && n < 200)
        {
            AutomationElement cur = q.Dequeue(); n++;
            object p;
            if (cur.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return cur;
            AutomationElement c = TreeWalker.ControlViewWalker.GetFirstChild(cur);
            while (c != null) { q.Enqueue(c); c = TreeWalker.ControlViewWalker.GetNextSibling(c); }
        }
        return null;
    }

    static int Main(string[] args)
    {
        try
        {
            if (args.Length < 2) { Console.WriteLine("{\"error\":\"usage\"}"); return 2; }
            string cmd = args[0];
            IntPtr hwnd = new IntPtr(long.Parse(args[1]));
            AutomationElement root = AutomationElement.FromHandle(hwnd);
            if (root == null) { Console.WriteLine("{\"error\":\"no-element\"}"); return 3; }

            if (cmd == "children")
            {
                List<string> ch = new List<string>();
                EnumChildWindows(hwnd, delegate(IntPtr h, IntPtr l)
                {
                    StringBuilder cn = new StringBuilder(256); GetClassName(h, cn, 256);
                    StringBuilder tt = new StringBuilder(256); GetWindowText(h, tt, 256);
                    ch.Add("{\"hwnd\":" + h.ToInt64() + ",\"cls\":\"" + Esc(cn.ToString()) + "\",\"title\":\"" + Esc(tt.ToString()) + "\"}");
                    return true;
                }, IntPtr.Zero);
                Console.WriteLine("{\"windows\":[" + string.Join(",", ch.ToArray()) + "]}");
                return 0;
            }
            if (cmd == "probe")
            {
                List<string> items = new List<string>();
                items.Add(Info(root, 0));
                bool trunc = false;
                Walk(root, items, 200, ref trunc);
                Console.WriteLine("{\"items\":[" + string.Join(",", items.ToArray()) + "],\"truncated\":" + (trunc ? "true" : "false") + ",\"count\":" + items.Count + "}");
                return 0;
            }
            if (cmd == "text")
            {
                AutomationElement e = FirstTextCapable(root);
                if (e == null) { Console.WriteLine("{\"textAvailable\":false}"); return 0; }
                string info = Info(e, 0);
                Console.WriteLine("{\"textAvailable\":true,\"el\":" + info + "}");
                return 0;
            }
            if (cmd == "value")
            {
                AutomationElement e = FirstValueCapable(root);
                if (e == null) { Console.WriteLine("{\"valueAvailable\":false}"); return 0; }
                Console.WriteLine("{\"valueAvailable\":true,\"el\":" + Info(e, 0) + "}");
                return 0;
            }
            if (cmd == "password")
            {
                AutomationElement e = AutomationElement.FocusedElement;
                if (e == null || !IsUnder(e, root)) e = FirstValueCapable(root);
                if (e == null) { Console.WriteLine("{\"password\":null}"); return 0; }
                bool pw = false;
                try { pw = e.Current.IsPassword; } catch { }
                Console.WriteLine("{\"password\":" + (pw ? "true" : "false") + ",\"el\":" + Info(e, 0) + "}");
                return 0;
            }
            if (cmd == "focus")
            {
                AutomationElement e = AutomationElement.FocusedElement;
                bool under = e != null && IsUnder(e, root);
                Console.WriteLine("{\"underTarget\":" + (under ? "true" : "false") + ",\"el\":" + (e == null ? "null" : Info(e, 0)) + "}");
                return 0;
            }
            if (cmd == "tap")
            {
                if (args.Length < 4) { Console.WriteLine("{\"error\":\"usage-tap\"}"); return 2; }
                System.Windows.Point pt = new System.Windows.Point(double.Parse(args[2]), double.Parse(args[3]));
                AutomationElement e = AutomationElement.FromPoint(pt);
                Console.WriteLine("{\"el\":" + (e == null ? "null" : Info(e, 0)) + "}");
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

    static bool IsUnder(AutomationElement e, AutomationElement root)
    {
        try
        {
            AutomationElement cur = e;
            for (int i = 0; i < 12 && cur != null; i++)
            {
                if (cur.Equals(root)) return true;
                cur = TreeWalker.ControlViewWalker.GetParent(cur);
            }
        }
        catch { }
        return false;
    }
}
