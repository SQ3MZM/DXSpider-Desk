# Draws the icon: a node in the middle and three partners. Output: windows/ikona.ico and public/icon.png.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot
function New-Picture([int]$n) {
  $b = New-Object Drawing.Bitmap $n, $n
  $g = [Drawing.Graphics]::FromImage($b)
  $g.SmoothingMode = 'AntiAlias'
  $g.ScaleTransform($n / 64, $n / 64)
  $path = New-Object Drawing.Drawing2D.GraphicsPath
  foreach ($c in @(@(0, 0, 180), @(40, 0, 270), @(40, 40, 0), @(0, 40, 90))) { $path.AddArc($c[0], $c[1], 24, 24, $c[2], 90) }
  $path.CloseFigure()
  $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(11, 107, 87))), $path)
  $pen = New-Object Drawing.Pen ([Drawing.Color]::White), 4
  $white = [Drawing.Brushes]::White
  foreach ($p in @(@(32, 12), @(13, 48), @(51, 48))) {
    $g.DrawLine($pen, 32, 34, $p[0], $p[1])
    $g.FillEllipse($white, $p[0] - 6, $p[1] - 6, 12, 12)
  }
  $g.FillEllipse((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(95, 208, 179))), 21, 23, 22, 22)
  $g.DrawEllipse($pen, 21, 23, 22, 22)
  $g.Dispose()
  $m = New-Object IO.MemoryStream
  $b.Save($m, [Drawing.Imaging.ImageFormat]::Png)
  , $m.ToArray()
}
$sizes = 16, 24, 32, 48, 64, 256
$pictures = $sizes | ForEach-Object { , (New-Picture $_) }
$out = New-Object IO.MemoryStream
$w = New-Object IO.BinaryWriter $out
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $w.Write([byte]($sizes[$i] % 256)); $w.Write([byte]($sizes[$i] % 256)); $w.Write([uint16]0)
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pictures[$i].Length); $w.Write([uint32]$at)
  $at += $pictures[$i].Length
}
foreach ($p in $pictures) { $w.Write([byte[]]$p) }
[IO.File]::WriteAllBytes("$PSScriptRoot\ikona.ico", $out.ToArray())
[IO.File]::WriteAllBytes("$root\public\icon.png", (New-Picture 256))
