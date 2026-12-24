# Prints "<pid>`t<processName>`t<windowTitle>" for the foreground window whenever it changes.
# With lock-in mode on, a browser tab whose title matches the blocklist is reported as
# "LOCKIN`t<hwnd>`t<windowRect>`t<tabRect>" (physical pixels "l,t,r,b"; tabRect may be empty).
# claudetop animates, then asks for the tab to be closed by writing "close <hwnd>" to the
# command file. With walking on windows on, every window you can see is reported as
# "WINDOWS`t<hwnd>,l,t,r,b,stand;..." (front to back, physical pixels, stand 0 for maximized
# windows, which hide what's behind them but have no top to stand on) whenever one moves.
# main.js fills in the __PLACEHOLDERS__ before running this.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$helperCode = @"
using System;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Accessibility;
public static class Fg {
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
  // Bring a window to the front. Windows only lets the foreground app do that, unless a key was
  // just pressed: tapping Alt first is the usual way round it.
  public static void Bring(IntPtr hWnd) {
    if (IsIconic(hWnd)) ShowWindow(hWnd, 9); // SW_RESTORE
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(hWnd);
  }
}
// Tracks Windows auto-hide taskbars (primary + secondary) in Per-Monitor V2 coordinates so
// claudetop rises and falls cleanly with them without blocking cursor edge reveal.
public static class Taskbar {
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
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr hMon, ref MONITORINFO lpmi);
  [DllImport("shell32.dll")] static extern uint SHAppBarMessage(uint dwMessage, ref APPBARDATA pData);
  [DllImport("user32.dll")] static extern IntPtr SetProcessDpiAwarenessContext(IntPtr dpiContext);

  static bool autoHide = false;
  static List<KeyValuePair<IntPtr, bool>> trays = new List<KeyValuePair<IntPtr, bool>>();
  static List<MONITORINFO> monitors = new List<MONITORINFO>();
  static long lastScanMs = -1;
  static readonly StringBuilder snapSb = new StringBuilder(128);
  static readonly int[] lastInts = new int[32];
  static int lastCount = -1;
  static string cachedSnap = "0";

  public static bool IsAutoHide { get { return autoHide; } }

  public static void EnableDpi() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
  }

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
    if (!autoHide) {
      lastCount = -1;
      return cachedSnap = "0";
    }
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
      } else {
        changed = true;
      }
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
// Detects active audio sessions from desktop video players (e.g. VLC, Windows Media Player,
// mpv, MPC-HC, PotPlayer, ffplay) that don't always publish to Windows SMTC.
public static class AudioProbe {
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
          if (c.GetState(out st) != 0 || st != 1) continue; // 1 = AudioSessionStateActive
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
// Where's the active tab? Browsers expose their tab strip through MSAA: walk the browser's
// own UI (not page content) for the selected page tab. Returns "l,t,r,b" or "".
public static class Tabs {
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
// The windows you'd see in Alt+Tab that are on screen (not minimized or on another desktop),
// front to back, as "hwnd,l,t,r,b,stand;" with their visible frame (no invisible borders).
// stand is 0 for maximized windows: nothing stands on them, but they hide what's behind.
public static class Wins {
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
      int ex = GetWindowLong(h, -20); // GWL_EXSTYLE
      if ((ex & 0x80) != 0 || (ex & 0x08000000) != 0) return true; // tool window, never activates
      if (GetWindow(h, 4) != IntPtr.Zero && (ex & 0x40000) == 0) return true; // owned popup
      if (GetWindowTextLength(h) == 0) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; // other desktop
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid == skipPid) return true;
      cls.Clear();
      GetClassName(h, cls, 64);
      var c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      Fg.Rect r;
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true; // DWMWA_EXTENDED_FRAME_BOUNDS
      if (r.Right - r.Left < 120 || r.Bottom - r.Top < 60) return true;
      sb.Append(h.ToInt64()).Append(',').Append(r.Left).Append(',').Append(r.Top).Append(',')
        .Append(r.Right).Append(',').Append(r.Bottom).Append(IsZoomed(h) ? ",0;" : ",1;");
      return true;
    }, IntPtr.Zero);
    return sb.ToString();
  }
}
"@

$helperDll = '__HELPERDLL__'
if ($helperDll -and $helperDll -ne '__' + 'HELPERDLL__' -and (Test-Path $helperDll)) {
  try { [void][Reflection.Assembly]::LoadFrom($helperDll) } catch { Remove-Item $helperDll -Force -ErrorAction SilentlyContinue }
}
if (-not ('Fg' -as [Type])) {
  try {
    if ($helperDll -and $helperDll -ne '__' + 'HELPERDLL__') {
      $dllDir = Split-Path -Parent $helperDll
      if ($dllDir -and !(Test-Path $dllDir)) { New-Item -ItemType Directory -Force $dllDir | Out-Null }
      Get-ChildItem $dllDir -Filter 'fw-*.dll' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
      Add-Type -ReferencedAssemblies Accessibility -OutputAssembly $helperDll -TypeDefinition $helperCode
      [void][Reflection.Assembly]::LoadFrom($helperDll)
    }
  } catch {}
  if (-not ('Fg' -as [Type])) {
    Add-Type -ReferencedAssemblies Accessibility -TypeDefinition $helperCode
  }
}

# What's playing, via Windows' media controls (the volume-key popup). Prints
# "MEDIA`t<0|1>`t<appId>`t<artist>`t<title>`t<album>" when it changes. Optional: if WinRT
# isn't available, the focus watching still works.
$enableMedia = '__MEDIA__' -ne '0'
$media = $null
if ($enableMedia) {
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
      $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    function Await($op, [Type]$type) {
      $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
      [void]$task.Wait(2000)
      $task.Result
    }
    $mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
    $media = Await ($mgrType::RequestAsync()) $mgrType
  } catch { $media = $null }
}
$lastMedia = $null
$lastHitman = $null
$lastBionic = $null
$lastMic = $null
$micKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
# Every Hitman game's process name, Codename 47 to World of Assassination.
$hitmanNames = 'HITMAN', 'HITMAN2', 'HITMAN3', 'HMA', 'HitmanBloodMoney', 'HitmanContracts'
$tick = 0

$lockIn = '__LOCKIN__' -eq '1'
$blocklist = '__BLOCKLIST__'
$browsers = '__BROWSERS__' -split ','
$cmdFile = '__CMDFILE__'
$walkWindows = '__WINDOWS__' -eq '1'
$ownPid = [uint32]'__OWNPID__'
$lastWindows = $null
$shell = if ($lockIn) { New-Object -ComObject WScript.Shell } else { $null }
$cooldownUntil = [DateTime]::MinValue

[Taskbar]::EnableDpi()
[GC]::Collect()
[GC]::WaitForPendingFinalizers()
[GC]::Collect()
[Fg]::TrimMemory()

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$lastHeavyMs = -250L
$lastMediaMs = -1500L
$lastSlowMs = -5000L
$lastTrimMs = 0L
$lastTaskbar = $null
$last = $null
$names = @{}
$sb = New-Object System.Text.StringBuilder 512
while ($true) {
  $nowMs = $sw.ElapsedMilliseconds
  $hwnd = [Fg]::GetForegroundWindow()
  $fgPid = [uint32]0
  [void][Fg]::GetWindowThreadProcessId($hwnd, [ref]$fgPid)
  [void]$sb.Clear()
  [void][Fg]::GetWindowText($hwnd, $sb, 512)
  $title = $sb.ToString() -replace "`t", ' '
  if (-not $names.ContainsKey($fgPid)) {
    if ($names.Count -ge 256) { $names.Clear() }
    $names[$fgPid] = ''
    try {
      $procObj = [Diagnostics.Process]::GetProcessById([int]$fgPid)
      try { $names[$fgPid] = $procObj.ProcessName } finally { $procObj.Dispose() }
    } catch {}
  }
  $fr = New-Object Fg+Rect
  [void][Fg]::GetWindowRect($hwnd, [ref]$fr)
  # The rect is left out for maximized windows: with an auto-hiding taskbar they cover the whole
  # monitor too, but they aren't fullscreen games.
  $rectText = if ([Fg]::IsZoomed($hwnd)) { '' } else { "$($fr.Left),$($fr.Top),$($fr.Right),$($fr.Bottom)" }
  $line = "$fgPid`t$($names[$fgPid])`t$title`t$rectText"
  if ($line -ne $last) {
    [Console]::Out.WriteLine($line)
    [Console]::Out.Flush()
    $last = $line
  }

  $tb = [Taskbar]::Snapshot($nowMs)
  if ($tb -ne $lastTaskbar) {
    [Console]::Out.WriteLine("TASKBAR`t$tb")
    [Console]::Out.Flush()
    $lastTaskbar = $tb
  }

  if ($nowMs - $lastHeavyMs -ge 250) {
    $lastHeavyMs = $nowMs
    if ($lockIn -and [DateTime]::Now -gt $cooldownUntil -and
        $browsers -contains $names[$fgPid].ToLower() -and $title -match $blocklist) {
      $wr = New-Object Fg+Rect
      [void][Fg]::GetWindowRect($hwnd, [ref]$wr)
      $tab = [Tabs]::Active($hwnd)
      [Console]::Out.WriteLine("LOCKIN`t$hwnd`t$($wr.Left),$($wr.Top),$($wr.Right),$($wr.Bottom)`t$tab")
      [Console]::Out.Flush()
      $cooldownUntil = [DateTime]::Now.AddSeconds(12) # claudetop is busy with its animation
    }
    if ($walkWindows) {
      $wl = [Wins]::List($ownPid)
      if ($wl -ne $lastWindows) {
        [Console]::Out.WriteLine("WINDOWS`t$wl")
        [Console]::Out.Flush()
        $lastWindows = $wl
      }
    }
  }

  # "close <hwnd>": Ctrl+W, but only if that same window is still in front.
  if (Test-Path $cmdFile) {
    $cmd = (Get-Content $cmdFile -Raw -ErrorAction SilentlyContinue)
    Remove-Item $cmdFile -Force -ErrorAction SilentlyContinue
    if ($cmd -match '^close (\d+)') {
      if ([Fg]::GetForegroundWindow() -eq [IntPtr][long]$Matches[1]) { $shell.SendKeys('^w') }
      $cooldownUntil = [DateTime]::Now.AddSeconds(1.5)
    }
    # "focus <pid,pid,...>[\t<agent>]": bring up the first of these processes that has a window (the
    # session's terminal, IDE, or agent app). Failing that, fall back to a matching window/tab.
    if ($cmd -match '^focus ([\d,]*)(?:\t([^\r\n]*))?') {
      $pidStr = $Matches[1]
      $agent = if ($Matches[2]) { $Matches[2].Trim() } else { '' }
      $target = [IntPtr]::Zero
      foreach ($p in ($pidStr -split ',' | Where-Object { $_ })) {
        try { $h = (Get-Process -Id ([int]$p) -ErrorAction Stop).MainWindowHandle } catch { continue }
        if ($h -ne [IntPtr]::Zero) { $target = $h; break }
      }
      if ($target -eq [IntPtr]::Zero) {
        $hostNames = @('WindowsTerminal', 'Code', 'Cursor', 'Windsurf')
        $titlePattern = '^[^\p{L}\p{N}\s]\s|claude'
        $procNames = @('Claude')
        switch ($agent) {
          'antigravity' { $procNames = @('Antigravity'); $titlePattern = 'antigravity|agy' }
          'dsh'         { $procNames = @('DeepSeek Harness'); $titlePattern = 'deepseek|\bdsh\b' }
          'bionic'      { $procNames = @('Bionic'); $titlePattern = 'bionic' }
          'qwen'        { $procNames = @(); $titlePattern = 'qwen' }
          'hermes'      { $procNames = @(); $titlePattern = 'hermes' }
        }
        if ($procNames.Count -gt 0) {
          $hit = Get-Process -Name $procNames -ErrorAction SilentlyContinue |
            Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } |
            Select-Object -First 1
          if ($hit) { $target = $hit.MainWindowHandle }
        }
        if ($target -eq [IntPtr]::Zero) {
          $hit = Get-Process -Name $hostNames -ErrorAction SilentlyContinue |
            Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle -match $titlePattern } |
            Select-Object -First 1
          if ($hit) { $target = $hit.MainWindowHandle }
        }
      }
      if ($target -ne [IntPtr]::Zero) { [Fg]::Bring($target) }
    }
  }

  # "HITMAN`t<0|1>", "BIONIC`t<0|1>", and mic check (every 5s).
  if ($nowMs - $lastSlowMs -ge 5000) {
    $lastSlowMs = $nowMs
    $h = $false
    foreach ($hn in $hitmanNames) {
      $plist = [Diagnostics.Process]::GetProcessesByName($hn)
      if ($plist.Length -gt 0) { $h = $true }
      foreach ($p in $plist) { $p.Dispose() }
      if ($h) { break }
    }
    if ($h -ne $lastHitman) {
      [Console]::Out.WriteLine("HITMAN`t$([int]$h)")
      [Console]::Out.Flush()
      $lastHitman = $h
    }
    $bList = [Diagnostics.Process]::GetProcessesByName('Bionic')
    $b = $bList.Length -gt 0
    foreach ($p in $bList) { $p.Dispose() }
    if ($b -ne $lastBionic) {
      [Console]::Out.WriteLine("BIONIC`t$([int]$b)")
      [Console]::Out.Flush()
      $lastBionic = $b
    }
    # "MIC`t<0|1>": an app is using the microphone right now (a call, a stream).
    $mic = [bool](Get-ChildItem $micKey -Recurse -ErrorAction SilentlyContinue | Where-Object {
      $_.GetValue('LastUsedTimeStop') -eq 0 -and $_.GetValue('LastUsedTimeStart') -gt 0
    } | Select-Object -First 1)
    if ($mic -ne $lastMic) {
      [Console]::Out.WriteLine("MIC`t$([int]$mic)")
      [Console]::Out.Flush()
      $lastMic = $mic
    }
    if ($nowMs - $lastTrimMs -ge 300000) {
      $lastTrimMs = $nowMs
      [GC]::Collect()
      [Fg]::TrimMemory()
    }
  }
  if ($enableMedia -and ($nowMs - $lastMediaMs -ge 1500)) {
    $lastMediaMs = $nowMs
    $m = "MEDIA`t0"
    if ($media) {
      try {
        foreach ($s in $media.GetSessions()) {
          if ($s.GetPlaybackInfo().PlaybackStatus.ToString() -ne 'Playing') { continue }
          $p = Await ($s.TryGetMediaPropertiesAsync()) $propsType
          $clean = { param($v) "$v" -replace "`t", ' ' }
          $pbType = ''
          try { $pbType = $p.PlaybackType.ToString() } catch {}
          $m = "MEDIA`t1`t$($s.SourceAppUserModelId)`t$(& $clean $p.Artist)`t$(& $clean $p.Title)`t$(& $clean $p.AlbumTitle)`t$pbType"
          break
        }
      } catch {}
    }
    if ($m -eq "MEDIA`t0") {
      $vp = [AudioProbe]::ActiveVideoPlayer()
      if ($vp) {
        $parts = $vp -split "`t", 2
        $vpApp = $parts[0]
        $vpTitle = $parts[1] -replace '\s+-\s+(VLC media player|mpv|Media Player Classic.*|PotPlayer|Windows Media Player)$', ''
        $vpType = if ($vpTitle -match '\.(mp3|flac|wav|ogg|opus|aac|m4a|wma|aiff|alac)\b') { 'Music' } else { 'Video' }
        $m = "MEDIA`t1`t$vpApp`t`t$vpTitle`t`t$vpType"
      }
    }
    if ($m -ne $lastMedia) {
      [Console]::Out.WriteLine($m)
      [Console]::Out.Flush()
      $lastMedia = $m
    }
  }

  Start-Sleep -Milliseconds $(if ([Taskbar]::IsAutoHide) { 90 } else { 250 })
}
