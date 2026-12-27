// Installer: unpacks the program for the current user, without administrator rights. Run again, it updates.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("DXSpider Desk Setup")]
[assembly: AssemblyProduct("DXSpider Desk")]

static class Setup
{
    const string Name = "DXSpider Desk";
    const string OldName = "Cluster Agent"; // name up to version 1.0.0
    static readonly bool Pl = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";
    static string T(string pl, string en) { return Pl ? pl : en; }

    static readonly string Programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
    static readonly string Target = Path.Combine(Programs, Name);
    static readonly string Version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);

    [STAThread]
    static int Main(string[] args)
    {
        bool first;
        using (new Mutex(true, @"Local\DXSpiderDeskSetup", out first))
        {
            // The installer clicked a second time while the first one is still working.
            if (!first) return 4;
            if (args.Length > 0 && args[0] == "/quiet")
            {
                if (Running()) return 2;
                try { Install(); return 0; } catch (Exception) { return 3; }
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var form = new SetupWindow()) { Application.Run(form); return form.Done ? 0 : 1; }
        }
    }

    // One window and one button. At the end the program opens by itself.
    class SetupWindow : Form
    {
        public bool Done;
        volatile bool cancelled;
        bool working, copying;
        readonly Label text = new Label { AutoSize = true, Margin = new Padding(0, 6, 0, 12) };
        readonly ProgressBar bar = new ProgressBar { Style = ProgressBarStyle.Marquee, Size = new Size(420, 14), Visible = false, Margin = new Padding(0, 0, 0, 12) };
        readonly Button go = new Button { AutoSize = true, MinimumSize = new Size(180, 40), Margin = new Padding(0, 0, 10, 0) };
        readonly Button cancel = new Button { AutoSize = true, MinimumSize = new Size(100, 40), Margin = Padding.Empty, Text = T("Anuluj", "Cancel") };

        public SetupWindow()
        {
            bool update = File.Exists(Path.Combine(Target, Setup.Name + ".exe")) || File.Exists(Path.Combine(Programs, OldName, OldName + ".exe"));
            Text = Setup.Name;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Font = new Font("Segoe UI", 10);
            AutoScaleDimensions = new SizeF(96, 96);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoSize = true;
            AutoSizeMode = AutoSizeMode.GrowAndShrink;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = MinimizeBox = false;
            // Scale taken from the whole screen: the form's CreateGraphics() would create the window too early, with the wrong size and position.
            float scale;
            using (var g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX / 96f;
            text.MaximumSize = new Size((int)(420 * scale), 0);
            text.MinimumSize = new Size((int)(420 * scale), 0);
            StartPosition = FormStartPosition.CenterScreen;
            Padding = new Padding(22, 16, 22, 18);
            var all = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Location = new Point(22, 16) };
            all.Controls.Add(new Label { AutoSize = true, Margin = Padding.Empty, Font = new Font("Segoe UI", 16), Text = Setup.Name + " " + Version });
            all.Controls.Add(text);
            all.Controls.Add(bar);
            var buttons = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false, Margin = Padding.Empty };
            buttons.Controls.Add(go);
            buttons.Controls.Add(cancel);
            all.Controls.Add(buttons);
            Controls.Add(all);
            go.Text = update ? T("Zaktualizuj", "Update") : T("Zainstaluj", "Install");
            text.Text = (update ? T("Twoje ustawienia zostaną. Po aktualizacji program otworzy się sam.", "Your settings will stay. The program will open by itself after the update.")
                    : T("Ikona pojawi się na pulpicie, a program otworzy się sam.", "The icon will appear on the desktop and the program will open by itself."))
                + (WebViewInstalled() ? "" : "\n\n" + T("Brakuje składnika Windows o nazwie WebView2. Instalator pobierze go od Microsoftu, potrzebny jest internet.", "The Windows component WebView2 is missing. The installer will download it from Microsoft, so an internet connection is needed."))
                + (Running() ? "\n\n" + T("Program jest teraz otwarty. Instalator sam go zamknie.", "The program is open now. The installer will close it for you.") : "");
            AcceptButton = go;
            CancelButton = cancel;
            go.Click += delegate { Begin(); };
            cancel.Click += delegate { Close(); };
        }

        void Say(string what) { Invoke((Action)delegate { text.Text = what; }); }

        void Begin()
        {
            working = true;
            cancelled = false;
            go.Enabled = false;
            bar.Visible = true;
            var work = new Thread(Work) { IsBackground = true };
            work.SetApartmentState(ApartmentState.STA);
            work.Start();
        }

        void Work()
        {
            try
            {
                if (!WebViewInstalled())
                {
                    Say(T("Pobieram i instaluję WebView2 od Microsoftu. To może potrwać kilka minut…", "Downloading and installing WebView2 from Microsoft. This may take a few minutes…"));
                    GetWebView();
                }
                CloseProgram();
                bool go = false;
                Invoke((Action)delegate { if (!cancelled) { go = copying = true; cancel.Enabled = false; } });
                if (!go) return;
                Say(T("Instaluję…", "Installing…"));
                Install();
                Process.Start(Path.Combine(Target, Setup.Name + ".exe"));
                Invoke((Action)delegate { Done = true; working = copying = false; Close(); });
            }
            catch (Exception e)
            {
                if (cancelled) return;
                Invoke((Action)delegate
                {
                    working = copying = false;
                    bar.Visible = false;
                    text.Text = T("Nie udało się: ", "It did not work: ") + e.Message;
                    go.Text = T("Spróbuj ponownie", "Try again");
                    go.Enabled = cancel.Enabled = true;
                });
            }
        }

        // Closes the program just like the X button: it then finishes a change in progress on the server. Never kills it.
        void CloseProgram()
        {
            for (int i = 0; !cancelled && Running(); i++)
            {
                if (i == 0) Say(T("Zamykam otwarty program…", "Closing the open program…"));
                if (i == 20) Say(T("Program jeszcze się nie zamknął. Może kończyć zmianę na serwerze, więc instalator czeka. Jeśli widać jego okno, zamknij je.", "The program has not closed yet. It may be finishing a change on the server, so the installer is waiting. If you can see its window, close it."));
                foreach (var p in Ours()) try { p.CloseMainWindow(); } catch (InvalidOperationException) { }
                Thread.Sleep(500);
            }
        }

        // The file copying itself is not interrupted.
        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (copying && e.CloseReason != CloseReason.WindowsShutDown) e.Cancel = true;
            else if (working) cancelled = true;
            base.OnFormClosing(e);
        }
    }

    const string WebViewKey = @"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    const string WebViewAddress = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

    static bool WebViewInstalled()
    {
        foreach (var key in new[] { @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\" + WebViewKey, @"HKEY_CURRENT_USER\Software\" + WebViewKey })
        {
            var version = Registry.GetValue(key, "pv", null) as string;
            if (!string.IsNullOrEmpty(version) && version != "0.0.0.0") return true;
        }
        return false;
    }

    static void GetWebView()
    {
        string folder = Path.Combine(Path.GetTempPath(), "DXSpiderDesk-" + Guid.NewGuid().ToString("N")), file = Path.Combine(folder, "MicrosoftEdgeWebview2Setup.exe");
        Directory.CreateDirectory(folder);
        try
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            using (var web = new WebClient()) web.DownloadFile(WebViewAddress, file);
            if (!Signature.FromMicrosoft(file)) throw new Exception(T("pobrany plik nie ma podpisu Microsoftu, więc go nie uruchamiam.", "the downloaded file is not signed by Microsoft, so it was not run."));
            using (var p = Process.Start(new ProcessStartInfo(file, "/silent /install") { UseShellExecute = false })) p.WaitForExit();
            if (!WebViewInstalled()) throw new Exception(T("WebView2 się nie zainstalował.", "WebView2 was not installed."));
        }
        finally { try { Directory.Delete(folder, true); } catch (IOException) { } catch (UnauthorizedAccessException) { } }
    }

    // Processes from the program's directory, also under the old name: the window or its node.exe.
    static System.Collections.Generic.List<Process> Ours()
    {
        var found = new System.Collections.Generic.List<Process>();
        foreach (var name in new[] { Name, OldName, "node" })
            foreach (var p in Process.GetProcessesByName(name))
                try
                {
                    string file = p.MainModule.FileName;
                    if (file.StartsWith(Target + "\\", StringComparison.OrdinalIgnoreCase) || file.StartsWith(Path.Combine(Programs, OldName) + "\\", StringComparison.OrdinalIgnoreCase)) found.Add(p);
                }
                catch (System.ComponentModel.Win32Exception) { } catch (InvalidOperationException) { }
        return found;
    }
    static bool Running() { return Ours().Count > 0; }

    static void Install()
    {
        string programs = Programs, target = Target, version = Version;
        string fresh = target + ".nowy", old = target + ".stary";
        foreach (var d in new[] { fresh, old }) if (Directory.Exists(d)) Directory.Delete(d, true);
        Directory.CreateDirectory(programs);
        using (var zip = new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))) zip.ExtractToDirectory(fresh);
        bool moved = MoveData(true);
        // The whole new program first and only then the swap, so that an interrupted update does not leave half of it.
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

    // Settings, action log and profiles saved under the program's old name. Existing data is not overwritten.
    static bool MoveData(bool forward)
    {
        string data = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        string from = Path.Combine(data, forward ? OldName : Name), to = Path.Combine(data, forward ? Name : OldName);
        if (!Directory.Exists(from) || Directory.Exists(to)) return false;
        Directory.Move(from, to);
        return true;
    }

    // The program under its old name: only a directory that is certainly ours, its shortcuts and its entry in Windows Settings.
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

// Does the file have a valid Microsoft signature. Windows itself checks this (WinVerifyTrust).
static class Signature
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct FileInfo { public int Size; public string Path; public IntPtr File, Subject; }
    [StructLayout(LayoutKind.Sequential)]
    struct TrustData { public int Size; public IntPtr Policy, Sip; public int Ui, Revocation, Union; public IntPtr File; public int StateAction; public IntPtr State, Url; public int Flags, UiContext; public IntPtr Settings; }
    [DllImport("wintrust.dll")] static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref TrustData data);

    public static bool FromMicrosoft(string path)
    {
        var action = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
        var info = new FileInfo { Size = Marshal.SizeOf(typeof(FileInfo)), Path = path };
        IntPtr memory = Marshal.AllocHGlobal(info.Size);
        Marshal.StructureToPtr(info, memory, false);
        try
        {
            // No windows (Ui 2), file signature (Union 1).
            var data = new TrustData { Size = Marshal.SizeOf(typeof(TrustData)), Ui = 2, Union = 1, File = memory };
            if (WinVerifyTrust(new IntPtr(-1), ref action, ref data) != 0) return false;
        }
        finally { Marshal.DestroyStructure(memory, typeof(FileInfo)); Marshal.FreeHGlobal(memory); }
        using (var c = new X509Certificate2(X509Certificate.CreateFromSignedFile(path)))
            return c.GetNameInfo(X509NameType.SimpleName, false) == "Microsoft Corporation";
    }
}
