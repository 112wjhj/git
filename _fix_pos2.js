// 词性补齐 v2：ECDICT 直查 → 词形还原（复数/变形）→ 输出仍无法判定的清单
const fs = require('fs')
const path = require('path')

const ECDICT = 'd:/七遍词/_ecdict.csv'
const BANK_DIRS = ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']

// 1. 加载 ECDICT：word → 词性（translation 第一段词性标记）+ exchange 还原表
const POS_TOKEN = /^(n|v|vt|vi|adj|adv|ad|a|prep|conj|pron|num|art|int|abbr|aux|det)\./i
const NORM = { 'a.': 'adj.', 'ad.': 'adv.', 'a': 'adj.', 'ad': 'adv.' }

function parseCsvLine(line) {
  // 简单 CSV 解析（处理引号字段）
  const fields = []
  let cur = '', inQ = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (inQ) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++ } else inQ = false }
      else cur += c
    } else {
      if (c === '"') inQ = true
      else if (c === ',') { fields.push(cur); cur = '' }
      else cur += c
    }
  }
  fields.push(cur)
  return fields
}

const ec = {}        // wordLower → pos
const lemma = {}     // 变形 → 原形
const lines = fs.readFileSync(ECDICT, 'utf-8').split('\n')
const header = parseCsvLine(lines[0])
const iWord = header.indexOf('word'), iTrans = header.indexOf('translation'), iExch = header.indexOf('exchange')

function firstPos(trans) {
  if (!trans) return ''
  const firstLine = trans.split('\\n')[0].split('\n')[0].trim()
  const m = firstLine.match(POS_TOKEN)
  if (!m) return ''
  const tok = m[1].toLowerCase() + '.'
  return NORM[tok] || tok
}

for (let i = 1; i < lines.length; i++) {
  if (!lines[i]) continue
  const f = parseCsvLine(lines[i])
  const w = (f[iWord] || '').trim().toLowerCase()
  if (!w) continue
  const pos = firstPos(f[iTrans])
  if (pos && !ec[w]) ec[w] = pos
  // exchange: "p:过去式 d:过去分词 i:现在分词 3:第三人称 s:复数 0:原形 1:变换"
  const ex = f[iExch] || ''
  if (ex && pos) {
    const parts = ex.split(';')
    for (const p of parts) {
      const [tag, val] = p.split(':')
      if (!val) continue
      if (tag === '0') { /* 原形即自身 */ }
      else if (['p', 'd', 'i', '3', 's'].includes(tag)) {
        const form = val.trim().toLowerCase()
        if (form && !lemma[form]) lemma[form] = w
      }
    }
  }
}
console.log('ECDICT loaded:', Object.keys(ec).length, 'words,', Object.keys(lemma).length, 'forms')

function lookupPos(word) {
  const w = word.toLowerCase().trim()
  if (ec[w]) return ec[w]
  // 词形还原
  if (lemma[w] && ec[lemma[w]]) return ec[lemma[w]]
  // 简单后缀剥离兜底
  for (const suf of ["'s", 'ies', 'es', 's', 'ing', 'ed', 'er', 'est']) {
    if (w.endsWith(suf) && w.length > suf.length + 2) {
      const base = w.slice(0, -suf.length)
      if (ec[base]) return ec[base]
      if (lemma[base] && ec[lemma[base]]) return ec[lemma[base]]
    }
  }
  // 短语的每个词都不行 → 尝试最后一个词（如 "according to" 整体查 ECDICT 一般有）
  return ''
}

// 2. 处理各词库
const missingAll = JSON.parse(fs.readFileSync('d:/七遍词/_pos_missing.json', 'utf-8'))
const SKIP = new Set(['basic_word_map', 'etymology_map', 'syllables_map', 'ky_unmatched', 'netem_full_list'])
const stillMissing = {}

for (const bankId of Object.keys(missingAll)) {
  if (SKIP.has(bankId)) continue
  const fixed = []
  const remain = []
  for (const item of missingAll[bankId]) {
    const pos = lookupPos(item.word)
    if (pos) fixed.push({ id: item.id, pos })
    else remain.push(item)
  }
  if (remain.length) stillMissing[bankId] = remain

  if (fixed.length) {
    for (const dir of BANK_DIRS) {
      const fp = path.join(dir, bankId + '.json')
      if (!fs.existsSync(fp)) continue
      const bank = JSON.parse(fs.readFileSync(fp, 'utf-8'))
      const byId = {}
      fixed.forEach(x => byId[x.id] = x.pos)
      let n = 0
      for (const w of bank.words) {
        if (byId[w.id]) {
          w.meaning = byId[w.id] + ' ' + (w.meaning || '').trim()
          n++
        }
      }
      fs.writeFileSync(fp, JSON.stringify(bank, null, 1), 'utf-8')
      if (dir === BANK_DIRS[0]) console.log(`${bankId}: 补 ${n} 词`)
    }
  }
  if (remain.length) console.log(`${bankId}: ⚠️ 无法判定 ${remain.length} 词`)
}

fs.writeFileSync('d:/七遍词/_pos_unresolved.json', JSON.stringify(stillMissing, null, 1), 'utf-8')
const totalRemain = Object.values(stillMissing).reduce((s, a) => s + a.length, 0)
console.log('---\n仍无法判定总数:', totalRemain)
