const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 打印所有首字母大写异常词的上下文
const suspect = []
a.forEach((w, i) => {
  const first = w.word[0]
  if (first && first !== first.toLowerCase()) suspect.push(i)
})
console.log('首字母大写异常词数:', suspect.length)
suspect.forEach(i => {
  const w = a[i]
  console.log('======= index', i, 'id', w.id)
  console.log('  word:', w.word, '| phonetic:', w.phonetic)
  console.log('  meaning:', w.meaning)
  // 打印前后 2 个词的单词列表，确认是乱序还是 OCR 错误
  for (let k = Math.max(0, i - 2); k <= Math.min(a.length - 1, i + 2); k++) {
    console.log('   [' + k + ']', a[k].word, k === i ? ' ←←←' : '')
  }
})
