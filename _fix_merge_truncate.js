// ★ 改进释义吞并截断：截断到第一个"非当前词的英文单词+音标"位置
//   _build_bank.py 的正则 \s+[A-Za-z] 只处理英文前有空格的吞并；
//   中文直接接英文（如 "获得物acquaintance/..."）需要本脚本补充处理。
const fs = require('fs')

const paths = [
  'd:/七遍词/cloudBanks/liuxiaoyan.json',
  'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
]

function findMergePoint(meaning, curWord) {
  if (!meaning) return -1
  const m = meaning
  const re = /[A-Za-z][A-Za-z'\- ]*\s*[*×x☆★]?\s*\/[^/]+\//g
  let match
  while ((match = re.exec(m)) !== null) {
    // match.index 就是"英文单词+音标"的起始位置（含该英文词）
    const idx = match.index
    // 提取该英文词
    const en = (match[0].match(/[A-Za-z][A-Za-z'\- ]*/) || [''])[0].trim().toLowerCase()
    if (!en) continue
    // 排除当前词自身（如 construct 的释义可能含自己音标）
    if (en === (curWord || '').toLowerCase()) continue
    return idx
  }
  return -1
}

for (const p of paths) {
  const bank = JSON.parse(fs.readFileSync(p, 'utf8'))
  let cut = 0
  let remain = 0
  const samples = []
  bank.words.forEach(w => {
    const m = w.meaning || ''
    const pt = findMergePoint(m, w.word)
    if (pt > 0) {
      const before = m.slice(0, pt).trim()
      if (before.length > 2 && /[\u4e00-\u9fa5。；，、]$/.test(before)) {
        if (samples.length < 10) samples.push(w.word + ': ' + before.slice(0, 40))
        w.meaning = before
        cut++
      } else {
        remain++
      }
    }
  })
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
  console.log(p.split('/').pop(), '截断:', cut, '条 | 无法处理:', remain)
  console.log('样例:', samples.join('\n  '))
}
