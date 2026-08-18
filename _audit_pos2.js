// 词性缺失全面审计：遍历 cloudBanks 所有词库，统计 meaning 缺词性前缀的单词
const fs = require('fs')
const path = require('path')

const DIR = 'd:/七遍词/cloudBanks'
const POS_RE = /^[a-z]+\.\s*/i   // 与前端 parsePos 一致：任意 xxx. 前缀即为有词性

const files = fs.readdirSync(DIR).filter(f =>
  f.endsWith('.json') && !f.startsWith('_') && !f.endsWith('_examples.json'))

const report = []
const missingAll = {}

for (const f of files) {
  const bank = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf-8'))
  const words = bank.words || []
  const missing = []
  for (const w of words) {
    const m = (w.meaning || '').trim()
    if (!m || !POS_RE.test(m)) {
      missing.push({ id: w.id, word: w.word, meaning: m.slice(0, 60) })
    }
  }
  report.push({
    bank: f.replace('.json', ''),
    name: bank.name || '',
    total: words.length,
    missing: missing.length,
    ratio: words.length ? (missing.length / words.length * 100).toFixed(1) + '%' : '-'
  })
  if (missing.length) missingAll[f.replace('.json', '')] = missing
}

let out = '词库\t总词数\t缺词性\t比例\n'
let totalW = 0, totalM = 0
for (const r of report) {
  out += `${r.bank}(${r.name})\t${r.total}\t${r.missing}\t${r.ratio}\n`
  totalW += r.total; totalM += r.missing
}
out += `合计\t${totalW}\t${totalM}\t${(totalM / totalW * 100).toFixed(1)}%\n`

fs.writeFileSync('d:/七遍词/_pos_report.txt', out, 'utf-8')
fs.writeFileSync('d:/七遍词/_pos_missing.json', JSON.stringify(missingAll, null, 1), 'utf-8')
console.log(out)
