const fs = require('fs')
const j = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8'))
const words = j.words

// 检查几个被标记吞并的词条完整内容
const idxs = [81, 911, 1767, 1794, 2123, 2297, 2673, 3179]
idxs.forEach(i => {
  console.log('===== index', i, words[i].id, words[i].word)
  console.log('  meaning:', (words[i].meaning || '').slice(0, 200))
})

// 检查吞并词引用的后续词是否独立存在
const wordSet = new Set(words.map(w => w.word.toLowerCase()))
console.log('\n===== 吞并词引用的词是否存在 =====')
const checkWords = ['accent', 'accept', 'acceptance', 'electrician', 'electric', 'automatic', 'alongside', 'eleven', 'himself']
checkWords.forEach(w => console.log(w, wordSet.has(w) ? '存在' : '❗ 缺失'))
