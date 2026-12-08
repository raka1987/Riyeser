// Riyeser Invoices - the Windows window.
//
// Starts the local server (node.exe app\server\main.mjs) on a free port on
// 127.0.0.1, waits for it to answer, and shows the screens in a WebView2
// window. Closing the window stops the server. Opening the program again while
// it runs brings the open window to the front. Links to websites open in the
// person's own browser.
//
// No Windows title bar: the app's own top banner is the title bar. Pressing on an empty part of it moves the window,
// and its minimise / maximise / close buttons send a message here. The window keeps its normal Windows frame
// behaviour underneath (resize from the edges, snap, Win+arrows, shadow).
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Riyeser.Invoices
{
    static class Program
    {
        const string MutexName = "Riyeser.Invoices.SingleInstance";
        const string ShowEventName = "Riyeser.Invoices.ShowWindow";

        [STAThread]
        static void Main()
        {
            bool first;
            using (var mutex = new Mutex(true, MutexName, out first))
            {
                if (!first)
                {
                    try { EventWaitHandle.OpenExisting(ShowEventName).Set(); } catch { }
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainWindow(ShowEventName));
            }
        }
    }

    sealed class MainWindow : Form
    {
        readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
        readonly Label status = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 11f), ForeColor = Color.FromArgb(91, 103, 128), Text = "Opening Riyeser Invoices…" };
        readonly EventWaitHandle showSignal;
        Process server;
        int port;

        // ---- Window without a title bar -------------------------------------------------------
        const int WM_NCCALCSIZE = 0x83, WM_NCHITTEST = 0x84, WM_NCLBUTTONDOWN = 0xA1, HTCAPTION = 2;
        const int HTLEFT = 10, HTRIGHT = 11, HTTOP = 12, HTTOPLEFT = 13, HTTOPRIGHT = 14, HTBOTTOM = 15, HTBOTTOMLEFT = 16, HTBOTTOMRIGHT = 17;
        const int Grip = 5;   // the resize edge, in pixels around the page
        [DllImport("user32.dll")] static extern bool ReleaseCapture();
        [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
        [StructLayout(LayoutKind.Sequential)] struct Margins { public int L, R, T, B; }
        [DllImport("dwmapi.dll")] static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref Margins m);
        [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // Keeps the Windows shadow (and rounded corners on Windows 11) without a title bar.
            try { var m = new Margins { L = 0, R = 0, T = 1, B = 0 }; DwmExtendFrameIntoClientArea(Handle, ref m); } catch { }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
            {
                // The whole window is page. Maximised, Windows puts the frame off-screen, so pull the page back in.
                if (WindowState == FormWindowState.Maximized)
                {
                    var r = (Rect)Marshal.PtrToStructure(m.LParam, typeof(Rect));
                    int fx = GetSystemMetrics(32) + GetSystemMetrics(92), fy = GetSystemMetrics(33) + GetSystemMetrics(92);
                    r.L += fx; r.R -= fx; r.T += fy; r.B -= fy;
                    Marshal.StructureToPtr(r, m.LParam, false);
                }
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == WM_NCHITTEST && WindowState == FormWindowState.Normal)
            {
                var p = PointToClient(new Point(unchecked((short)(long)m.LParam), unchecked((short)((long)m.LParam >> 16))));
                bool l = p.X < Grip, r = p.X >= ClientSize.Width - Grip, t = p.Y < Grip, b = p.Y >= ClientSize.Height - Grip;
                int hit = t && l ? HTTOPLEFT : t && r ? HTTOPRIGHT : b && l ? HTBOTTOMLEFT : b && r ? HTBOTTOMRIGHT : l ? HTLEFT : r ? HTRIGHT : t ? HTTOP : b ? HTBOTTOM : 0;
                if (hit != 0) { m.Result = (IntPtr)hit; return; }
            }
            base.WndProc(ref m);
        }

        void FitPadding() { Padding = WindowState == FormWindowState.Maximized ? Padding.Empty : new Padding(Grip); }

        void TellPage()
        {
            try { web.CoreWebView2?.PostWebMessageAsJson("{\"maximized\":" + (WindowState == FormWindowState.Maximized ? "true" : "false") + "}"); } catch { }
        }

        // Messages from the banner: { win: drag | min | max | close | state }.
        void OnPageMessage(string json)
        {
            string Has(string w) => json.Contains("\"" + w + "\"") ? w : null;
            if (Has("drag") != null)
            {
                ReleaseCapture();
                SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
            }
            else if (Has("min") != null) WindowState = FormWindowState.Minimized;
            else if (Has("max") != null) WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
            else if (Has("close") != null) Close();
            else if (Has("state") != null) TellPage();
        }

        static string Root => AppDomain.CurrentDomain.BaseDirectory;
        static string DataDir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Riyeser", "Invoices");

        public MainWindow(string showEventName)
        {
            Text = "Riyeser Invoices 2";
            MinimumSize = new Size(960, 640);
            Size = new Size(1360, 880);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(222, 227, 234);   // the thin edge you can grab to resize
            FitPadding();
            Resize += (s, e) => { FitPadding(); TellPage(); };
            try { Icon = new Icon(Path.Combine(Root, "riyeser-invoices.ico")); } catch { }
            Controls.Add(status);

            showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, showEventName);
            var watcher = new Thread(() =>
            {
                while (showSignal.WaitOne())
                {
                    try { BeginInvoke(new Action(BringToFront2)); } catch { return; }
                }
            }) { IsBackground = true };
            watcher.Start();

            Shown += async (s, e) => await StartAsync();
            FormClosed += (s, e) => StopServer();
        }

        void BringToFront2()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
        }

        static int FreePort()
        {
            foreach (var p in new[] { 3311, 3312, 3313, 3314, 3315 })
            {
                try { var l = new TcpListener(IPAddress.Loopback, p); l.Start(); l.Stop(); return p; } catch { }
            }
            var any = new TcpListener(IPAddress.Loopback, 0); any.Start();
            var port = ((IPEndPoint)any.LocalEndpoint).Port; any.Stop();
            return port;
        }

        async Task StartAsync()
        {
            try
            {
                Directory.CreateDirectory(DataDir);
                port = FreePort();
                var node = Path.Combine(Root, "node", "node.exe");
                var main = Path.Combine(Root, "app", "server", "main.mjs");
                if (!File.Exists(node) || !File.Exists(main)) throw new Exception("Some program files are missing. Please reinstall Riyeser Invoices.");
                var log = Path.Combine(DataDir, "server.log");
                server = new Process
                {
                    StartInfo = new ProcessStartInfo(node, "--no-warnings \"" + main + "\" --port=" + port + " --data=\"" + DataDir + "\"")
                    {
                        UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.Combine(Root, "app"),
                        RedirectStandardOutput = true, RedirectStandardError = true,
                    },
                    EnableRaisingEvents = true,
                };
                var writer = new StreamWriter(log, false) { AutoFlush = true };
                server.OutputDataReceived += (s, e) => { if (e.Data != null) lock (writer) writer.WriteLine(e.Data); };
                server.ErrorDataReceived += (s, e) => { if (e.Data != null) lock (writer) writer.WriteLine(e.Data); };
                server.Start();
                server.BeginOutputReadLine(); server.BeginErrorReadLine();

                var url = "http://127.0.0.1:" + port + "/";
                using (var http = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromSeconds(2) })
                {
                    var ready = false;
                    for (var i = 0; i < 100 && !ready; i++)
                    {
                        if (server.HasExited) throw new Exception("Riyeser Invoices could not start. Details are in " + log);
                        try { ready = (await http.GetAsync(url + "api/about")).IsSuccessStatusCode; } catch { }
                        if (!ready) await Task.Delay(150);
                    }
                    if (!ready) throw new Exception("Riyeser Invoices took too long to start. Details are in " + log);
                }

                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(DataDir, "WebView2"));
                await web.EnsureCoreWebView2Async(env);
                var core = web.CoreWebView2;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = true;
                // Our own pages stay inside; anything else opens in the person's browser.
                core.NewWindowRequested += (s, e) => { e.Handled = true; OpenOutside(e.Uri); };
                core.NavigationStarting += (s, e) =>
                {
                    if (!e.Uri.StartsWith(url, StringComparison.OrdinalIgnoreCase)) { e.Cancel = true; OpenOutside(e.Uri); }
                };
                core.DocumentTitleChanged += (s, e) => Text = core.DocumentTitle + " (new)";
                core.WebMessageReceived += (s, e) => { try { OnPageMessage(e.WebMessageAsJson ?? ""); } catch { } };
                Controls.Remove(status);
                Controls.Add(web);
                web.Source = new Uri(url);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                status.Text = "Riyeser Invoices needs Microsoft Edge WebView2, which is part of Windows.\nRun the Riyeser Invoices Setup again to add it.";
            }
            catch (Exception ex)
            {
                status.Text = ex.Message;
            }
        }

        static void OpenOutside(string uri)
        {
            if (uri != null && (uri.StartsWith("https://") || uri.StartsWith("http://") || uri.StartsWith("mailto:")))
            {
                try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch { }
            }
        }

        void StopServer()
        {
            try { if (server != null && !server.HasExited) { server.Kill(); server.WaitForExit(3000); } } catch { }
        }
    }
}
