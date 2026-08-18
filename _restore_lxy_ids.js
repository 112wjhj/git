// 恢复刘晓艳词库原始 ID（去重时误重排会破坏用户进度映射）
// 原理：发布版 ID 为 lxy_0001..lxy_4550 顺序连续，删除 5 条后其余词的相对顺序不变
const fs = require('fs')

const BANK_DIRS = ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']
const REMOVED = new Set([335, 2930, 2984, 4113, 4245])   // 被删词条的原始序号

for (const dir of BANK_DIRS) {
  const fp = dir + '/liuxiaoyan.json'
  const bank = JSON.parse(fs.readFileSync(fp, 'utf-8'))
  let next = 0  // 下一个可用的原始序号
  for (const w of bank.words) {
    next++
    while (REMOVED.has(next)) next++
    w.id = 'lxy_' + String(next).padStart(4, '0')
  }
  fs.writeFileSync(fp, JSON.stringify(bank, null, 1), 'utf-8')
  console.log(dir.includes('initBanks') ? '镜像' : '主库', '→', bank.count, '词，末位 ID:', bank.words[bank.words.length - 1].id)
}
console.log('完成')
