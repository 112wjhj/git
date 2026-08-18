const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words
console.log('修复后词数:', words.length)

// 检查之前发现的错误词是否还在
const badList = ['Celevcn', 'Cbhim', 'Dhinself', 'Doieset', 'Dour', 'Dlonight', 'OTV', 'electrlcal', 'dephiant', 'ilongside', 'automatiex', 'mathematieal', 'qick', 'tropie', 'hroom', 'Oxide']
badList.forEach(b => {
  const f = words.find(w => w.word === b)
  console.log(b, f ? '❗ 仍在 @' + words.indexOf(f) : '✓ 已修复')
})

// 检查正确词是否出现
const goodList = ['eleven', 'him', 'himself', 'oneself', 'our', 'tonight', 'electrical', 'elephant', 'alongside', 'automatic', 'mathematical', 'quick', 'tropic', 'broom', 'oxide']
goodList.forEach(g => {
  const f = words.find(w => w.word === g)
  console.log(g, f ? '✓ 存在: ' + f.phonetic : '❗ 缺失')
})

// 检查吞并是否截断
const merged = words.filter(w => (w.meaning || '').length > 150)
console.log('\n吞并>150:', merged.length)

// 音标含数字
const digitPh = words.filter(w => /\d/.test(w.phonetic || ''))
console.log('音标含数字:', digitPh.length)
digitPh.slice(0, 5).forEach(w => console.log(' ', w.word, w.phonetic))
