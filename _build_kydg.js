// 考研大纲词表建库 + ky 词库释义替换为大纲版
const fs = require('fs')
const path = require('path')

// xlsx 用 python 先转成 json 太绕，这里直接用 openpyxl 已验证的结构，走 python 子进程不如直接再读一次 xlsx
// → 改为：先用 python 把 xlsx 导出为临时 json，再由本脚本构建
const TMP = 'd:/七遍词/_kydg_raw.json'
if (!fs.existsSync(TMP)) {
  console.error('缺少 _kydg_raw.json，请先运行 _dump_kydg.py')
  process.exit(1)
}
const raw = JSON.parse(fs.readFileSync(TMP, 'utf-8'))  // [[word, phonetic, meaning], ...]

// 词性缩写归一：a.→adj. ad.→adv.
function normMeaning(m) {
  return m.replace(/^a\.\s*/i, 'adj. ').replace(/^ad\.\s*/i, 'adv. ').trim()
}
function normPh(p) {
  return p ? p.replace(/ә/g, 'ə').trim() : ''
}

// ===== 1. 新词库 kydg =====
const seen = new Set()
const words = []
for (const [word, ph, meaning] of raw) {
  const w = word.trim()
  if (!w) continue
  const k = w.toLowerCase()
  if (seen.has(k)) continue
  seen.add(k)
  words.push({ word: w, phonetic: normPh(ph), meaning: normMeaning(meaning) })
}
const kydg = {
  id: 'kydg',
  name: '考研大纲词表',
  count: words.length,
  words: words.map((w, i) => ({ id: 'kydg_' + String(i + 1).padStart(4, '0'), ...w }))
}
for (const dir of ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']) {
  fs.writeFileSync(path.join(dir, 'kydg.json'), JSON.stringify(kydg, null, 1), 'utf-8')
}
console.log('新词库 kydg:', kydg.count, '词')

// ===== 2. ky 释义替换 + 双前缀修复 =====
const dgMap = {}
for (const w of kydg.words) dgMap[w.word.toLowerCase()] = w.meaning

let replaced = 0, doubleFixed = 0
for (const dir of ['d:/七遍词/cloudBanks', 'd:/七遍词/cloudfunctions/initBanks/banks']) {
  const fp = path.join(dir, 'ky.json')
  const ky = JSON.parse(fs.readFileSync(fp, 'utf-8'))
  for (const w of ky.words) {
    const dm = dgMap[(w.word || '').toLowerCase()]
    if (dm) {
      w.meaning = dm
      if (dir.includes('cloudBanks') && !dir.includes('initBanks')) replaced++
    } else {
      // 双前缀修复："adj. a. 能适应的" → "adj. 能适应的"
      const m = w.meaning || ''
      const fixed = m.replace(/^((?:adj|adv|n|v|vt|vi|prep|conj|pron|num|art|int)\.)\s+(?:a|ad)\.\s+/i, '$1 ')
      if (fixed !== m) {
        w.meaning = fixed
        if (!dir.includes('initBanks')) doubleFixed++
      }
    }
  }
  fs.writeFileSync(fp, JSON.stringify(ky, null, 1), 'utf-8')
}
console.log('ky 释义替换:', replaced, '词 | 双前缀修复:', doubleFixed, '词')
