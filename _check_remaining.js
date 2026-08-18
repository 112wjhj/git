const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 检查剩余吞并（>150 或含英文+音标）
let merged = words.filter(w => (w.meaning || '').length > 150)
console.log('吞并>150:', merged.length)
merged.forEach(w => console.log(' ', w.word, '|', (w.meaning || '').slice(0, 60)))

// 检查含英文音标模式的（未完全截断）
let hasEn = []
words.forEach(w => {
  const m = w.meaning || ''
  if (/[A-Za-z][A-Za-z'\- ]{2,}\s*\/[^/]+\//.test(m) || /[A-Za-z]{4,}.*\/[^/]+\//.test(m)) hasEn.push(w.word)
})
console.log('\n仍含英文音标:', hasEn.length)
hasEn.slice(0, 40).forEach(w => console.log(' ', w, '|', (words.find(x => x.word === w).meaning || '').slice(0, 60)))

// 检查样例中的特殊场景：withdrawal / locate / product 的当前状态
['withdrawal', 'locate', 'product', 'hard', 'construct'].forEach(g => {
  const f = words.find(w => w.word === g)
  console.log('\n===', g, '===')
  console.log(' ', f ? f.meaning : '缺失')
})
