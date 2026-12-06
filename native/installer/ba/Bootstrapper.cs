using System;
using System.IO;
using System.Windows.Forms;
using WixToolset.BootstrapperApplicationApi;

namespace UUUClass.Setup
{
    /// <summary>
    /// Entry point for the out-of-process managed bootstrapper application (WiX 5).
    /// Burn starts this executable, which connects back to the engine and runs the
    /// UUUCLASS setup flow.
    /// </summary>
    public static class Program
    {
        public static int Main()
        {
            try
            {
                try { File.AppendAllText(Path.Combine(Environment.GetEnvironmentVariable("UUUCLASS_TEST_PREFLIGHT_DIR") ?? Path.GetTempPath(), "uuuclass-ba-start.txt"), DateTime.UtcNow.ToString("O") + " pid=" + System.Diagnostics.Process.GetCurrentProcess().Id + Environment.NewLine); } catch { }
                AppDomain.CurrentDomain.UnhandledException += (_, args) => LogFatal(args.ExceptionObject as Exception);
                ManagedBootstrapperApplication.Run(new UuuClassSetupBa());
                return 0;
            }
            catch (Exception error)
            {
                LogFatal(error);
                return 1;
            }
        }

        private static void LogFatal(Exception? error)
        {
            try
            {
                var path = Path.Combine(Environment.GetEnvironmentVariable("UUUCLASS_TEST_PREFLIGHT_DIR") ?? Path.GetTempPath(),
                    "uuuclass-ba-error.txt");
                File.AppendAllText(path, DateTime.UtcNow.ToString("O") + " " + error + Environment.NewLine);
            }
            catch
            {
                /* diagnostics only */
            }
        }
    }

    /// <summary>
    /// UUUCLASS role setup bootstrapper.
    ///
    /// Flow: (1) unelevated pass checks the WebView2 Evergreen runtime for the
    /// invoking user and machine and shows the Microsoft download prompt if it is
    /// missing; (2) a normal Windows UAC prompt is requested before any write;
    /// (3) the elevated pass asks for the installation directory; (4) the role MSI is
    /// planned and applied by the Burn engine, which also installs the VC++ runtime
    /// prerequisite. Denial or failure exits cleanly with nothing half-installed.
    /// </summary>
    public sealed class UuuClassSetupBa : BootstrapperApplication
    {
        private IEngine? _engine;
        private IBootstrapperCommand? _command;

        public UuuClassSetupBa()
        {
            DetectComplete += OnDetectComplete;
            PlanComplete += OnPlanComplete;
            ApplyComplete += OnApplyComplete;
            Error += OnError;
        }

        protected override void OnCreate(CreateEventArgs args)
        {
            base.OnCreate(args);
            _engine = args.Engine;
            _command = args.Command;
        }

        private IEngine Engine => _engine ?? throw new InvalidOperationException("bootstrapper engine is not connected");

        protected override void Run()
        {
            try
            {
                var action = _command?.Action ?? LaunchAction.Install;
                switch (action)
                {
                    case LaunchAction.Uninstall:
                    case LaunchAction.Modify:
                    case LaunchAction.Repair:
                        // Existing installations keep their registered location.
                        Engine.Plan(action);
                        return;
                    case LaunchAction.Layout:
                    case LaunchAction.Cache:
                        Engine.Plan(action);
                        return;
                }

                var product = SafeVariable("WixBundleName", "UUUCLASS");
                if (!WebView2Runtime.IsElevated())
                {
                    var preflight = WebView2Runtime.Detect();
                    Engine.Log(LogLevel.Verbose, "WebView2 preflight (unelevated): available=" + preflight.Available + " source=" + preflight.Source
                        + " version=" + preflight.Version + " reason=" + preflight.Reason);
                    if (!preflight.Available)
                    {
                        var requested = SetupDialogs.AskMissingWebView2(product);
                        Engine.Log(LogLevel.Verbose, "WebView2 missing: user action=" + (requested ? "open-microsoft-site" : "exit"));
                        Engine.Quit(0);
                        return;
                    }
                    PreflightMarker.WriteOk();
                    // Early, explicit per-machine elevation through the Burn engine.
                    Engine.Elevate(IntPtr.Zero);
                    return;
                }

                var elevated = WebView2Runtime.DetectForElevatedPass();
                Engine.Log(LogLevel.Verbose, "WebView2 preflight (elevated): available=" + elevated.Available + " source=" + elevated.Source);
                if (!elevated.Available)
                {
                    var requested = SetupDialogs.AskMissingWebView2(product);
                    Engine.Log(LogLevel.Verbose, "WebView2 missing after elevation: action=" + (requested ? "open-microsoft-site" : "exit"));
                    Engine.Quit(0);
                    return;
                }

                var defaultFolder = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                    product);
                var folder = SetupDialogs.AskInstallFolder(product, defaultFolder);
                if (folder == null)
                {
                    Engine.Log(LogLevel.Verbose, "Installation cancelled at folder selection");
                    Engine.Quit(0);
                    return;
                }
                try
                {
                    Directory.CreateDirectory(folder);
                }
                catch (Exception error)
                {
                    SetupDialogs.ShowFailure(product + " 安装", "无法创建安装目录：" + folder + Environment.NewLine + error.Message);
                    Engine.Quit(1);
                    return;
                }
                Engine.SetVariableString("INSTALLFOLDER", folder, false);
                Engine.Log(LogLevel.Verbose, "Install folder selected: " + folder);
                Engine.Detect();
            }
            catch (Exception error)
            {
                Engine.Log(LogLevel.Verbose, "Setup bootstrapper failure: " + error);
                SetupDialogs.ShowFailure("UUUCLASS 安装", "安装无法继续：" + error.Message);
                Engine.Quit(1);
            }
        }

        private void OnDetectComplete(object sender, DetectCompleteEventArgs e)
        {
            if (e.Status < 0)
            {
                Engine.Log(LogLevel.Verbose, "Detection failed: " + e.Status);
                SetupDialogs.ShowFailure("UUUCLASS 安装", "安装前检查失败，未进行任何修改。");
                Engine.Quit(e.Status);
                return;
            }
            Engine.Plan(_command?.Action ?? LaunchAction.Install);
        }

        private void OnPlanComplete(object sender, PlanCompleteEventArgs e)
        {
            if (e.Status < 0)
            {
                Engine.Log(LogLevel.Verbose, "Planning failed: " + e.Status);
                SetupDialogs.ShowFailure("UUUCLASS 安装", "安装计划失败，未进行任何修改。");
                Engine.Quit(e.Status);
                return;
            }
            Engine.Apply(IntPtr.Zero);
        }

        private void OnApplyComplete(object sender, ApplyCompleteEventArgs e)
        {
            Engine.Log(LogLevel.Verbose, "Apply complete: status=" + e.Status + " restart=" + e.Restart);
            PreflightMarker.Clear();
            if (e.Status >= 0) Engine.Quit(e.Status);
            else
            {
                SetupDialogs.ShowFailure("UUUCLASS 安装", "安装未完成（代码 " + e.Status + "）。已回滚本次安装，原有版本和用户数据保持不变。");
                Engine.Quit(e.Status);
            }
        }

        private void OnError(object sender, WixToolset.BootstrapperApplicationApi.ErrorEventArgs e)
        {
            Engine.Log(LogLevel.Verbose, "Burn error: " + e.ErrorCode);
        }

        private string SafeVariable(string name, string fallback)
        {
            try
            {
                var value = Engine.GetVariableString(name);
                return string.IsNullOrWhiteSpace(value) ? fallback : value;
            }
            catch
            {
                return fallback;
            }
        }
    }
}
