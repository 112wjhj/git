// 从另一会话的 OCR 成果（build_report.json）补齐例句库缺失条目
const fs = require('fs')

const bank = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf-8'))
const ex = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan_examples.json', 'utf-8'))
const report = JSON.parse(fs.readFileSync('d:/七遍词/.ocr_probe/build_report.json', 'utf-8'))

const idByWord = {}
bank.words.forEach(w => { idByWord[(w.word || '').toLowerCase()] = w.id })

let added = 0
for (const r of report) {
  const en = (r.example_en || '').trim()
  if (!en) continue
  const id = idByWord[(r.word || '').toLowerCase().trim()]
  if (!id || ex[id]) continue
  const zh = (r.example_zh || '').trim()
  ex[id] = en + '|' + zh
  added++
}
fs.writeFileSync('d:/七遍词/cloudBanks/liuxiaoyan_examples.json', JSON.stringify(ex), 'utf-8')
console.log('补回', added, '条，现共', Object.keys(ex).length, '条')
