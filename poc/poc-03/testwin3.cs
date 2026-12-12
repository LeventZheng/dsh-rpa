using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;

// WinForms 标准编辑控件测试窗（POC-03 A 阶段）：
// 普通 TextBox + UseSystemPasswordChar 的密码 TextBox，用于验证 UIA 的 ValuePattern 与 IsPassword。
class TestWin3
{
    [STAThread]
    static void Main(string[] args)
    {
        string hwndFile = args.Length > 0 ? args[0] : null;
        Application.EnableVisualStyles();
        Form f = new Form();
        f.Text = "POC03 Std Editor (WinForms)";
        f.Width = 560; f.Height = 240;
        f.StartPosition = FormStartPosition.Manual;
        f.Location = new Point(120, 120);
        f.TopMost = true;
        Label l1 = new Label(); l1.Text = "normal:"; l1.SetBounds(16, 16, 480, 20);
        TextBox t1 = new TextBox(); t1.SetBounds(16, 38, 480, 24); t1.Text = "normal-seed-text";
        Label l2 = new Label(); l2.Text = "password (UseSystemPasswordChar):"; l2.SetBounds(16, 76, 480, 20);
        TextBox t2 = new TextBox(); t2.SetBounds(16, 98, 480, 24);
        t2.UseSystemPasswordChar = true;
        f.Controls.Add(l1); f.Controls.Add(t1); f.Controls.Add(l2); f.Controls.Add(t2);
        f.Shown += delegate
        {
            if (hwndFile != null) File.WriteAllText(hwndFile, f.Handle.ToInt64().ToString());
            t1.Focus();
        };
        Application.Run(f);
    }
}
