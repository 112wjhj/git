const fs = require('fs')
const path = 'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
const raw = fs.readFileSync(path, 'utf8')
const j = JSON.parse(raw)
const words = (j.words || [])
console.log('文件大小:', (Buffer.byteLength(raw, 'utf8') / 1024).toFixed(1), 'KB')
console.log('words数量:', words.length)
console.log('keys:', Object.keys(j).join(','))
if (words[0]) console.log('第0个字段:', Object.keys(words[0]).join(','))
// 抽样：每 450 词打印一条，检查是否有规律性错误词
for (let i = 0; i < words.length; i += 450) {
  const w = words[i]
  console.log(i, JSON.stringify({ id: w.id, word: w.word, phonetic: w.phonetic, meaning: (w.meaning || '').slice(0, 40) }))
}
// 检查是否有异常字段：word 为空 / 含特殊字符 / 含数字
let bad = []
words.forEach((w, i) => {
  if (!w.word || !/^[a-zA-Z\s\'\-\.]+$/.test(w.word) || /\d/.test(w.word)) {
    bad.push({ i, id: w.id, word: w.word })
  }
})
console.log('异常词(含非字母/数字/空):', bad.length)
bad.slice(0, 30).forEach(b => console.log('  bad:', JSON.stringify(b)))
