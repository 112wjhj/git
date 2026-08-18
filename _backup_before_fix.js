const fs = require('fs')
const files = [
  'd:/七遍词/cloudBanks/liuxiaoyan.json',
  'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
]
files.forEach(f => {
  if (fs.existsSync(f)) {
    const bak = f + '.bak_badwords'
    fs.copyFileSync(f, bak)
    console.log('已备份:', f, '→', bak)
  }
})
