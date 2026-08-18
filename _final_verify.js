const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words
console.log('最终词数:', words.length)

// 1. 拼写错误词验证
const badList = ['Celevcn', 'Cbhim', 'Dhinself', 'Doieset', 'Dour', 'Dlonight', 'OTV', 'electrlcal', 'dephiant', 'ilongside', 'automatiex', 'mathematieal', 'qick', 'tropie', 'hroom', 'Oxide']
const still = badList.filter(b => words.some(w => w.word === b))
console.log('拼写错误词剩余:', still.length, still)

// 2. 正确词验证
const goodList = ['eleven', 'him', 'himself', 'oneself', 'our', 'tonight', 'electrical', 'elephant', 'alongside', 'automatic', 'mathematical', 'quick', 'tropic', 'broom', 'oxide', 'TV', 'biodiversity']
const missing = goodList.filter(g => !words.some(w => w.word === g))
console.log('正确词缺失:', missing.length, missing)

// 3. 吞并
console.log('吞并>150:', words.filter(w => (w.meaning || '').length > 150).length)

// 4. 英文音标混入
let hasEn = words.filter(w => {
  const m = w.meaning || ''
  if (/(美[^)）]*)\/[^/]+\//.test(m)) return false
  return /[A-Za-z][A-Za-z'\- ]{2,}\s*\/[^/]+\//.test(m)
})
console.log('英文音标混入:', hasEn.length)
hasEn.slice(0, 10).forEach(w => console.log(' ', w.word, '|', (w.meaning || '').slice(0, 50)))

// 5. 音标数字
console.log('音标含数字:', words.filter(w => /\d/.test(w.phonetic || '')).length)

// 6. 乱码
console.log('释义乱码:', words.filter(w => /(，，|，v，|n，n)/.test(w.meaning || '')).length)

// 7. 空释义
console.log('空释义:', words.filter(w => !w.meaning || !w.meaning.trim()).length)

// 8. 抽查几个词
['choke', 'sting', 'successful', 'fee', 'locate', 'abrupt'].forEach(g => {
  const f = words.find(w => w.word === g)
  console.log('===', g, '===', f ? f.meaning : '缺失')
})
