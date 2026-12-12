param([long]$Hwnd)
Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();'
$fg = [W.U]::GetForegroundWindow().ToInt64()
if ($fg -eq $Hwnd) { "MATCH" } else { "MISMATCH $fg" }
