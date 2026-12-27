# Builds the installer: wynik\DXSpider-Desk-Setup-<version>.exe. Downloads nothing: takes Node.js from this computer, the compiler from Windows and WebView2 from the webview2 directory.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$net = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$version = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
$node = (Get-Command node.exe).Source
$out = "$root\wynik"
$work = "$out\praca"
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
$app = "$work\app"
New-Item -ItemType Directory "$app\node_modules" -Force | Out-Null
foreach ($x in 'lib', 'public', 'server.js', 'package.json', 'README.md', 'LICENSE') { Copy-Item "$root\$x" $app -Recurse }
Copy-Item $node "$work\node.exe"
$webview = "$PSScriptRoot\webview2"
foreach ($x in Get-ChildItem "$webview\*.dll") { if ((Get-AuthenticodeSignature $x.FullName).Status -ne 'Valid') { throw "Zły podpis: $x" }; Copy-Item $x.FullName $work }
foreach ($x in 'LICENSE', 'NOTICE') { Copy-Item "$webview\$x.txt" "$work\WebView2-$x.txt" }
# Only the libraries needed to run, without build tools.
Push-Location $root
$libraries = @(npm ls --omit=dev --all --parseable | Select-Object -Skip 1)
Pop-Location
if (-not $libraries) { throw 'Nie znam listy bibliotek.' }
foreach ($x in $libraries) { Copy-Item $x "$app\node_modules" -Recurse }
$about = "[assembly: System.Reflection.AssemblyVersion(`"$version.0`")] [assembly: System.Reflection.AssemblyFileVersion(`"$version.0`")]"
[IO.File]::WriteAllText("$out\wersja.cs", $about)
function Invoke-Compiler([string[]]$more) {
  & "$net\csc.exe" /nologo /target:winexe /platform:x64 /optimize /codepage:65001 "/win32icon:$PSScriptRoot\ikona.ico" /r:System.Windows.Forms.dll /r:System.Drawing.dll @more "$out\wersja.cs"
  if ($LASTEXITCODE) { throw 'Kompilacja się nie udała.' }
}
Invoke-Compiler "/out:$work\Odinstaluj.exe", "$PSScriptRoot\Uninstall.cs"
Invoke-Compiler "/out:$work\DXSpider Desk.exe", "/win32manifest:$PSScriptRoot\okno.manifest", "/r:$webview\Microsoft.Web.WebView2.Core.dll", "/r:$webview\Microsoft.Web.WebView2.WinForms.dll", "$PSScriptRoot\Window.cs"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = "$out\app.zip"
if (Test-Path $zip) { Remove-Item $zip }
[IO.Compression.ZipFile]::CreateFromDirectory($work, $zip)
$setup = "$out\DXSpider-Desk-Setup-$version.exe"
Invoke-Compiler "/out:$setup", "/win32manifest:$PSScriptRoot\okno.manifest", "/resource:$zip,app.zip", /r:System.IO.Compression.dll, /r:System.IO.Compression.FileSystem.dll, /r:Microsoft.CSharp.dll, "$PSScriptRoot\Setup.cs"
Remove-Item $work -Recurse -Force
Remove-Item $zip, "$out\wersja.cs"
Write-Output "$setup  $([math]::Round((Get-Item $setup).Length / 1MB)) MB"
Write-Output "SHA256 $((Get-FileHash $setup).Hash)"
