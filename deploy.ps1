# 七遍词 - 云函数一键部署脚本
# 使用前请先在微信开发者工具中：设置 -> 安全设置 -> 开启服务端口

$CLI = "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"
$PROJECT = "d:\七遍词"
$ENV = "cloud1-d8gj73kil262dd09a"

$FUNCTIONS = @("initApp", "seedData", "stats", "studyPlan", "wordBank")

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  七遍词 - 云函数部署" -ForegroundColor Cyan
Write-Host "  环境: $ENV" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

foreach ($func in $FUNCTIONS) {
    Write-Host "[部署] $func ..." -ForegroundColor Yellow
    & $CLI cloud functions deploy --e $ENV --n $func --r --project $PROJECT 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  ✓ $func 部署成功" -ForegroundColor Green
    } else {
        Write-Host "  ✗ $func 部署失败 (exit code: $LASTEXITCODE)" -ForegroundColor Red
    }
    Write-Host ""
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  部署完成！" -ForegroundColor Cyan
Write-Host ""
Write-Host "  下一步：" -ForegroundColor Yellow
Write-Host "  1. 在微信开发者工具中右键 cloudfunctions/initApp → 云端测试" -ForegroundColor White
Write-Host "  2. 调用 type='setup' 创建数据库集合" -ForegroundColor White
Write-Host "  3. 调用 seedData 云函数导入示例词库" -ForegroundColor White
Write-Host "========================================" -ForegroundColor Cyan
