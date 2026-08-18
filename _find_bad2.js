// 错词检测 v2：词义不匹配检测（OCR 错位：单词 A 配了单词 B 的音标/释义）
const fs = require('fs')

const bank = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf-8'))

// ECDICT：word → translation（中文释义）
const raw = fs.readFileSync('d:/七遍词/_ecdict.csv', 'utf-8')
const ecTr = {}
// 完整 CSV 解析（引号内换行）
function parseCsv(text) {
  const rows = []
  let field = '', row = [], inQ = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++ } else inQ = false }
      else field += c
    } else if (c === '"') inQ = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (c !== '\r') field += c
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows
}
const rows = parseCsv(raw)
const header = rows[0]
const iW = header.indexOf('word'), iT = header.indexOf('translation')
for (let i = 1; i < rows.length; i++) {
  const w = (rows[i][iW] || '').trim().toLowerCase()
  if (w && !ecTr[w]) ecTr[w] = rows[i][iT] || ''
}

function cnChars(s) {
  return (s.match(/[一-鿿]/g) || [])
}

const suspects = []
for (const w of bank.words) {
  const word = (w.word || '').trim()
  const lw = word.toLowerCase()
  if (!lw || lw.includes(' ') || lw.includes('-')) continue
  const tr = ecTr[lw]
  if (!tr) continue
  const mCn = cnChars(w.meaning || '')
  if (mCn.length < 2) continue
  const trSet = new Set(cnChars(tr))
  let shared = 0
  for (const c of new Set(mCn)) if (trSet.has(c)) shared++
  // 释义与词典翻译的汉字重合数（按去重字计算）
  if (shared === 0) {
    suspects.push({ id: w.id, word, meaning: (w.meaning || '').slice(0, 50), ec: tr.slice(0, 50) })
  }
}

const lines = suspects.map(s => `${s.id}\t${s.word}\t本库:${s.meaning}\t词典:${s.ec}`)
fs.writeFileSync('d:/七遍词/_bad2.txt', `词义不匹配 ${suspects.length} 个：\n` + lines.join('\n'), 'utf-8')
console.log(`词义不匹配 ${suspects.length} 个`)
console.log(lines.slice(0, 25).join('\n'))
