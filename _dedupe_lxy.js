// 刘晓艳词库去重收尾：删修正后产生的重复条 + 清理保留条的 OCR 噪声
const fs = require('fs')

const BANK_DIRS = ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']
const REMOVE = ['lxy_2930', 'lxy_2984', 'lxy_4113', 'lxy_0335', 'lxy_4245']
const POLISH = {
  'lxy_2800': ['so', 'adv. 那么；这样；很；也'],
  'lxy_2361': ['know', 'v. 知道，了解；认识'],
  'lxy_4190': ['note', 'n. 笔记；注释；钞票，纸币；v. 注意；指出']
}

for (const dir of BANK_DIRS) {
  const fp = dir + '/liuxiaoyan.json'
  const bank = JSON.parse(fs.readFileSync(fp, 'utf-8'))
  bank.words = bank.words.filter(w => !REMOVE.includes(w.id))
  for (const w of bank.words) {
    const p = POLISH[w.id]
    if (p) { w.word = p[0]; w.meaning = p[1] }
  }
  bank.count = bank.words.length
  // 重排 id 保持连续
  bank.words.forEach((w, i) => { w.id = 'lxy_' + String(i + 1).padStart(4, '0') })
  fs.writeFileSync(fp, JSON.stringify(bank, null, 1), 'utf-8')
  console.log(dir.includes('initBanks') ? '镜像' : '主库', '→', bank.count, '词')
}
console.log('完成')
