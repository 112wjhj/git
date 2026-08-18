const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8'))
const b = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8'))
console.log('cloudBanks 词数:', a.words.length, '| initBanks 词数:', b.words.length)
let diff = 0
for (let i = 0; i < a.words.length; i++) {
  if (JSON.stringify(a.words[i]) !== JSON.stringify(b.words[i])) { diff++; break }
}
console.log('两文件内容一致:', diff === 0)
