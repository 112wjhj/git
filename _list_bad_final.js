const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 输出所有问题词条的完整信息，用于生成修复清单
console.log('===== 1. 拼写错误词（首字母大写非专有名词 + 音标数字） =====')
const proper = new Set(['Christmas', 'Easter', 'Latin', 'X-ray', 'Catholic', 'Marxist', 'Internet', 'Christ', 'TV'])
words.forEach((w, i) => {
  if (/^[A-Z]/.test(w.word) && !proper.has(w.word)) {
    console.log(i, '|', w.id, '|', w.word, '|', w.phonetic, '|', (w.meaning || '').slice(0, 30))
  }
  if (/\d/.test(w.phonetic || '')) {
    console.log(i, '|', w.id, '|', w.word, '| 音标:', w.phonetic)
  }
})

console.log('\n===== 2. 释义吞并（>150字符，需截断） =====')
words.forEach((w, i) => {
  if ((w.meaning || '').length > 150) {
    // 找到第一个吞并点（英文单词+音标出现的位置）
    const m = w.meaning
    const re = /[A-Za-z][A-Za-z'\- ]{2,}\s*\*?\s*\/[^/]+\//g
    const match = re.exec(m)
    console.log(i, '|', w.id, '|', w.word, '| 长度:', m.length)
    console.log('  正确释义:', m.slice(0, match ? match.index : 150))
  }
})

console.log('\n===== 3. 释义乱码（，，，v，，n，n 等） =====')
words.forEach((w, i) => {
  if (/(，，|，v，|n，n|v。v|n。n)/.test(w.meaning || '')) {
    console.log(i, '|', w.id, '|', w.word, '|', (w.meaning || '').slice(0, 60))
  }
})
