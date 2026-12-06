param([int]$Seconds = 20)
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;using System.Drawing;using System.Threading;
public class LatSampler{
 public static int Run(int x,int y,int ms,string path){
  var sw=System.Diagnostics.Stopwatch.StartNew();var bmp=new Bitmap(10,10);var g=Graphics.FromImage(bmp);
  var lines=new System.Collections.Generic.List<string>();int last=-1;
  while(sw.ElapsedMilliseconds<ms){
   g.CopyFromScreen(x-5,y-5,0,0,new Size(10,10));var c=bmp.GetPixel(5,5);
   int cls=(c.R>c.G+40)?0:((c.G>c.R+40)?1:2);
   long t=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
   if(cls!=last){lines.Add(t+","+cls);last=cls;}
   Thread.Sleep(2);
  }
  System.IO.File.WriteAllLines(path,lines);return lines.Count;
 }
}
"@
$meta = Get-Content (Join-Path $PSScriptRoot 'latency-meta.json') -Raw | ConvertFrom-Json
$n = [LatSampler]::Run([int]$meta.centerX, [int]$meta.centerY, $Seconds*1000, (Join-Path $PSScriptRoot 'latency-samples.csv'))
"samples=$n"
