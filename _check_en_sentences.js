const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 列出所有含英文句子的词条完整释义
words.forEach(w => {
  const m = w.meaning || ''
  const hasEn = /[A-Za-z]{3,} [a-z]+ (is|are|the|of|to|in|for)/.test(m) || /Unit\s*\d/.test(m) || /[A-Z][a-z]+ [a-z]+ [a-z]+ [a-z]+/.test(m)
  if (hasEn) {
    console.log('===', w.word, '===')
    console.log(m)
  }
})
