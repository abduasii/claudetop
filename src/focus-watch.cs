using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using Accessibility;
using Windows.Media.Control;

static class Fg {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out Rect rect);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("kernel32.dll")] static extern bool SetProcessWorkingSetSize(IntPtr hProcess, IntPtr min, IntPtr max);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  public static void TrimMemory() {
    try { SetProcessWorkingSetSize(GetCurrentProcess(), new IntPtr(-1), new IntPtr(-1)); } catch {}
  }
  public static void SendCtrlW() {
    keybd_event(0x11, 0, 0, UIntPtr.Zero);
    keybd_event(0x57, 0, 0, UIntPtr.Zero);
    keybd_event(0x57, 0, 2, UIntPtr.Zero);
    keybd_event(0x11, 0, 2, UIntPtr.Zero);
  }
  public static void Bring(IntPtr hWnd) {
    if (IsIconic(hWnd)) ShowWindow(hWnd, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(hWnd);
  }
}

static class Taskbar {
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO {
    public int cbSize; public Fg.Rect rcMonitor; public Fg.Rect rcWork; public uint dwFlags;
  }
  [StructLayout(LayoutKind.Sequential)] public struct APPBARDATA {
    public uint cbSize; public IntPtr hWnd; public uint uCallbackMessage; public uint uEdge; public Fg.Rect rc; public int lParam;
  }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  delegate bool MonProc(IntPtr hMon, IntPtr hdc, ref Fg.Rect lprc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprc, MonProc lpfn, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr hMon, ref MONITORINFO lpmi);
  [DllImport("shell32.dll")] static extern uint SHAppBarMessage(uint dwMessage, ref APPBARDATA pData);
  [DllImport("user32.dll")] static extern IntPtr SetProcessDpiAwarenessContext(IntPtr dpiContext);

  static bool autoHide = false;
  static readonly List<KeyValuePair<IntPtr, bool>> trays = new List<KeyValuePair<IntPtr, bool>>();
  static readonly List<MONITORINFO> monitors = new List<MONITORINFO>();
  static long lastScanMs = -1;
  static readonly StringBuilder snapSb = new StringBuilder(128);
  static readonly int[] lastInts = new int[32];
  static int lastCount = -1;
  static string cachedSnap = "0";

  public static bool IsAutoHide { get { return autoHide; } }
  public static void EnableDpi() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {} }

  static long IntersectArea(Fg.Rect a, Fg.Rect b) {
    long w = Math.Max(0, Math.Min(a.Right, b.Right) - Math.Max(a.Left, b.Left));
    long h = Math.Max(0, Math.Min(a.Bottom, b.Bottom) - Math.Max(a.Top, b.Top));
    return w * h;
  }

  static int MatchMonitor(Fg.Rect r, bool isPrimaryTray) {
    int bestIdx = -1;
    long bestScore = -1;
    for (int i = 0; i < monitors.Count; i++) {
      bool mPri = (monitors[i].dwFlags & 1) != 0;
      if (monitors.Count > 1 && isPrimaryTray != mPri) continue;
      var m = monitors[i].rcMonitor;
      long score = IntersectArea(r, m);
      if (r.Right > m.Left && r.Left < m.Right &&
          (Math.Abs(r.Top - m.Bottom) <= 8 || Math.Abs(r.Bottom - m.Top) <= 8 ||
           Math.Abs(r.Bottom - m.Bottom) <= 4 || Math.Abs(r.Top - m.Top) <= 4)) {
        score += 10000000L;
      }
      if (r.Bottom > m.Top && r.Top < m.Bottom &&
          (Math.Abs(r.Left - m.Right) <= 8 || Math.Abs(r.Right - m.Left) <= 8 ||
           Math.Abs(r.Left - m.Left) <= 4 || Math.Abs(r.Right - m.Right) <= 4)) {
        score += 10000000L;
      }
      if (score > bestScore) { bestScore = score; bestIdx = i; }
    }
    return bestIdx;
  }

  static void RefreshMeta() {
    var abd = new APPBARDATA();
    abd.cbSize = (uint)Marshal.SizeOf(typeof(APPBARDATA));
    uint st = 0;
    try { st = SHAppBarMessage(4, ref abd); } catch {}
    autoHide = (st & 1) != 0;
    trays.Clear();
    monitors.Clear();
    if (!autoHide) return;
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr hm, IntPtr hdc, ref Fg.Rect lprc, IntPtr lp) => {
      var mi = new MONITORINFO();
      mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
      if (GetMonitorInfo(hm, ref mi)) monitors.Add(mi);
      return true;
    }, IntPtr.Zero);
    var main = FindWindow("Shell_TrayWnd", null);
    if (main != IntPtr.Zero) trays.Add(new KeyValuePair<IntPtr, bool>(main, true));
    var sb = new StringBuilder(64);
    EnumWindows((h, l) => {
      sb.Clear();
      GetClassName(h, sb, 64);
      if (sb.ToString() == "Shell_SecondaryTrayWnd") trays.Add(new KeyValuePair<IntPtr, bool>(h, false));
      return true;
    }, IntPtr.Zero);
  }

  public static string Snapshot(long nowMs) {
    if (lastScanMs < 0 || nowMs - lastScanMs >= 4000) {
      lastScanMs = nowMs;
      RefreshMeta();
    }
    if (!autoHide) { lastCount = -1; return cachedSnap = "0"; }
    int n = 0;
    bool changed = lastCount < 0;
    for (int t = 0; t < trays.Count; t++) {
      var kv = trays[t];
      if (!IsWindowVisible(kv.Key)) continue;
      Fg.Rect r;
      if (!Fg.GetWindowRect(kv.Key, out r)) continue;
      int idx = MatchMonitor(r, kv.Value);
      if (idx < 0) continue;
      var m = monitors[idx].rcMonitor;
      int pri = (monitors[idx].dwFlags & 1) != 0 ? 1 : 0;
      if (n + 9 <= lastInts.Length) {
        if (lastInts[n] != r.Left || lastInts[n + 1] != r.Top || lastInts[n + 2] != r.Right || lastInts[n + 3] != r.Bottom ||
            lastInts[n + 4] != m.Left || lastInts[n + 5] != m.Top || lastInts[n + 6] != m.Right || lastInts[n + 7] != m.Bottom ||
            lastInts[n + 8] != pri) {
          changed = true;
          lastInts[n] = r.Left; lastInts[n + 1] = r.Top; lastInts[n + 2] = r.Right; lastInts[n + 3] = r.Bottom;
          lastInts[n + 4] = m.Left; lastInts[n + 5] = m.Top; lastInts[n + 6] = m.Right; lastInts[n + 7] = m.Bottom;
          lastInts[n + 8] = pri;
        }
        n += 9;
      } else changed = true;
    }
    if (!changed && n == lastCount) return cachedSnap;
    lastCount = n;
    if (n == 0) return cachedSnap = "1\t";
    snapSb.Clear();
    snapSb.Append("1\t");
    for (int i = 0; i < n; i += 9) {
      if (i > 0) snapSb.Append(';');
      snapSb.Append(lastInts[i]).Append(',').Append(lastInts[i + 1]).Append(',').Append(lastInts[i + 2]).Append(',').Append(lastInts[i + 3])
        .Append('|')
        .Append(lastInts[i + 4]).Append(',').Append(lastInts[i + 5]).Append(',').Append(lastInts[i + 6]).Append(',').Append(lastInts[i + 7])
        .Append('|')
        .Append(lastInts[i + 8] == 1 ? '1' : '0');
    }
    return cachedSnap = snapSb.ToString();
  }
}

static class AudioProbe {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate([MarshalAs(UnmanagedType.LPStruct)] Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
  }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr AudioSessionGuid, int StreamFlags, out IntPtr SessionControl);
    int GetSimpleAudioVolume(IntPtr AudioSessionGuid, int StreamFlags, out IntPtr AudioVolume);
    int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator {
    int GetCount(out int SessionCount);
    int GetSession(int SessionCount, out IAudioSessionControl2 Session);
  }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int pRetVal);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, Guid EventContext);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, Guid EventContext);
    int GetGroupingParam(out Guid pRetVal);
    int SetGroupingParam(Guid Override, Guid EventContext);
    int RegisterAudioSessionNotification(IntPtr NewNotifications);
    int UnregisterAudioSessionNotification(IntPtr NewNotifications);
    int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
    int GetProcessId(out uint pRetVal);
  }

  static readonly HashSet<string> VideoApps = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "vlc", "mpv", "mpvnet", "mpc-hc", "mpc-hc64", "mpc-be", "mpc-be64",
    "potplayermini64", "potplayermini", "wmplayer", "ffplay", "smplayer", "celluloid", "kmplayer"
  };

  public static string ActiveVideoPlayer() {
    IMMDeviceEnumerator en = null;
    IMMDevice dev = null;
    IAudioSessionManager2 mgr = null;
    IAudioSessionEnumerator sesEnum = null;
    try {
      en = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
      if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return "";
      object mgrObj;
      if (dev.Activate(new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), 1, IntPtr.Zero, out mgrObj) != 0 || mgrObj == null) return "";
      mgr = (IAudioSessionManager2)mgrObj;
      if (mgr.GetSessionEnumerator(out sesEnum) != 0 || sesEnum == null) return "";
      int count = 0;
      sesEnum.GetCount(out count);
      for (int i = 0; i < count; i++) {
        IAudioSessionControl2 c = null;
        try {
          if (sesEnum.GetSession(i, out c) != 0 || c == null) continue;
          int st = 0;
          if (c.GetState(out st) != 0 || st != 1) continue;
          uint pid = 0;
          c.GetProcessId(out pid);
          if (pid == 0) continue;
          using (var p = Process.GetProcessById((int)pid)) {
            if (!VideoApps.Contains(p.ProcessName)) continue;
            string title = (p.MainWindowTitle ?? "").Replace('\t', ' ').Trim();
            return p.ProcessName + "\t" + title;
          }
        } catch {} finally {
          if (c != null) try { Marshal.ReleaseComObject(c); } catch {}
        }
      }
    } catch {} finally {
      if (sesEnum != null) try { Marshal.ReleaseComObject(sesEnum); } catch {}
      if (mgr != null) try { Marshal.ReleaseComObject(mgr); } catch {}
      if (dev != null) try { Marshal.ReleaseComObject(dev); } catch {}
      if (en != null) try { Marshal.ReleaseComObject(en); } catch {}
    }
    return "";
  }
}

static class Tabs {
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out object acc);
  [DllImport("oleacc.dll")] static extern int AccessibleChildren(IAccessible parent, int start, int count, [Out] object[] children, out int obtained);
  const int ROLE_PAGETAB = 0x25, ROLE_DOCUMENT = 0xF, STATE_SELECTED = 0x2;
  public static string Active(IntPtr hwnd) {
    try {
      var iid = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71");
      object root;
      if (AccessibleObjectFromWindow(hwnd, 0xFFFFFFFC, ref iid, out root) != 0) return "";
      var queue = new Queue<KeyValuePair<IAccessible, int>>();
      queue.Enqueue(new KeyValuePair<IAccessible, int>((IAccessible)root, 0));
      for (int visited = 0; queue.Count > 0 && visited < 3000; visited++) {
        var item = queue.Dequeue();
        var acc = item.Key;
        int role = 0, state = 0;
        try { role = Convert.ToInt32(acc.get_accRole(0)); state = Convert.ToInt32(acc.get_accState(0)); } catch {}
        if (role == ROLE_PAGETAB) {
          if ((state & STATE_SELECTED) == 0) continue;
          int l, t, w, h;
          acc.accLocation(out l, out t, out w, out h, 0);
          return l + "," + t + "," + (l + w) + "," + (t + h);
        }
        if (role == ROLE_DOCUMENT || item.Value > 16) continue;
        int n = 0;
        try { n = acc.accChildCount; } catch {}
        if (n <= 0 || n > 400) continue;
        var kids = new object[n];
        int got;
        try { AccessibleChildren(acc, 0, n, kids, out got); } catch { continue; }
        foreach (var k in kids) {
          var child = k as IAccessible;
          if (child != null) queue.Enqueue(new KeyValuePair<IAccessible, int>(child, item.Value + 1));
        }
      }
    } catch {}
    return "";
  }
}

static class Wins {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out Fg.Rect value, int size);
  public static string List(uint skipPid) {
    var sb = new StringBuilder();
    var cls = new StringBuilder(64);
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80) != 0 || (ex & 0x08000000) != 0) return true;
      if (GetWindow(h, 4) != IntPtr.Zero && (ex & 0x40000) == 0) return true;
      if (GetWindowTextLength(h) == 0) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid == skipPid) return true;
      cls.Clear();
      GetClassName(h, cls, 64);
      var c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      Fg.Rect r;
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
      if (r.Right - r.Left < 120 || r.Bottom - r.Top < 60) return true;
      sb.Append(h.ToInt64()).Append(',').Append(r.Left).Append(',').Append(r.Top).Append(',')
        .Append(r.Right).Append(',').Append(r.Bottom).Append(IsZoomed(h) ? ",0;" : ",1;");
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
}

class Program {
  static bool AnyProcessRunning(string[] names) {
    foreach (var name in names) {
      var list = Process.GetProcessesByName(name);
      bool any = list.Length > 0;
      foreach (var p in list) p.Dispose();
      if (any) return true;
    }
    return false;
  }

  static bool IsMicInUse() {
    const string sub = @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
    try {
      using (var root = Registry.CurrentUser.OpenSubKey(sub)) {
        if (root == null) return false;
        return CheckMicTree(root);
      }
    } catch { return false; }
  }

  static bool CheckMicTree(RegistryKey key) {
    try {
      var stop = key.GetValue("LastUsedTimeStop");
      var start = key.GetValue("LastUsedTimeStart");
      if (stop != null && start != null && Convert.ToInt64(stop) == 0 && Convert.ToInt64(start) > 0) return true;
      foreach (var name in key.GetSubKeyNames()) {
        using (var child = key.OpenSubKey(name)) {
          if (child != null && CheckMicTree(child)) return true;
        }
      }
    } catch {}
    return false;
  }

  static T AwaitOp<T>(Windows.Foundation.IAsyncOperation<T> op) {
    if (op.Status == Windows.Foundation.AsyncStatus.Started) {
      using (var ev = new ManualResetEvent(false)) {
        op.Completed = (asyncInfo, asyncStatus) => ev.Set();
        ev.WaitOne(2000);
      }
    }
    return op.Status == Windows.Foundation.AsyncStatus.Completed ? op.GetResults() : default(T);
  }

  static string ReadMedia(GlobalSystemMediaTransportControlsSessionManager mgr) {
    if (mgr != null) {
      try {
        foreach (var s in mgr.GetSessions()) {
          if (s.GetPlaybackInfo().PlaybackStatus != GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing) continue;
          var p = AwaitOp(s.TryGetMediaPropertiesAsync());
          if (p == null) continue;
          string artist = (p.Artist ?? "").Replace('\t', ' ');
          string title = (p.Title ?? "").Replace('\t', ' ');
          string album = (p.AlbumTitle ?? "").Replace('\t', ' ');
          string pbType = "";
          try { pbType = p.PlaybackType.HasValue ? p.PlaybackType.Value.ToString() : ""; } catch {}
          return "MEDIA\t1\t" + s.SourceAppUserModelId + "\t" + artist + "\t" + title + "\t" + album + "\t" + pbType;
        }
      } catch {}
    }
    string vp = AudioProbe.ActiveVideoPlayer();
    if (!string.IsNullOrEmpty(vp)) {
      var parts = vp.Split(new[] { '\t' }, 2);
      string vpApp = parts[0];
      string vpTitle = Regex.Replace(parts.Length > 1 ? parts[1] : "", @"\s+-\s+(VLC media player|mpv|Media Player Classic.*|PotPlayer|Windows Media Player)$", "");
      string vpType = Regex.IsMatch(vpTitle, @"\.(mp3|flac|wav|ogg|opus|aac|m4a|wma|aiff|alac)\b", RegexOptions.IgnoreCase) ? "Music" : "Video";
      return "MEDIA\t1\t" + vpApp + "\t\t" + vpTitle + "\t\t" + vpType;
    }
    return "MEDIA\t0";
  }

  [STAThread]
  static void Main(string[] args) {
    Console.OutputEncoding = Encoding.UTF8;
    bool lockIn = args.Length > 0 && args[0] == "1";
    string blocklist = args.Length > 1 ? args[1] : "";
    var browsers = new HashSet<string>((args.Length > 2 ? args[2] : "").Split(','), StringComparer.OrdinalIgnoreCase);
    string cmdFile = args.Length > 3 ? args[3] : "";
    bool walkWindows = args.Length > 4 && args[4] == "1";
    uint ownPid = args.Length > 5 ? uint.Parse(args[5]) : 0;
    bool enableMedia = args.Length <= 6 || args[6] != "0";

    var blockRe = lockIn && !string.IsNullOrEmpty(blocklist) ? new Regex(blocklist, RegexOptions.IgnoreCase) : null;
    GlobalSystemMediaTransportControlsSessionManager media = null;
    if (enableMedia) {
      try {
        media = AwaitOp(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
      } catch { media = null; }
    }

    var hitmanNames = new[] { "HITMAN", "HITMAN2", "HITMAN3", "HMA", "HitmanBloodMoney", "HitmanContracts" };
    var bionicNames = new[] { "Bionic" };
    var agentHosts = new[] { "WindowsTerminal", "Code", "Cursor", "Windsurf" };
    var names = new Dictionary<uint, string>();
    var sb = new StringBuilder(512);
    var sw = Stopwatch.StartNew();
    long lastHeavyMs = -250;
    long lastMediaMs = -1500;
    long lastSlowMs = -5000;
    long lastTrimMs = 0;
    string last = null, lastTaskbar = null, lastWindows = null, lastMedia = null;
    bool? lastHitman = null, lastBionic = null, lastMic = null;
    DateTime cooldownUntil = DateTime.MinValue;

    Taskbar.EnableDpi();
    GC.Collect();
    GC.WaitForPendingFinalizers();
    GC.Collect();
    Fg.TrimMemory();

    while (true) {
      long nowMs = sw.ElapsedMilliseconds;
      IntPtr hwnd = Fg.GetForegroundWindow();
      uint fgPid = 0;
      Fg.GetWindowThreadProcessId(hwnd, out fgPid);
      sb.Clear();
      Fg.GetWindowText(hwnd, sb, 512);
      string title = sb.ToString().Replace('\t', ' ');
      string procName;
      if (!names.TryGetValue(fgPid, out procName)) {
        if (names.Count >= 256) names.Clear();
        procName = "";
        try { using (var p = Process.GetProcessById((int)fgPid)) procName = p.ProcessName; } catch {}
        names[fgPid] = procName;
      }
      Fg.Rect fr;
      Fg.GetWindowRect(hwnd, out fr);
      string rectText = Fg.IsZoomed(hwnd) ? "" : (fr.Left + "," + fr.Top + "," + fr.Right + "," + fr.Bottom);
      string line = fgPid + "\t" + procName + "\t" + title + "\t" + rectText;
      if (line != last) {
        Console.Out.WriteLine(line);
        Console.Out.Flush();
        last = line;
      }

      string tb = Taskbar.Snapshot(nowMs);
      if (tb != lastTaskbar) {
        Console.Out.WriteLine("TASKBAR\t" + tb);
        Console.Out.Flush();
        lastTaskbar = tb;
      }

      if (nowMs - lastHeavyMs >= 250) {
        lastHeavyMs = nowMs;
        if (blockRe != null && DateTime.Now > cooldownUntil && browsers.Contains(procName) && blockRe.IsMatch(title)) {
          Fg.Rect wr;
          Fg.GetWindowRect(hwnd, out wr);
          string tab = Tabs.Active(hwnd);
          Console.Out.WriteLine("LOCKIN\t" + hwnd.ToInt64() + "\t" + wr.Left + "," + wr.Top + "," + wr.Right + "," + wr.Bottom + "\t" + tab);
          Console.Out.Flush();
          cooldownUntil = DateTime.Now.AddSeconds(12);
        }
        if (walkWindows) {
          string wl = Wins.List(ownPid);
          if (wl != lastWindows) {
            Console.Out.WriteLine("WINDOWS\t" + wl);
            Console.Out.Flush();
            lastWindows = wl;
          }
        }
      }

      if (!string.IsNullOrEmpty(cmdFile) && File.Exists(cmdFile)) {
        string cmd = "";
        try { cmd = File.ReadAllText(cmdFile, Encoding.UTF8); File.Delete(cmdFile); } catch {}
        var closeM = Regex.Match(cmd, @"^close (\d+)");
        if (closeM.Success) {
          if (Fg.GetForegroundWindow() == new IntPtr(long.Parse(closeM.Groups[1].Value))) Fg.SendCtrlW();
          cooldownUntil = DateTime.Now.AddSeconds(1.5);
        }
        var focusM = Regex.Match(cmd, @"^focus ([\d,]*)(?:\t([^\r\n]*))?");
        if (focusM.Success) {
          IntPtr target = IntPtr.Zero;
          foreach (var ps in focusM.Groups[1].Value.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)) {
            int pidVal;
            if (!int.TryParse(ps, out pidVal)) continue;
            try { using (var p = Process.GetProcessById(pidVal)) { if (p.MainWindowHandle != IntPtr.Zero) { target = p.MainWindowHandle; break; } } } catch {}
          }
          if (target == IntPtr.Zero) {
            string agent = focusM.Groups[2].Value.Trim();
            string pat = @"^[^\p{L}\p{N}\s]\s|claude";
            string[] pNames = new[] { "Claude" };
            if (agent == "antigravity") { pNames = new[] { "Antigravity" }; pat = "antigravity|agy"; }
            else if (agent == "dsh") { pNames = new[] { "DeepSeek Harness" }; pat = @"deepseek|\bdsh\b"; }
            else if (agent == "bionic") { pNames = new[] { "Bionic" }; pat = "bionic"; }
            else if (agent == "qwen") { pNames = new string[0]; pat = "qwen"; }
            else if (agent == "hermes") { pNames = new string[0]; pat = "hermes"; }
            foreach (var pn in pNames) {
              var plist = Process.GetProcessesByName(pn);
              foreach (var p in plist) { if (target == IntPtr.Zero && p.MainWindowHandle != IntPtr.Zero) target = p.MainWindowHandle; p.Dispose(); }
              if (target != IntPtr.Zero) break;
            }
            if (target == IntPtr.Zero) {
              var patRe = new Regex(pat, RegexOptions.IgnoreCase);
              foreach (var hn in agentHosts) {
                var plist = Process.GetProcessesByName(hn);
                foreach (var p in plist) {
                  if (target == IntPtr.Zero && p.MainWindowHandle != IntPtr.Zero && patRe.IsMatch(p.MainWindowTitle ?? "")) target = p.MainWindowHandle;
                  p.Dispose();
                }
                if (target != IntPtr.Zero) break;
              }
            }
          }
          if (target != IntPtr.Zero) Fg.Bring(target);
        }
      }

      if (nowMs - lastSlowMs >= 5000) {
        lastSlowMs = nowMs;
        bool h = AnyProcessRunning(hitmanNames);
        if (lastHitman == null || h != lastHitman.Value) {
          Console.Out.WriteLine("HITMAN\t" + (h ? "1" : "0"));
          Console.Out.Flush();
          lastHitman = h;
        }
        bool b = AnyProcessRunning(bionicNames);
        if (lastBionic == null || b != lastBionic.Value) {
          Console.Out.WriteLine("BIONIC\t" + (b ? "1" : "0"));
          Console.Out.Flush();
          lastBionic = b;
        }
        bool mic = IsMicInUse();
        if (lastMic == null || mic != lastMic.Value) {
          Console.Out.WriteLine("MIC\t" + (mic ? "1" : "0"));
          Console.Out.Flush();
          lastMic = mic;
        }
        if (nowMs - lastTrimMs >= 300000) {
          lastTrimMs = nowMs;
          GC.Collect();
          Fg.TrimMemory();
        }
      }

      if (enableMedia && nowMs - lastMediaMs >= 1500) {
        lastMediaMs = nowMs;
        string m = ReadMedia(media);
        if (m != lastMedia) {
          Console.Out.WriteLine(m);
          Console.Out.Flush();
          lastMedia = m;
        }
      }

      Thread.Sleep(Taskbar.IsAutoHide ? 90 : 250);
    }
  }
}
