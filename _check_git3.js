const fs = require('fs')
const head = JSON.parse(fs.readFileSync('d:/七遍词/_head_liuxiaoyan.json', 'utf8')).words
const cur = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

function analyze(tag, words) {
  const merged = words.filter(w => (w.meaning || '').length > 150).length
  const upper = words.filter(w => /^[A-Z]/.test(w.word || '')).length
  const digits = words.filter(w => /\d/.test(w.phonetic || '')).length
  const badMean = words.filter(w => /(，，|，v，|n，n|v。v)/.test(w.meaning || '')).length
  const emptyMeaning = words.filter(w => !w.meaning).length
  console.log(`${tag}: 总词数=${words.length} 吞并>150=${merged} 首字母大写=${upper} 音标含数字=${digits} 释义乱码=${badMean} 空释义=${emptyMeaning}`)
}
analyze('HEAD版本', head)
analyze('工作区', cur)

// 检查 HEAD 中的特殊标记词（Lesson 等可能是章节标记）
const marks = head.filter(w => /^Lesson|^Unit|^Section/.test(w.word))
console.log('\nHEAD 中的 Lesson/Unit 标记:', marks.length)
marks.slice(0, 20).forEach(m => console.log(' ', m.word, '|', (m.meaning || '').slice(0, 30)))
