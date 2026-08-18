// ★ 复刻 _build_bank.py 的修复逻辑（Node 版）：
//   1) ECDICT 校验单词合法性 + 替换干净音标
//   2) 释义粘连截断（切掉并入的下一条 "word /ph/" 尾巴）
//   3) 去重 + 重新编号
const fs = require('fs')

const ECDICT = 'd:/七遍词/_ecdict.csv'
const IN_BANK = 'd:/七遍词/cloudBanks/liuxiaoyan.json'
const REPORT = 'd:/七遍词/_final_report_node.txt'

// 1) 加载 ECDICT
console.log('加载 ECDICT...')
const ec = {}
const csv = fs.readFileSync(ECDICT, 'utf8')
let first = true
for (const line of csv.split('\n')) {
  if (first) { first = false; continue }  // 跳过表头
  if (!line.trim()) continue
  // CSV 解析：word,phonetic,... 只需前两列（注意字段内可能有逗号）
  const end = line.indexOf(',')
  if (end < 0) continue
  const rest = line.slice(end + 1)
  const end2 = rest.indexOf(',')
  if (end2 < 0) continue
  const w = line.slice(0, end).trim().toLowerCase()
  const ph = rest.slice(0, end2).trim()
  if (w && !ec[w]) ec[w] = ph
}
console.log('ECDICT 词条:', Object.keys(ec).length)

const bank = JSON.parse(fs.readFileSync(IN_BANK, 'utf8'))
const words = bank.words

let fixed_word = 0
let fixed_ph = 0
let dropped = []
const out = []
for (const e of words) {
  let w0 = e.word || ''
  let wl = w0.toLowerCase()
  if (!ec[wl]) {
    // 清洗：行首大写噪声 / 词尾复选框噪声
    let cand = null
    if (/^[A-Z][a-z]/.test(w0) && ec[w0.slice(1).toLowerCase()]) cand = w0.slice(1)
    else if (/[xX×]$/.test(w0) && ec[w0.slice(0, -1).toLowerCase()]) cand = w0.slice(0, -1)
    if (cand) {
      e.word = cand
      wl = cand.toLowerCase()
      fixed_word++
    } else if (!e.etymology && !e.example) {
      dropped.push(w0)
      continue
    }
  }
  const ph = ec[wl]
  if (ph) {
    e.phonetic = '/' + ph.replace(/ә/g, 'ə').replace(/\./g, '') + '/'
    fixed_ph++
  }
  // 释义粘连截断：切掉并入的下一条 "word /ph/" 尾巴
  e.meaning = (e.meaning || '').split(/\s+[A-Za-z][A-Za-z\-]*\s*[*×x☆★]?\s*\/[^/]+\//)[0].trim()
}

// 去重
const final = []
const seen = new Set()
for (const e of words) {
  const wl = e.word.toLowerCase()
  if (seen.has(wl)) continue
  seen.add(wl)
  final.push(e)
}
for (let i = 0; i < final.length; i++) final[i].id = 'lxy_' + String(i + 1).padStart(4, '0')

bank.words = final
bank.count = final.length
for (const p of ['d:/七遍词/cloudBanks/liuxiaoyan.json', 'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json']) {
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
}

// 报告
let report = `最终词条: ${final.length}\n`
report += `词名清洗修正: ${fixed_word}\n`
report += `音标替换为ECDICT: ${fixed_ph}\n`
report += `丢弃垃圾词: ${dropped.length}\n`
report += `缺音标: ${final.filter(e => !e.phonetic).length}\n`
report += `有词根: ${final.filter(e => e.etymology).length}\n`
report += `有例句: ${final.filter(e => e.example).length}\n\n`
report += '丢弃样例: ' + dropped.slice(0, 20).join(', ') + '\n\n'
fs.writeFileSync(REPORT, report, 'utf8')
console.log('final:', final.length, '| wordFix:', fixed_word, '| phFix:', fixed_ph, '| dropped:', dropped.length)
