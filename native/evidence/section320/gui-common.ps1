Add-Type -Path D:\UUUClass\.local\section320\InstallerGui.cs
Add-Type -AssemblyName System.Drawing.Common
function Save-InstallerImage([long]$Handle,[string]$Path){
 $rect=[InstallerGui+RECT]::new();if(-not[InstallerGui]::GetWindowRect([IntPtr]$Handle,[ref]$rect)){throw 'No window rectangle'}
 $bmp=[Drawing.Bitmap]::new($rect.Right-$rect.Left,$rect.Bottom-$rect.Top);$g=[Drawing.Graphics]::FromImage($bmp);$dc=$g.GetHdc()
 try{$printed=[InstallerGui]::PrintWindow([IntPtr]$Handle,$dc,2)}finally{$g.ReleaseHdc($dc)}
 if(-not$printed){$g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)}
 $bmp.Save($Path,[Drawing.Imaging.ImageFormat]::Png);$g.Dispose();$bmp.Dispose()
}
