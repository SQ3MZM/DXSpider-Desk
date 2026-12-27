// Okno programu. Stronę pokazuje WebView2, składnik Windows, który aktualizuje się sam.
// Strona i SSH działają w osobnym procesie: node.exe z tym samym server.js co przy start.cmd.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("DXSpider Desk")]
[assembly: AssemblyProduct("DXSpider Desk")]

static class Program
{
    public const string Name = "DXSpider Desk";
    public static readonly string Port = Environment.GetEnvironmentVariable("PORT") ?? "8123";
    public static readonly string Address = "http://127.0.0.1:" + Port;
    public static readonly string Data = Environment.GetEnvironmentVariable("DATA_DIR") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), Name);
    public static readonly string LogFile = Path.Combine(Data, "program.log");
    static readonly bool Pl = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";
    public static string T(string pl, string en) { return Pl ? pl : en; }

    [STAThread]
    static int Main()
    {
        // Po starcie z instalatora Windows przekazuje tryb zgodności dalej. Okno i serwer go nie potrzebują.
        Environment.SetEnvironmentVariable("__COMPAT_LAYER", null);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool first;
        using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\DXSpiderDeskShow" + Port, out first))
        {
            // Drugie kliknięcie ikony pokazuje okno, które już działa.
            if (!first) { Native.AllowSetForegroundWindow(-1); show.Set(); return 0; }
            try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
            catch (WebView2RuntimeNotFoundException)
            {
                if (MessageBox.Show(T("Brakuje składnika Windows o nazwie WebView2 Runtime. Bez niego okno się nie otworzy.\n\nOtworzyć stronę Microsoftu, z której można go pobrać?", "The Windows component WebView2 Runtime is missing. The window cannot open without it.\n\nOpen the Microsoft page where you can download it?"), Name, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                    Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/");
                return 1;
            }
            Directory.CreateDirectory(Data);
            using (var window = new MainWindow(show)) { Application.Run(window); return window.Failed ? 1 : 0; }
        }
    }
}

static class Native
{
    [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int process);
    [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
}

// Okno ze stroną programu. Pomoc otwiera się w drugim takim samym.
class PageWindow : Form
{
    protected readonly WebView2 View = new WebView2 { Dock = DockStyle.Fill };
    static CoreWebView2Environment environment;

    protected PageWindow(int width, int height)
    {
        Text = Program.Name;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = SystemColors.Window;
        StartPosition = FormStartPosition.CenterScreen;
        // Skala z całego ekranu: CreateGraphics() okna utworzyłoby je za wcześnie, w złym rozmiarze i miejscu.
        float scale;
        using (var g = Graphics.FromHwnd(IntPtr.Zero)) scale = g.DpiX / 96f;
        var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min((int)(width * scale), screen.Width), Math.Min((int)(height * scale), screen.Height));
        MinimumSize = new Size(Math.Min((int)(700 * scale), screen.Width), Math.Min((int)(500 * scale), screen.Height));
        Controls.Add(View);
    }

    static bool Ours(string url) { return url.StartsWith(Program.Address + "/", StringComparison.Ordinal); }
    static void Outside(string url) { if (url.StartsWith("https://", StringComparison.Ordinal)) Process.Start(url); }

    protected async Task Open(string url)
    {
        if (environment == null) environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Data, "webview"));
        await View.EnsureCoreWebView2Async(environment);
        var page = View.CoreWebView2;
        page.Settings.AreDevToolsEnabled = false;
        page.Settings.AreHostObjectsAllowed = false;
        page.Settings.IsWebMessageEnabled = false;
        page.Settings.IsStatusBarEnabled = false;
        page.Settings.IsPasswordAutosaveEnabled = false;
        page.Settings.IsGeneralAutofillEnabled = false;
        // Okna pokazują tylko strony programu. Reszta adresów idzie do zwykłej przeglądarki.
        page.NavigationStarting += (s, e) => { if (!Ours(e.Uri)) { e.Cancel = true; if (e.IsUserInitiated) Outside(e.Uri); } };
        page.NewWindowRequested += (s, e) =>
        {
            e.Handled = true;
            if (Ours(e.Uri)) new HelpWindow(e.Uri).Show();
            else if (e.IsUserInitiated) Outside(e.Uri);
        };
        page.PermissionRequested += (s, e) =>
            e.State = Ours(e.Uri) && e.PermissionKind == CoreWebView2PermissionKind.Notifications ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
        page.Navigate(url);
    }
}

class HelpWindow : PageWindow
{
    public HelpWindow(string url) : base(900, 850) { Shown += async (s, e) => { try { await Open(url); } catch (Exception) { Close(); } }; }
}

class MainWindow : PageWindow
{
    public bool Failed;
    readonly RegisteredWaitHandle waiting;
    readonly object writing = new object();
    Process server;
    bool ending;
    DateTime reopened;

    public MainWindow(EventWaitHandle show) : base(1500, 950)
    {
        waiting = ThreadPool.RegisterWaitForSingleObject(show, (s, t) => Later(Reopen), null, -1, false);
        Load += async (s, e) => { try { await Start(); } catch (Exception x) { Log(x.ToString()); Fail(Program.T("Nie udało się uruchomić programu.", "The program could not be started.")); } };
    }

    void Later(Action what) { try { BeginInvoke(what); } catch (InvalidOperationException) { } }

    async Task Start()
    {
        if (!await Alive()) await StartServer();
        await Open(Program.Address + "/");
        View.Focus();
    }

    async Task StartServer()
    {
        string here = AppDomain.CurrentDomain.BaseDirectory;
        lock (writing) File.WriteAllText(Program.LogFile, "");
        var info = new ProcessStartInfo(Path.Combine(here, "node.exe"), "server.js") { WorkingDirectory = Path.Combine(here, "app"), UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
        info.EnvironmentVariables["DATA_DIR"] = Program.Data;
        info.EnvironmentVariables["PORT"] = Program.Port;
        info.EnvironmentVariables["WINDOW"] = "1";
        server = new Process { StartInfo = info, EnableRaisingEvents = true };
        server.OutputDataReceived += (s, e) => { if (e.Data != null) Log(e.Data); };
        server.ErrorDataReceived += (s, e) => { if (e.Data != null) Log(e.Data); };
        server.Exited += (s, e) => Later(ServerEnded);
        server.Start();
        server.BeginOutputReadLine();
        server.BeginErrorReadLine();
        for (int i = 0; !await Alive(); i++)
        {
            if (i > 100 || server.HasExited) throw new Exception("Serwer strony nie odpowiada.");
            await Task.Delay(100);
        }
    }

    void Log(string line)
    {
        try { lock (writing) File.AppendAllText(Program.LogFile, DateTime.Now.ToString("s") + " " + line + Environment.NewLine); }
        catch (IOException) { }
    }

    static async Task<string> Post(string path)
    {
        var r = (HttpWebRequest)WebRequest.Create(Program.Address + path);
        r.Method = "POST";
        r.ContentType = "application/json";
        r.Proxy = null;
        using (var body = await r.GetRequestStreamAsync()) await body.WriteAsync(new byte[] { 123, 125 }, 0, 2);
        using (var answer = await r.GetResponseAsync())
        using (var reader = new StreamReader(answer.GetResponseStream())) return await reader.ReadToEndAsync();
    }

    static async Task<bool> Alive()
    {
        try { return (await Post("/api/version")).Contains("\"version\""); } catch (WebException) { return false; }
    }

    async void ServerEnded()
    {
        if (ending) { Finish(); return; }
        // Okno otwarte ponownie w chwili, gdy serwer strony właśnie się kończył.
        if (DateTime.Now - reopened < TimeSpan.FromSeconds(5))
            try { reopened = DateTime.MinValue; await StartServer(); View.CoreWebView2.Navigate(Program.Address + "/"); return; } catch (Exception x) { Log(x.ToString()); }
        Fail(Program.T("Program przerwał działanie.", "The program has stopped working."));
    }

    void Finish() { waiting.Unregister(null); ending = true; Application.ExitThread(); }

    void Fail(string text)
    {
        if (ending) return;
        ending = Failed = true;
        MessageBox.Show(text + "\n\n" + Program.T("Szczegóły są w pliku ", "Details are in the file ") + Program.LogFile, Program.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
        if (server != null) try { server.Kill(); } catch (InvalidOperationException) { }
        Finish();
    }

    // Zamknięcie okna: program kończy się od razu albo po dokończeniu zmiany, która trwa na serwerze.
    protected override async void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (e.CloseReason == CloseReason.WindowsShutDown || Failed) return;
        if (ending) { e.Cancel = true; return; }
        e.Cancel = ending = true;
        Hide();
        foreach (var other in new System.Collections.ArrayList(Application.OpenForms)) if (other is HelpWindow) ((Form)other).Close();
        // Prośba jest powtarzana: strona, która wczyta się tuż po zamknięciu okna, odwołuje poprzednią.
        while (ending && !Failed)
        {
            try { await Post("/api/quit"); }
            catch (WebException x)
            {
                // Okno zamknięte, zanim serwer strony zaczął słuchać: nic jeszcze nie robi, więc można go przerwać.
                if (x.Status == WebExceptionStatus.ConnectFailure && server != null)
                    try { server.Kill(); } catch (InvalidOperationException) { } catch (System.ComponentModel.Win32Exception) { }
                Finish();
                return;
            }
            if (server == null || server.HasExited) { Finish(); return; }
            await Task.Delay(1000);
        }
    }

    void Reopen()
    {
        if (ending)
        {
            if (Failed) return;
            ending = false;
            reopened = DateTime.Now;
            if (View.CoreWebView2 != null) View.CoreWebView2.Navigate(Program.Address + "/");
            Show();
        }
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        Native.SetForegroundWindow(Handle);
    }
}
