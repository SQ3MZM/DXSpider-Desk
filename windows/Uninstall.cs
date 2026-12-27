// Odinstaluj.exe: removes the program, shortcuts and the entry in Windows Settings. Leaves the user's data.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("DXSpider Desk")]
[assembly: AssemblyProduct("DXSpider Desk")]

static class Uninstaller
{
    const string Name = "DXSpider Desk";
    static readonly bool Pl = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";
    static string T(string pl, string en) { return Pl ? pl : en; }

    [STAThread]
    static int Main(string[] args)
    {
        string here = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), Name);
        bool quiet = args.Length > 0 && args[0] == "/quiet";
        // Only a directory that is certainly ours.
        if (Path.GetFileName(here) != Name || !File.Exists(Path.Combine(here, @"app\server.js"))) return 3;
        if (!quiet && MessageBox.Show(T("Odinstalować DXSpider Desk?", "Uninstall DXSpider Desk?"), Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 1;
        foreach (var p in Process.GetProcessesByName(Name))
        {
            if (p.SessionId != Process.GetCurrentProcess().SessionId) continue;
            if (!quiet) MessageBox.Show(T("Najpierw zamknij okno programu.", "Close the program window first."), Name);
            return 2;
        }
        foreach (var folder in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs })
            File.Delete(Path.Combine(Environment.GetFolderPath(folder), Name + ".lnk"));
        Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\DXSpiderDesk", false);
        if (!quiet) MessageBox.Show(T("Program został odinstalowany. Dziennik i ustawienia zostały w katalogu:", "The program has been uninstalled. The log and settings were kept in the folder:") + "\n" + data + "\n\n" + T("Pobrane kopie serwera też zostały.", "Downloaded server backups were kept too."), Name);
        // Its own file is deleted by cmd, once this process has ended.
        Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + here + "\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
        return 0;
    }
}
