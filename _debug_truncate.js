const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 测试 acquisition 的释义
const test = words.find(w => w.word === 'acquisition')
console.log('acquisition meaning:', test.meaning)

const m = test.meaning
const re = /[A-Za-z][A-Za-z'\- ]*\s*[*×x☆★]?\s*\/[^/]+\//g
let match
while ((match = re.exec(m)) !== null) {
  console.log('匹配:', JSON.stringify(match[0]), 'index:', match.index)
  const enMatch = m.slice(0, match.index).match(/[A-Za-z][A-Za-z'\- ]*$/)
  console.log('enMatch:', enMatch ? JSON.stringify(enMatch[0]) : null)
}
