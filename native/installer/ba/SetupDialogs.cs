using System;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;

namespace UUUClass.Setup
{
    /// <summary>
    /// Native Chinese dialogs for the setup preflight. They are shown before any
    /// installation write, and every action is real: opening the official Microsoft
    /// page, or exiting with no partial installation.
    /// </summary>
    public static class SetupDialogs
    {
        public static bool AskMissingWebView2(string productName)
        {
            using var form = new MissingWebView2Form(productName);
            form.ShowDialog();
            return form.OpenBrowserRequested;
        }

        public static string? AskInstallFolder(string productName, string defaultFolder)
        {
            using var form = new InstallFolderForm(productName, defaultFolder);
            return form.ShowDialog() == DialogResult.OK ? form.SelectedFolder : null;
        }

        public static void ShowFailure(string title, string message)
        {
            MessageBox.Show(message, title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }

        private sealed class MissingWebView2Form : Form
        {
            public bool OpenBrowserRequested { get; private set; }

            public MissingWebView2Form(string productName)
            {
                Text = productName + " 安装";
                FormBorderStyle = FormBorderStyle.FixedDialog;
                StartPosition = FormStartPosition.CenterScreen;
                MaximizeBox = false;
                MinimizeBox = false;
                ClientSize = new Size(560, 300);
                Font = new Font("Microsoft YaHei UI", 9f);

                var heading = new Label
                {
                    Text = "需要 Microsoft Edge WebView2 Runtime",
                    Font = new Font("Microsoft YaHei UI", 12f, FontStyle.Bold),
                    AutoSize = false,
                    Bounds = new Rectangle(20, 18, 520, 30),
                };
                var body = new TextBox
                {
                    Multiline = true,
                    ReadOnly = true,
                    BorderStyle = BorderStyle.None,
                    BackColor = SystemColors.Control,
                    Bounds = new Rectangle(20, 56, 520, 130),
                    Text = "当前电脑未检测到 UUUCLASS 所需的 Microsoft Edge WebView2 Runtime。"
                        + Environment.NewLine
                        + "请点击下方按钮前往微软官方网站下载并安装。完成后，请重新运行本次 UUUCLASS 安装程序。"
                        + Environment.NewLine + Environment.NewLine
                        + "UUUCLASS 不会自动下载或安装该运行库。",
                };
                var urlLabel = new Label
                {
                    Text = "官方地址：" + WebView2Runtime.DownloadUrl,
                    AutoSize = false,
                    Bounds = new Rectangle(20, 192, 520, 20),
                };
                var copy = new Button { Text = "复制地址", Bounds = new Rectangle(20, 220, 100, 30) };
                copy.Click += (_, _) =>
                {
                    try
                    {
                        Clipboard.SetText(WebView2Runtime.DownloadUrl);
                        MessageBox.Show(this, "官方地址已复制到剪贴板。", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }
                    catch (Exception error)
                    {
                        MessageBox.Show(this, "复制失败：" + error.Message + Environment.NewLine + WebView2Runtime.DownloadUrl,
                            Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    }
                };
                var open = new Button { Text = "前往微软官网下载", Bounds = new Rectangle(300, 220, 160, 30) };
                open.Click += (_, _) =>
                {
                    try
                    {
                        Process.Start(new ProcessStartInfo { FileName = WebView2Runtime.DownloadUrl, UseShellExecute = true });
                        OpenBrowserRequested = true;
                        Close();
                    }
                    catch (Exception error)
                    {
                        MessageBox.Show(this,
                            "无法打开浏览器：" + error.Message + Environment.NewLine + "请手动复制以下地址：" + Environment.NewLine
                            + WebView2Runtime.DownloadUrl,
                            Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    }
                };
                var exit = new Button { Text = "退出安装", Bounds = new Rectangle(470, 220, 90, 30) };
                exit.Click += (_, _) => Close();

                Controls.AddRange(new Control[] { heading, body, urlLabel, copy, open, exit });
                AcceptButton = open;
                CancelButton = exit;
            }
        }

        private sealed class InstallFolderForm : Form
        {
            private readonly TextBox _path;
            public string SelectedFolder { get; private set; } = "";

            public InstallFolderForm(string productName, string defaultFolder)
            {
                Text = productName + " 安装位置";
                FormBorderStyle = FormBorderStyle.FixedDialog;
                StartPosition = FormStartPosition.CenterScreen;
                MaximizeBox = false;
                MinimizeBox = false;
                ClientSize = new Size(560, 170);
                Font = new Font("Microsoft YaHei UI", 9f);

                Controls.Add(new Label
                {
                    Text = "请选择 " + productName + " 的安装目录：",
                    AutoSize = false,
                    Bounds = new Rectangle(18, 16, 520, 22),
                });
                _path = new TextBox { Bounds = new Rectangle(18, 46, 430, 26), Text = defaultFolder };
                Controls.Add(_path);
                var browse = new Button { Text = "浏览…", Bounds = new Rectangle(456, 45, 84, 28) };
                browse.Click += (_, _) =>
                {
                    using var dialog = new FolderBrowserDialog { SelectedPath = _path.Text, ShowNewFolderButton = true };
                    if (dialog.ShowDialog(this) == DialogResult.OK) _path.Text = dialog.SelectedPath;
                };
                Controls.Add(browse);
                var install = new Button { Text = "安装", Bounds = new Rectangle(366, 100, 84, 30), DialogResult = DialogResult.OK };
                var cancel = new Button { Text = "取消", Bounds = new Rectangle(456, 100, 84, 30), DialogResult = DialogResult.Cancel };
                install.Click += (_, _) => { SelectedFolder = _path.Text.Trim(); };
                Controls.Add(install);
                Controls.Add(cancel);
                AcceptButton = install;
                CancelButton = cancel;
            }
        }
    }
}
