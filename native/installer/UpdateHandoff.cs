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
        if (args.Length != 9 && args.Length != 10) return 2;
        var installerPath = args[1];
        var kind = args[2];
        var targetVersion = args[3];
        var app = args[4];
        var data = args[5];
        int code;
        int installerPid=0;
        FileStream held = null;
        RecordState(data,new Dictionary<string,object>{{"at",DateTimeOffset.UtcNow.ToString("O")},{"version",targetVersion},{"pending",true},{"helperPid",Process.GetCurrentProcess().Id},{"success",false}});
        try
        {
            if (args[8] != "teacher" && args[8] != "student") throw new InvalidDataException();
            held = new FileStream(installerPath, FileMode.Open, FileAccess.Read, FileShare.Read);
            long expectedSize;
            if (!long.TryParse(args[7], out expectedSize) || held.Length != expectedSize) throw new InvalidDataException();
            using (var sha = System.Security.Cryptography.SHA512.Create())
                if (Convert.ToBase64String(sha.ComputeHash(held)) != args[6]) throw new InvalidDataException();
            using (var parent = Process.GetProcessById(int.Parse(args[0])))
            using (var installer = StartInstaller(new ProcessStartInfo
            {
                FileName = kind == "msi" ? Path.Combine(Environment.SystemDirectory, "msiexec.exe") : installerPath,
                Arguments = kind == "msi" ? "/i \"" + installerPath + "\" /qb /norestart"
                    : "/SILENT /NORESTART /SUPPRESSMSGBOXES" + (args.Length == 10 && args[9].Length > 0 ? " /COMPONENTCACHE=\"" + args[9].Replace("\"", "") + "\"" : ""),
                UseShellExecute = true,
                Verb = "runas",
            }))
            {
                if (installer == null) throw new InvalidOperationException();
                installerPid=installer.Id;
                RecordState(data,new Dictionary<string,object>{{"at",DateTimeOffset.UtcNow.ToString("O")},{"version",targetVersion},{"pending",true},{"helperPid",Process.GetCurrentProcess().Id},{"installerPid",installer.Id},{"success",false}});
                Console.WriteLine("started");
                Console.Out.Flush();
                code = installer.WaitForExit(1800000) ? installer.ExitCode : 1460;
                if (!parent.WaitForExit(30000)) return code;
            }
        }
        catch (Win32Exception error)
        {
            RecordState(data,new Dictionary<string,object>{{"version",targetVersion},{"pending",error.NativeErrorCode == 1460},{"success",false},{"exitCode",error.NativeErrorCode}});
            Console.WriteLine(error.NativeErrorCode);
            return error.NativeErrorCode;
        }
        catch
        {
            RecordState(data,new Dictionary<string,object>{{"version",targetVersion},{"pending",false},{"success",false},{"exitCode",-1}});
            Console.WriteLine("-1");
            return -1;
        }

        finally { if (held != null) held.Dispose(); }

        var installed = File.Exists(app) ? FileVersionInfo.GetVersionInfo(app).FileVersion : "";
        Version actual, target;
        bool success = (code == 0 || code == 3010 || code == 1641)
            && Version.TryParse(installed, out actual) && Version.TryParse(targetVersion, out target)
            && actual.Major == target.Major && actual.Minor == target.Minor && actual.Build == target.Build;
        var state = new Dictionary<string, object>
        {
            {"at", DateTimeOffset.UtcNow.ToString("O")}, {"version", targetVersion},
            {"kind", kind}, {"exitCode", code}, {"success", false}, {"pending", code == 1460}, {"filesVersionVerified", success},
            {"installedVersion", installed}, {"installer", installerPath}, {"helperPid",Process.GetCurrentProcess().Id}, {"installerPid",installerPid},
        };
        RecordState(data, state);
        if (File.Exists(app) && code != 1460)
        {
            try
            {
                var token = Guid.NewGuid().ToString("N");
                var receipt = Path.Combine(data, "update-started-" + token + ".json");
                using (var restarted = Process.Start(new ProcessStartInfo(app) {
                    WorkingDirectory = Path.GetDirectoryName(app), Arguments = "--update-ack=" + token, UseShellExecute = false
                })) {
                    var deadline = DateTime.UtcNow.AddSeconds(100);
                    bool acknowledged = false;
                    while (restarted != null && !restarted.HasExited && DateTime.UtcNow < deadline) {
                        if (File.Exists(receipt)) {
                            try {
                                var proof = new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(receipt));
                                acknowledged = Convert.ToString(proof["token"]) == token && Convert.ToString(proof["role"]) == args[8] && Convert.ToString(proof["version"]) == targetVersion;
                                if (acknowledged) break;
                            } catch { }
                        }
                        System.Threading.Thread.Sleep(200);
                    }
                    state["relaunched"] = acknowledged;
                    state["success"] = success && acknowledged;
                    state["pending"] = false;
                }
                if (File.Exists(receipt)) File.Delete(receipt);
                RecordState(data, state);
            }
            catch (Exception error) { state["relaunched"] = false; state["success"] = false; state["pending"] = false; RecordState(data,state); LogFailure(data, error); }
        }
        return code;
    }

    private static Process StartInstaller(ProcessStartInfo info)
    {
#if HANDOFF_FIXTURE
        var scenario = Environment.GetEnvironmentVariable("UUUCLASS_HANDOFF_FIXTURE");
        if (scenario == "refused") throw new Win32Exception(1223);
        if (scenario == "unknown") throw new Win32Exception(1460);
        throw new InvalidOperationException("Fixture cannot launch a real installer");
#else
        return Process.Start(info);
#endif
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
