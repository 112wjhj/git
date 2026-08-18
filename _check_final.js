const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 1. 剩余吞并>150
const merged = words.filter(w => (w.meaning || '').length > 150)
console.log('吞并>150:', merged.length)
merged.forEach(w => console.log(' ', w.word, '|', (w.meaning || '').slice(0, 60)))

// 2. 含英文+音标模式（排除"美 xxx"标注）
let hasEn = []
words.forEach(w => {
  const m = w.meaning || ''
  if (/(美[^)）]*)\/[^/]+\//.test(m)) return  // 合法的美式拼写对照
  if (/[A-Za-z][A-Za-z'\- ]{2,}\s*\/[^/]+\//.test(m)) hasEn.push(w.word)
})
console.log('\n仍含英文音标(疑似未截断):', hasEn.length)
hasEn.slice(0, 30).forEach(w => console.log(' ', w, '|', (words.find(x => x.word === w).meaning || '').slice(0, 70)))
