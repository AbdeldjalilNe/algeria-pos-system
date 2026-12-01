<#
.SYNOPSIS
    Virtual USB HID Barcode Scanner Simulator for Dz POS Pro (Windows)
    Emulates a real handheld USB keyboard-wedge barcode scanner (~10ms/char + Enter)
    directly into the active 'Dz POS Pro' Electron window using Win32 SendInput.
.EXAMPLE
    .\scripts\barcode-scanner-sim.ps1 6130640000727
    .\scripts\barcode-scanner-sim.ps1 -Code 6130336001823 -DelayMs 10
    .\scripts\barcode-scanner-sim.ps1   # Interactive menu
#>
param(
    [Parameter(Position = 0)]
    [string]$Code = "",
    [int]$DelayMs = 10,
    [string]$WindowTitle = "Dz POS Pro"
)

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class HidScannerSim {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion {
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx, dy;
        public uint mouseData, dwFlags, time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL, wParamH;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    public const uint INPUT_KEYBOARD = 1;
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint KEYEVENTF_UNICODE = 0x0004;
    public const ushort VK_RETURN = 0x0D;

    public static IntPtr FindWindowByTitleContains(string needle) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd)) return true;
            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, sb.Capacity);
            if (sb.ToString().IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) {
                found = hWnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static bool FocusWindow(IntPtr hWnd) {
        if (IsIconic(hWnd)) {
            ShowWindow(hWnd, 9);
        }
        IntPtr fg = GetForegroundWindow();
        uint dummy;
        uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
        uint targetThread = GetWindowThreadProcessId(hWnd, out dummy);
        uint curThread = GetCurrentThreadId();

        bool attachedFg = false;
        bool attachedTarget = false;
        if (fgThread != 0 && fgThread != curThread) {
            attachedFg = AttachThreadInput(curThread, fgThread, true);
        }
        if (targetThread != 0 && targetThread != curThread) {
            attachedTarget = AttachThreadInput(curThread, targetThread, true);
        }
        BringWindowToTop(hWnd);
        SetForegroundWindow(hWnd);
        if (attachedTarget) AttachThreadInput(curThread, targetThread, false);
        if (attachedFg) AttachThreadInput(curThread, fgThread, false);
        return GetForegroundWindow() == hWnd;
    }

    public static void SendChar(char c) {
        INPUT[] inputs = new INPUT[2];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].U.ki.wVk = 0;
        inputs[0].U.ki.wScan = (ushort)c;
        inputs[0].U.ki.dwFlags = KEYEVENTF_UNICODE;

        inputs[1].type = INPUT_KEYBOARD;
        inputs[1].U.ki.wVk = 0;
        inputs[1].U.ki.wScan = (ushort)c;
        inputs[1].U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;

        SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void SendEnter() {
        INPUT[] inputs = new INPUT[2];
        inputs[0].type = INPUT_KEYBOARD;
        inputs[0].U.ki.wVk = VK_RETURN;
        inputs[0].U.ki.dwFlags = 0;

        inputs[1].type = INPUT_KEYBOARD;
        inputs[1].U.ki.wVk = VK_RETURN;
        inputs[1].U.ki.dwFlags = KEYEVENTF_KEYUP;

        SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
    }
}
"@

function Send-BarcodeScan {
    param([string]$Barcode)
    $hwnd = [HidScannerSim]::FindWindowByTitleContains($WindowTitle)
    if ($hwnd -eq [IntPtr]::Zero) {
        Write-Error "Could not find a visible '$WindowTitle' window!"
        exit 1
    }
    $focused = [HidScannerSim]::FocusWindow($hwnd)
    Start-Sleep -Milliseconds 120
    if (-not $focused) {
        Write-Warning "Window found (HWND $hwnd) but Windows foreground lock prevented focus switch."
    }

    foreach ($ch in $Barcode.ToCharArray()) {
        [HidScannerSim]::SendChar($ch)
        if ($DelayMs -gt 0) { Start-Sleep -Milliseconds $DelayMs }
    }
    Start-Sleep -Milliseconds 15
    [HidScannerSim]::SendEnter()
    Write-Host "[SCANNER SIM] Sent barcode: $Barcode + Enter -> $WindowTitle (HWND $hwnd, focused=$focused)" -ForegroundColor Green
}

if (-not [string]::IsNullOrWhiteSpace($Code)) {
    Send-BarcodeScan -Barcode $Code.Trim()
    exit 0
}

Write-Host "=== Windows USB HID Barcode Scanner Simulator (Dz POS Pro) ===" -ForegroundColor Cyan
Write-Host "Sample Algerian 42k catalog barcodes:"
Write-Host "  1) 6130640000727  (A/RASAGE CHIVAS POL - 0 DA catalog item)"
Write-Host "  2) 6130336001823  (CHIPS MAHBOUL POMME DE TERRE - secondary Ref EAN)"
Write-Host "  3) 6134602000190  (ARRUPAN GM)"
Write-Host "  4) 6133275000018  (SAIDA)"
Write-Host "  5) 6139999888777  (Unknown / brand-new barcode)"
Write-Host ""
Write-Host "Focus Dz POS Pro, then enter a barcode (or 1-5, q to quit):"

while ($true) {
    $inputVal = Read-Host "Scan"
    if ($null -eq $inputVal) { break }
    switch ($inputVal.Trim()) {
        'q' { return }
        'quit' { return }
        'exit' { return }
        '1' { Send-BarcodeScan '6130640000727' }
        '2' { Send-BarcodeScan '6130336001823' }
        '3' { Send-BarcodeScan '6134602000190' }
        '4' { Send-BarcodeScan '6133275000018' }
        '5' { Send-BarcodeScan '6139999888777' }
        ''  { continue }
        default { Send-BarcodeScan $inputVal.Trim() }
    }
}
