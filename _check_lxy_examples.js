// 校验刘晓艳例句库：例句英文不含词条词（或其变形）→ 删除
const fs = require('fs')

const bank = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf-8'))
const ex = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan_examples.json', 'utf-8'))
const byId = {}
bank.words.forEach(w => byId[w.id] = w.word)

function stemHit(word, en) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (w.length < 3) return true   // 短词跳过
  const text = en.toLowerCase().replace(/[^a-z]/g, '')
  if (text.includes(w)) return true
  // 常见变形：去词尾后匹配
  for (const suf of ['ing', 'ies', 'es', 'ed', 'er', 'est', 'ly', 's', 'd']) {
    if (w.endsWith(suf) && text.includes(w.slice(0, -suf.length))) return true
    if (text.includes(w + suf)) return true
  }
  return false
}

let removed = 0
for (const id of Object.keys(ex)) {
  const word = byId[id]
  if (!word) { delete ex[id]; removed++; continue }   // 词条已删
  const en = (ex[id] || '').split('|')[0]
  if (!stemHit(word, en)) {
    console.log('删:', id, word, '→', en.slice(0, 50))
    delete ex[id]
    removed++
  }
}
fs.writeFileSync('d:/七遍词/cloudBanks/liuxiaoyan_examples.json', JSON.stringify(ex), 'utf-8')
console.log('---\n移除', removed, '条，剩', Object.keys(ex).length, '条')
