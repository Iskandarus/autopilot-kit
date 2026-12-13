import { spawnSync } from 'node:child_process';

const LISTING = `
Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public class Windows {
  public delegate bool Visit(IntPtr handle, IntPtr state);
  [DllImport("user32.dll")] public static extern bool EnumWindows(Visit visit, IntPtr state);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
  public static List<uint> Visible() {
    var owners = new List<uint>();
    EnumWindows((handle, state) => { if (IsWindowVisible(handle)) { uint pid; GetWindowThreadProcessId(handle, out pid); owners.Add(pid); } return true; }, IntPtr.Zero);
    return owners;
  }
}
"@
[Windows]::Visible() | ForEach-Object { $_ }
`;

export function visibleWindowCount(pid) {
  const encoded = Buffer.from(LISTING, 'utf16le').toString('base64');
  const listed = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { encoding: 'utf8', windowsHide: true });
  if (listed.status !== 0) throw new Error(`listing the windows failed: ${listed.stderr}`);
  return listed.stdout.split(/\s+/).filter((owner) => Number(owner) === pid).length;
}
