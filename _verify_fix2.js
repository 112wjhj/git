const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words
console.log('修复后词数:', words.length)

// 检查正确词是否出现
const goodList = ['eleven', 'him', 'himself', 'oneself', 'our', 'tonight', 'electrical', 'elephant', 'alongside', 'automatic', 'mathematical', 'quick', 'tropic', 'broom', 'oxide', 'TV']
goodList.forEach(g => {
  const f = words.find(w => w.word === g)
  console.log(g, f ? '✓ 存在: ' + f.phonetic + ' | ' + (f.meaning || '').slice(0, 30) : '❗ 缺失')
})

// 检查吞并是否全部截断
const merged = words.filter(w => (w.meaning || '').length > 150)
console.log('\n吞并>150:', merged.length)
merged.forEach(w => console.log(' ', w.word, '|', (w.meaning || '').slice(0, 50)))

// 检查释义中含英文音标模式（未截断的吞并）
let notTruncated = 0
words.forEach(w => {
  const m = w.meaning || ''
  if (/[A-Za-z][A-Za-z'\- ]{2,}\s*\/[^/]+\//.test(m)) {
    notTruncated++
    if (notTruncated <= 10) console.log('未截断:', w.word, '|', m.slice(0, 60))
  }
})
console.log('释义仍含英文音标(吞并未截断):', notTruncated)

// 音标含数字
const digitPh = words.filter(w => /\d/.test(w.phonetic || ''))
console.log('音标含数字:', digitPh.length)

// 首字母大写非专有名词
const proper = new Set(['Christmas', 'Easter', 'Latin', 'X-ray', 'Catholic', 'Marxist', 'Internet', 'Christ', 'TV'])
const upper = words.filter(w => /^[A-Z]/.test(w.word) && !proper.has(w.word))
console.log('首字母大写异常:', upper.length)
upper.forEach(w => console.log(' ', w.word))
