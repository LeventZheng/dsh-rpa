param([int]$Seconds = 3600)
# POC-09 专用测试窗口：独立的 WinForms 窗口 + 多行文本框；前台显示并打印 hwnd 后进入消息循环。
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = 'POC-09 TEST WINDOW - dedicated isolated target'
$form.Width = 720; $form.Height = 320
$form.StartPosition = 'Manual'
$form.Left = 80; $form.Top = 80
$form.TopMost = $true
$form.KeyPreview = $true
$box = New-Object System.Windows.Forms.TextBox
$box.Multiline = $true
$box.Dock = 'Fill'
$box.Font = New-Object System.Drawing.Font('Consolas', 12)
$box.Text = ''
$form.Controls.Add($box)
$form.Add_Shown({ $form.Activate(); $box.Focus() })
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 1000
$script:left = $Seconds
$timer.Add_Tick({ $script:left--; if ($script:left -le 0) { $form.Close() } })
$timer.Start()
$form.Show()
$null = $form.Handle
[Console]::Out.WriteLine('HWND=' + $form.Handle.ToInt64())
[Console]::Out.Flush()
[System.Windows.Forms.Application]::Run($form)
