using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Security.Principal;
using Microsoft.Win32;

namespace UUUClass.Setup
{
    /// <summary>
    /// Microsoft Edge WebView2 Evergreen runtime detection.
    ///
    /// The runtime registers a non-zero <c>pv</c> version under the EdgeUpdate
    /// client key. Machine-wide installs register under HKLM (32-bit view for the
    /// x64 Evergreen runtime), and per-user installs register under the invoking
    /// user's HKCU. The Microsoft Edge browser, the preview channels and an
    /// uninstaller entry are intentionally not accepted as a usable runtime.
    /// </summary>
    public static class WebView2Runtime
    {
        private const string ClientKey = @"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        private const string ClientKeyWow = @"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        public const string DownloadUrl = "https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section";

        public static bool IsForcedMissing =>
            string.Equals(Environment.GetEnvironmentVariable("UUUCLASS_TEST_WEBVIEW2_MISSING"), "1", StringComparison.Ordinal);

        public sealed class Result
        {
            public bool Available { get; set; }
            public string Version { get; set; } = "";
            public string Source { get; set; } = "";
            public string Reason { get; set; } = "";
        }

        /// <summary>Checks machine-wide and the invoking user's per-user runtime.</summary>
        public static Result Detect()
        {
            if (IsForcedMissing)
                return new Result { Available = false, Reason = "test override: runtime treated as missing" };
            var machine = ReadMachine();
            if (machine.Available) return machine;
            var user = ReadCurrentUser();
            if (user.Available) return user;
            return new Result
            {
                Available = false,
                Reason = machine.Reason + "; " + user.Reason,
            };
        }

        /// <summary>
        /// After elevation the process may run as a different administrator. The
        /// unelevated pass already verified the intended user, so a fresh, well-formed
        /// marker from this machine is accepted instead of re-reading another user's HKCU.
        /// </summary>
        public static Result DetectForElevatedPass()
        {
            if (IsForcedMissing)
                return new Result { Available = false, Reason = "test override: runtime treated as missing" };
            var machine = ReadMachine();
            if (machine.Available) return machine;
            if (PreflightMarker.IsFreshOk()) return new Result { Available = true, Source = "preflight-marker", Version = "verified-before-elevation" };
            return ReadCurrentUser();
        }

        public static bool IsElevated()
        {
            try
            {
                using var identity = WindowsIdentity.GetCurrent();
                var principal = new WindowsPrincipal(identity);
                return principal.IsInRole(WindowsBuiltInRole.Administrator);
            }
            catch
            {
                return false;
            }
        }

        private static Result ReadMachine()
        {
            foreach (var view in new[] { RegistryView.Registry32, RegistryView.Registry64 })
            {
                var version = ReadVersion(RegistryHive.LocalMachine, view, ClientKeyWow) ?? ReadVersion(RegistryHive.LocalMachine, view, ClientKey);
                if (!string.IsNullOrEmpty(version))
                    return new Result { Available = true, Version = version, Source = "HKLM" };
            }
            return new Result { Available = false, Reason = "machine-wide runtime not registered" };
        }

        private static Result ReadCurrentUser()
        {
            var version = ReadVersion(RegistryHive.CurrentUser, RegistryView.Default, ClientKey)
                          ?? ReadVersion(RegistryHive.CurrentUser, RegistryView.Default, ClientKeyWow);
            if (!string.IsNullOrEmpty(version))
                return new Result { Available = true, Version = version, Source = "HKCU" };
            return new Result { Available = false, Reason = "current user runtime not registered" };
        }

        private static string? ReadVersion(RegistryHive hive, RegistryView view, string key)
        {
            try
            {
                using var baseKey = RegistryKey.OpenBaseKey(hive, view);
                using var client = baseKey.OpenSubKey(key);
                var value = client?.GetValue("pv") as string;
                if (string.IsNullOrWhiteSpace(value)) return null;
                if (value.Trim() == "0" || value.Trim() == "0.0.0.0") return null;
                if (!Version.TryParse(NormalizeVersion(value), out var parsed) || parsed.Major <= 0) return null;
                return value.Trim();
            }
            catch
            {
                return null;
            }
        }

        private static string NormalizeVersion(string value)
        {
            var parts = value.Trim().Split('.');
            if (parts.Length >= 2) return parts[0] + "." + parts[1] + (parts.Length > 2 ? "." + parts[2] : ".0");
            return value.Trim();
        }
    }

    /// <summary>
    /// Small machine-local marker that records the unelevated preflight result so the
    /// elevated pass does not mistake another administrator's profile for the user.
    /// </summary>
    public static class PreflightMarker
    {
        private static string Path => System.IO.Path.Combine(
            Environment.GetEnvironmentVariable("UUUCLASS_TEST_PREFLIGHT_DIR") ?? System.IO.Path.GetTempPath(),
            "uuuclass-webview2-preflight.txt");

        public static void WriteOk()
        {
            try
            {
                File.WriteAllText(Path, DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture) + "|ok");
            }
            catch
            {
                /* the marker is an optimisation, not a requirement */
            }
        }

        public static bool IsFreshOk()
        {
            try
            {
                if (!File.Exists(Path)) return false;
                var text = File.ReadAllText(Path).Trim();
                var parts = text.Split('|');
                if (parts.Length != 2 || parts[1] != "ok") return false;
                if (!DateTime.TryParse(parts[0], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var at)) return false;
                return DateTime.UtcNow - at < TimeSpan.FromMinutes(15);
            }
            catch
            {
                return false;
            }
        }

        public static void Clear()
        {
            try
            {
                File.Delete(Path);
            }
            catch
            {
                /* best effort */
            }
        }
    }
}
