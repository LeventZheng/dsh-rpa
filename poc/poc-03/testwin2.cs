using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Windows.Forms;

// 自绘编辑框测试窗口（POC-03 A 阶段）。
// 没有标准 Edit 控件、没有 ValuePattern/TextPattern：用于验证「UIA 读不到文本」时的降级路径与
// 「IsPassword=false 不代表不敏感」。两个字段：明文 + 掩码（Tab 切换），内容只存在内存里，不落盘。
class TestWin2
{
    [STAThread]
    static void Main(string[] args)
    {
        string hwndFile = args.Length > 0 ? args[0] : null;
        Application.EnableVisualStyles();
        Form f = new Form();
        f.Text = "POC03 Custom Editor (self-drawn)";
        f.Width = 640; f.Height = 220;
        f.StartPosition = FormStartPosition.Manual;
        f.Location = new Point(80, 80);
        f.TopMost = true;
        Editor ed = new Editor();
        ed.Dock = DockStyle.Fill;
        f.Controls.Add(ed);
        f.Shown += delegate
        {
            if (hwndFile != null) File.WriteAllText(hwndFile, f.Handle.ToInt64().ToString());
            ed.Focus();
            ed.Select();
        };
        Application.Run(f);
    }
}

class Editor : Control
{
    StringBuilder plain = new StringBuilder();
    StringBuilder masked = new StringBuilder();
    bool maskMode = false;

    public Editor()
    {
        SetStyle(ControlStyles.Selectable | ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint, true);
        TabStop = true;
        BackColor = Color.White;
    }

    protected override void OnKeyPress(KeyPressEventArgs e)
    {
        if (e.KeyChar == '\t') { maskMode = !maskMode; Invalidate(); e.Handled = true; return; }
        if (e.KeyChar == '\b')
        {
            StringBuilder t = maskMode ? masked : plain;
            if (t.Length > 0) t.Length--;
            Invalidate(); e.Handled = true; return;
        }
        if (!char.IsControl(e.KeyChar))
        {
            if (maskMode) masked.Append(e.KeyChar); else plain.Append(e.KeyChar);
            Invalidate(); e.Handled = true;
        }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(Color.White);
        Font label = new Font("Consolas", 10f);
        g.DrawString("plain (no UIA value/text pattern):", label, Brushes.Gray, 8, 6);
        g.DrawString(plain.ToString(), label, Brushes.Black, 8, 28);
        g.DrawString("masked field (IsPassword is NOT exposed):", label, Brushes.Gray, 8, 70);
        string shown = maskMode ? new string('*', masked.Length) : masked.ToString();
        g.DrawString(shown, label, Brushes.Black, 8, 92);
        g.DrawString(maskMode ? "[masked field active — Tab to switch]" : "[plain field active — Tab to switch]", label, Brushes.DarkGreen, 8, 140);
        label.Dispose();
    }

    protected override void OnMouseDown(MouseEventArgs e) { Focus(); base.OnMouseDown(e); }
}
