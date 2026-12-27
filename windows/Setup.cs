// Instalator: rozpakowuje program dla bieżącego użytkownika, bez praw administratora. Uruchomiony ponownie aktualizuje.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("DXSpider Desk Setup")]
[assembly: AssemblyProduct("DXSpider Desk")]

static class Setup
{
    const string Name = "DXSpider Desk";
    const string OldName = "Cluster Agent"; // nazwa do wersji 1.0.0
    static readonly bool Pl = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";
    static string T(string pl, string en) { return Pl ? pl : en; }

    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        bool quiet = args.Length > 0 && args[0] == "/quiet";
        string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
        string target = Path.Combine(programs, Name);
        string version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        string question = File.Exists(Path.Combine(target, Name + ".exe")) ? T("Zaktualizować program DXSpider Desk do wersji ", "Update DXSpider Desk to version ") : T("Zainstalować program DXSpider Desk ", "Install DXSpider Desk ");
        if (!quiet && MessageBox.Show(question + version + "?\n\n" + T("Katalog: ", "Folder: ") + target, Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 1;
        while (Running(target) || Running(Path.Combine(programs, OldName)))
        {
            if (quiet) return 2;
            if (MessageBox.Show(T("Program jest uruchomiony. Zamknij jego okno i kliknij Ponów.", "The program is running. Close its window and click Retry."), Name, MessageBoxButtons.RetryCancel, MessageBoxIcon.Warning) != DialogResult.Retry) return 1;
        }
        Exception error = null;
        var work = new Thread(delegate() { try { Install(programs, target, version); } catch (Exception e) { error = e; } });
        work.SetApartmentState(ApartmentState.STA);
        work.Start();
        if (!quiet)
            using (var form = new Form { Text = Name, ClientSize = new Size(340, 90), FormBorderStyle = FormBorderStyle.FixedDialog, ControlBox = false, StartPosition = FormStartPosition.CenterScreen })
            {
                form.Controls.Add(new Label { Text = T("Instaluję…", "Installing…"), Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter });
                var timer = new System.Windows.Forms.Timer { Interval = 200, Enabled = true };
                timer.Tick += delegate { if (!work.IsAlive) form.Close(); };
                form.ShowDialog();
            }
        work.Join();
        if (error != null)
        {
            if (!quiet) MessageBox.Show(T("Instalacja się nie udała: ", "Installation failed: ") + error.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 3;
        }
        if (!quiet && MessageBox.Show(T("Gotowe. Ikona jest na pulpicie i w menu Start.\n\nUruchomić program teraz?", "Done. The icon is on the desktop and in the Start menu.\n\nStart the program now?"), Name, MessageBoxButtons.YesNo) == DialogResult.Yes)
            Process.Start(Path.Combine(target, Name + ".exe"));
        return 0;
    }

    // Okno programu albo jego node.exe.
    static bool Running(string target)
    {
        foreach (var name in new[] { Name, OldName, "node" })
            foreach (var p in Process.GetProcessesByName(name))
                try { if (p.MainModule.FileName.StartsWith(target + "\\", StringComparison.OrdinalIgnoreCase)) return true; }
                catch (System.ComponentModel.Win32Exception) { } catch (InvalidOperationException) { }
        return false;
    }

    static void Install(string programs, string target, string version)
    {
        string fresh = target + ".nowy", old = target + ".stary";
        foreach (var d in new[] { fresh, old }) if (Directory.Exists(d)) Directory.Delete(d, true);
        Directory.CreateDirectory(programs);
        using (var zip = new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))) zip.ExtractToDirectory(fresh);
        bool moved = MoveData(true);
        // Najpierw cały nowy program, dopiero potem zamiana, żeby przerwana aktualizacja nie zostawiła połowy.
        if (Directory.Exists(target)) Directory.Move(target, old);
        try { Directory.Move(fresh, target); }
        catch { if (Directory.Exists(old)) Directory.Move(old, target); if (moved) MoveData(false); throw; }
        try { if (Directory.Exists(old)) Directory.Delete(old, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }

        string exe = Path.Combine(target, Name + ".exe");
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        foreach (var folder in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs })
        {
            dynamic link = shell.CreateShortcut(Path.Combine(Environment.GetFolderPath(folder), Name + ".lnk"));
            link.TargetPath = exe;
            link.WorkingDirectory = target;
            link.Description = "DXSpider";
            link.Save();
        }
        using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\DXSpiderDesk"))
        {
            k.SetValue("DisplayName", Name);
            k.SetValue("DisplayVersion", version);
            k.SetValue("DisplayIcon", exe);
            k.SetValue("InstallLocation", target);
            k.SetValue("UninstallString", "\"" + Path.Combine(target, "Odinstaluj.exe") + "\"");
            k.SetValue("NoModify", 1);
            k.SetValue("NoRepair", 1);
        }
        RemoveOld(Path.Combine(programs, OldName));
    }

    // Ustawienia, dziennik i profile zapisane pod dawną nazwą programu. Istniejących danych nie nadpisuje.
    static bool MoveData(bool forward)
    {
        string data = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        string from = Path.Combine(data, forward ? OldName : Name), to = Path.Combine(data, forward ? Name : OldName);
        if (!Directory.Exists(from) || Directory.Exists(to)) return false;
        Directory.Move(from, to);
        return true;
    }

    // Program pod dawną nazwą: tylko katalog, który na pewno jest nasz, jego skróty i wpis w Ustawieniach Windows.
    static void RemoveOld(string folder)
    {
        if (!File.Exists(Path.Combine(folder, @"app\server.js"))) return;
        try
        {
            foreach (var place in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs })
                File.Delete(Path.Combine(Environment.GetFolderPath(place), OldName + ".lnk"));
            Directory.Delete(folder, true);
            Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\ClusterAgent", false);
        }
        catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
