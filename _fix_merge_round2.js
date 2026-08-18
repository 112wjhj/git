// ★ 第二轮截断：处理"中文释义后直接接英文单词+音标"的吞并
//   排除合法情况：(美 color)/.../、(美 check)/.../ 这类拼写对照标注
const fs = require('fs')

const paths = [
  'd:/七遍词/cloudBanks/liuxiaoyan.json',
  'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
]

function findMergePoint(meaning, curWord) {
  if (!meaning) return -1
  const m = meaning
  // 匹配：一个英文单词(≥2字母)后跟音标，前面是中文或开头
  const re = /(^|[\u4e00-\u9fa5。；，、）)】>])\s*([A-Za-z][A-Za-z'\-]{1,})\s*[*×x☆★]?\s*\/[^/]+\//g
  let match
  while ((match = re.exec(m)) !== null) {
    const en = match[2].toLowerCase()
    if (en === (curWord || '').toLowerCase()) continue
    // 排除 "(美 xxx)" 这种拼写对照标注
    const before = m.slice(0, match.index + 1)
    if (/（美\s*$/.test(before) || /\(美\s*$/.test(before)) continue
    // 排除 "Unit N" 章节标记
    if (/Unit\s*\d*\s*$/.test(before)) continue
    return match.index + 1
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
        if (samples.length < 8) samples.push(w.word + ': ' + before.slice(0, 45))
        w.meaning = before
        cut++
      } else {
        remain++
      }
    }
  })
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
  console.log(p.split('/').pop(), '第二轮截断:', cut, '条 | 跳过:', remain)
  samples.forEach(s => console.log(' ', s))
}
