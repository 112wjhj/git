Add-Type -AssemblyName System.Drawing
$size = 200
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'AntiAlias'

# 圆角矩形路径
$r = 44; $d = $r * 2
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddArc(0, 0, $d, $d, 180, 90)
$path.AddArc($size - $d, 0, $d, $d, 270, 90)
$path.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
$path.AddArc(0, $size - $d, $d, $d, 90, 90)
$path.CloseFigure()

# 品牌紫蓝渐变背景
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Point(0, 0)),
  (New-Object System.Drawing.Point($size, $size)),
  [System.Drawing.Color]::FromArgb(99, 102, 241),
  [System.Drawing.Color]::FromArgb(139, 92, 246))
$g.FillPath($brush, $path)

# 金色皇冠
$gold = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 209, 102))
$crown = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(58, 108)),
  (New-Object System.Drawing.PointF(52, 62)),
  (New-Object System.Drawing.PointF(82, 88)),
  (New-Object System.Drawing.PointF(100, 54)),
  (New-Object System.Drawing.PointF(118, 88)),
  (New-Object System.Drawing.PointF(148, 62)),
  (New-Object System.Drawing.PointF(142, 108)))
$g.FillPolygon($gold, $crown)
$g.FillRectangle($gold, 58, 112, 84, 12)

# 文字
$font = New-Object System.Drawing.Font('微软雅黑', 24, [System.Drawing.FontStyle]::Bold)
$white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$sf = New-Object System.Drawing.StringFormat
$sf.Alignment = 'Center'
$text = -join ([char[]](0x5B63, 0x5361, 0x4F1A, 0x5458))  # 季卡会员
$g.DrawString($text, $font, $white, (New-Object System.Drawing.PointF(100, 138)), $sf)

$desktop = [Environment]::GetFolderPath('Desktop')
$out = Join-Path $desktop 'season_vip_icon.png'
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
$fi = Get-Item $out
Write-Output ('已保存: ' + $out + ' | ' + [math]::Round($fi.Length / 1024, 1) + 'KB')
