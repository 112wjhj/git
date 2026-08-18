// 词性补齐 v3：多行 CSV 正确解析 + translation→definition→词形还原→短语启发式 + 坏释义修复
const fs = require('fs')
const path = require('path')

const ECDICT = 'd:/七遍词/_ecdict.csv'
const BANK_DIRS = ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']
const SKIP = new Set(['basic_word_map', 'etymology_map', 'syllables_map', 'ky_unmatched', 'netem_full_list', '_index', '_common_examples'])

// ===== 1. 完整 CSV 解析（处理引号内换行）=====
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

// 词性归一
const POS_MAP = {
  'n': 'n.', 'v': 'v.', 'vt': 'vt.', 'vi': 'vi.', 'a': 'adj.', 'adj': 'adj.',
  'ad': 'adv.', 'adv': 'adv.', 's': 'adj.', 'prep': 'prep.', 'conj': 'conj.',
  'pron': 'pron.', 'num': 'num.', 'art': 'art.', 'det': 'art.', 'int': 'int.',
  'interj': 'interj.', 'aux': 'v.', 'pl': 'n.', 'abbr': 'abbr.', 'suf': 'suf.', 'pref': 'pref.'
}
const TOKEN_RE = /^([a-z]+)\.?\s/i

function posFromText(t) {
  if (!t) return ''
  const first = t.split('\\n')[0].split('\n')[0].trim()
  const m = first.match(TOKEN_RE)
  if (!m) return ''
  return POS_MAP[m[1].toLowerCase()] || ''
}

const rows = parseCsv(fs.readFileSync(ECDICT, 'utf-8'))
const header = rows[0]
const I = { w: header.indexOf('word'), def: header.indexOf('definition'), tr: header.indexOf('translation'), ex: header.indexOf('exchange') }

const ecPos = {}, ecTrans = {}, lemma = {}
for (let i = 1; i < rows.length; i++) {
  const f = rows[i]
  const w = (f[I.w] || '').trim().toLowerCase()
  if (!w || ecPos[w] && ecTrans[w]) continue
  const pos = posFromText(f[I.tr]) || posFromText(f[I.def])
  if (pos && !ecPos[w]) ecPos[w] = pos
  const tr = (f[I.tr] || '').trim()
  if (tr && !ecTrans[w]) ecTrans[w] = tr
  const ex = f[I.ex] || ''
  if (ex && pos) {
    for (const p of ex.split(';')) {
      const kv = p.split(':')
      if (kv.length === 2 && ['p', 'd', 'i', '3', 's'].includes(kv[0]) && kv[1]) {
        const form = kv[1].trim().toLowerCase()
        if (form && !lemma[form]) lemma[form] = w
      }
    }
  }
}
console.log('ECDICT:', Object.keys(ecPos).length, '词有词性')

function lookupPos(word) {
  const w = word.toLowerCase().trim()
  if (ecPos[w]) return ecPos[w]
  if (lemma[w] && ecPos[lemma[w]]) return ecPos[lemma[w]]
  for (const suf of ["'s", 'ies', 'es', 's', 'ing', 'ed']) {
    if (w.endsWith(suf) && w.length > suf.length + 2) {
      const base = w.slice(0, -suf.length)
      if (ecPos[base]) return ecPos[base]
      if (lemma[base] && ecPos[lemma[base]]) return ecPos[lemma[base]]
    }
  }
  // 短语启发式：首词是动词 → v.（动词短语），否则 → n.（名词短语）
  if (w.includes(' ')) {
    const first = w.split(' ')[0]
    if (ecPos[first] === 'v.' || ecPos[first] === 'vt.' || ecPos[first] === 'vi.') return 'v.'
    return 'n.'
  }
  return ''
}

// 释义是否是坏数据（英文定义混入）
function isBadMeaning(m) {
  if (!m) return true
  if (/\\n|\n/.test(m)) return true
  const ascii = (m.match(/[a-zA-Z]/g) || []).length
  const cn = (m.match(/[一-鿿]/g) || []).length
  return ascii > 15 && ascii > cn   // 英文字母远多于汉字 → 英文定义泄漏
}

function cleanTrans(t) {
  return t.replace(/\\n/g, '；').replace(/[\r\n]+/g, '；').replace(/；+/g, '；').replace(/^[；\s]+|[；\s]+$/g, '')
}

// ===== 2. 处理词库 =====
const POS_PREFIX = /^([a-z]+)\.\s*/i
const files = fs.readdirSync(BANK_DIRS[0]).filter(f =>
  f.endsWith('.json') && !f.endsWith('_examples.json') && !SKIP.has(f.replace('.json', '')))

let grandFixed = 0, grandRemain = []
for (const f of files) {
  const bankId = f.replace('.json', '')
  let fixed = 0, badFixed = 0
  const remain = []
  for (const dir of BANK_DIRS) {
    const fp = path.join(dir, f)
    if (!fs.existsSync(fp)) continue
    const bank = JSON.parse(fs.readFileSync(fp, 'utf-8'))
    if (dir === BANK_DIRS[0]) {
      for (const w of bank.words) {
        const m = (w.meaning || '').trim()
        if (POS_PREFIX.test(m)) continue
        const pos = lookupPos(w.word)
        if (!pos) { remain.push(w.word); continue }
        if (isBadMeaning(m)) {
          // 坏释义：整体换成 ECDICT 中文释义
          const tr = ecTrans[w.word.toLowerCase().trim()]
          w.meaning = tr ? cleanTrans(tr) : pos + ' ' + m
          if (!tr) w.meaning = pos + ' ' + m
          badFixed++
        } else {
          w.meaning = pos + ' ' + m
        }
        fixed++
      }
    } else {
      // 镜像目录：应用同样逻辑（数据相同，直接重跑一遍）
      for (const w of bank.words) {
        const m = (w.meaning || '').trim()
        if (POS_PREFIX.test(m)) continue
        const pos = lookupPos(w.word)
        if (!pos) continue
        if (isBadMeaning(m)) {
          const tr = ecTrans[w.word.toLowerCase().trim()]
          w.meaning = tr ? cleanTrans(tr) : pos + ' ' + m
          if (!tr) w.meaning = pos + ' ' + m
        } else {
          w.meaning = pos + ' ' + m
        }
      }
    }
    fs.writeFileSync(fp, JSON.stringify(bank, null, 1), 'utf-8')
  }
  grandFixed += fixed
  if (remain.length) grandRemain.push(bankId + ': ' + remain.join(', '))
  console.log(`${bankId}: 补词性 ${fixed}（其中修复坏释义 ${badFixed}）${remain.length ? ' | 仍缺 ' + remain.length : ''}`)
}

fs.writeFileSync('d:/七遍词/_pos_final_remain.txt', grandRemain.join('\n') || '(全部补齐)', 'utf-8')
console.log('---\n总补:', grandFixed, '| 仍缺:', grandRemain.length ? '见 _pos_final_remain.txt' : '0')
