// 刘晓艳词库错词检测：ECDICT 校验 + 编辑距离找正确词形
const fs = require('fs')

const bank = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf-8'))

// 加载 ECDICT 词表（含变形）
const raw = fs.readFileSync('d:/七遍词/_ecdict.csv', 'utf-8')
const dict = new Set()
for (const line of raw.split('\n')) {
  const w = line.split(',')[0].replace(/^"|"$/g, '').trim().toLowerCase()
  if (w) dict.add(w)
}

// 编辑距离（小词表内比对）
function editDist(a, b) {
  const m = a.length, n = b.length
  let prev = []; for (let j = 0; j <= n; j++) prev[j] = j
  let curr = new Array(n + 1)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + cost, prev[j] + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[n]
}

// 词库内合法词集合（用于候选纠错源）+ ECDICT
const inBank = new Set(bank.words.map(w => (w.word || '').toLowerCase()))

const suspects = []
for (const w of bank.words) {
  const word = (w.word || '').trim()
  const lw = word.toLowerCase()
  if (!lw) { suspects.push({ id: w.id, word, reason: '空词' }); continue }
  if (lw.includes(' ') || lw.includes('-') || lw.includes("'")) continue   // 短语/连字符不查
  if (dict.has(lw)) continue
  if (inBank.has(lw)) continue
  // 简单变形合法化
  if (/s$/.test(lw) && dict.has(lw.slice(0, -1))) continue
  if (/es$/.test(lw) && dict.has(lw.slice(0, -2))) continue
  if (/(ing|ed)$/.test(lw) && dict.has(lw.replace(/(ing|ed)$/, ''))) continue

  // 找最近候选：先从本词库合法词找，再从 ECDICT 找（限编辑距离<=2 且首字母相同）
  let best = null, bestD = 99
  for (const cand of inBank) {
    if (cand[0] !== lw[0]) continue
    const d = editDist(lw, cand)
    if (d < bestD) { bestD = d; best = cand }
  }
  suspects.push({ id: w.id, word, suggestion: best, dist: bestD, meaning: (w.meaning || '').slice(0, 40) })
}

const out = suspects.map(s => `${s.id}\t"${s.word}"\t建议:${s.suggestion || '?'}(距离${s.dist})\t${s.meaning}`).join('\n')
fs.writeFileSync('d:/七遍词/_bad_words.txt', `疑似错词 ${suspects.length} 个：\n` + out, 'utf-8')
console.log(`疑似错词 ${suspects.length} 个（4550 词中）`)
console.log(out.slice(0, 2000))
