const fs = require('fs')
// 检查备份目录是否有 liuxiaoyan
const backupDir = 'd:/七遍词/cloudBanks_backup_v7'
try {
  const files = fs.readdirSync(backupDir)
  console.log('backup v7 文件数:', files.length)
  console.log('含 liuxiaoyan:', files.filter(f => f.indexOf('liuxiaoyan') >= 0))
} catch (e) { console.log('backup v7 不存在:', e.message) }

// 检查 git 历史中 liuxiaoyan 的版本（当前是否有修改）
const exec = require('child_process').execSync
try {
  const out = exec('git -C "d:/七遍词" status --short cloudBanks/liuxiaoyan.json cloudfunctions/initBanks/banks/liuxiaoyan.json', { encoding: 'utf8' })
  console.log('git status:', out)
  const diff = exec('git -C "d:/七遍词" diff --stat cloudBanks/liuxiaoyan.json', { encoding: 'utf8' })
  console.log('git diff stat:', diff)
} catch (e) { console.log('git 检查失败:', e.message) }
