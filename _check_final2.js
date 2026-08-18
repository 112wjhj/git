const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 1. 吞并>150
console.log('吞并>150:', words.filter(w => (w.meaning || '').length > 150).length)

// 2. 含英文音标（排除美式对照）
let hasEn = []
words.forEach(w => {
  const m = w.meaning || ''
  if (/(美[^)）]*)\/[^/]+\//.test(m)) return
  if (/[A-Za-z][A-Za-z'\- ]{2,}\s*\/[^/]+\//.test(m)) hasEn.push(w.word)
})
console.log('仍含英文音标:', hasEn.length)
hasEn.forEach(w => console.log(' ', w, '|', (words.find(x => x.word === w).meaning || '').slice(0, 70)))

// 3. 释义乱码（，，）
let bad = []
words.forEach(w => {
  if (/(，，|，v，|n，n|v。v|n。n|的的|重重)/.test(w.meaning || '')) bad.push(w.word + ': ' + (w.meaning || '').slice(0, 40))
})
console.log('\n释义乱码:', bad.length)
bad.slice(0, 20).forEach(b => console.log(' ', b))

// 4. 含英文句子混入（It is / the subject 等）
let enSen = []
words.forEach(w => {
  const m = w.meaning || ''
  if (/[A-Za-z]{3,} [a-z]+ (is|are|the|of|to|in|for)/.test(m) || /Unit\s*\d/.test(m)) {
    enSen.push(w.word + ': ' + m.slice(0, 60))
  }
})
console.log('\n含英文句子/Unit标记:', enSen.length)
enSen.slice(0, 20).forEach(s => console.log(' ', s))
