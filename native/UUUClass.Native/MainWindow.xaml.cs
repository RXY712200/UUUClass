using System;
using System.IO;
using System.Windows;
using Microsoft.Web.WebView2.Core;

namespace UUUClass.Native;

public partial class MainWindow : Window
{
    private readonly string _role;
    public MainWindow()
    {
        InitializeComponent();
        _role = Environment.GetCommandLineArgs().Any(a => a.Contains("student", StringComparison.OrdinalIgnoreCase)) ? "student" : "teacher";
        RoleText.Text = _role == "student" ? "学生端（原生）" : "教师端（原生）";
        Title = _role == "student" ? "UUU课堂 · 原生学生端" : "UUU课堂 · 原生教师端";
        Loaded += async (_, _) => await InitPreviewAsync();
    }

    private async Task InitPreviewAsync()
    {
        try
        {
            var userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "uuuclass-native", "webview2");
            Directory.CreateDirectory(userData);
            var env = await CoreWebView2Environment.CreateAsync(null, userData);
            await Preview.EnsureCoreWebView2Async(env);
            var webRoot = Path.Combine(AppContext.BaseDirectory, "web");
            Preview.CoreWebView2.SetVirtualHostNameToFolderMapping("uuuclass.local", webRoot, CoreWebView2HostResourceAccessKind.DenyCors);
            Preview.CoreWebView2.WebMessageReceived += (_, e) =>
            {
                var msg = e.TryGetWebMessageAsString();
                StatusText.Text = msg == "ready" ? "预览已就绪" : $"浏览器消息：{msg}";
            };
            Preview.Source = new Uri($"https://uuuclass.local/index.html?role={_role}");
            StatusText.Text = "原生界面已加载";
        }
        catch (Exception ex)
        {
            StatusText.Text = "预览组件不可用：" + ex.Message;
        }
    }

    private void OnExit(object sender, RoutedEventArgs e) => Close();
    private void OnAbout(object sender, RoutedEventArgs e) => MessageBox.Show(this, "UUU课堂 原生客户端 0.1.0（迁移预览）", "关于", MessageBoxButton.OK, MessageBoxImage.Information);
    private void OnCreateClassroom(object sender, RoutedEventArgs e) => StatusText.Text = "课堂创建：等待原生核心接入";
    private void OnAttendance(object sender, RoutedEventArgs e) => StatusText.Text = "签到：等待原生核心接入";
    private void OnCheck(object sender, RoutedEventArgs e) => StatusText.Text = "抽查：等待原生核心接入";
    private void OnCopyJoin(object sender, RoutedEventArgs e)
    {
        try { Clipboard.SetText("{\"version\":1,\"note\":\"native-preview\"}"); StatusText.Text = "已复制加入文本（预览）"; }
        catch (Exception ex) { StatusText.Text = "复制失败：" + ex.Message; }
    }
}
