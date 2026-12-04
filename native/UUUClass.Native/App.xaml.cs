using System.IO;
using System.Windows;
using System.Windows.Threading;

namespace UUUClass.Native;

public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        Trace("startup");
        AppDomain.CurrentDomain.UnhandledException += (_, args) => Log("AppDomain", args.ExceptionObject as Exception);
        DispatcherUnhandledException += (_, args) =>
        {
            Log("Dispatcher", args.Exception);
            MessageBox.Show(args.Exception.Message, "UUU课堂 无法继续", MessageBoxButton.OK, MessageBoxImage.Error);
            args.Handled = true;
            Shutdown(1);
        };
        TaskScheduler.UnobservedTaskException += (_, args) => Log("Task", args.Exception);
        base.OnStartup(e);
        ShutdownMode=ShutdownMode.OnExplicitShutdown;
        var window=new MainWindow();
        MainWindow=window;
        window.InitializeBeforeShow();
    }

    private static void Log(string area, Exception? error)
    {
        var text = $"{DateTimeOffset.Now:O} [{area}] {error}\r\n\r\n";
        foreach (var path in new[]
                 {
                     Path.Combine(AppContext.BaseDirectory, "uuuclass-native-error.log"),
                     Path.Combine(Path.GetTempPath(), "uuuclass-native-error.log"),
                     Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "UUUCLASS", "native-error.log"),
                 })
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                File.AppendAllText(path, text);
            }
            catch
            {
                // logging must never mask the original failure
            }
        }
    }

    internal static void Trace(string message)
    {
        var line = $"{DateTimeOffset.Now:HH:mm:ss.fff} {message}\r\n";
        foreach (var path in new[]
                 {
                     Path.Combine(Path.GetTempPath(), "uuuclass-native-start.log"),
                     Path.Combine(AppContext.BaseDirectory, "uuuclass-native-start.log"),
                     Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "UUUCLASS", "native-start.log"),
                 })
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                File.AppendAllText(path, line);
            }
            catch
            {
                // diagnostics only; try the next location
            }
        }
    }
}
