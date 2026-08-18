const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 精确检测吞并：meaning 中含 "英文单词+音标" 模式（非当前 word 本身）
function findMergePoint(w) {
  const m = w.meaning || ''
  const cur = (w.word || '').toLowerCase()
  const re = /([A-Za-z][A-Za-z'\- ]{2,}?)(\s*\*?\s*\/[^/]+\/)/g
  let match
  while ((match = re.exec(m)) !== null) {
    const en = match[1].trim().toLowerCase().replace(/\s+/g, ' ')
    // 排除当前 word
    if (en === cur) continue
    // 排除常见英文缩写/特殊词（如 by-product 这种在释义中补充说明的）
    return match.index
  }
  return -1
}

let merged = []
words.forEach((w, i) => {
  const p = findMergePoint(w)
  if (p > 0) merged.push({ i, word: w.word, point: p, before: (w.meaning || '').slice(0, p), after: (w.meaning || '').slice(p) })
})
console.log('吞并词条:', merged.length)
// 检查截断后的释义是否合理（以中文/符号结尾，不含英文单词+音标）
let badTrunc = 0
merged.forEach(x => {
  const before = x.before
  if (/\d/.test(before.slice(-10))) badTrunc++  // 以数字结尾（音标残留）
  if (/\/[a-z]/.test(before.slice(-15))) badTrunc++  // 以音标结尾
})
console.log('截断后仍异常的:', badTrunc)
// 打印前 15 个看看
merged.slice(0, 15).forEach(x => {
  console.log('@' + x.i, x.word, '| 截断前:', x.before.slice(0, 45), '|| 截断后剩余:', x.after.slice(0, 30))
})
