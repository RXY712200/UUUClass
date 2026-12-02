using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Web.Script.Serialization;

internal static class UpdateHandoff
{
    private static int Main(string[] args)
    {
        if (args.Length != 6) return 2;
        var installerPath = args[1];
        var kind = args[2];
        var targetVersion = args[3];
        var app = args[4];
        var data = args[5];
        int code;
        try
        {
            using (var parent = Process.GetProcessById(int.Parse(args[0])))
            using (var installer = Process.Start(new ProcessStartInfo
            {
                FileName = kind == "msi" ? Path.Combine(Environment.SystemDirectory, "msiexec.exe") : installerPath,
                Arguments = kind == "msi" ? "/i \"" + installerPath + "\" /qb /norestart"
                    : "/SILENT /NORESTART /SUPPRESSMSGBOXES",
                UseShellExecute = true,
                Verb = "runas",
            }))
            {
                if (installer == null) throw new InvalidOperationException();
                Console.WriteLine("started");
                Console.Out.Flush();
                code = installer.WaitForExit(1800000) ? installer.ExitCode : 1460;
                if (!parent.WaitForExit(30000)) return code;
            }
        }
        catch (Win32Exception error)
        {
            Console.WriteLine(error.NativeErrorCode);
            return error.NativeErrorCode;
        }
        catch
        {
            Console.WriteLine("-1");
            return -1;
        }

        var installed = File.Exists(app) ? FileVersionInfo.GetVersionInfo(app).FileVersion : "";
        Version actual, target;
        bool success = (code == 0 || code == 3010 || code == 1641)
            && Version.TryParse(installed, out actual) && Version.TryParse(targetVersion, out target)
            && actual >= target;
        var state = new Dictionary<string, object>
        {
            {"at", DateTimeOffset.UtcNow.ToString("O")}, {"version", targetVersion},
            {"kind", kind}, {"exitCode", code}, {"success", success}, {"pending", false},
            {"installedVersion", installed}, {"installer", installerPath},
        };
        RecordState(data, state);
        if (File.Exists(app) && code != 1460)
        {
            try
            {
                using (var restarted = Process.Start(new ProcessStartInfo(app) { WorkingDirectory = Path.GetDirectoryName(app) }))
                    state["relaunched"] = restarted != null;
                RecordState(data, state);
            }
            catch (Exception error)
            {
                LogFailure(data, error);
            }
        }
        return code;
    }

    private static void RecordState(string data, Dictionary<string, object> state)
    {
        try
        {
            var serializer = new JavaScriptSerializer();
            File.WriteAllText(Path.Combine(data, "update-state.json"), serializer.Serialize(state));
        }
        catch (Exception error)
        {
            LogFailure(data, error);
        }
    }

    private static void LogFailure(string data, Exception error)
    {
        try { File.AppendAllText(Path.Combine(data, "update-handoff.log"), error.Message + Environment.NewLine); }
        catch { }
    }
}
