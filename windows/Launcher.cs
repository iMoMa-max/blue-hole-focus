using System;
using System.Diagnostics;
using System.IO;

/// <summary>
/// Lightweight zero-dependency Windows GUI launcher for 蓝洞水族馆.
/// Compiled on Windows with built-in .NET Framework csc.exe into 蓝洞水族馆.exe.
/// </summary>
static class BlueHoleLauncher
{
    [STAThread]
    static void Main()
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(baseDir, "server.ps1");
        if (!File.Exists(script))
        {
            return;
        }

        var psi = new ProcessStartInfo
        {
            FileName = "powershell.exe",
            Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + script + "\"",
            WorkingDirectory = baseDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        Process.Start(psi);
    }
}
