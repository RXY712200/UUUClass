param([int]$PeriodMs = 3000)
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase
$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Title="Latency Flash" WindowStyle="None" ResizeMode="NoResize" ShowInTaskbar="True" Topmost="True" Left="1320" Top="840" Width="340" Height="200">
  <Grid><Rectangle x:Name="Rect" Fill="#DC1414"/></Grid>
</Window>
"@
$win = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader ([xml]$xaml)))
$rect = $win.FindName('Rect')
$log = Join-Path $PSScriptRoot 'flash-log.csv'
Remove-Item $log -ErrorAction SilentlyContinue
$red = New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromRgb(220,20,20))
$green = New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromRgb(20,180,20))
$rect.Fill = $red
$script:state = 0
Add-Content $log ("{0},{1}" -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(), 0)
$timer = New-Object Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds($PeriodMs)
$timer.Add_Tick({
  $script:state = 1 - $script:state
  if ($script:state -eq 0) { $rect.Fill = $red } else { $rect.Fill = $green }
  Add-Content $log ("{0},{1}" -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(), $script:state)
})
$timer.Start()
$win.ShowDialog() | Out-Null
