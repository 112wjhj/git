// ★ 修复释义中的错别字/乱码
const fs = require('fs')

const paths = [
  'd:/七遍词/cloudBanks/liuxiaoyan.json',
  'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
]

// 错别字修复映射（子串替换）
const TYPO_FIXES = [
  ['v.叮，，刺', 'v.叮，刺'],           // sting
  ['室息', '窒息'],                     // choke
  ['嘻住', '噎住'],                     // choke
  ['有成效 的', '有成效的'],             // successful
  ['友身代词', '反身代词'],             // himself
  ['自已', '自己'],                     // 多处
  ['他自已', '他自己'],                 // himself
]

for (const p of paths) {
  const bank = JSON.parse(fs.readFileSync(p, 'utf8'))
  let fixed = 0
  bank.words.forEach(w => {
    if (!w.meaning) return
    let m = w.meaning
    TYPO_FIXES.forEach(([a, b]) => {
      if (m.indexOf(a) >= 0) { m = m.replace(new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), b); fixed++ }
    })
    w.meaning = m
  })
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
  console.log(p.split('/').pop(), '错别字修复:', fixed, '处')
}
