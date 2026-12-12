// EXPERIMENT - POC-13 dedicated test window (WinForms). Owned by the harness, never the user's apps.
// Writes its HWND to the file given in args[0] so the harness can focus it from a PM-aware process.
using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

public class TestWin : Form
{
    public TestWin(string hwndFile)
    {
        Text = "DSH POC 测试窗口";
        ClientSize = new Size(760, 300);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(32, 33, 36);
        var lbl = new Label();
        lbl.Text = "POC-13 长按测试\n\n请在这个窗口里按键（按提示：长按 A / Shift+A / 点按 / 长按 Ctrl）\n不要切换窗口，不要按 Win 键。";
        lbl.ForeColor = Color.White;
        lbl.Font = new Font("Microsoft YaHei UI", 14f);
        lbl.Dock = DockStyle.Fill;
        lbl.TextAlign = ContentAlignment.MiddleCenter;
        Controls.Add(lbl);
        Show();
        Activate();
        File.WriteAllText(hwndFile, Handle.ToInt64().ToString());
    }

    [STAThread]
    public static void Main(string[] args)
    {
        string f = args.Length > 0 ? args[0] : Path.Combine(Path.GetTempPath(), "dsh-poc13-hwnd.txt");
        Application.EnableVisualStyles();
        Application.Run(new TestWin(f));
    }
}
