const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 吞并判定：meaning 中出现了英文单词+音标（非当前 word 本身），说明把下一条词条吞进来了
function isMerged(w) {
  const m = w.meaning || ''
  // 匹配 "英文单词* /音标/" 或 "英文单词 /音标/" 模式
  const re = /[A-Za-z][A-Za-z'\- ]{2,}\s*(?:\*|\*?)\s*\/[^/]+\//g
  let found = false
  let match
  while ((match = re.exec(m)) !== null) {
    // 提取英文单词（排除当前 word 本身）
    const en = match[0].match(/[A-Za-z][A-Za-z'\- ]{2,}/)[0].trim().toLowerCase()
    const cur = (w.word || '').toLowerCase()
    if (en !== cur) { found = true; break }
  }
  return found
}

const merged = []
a.forEach((w, i) => { if (isMerged(w)) merged.push(i) })
console.log('吞并词条总数:', merged.length)
console.log('吞并词条:', merged.map(i => i + ':' + a[i].word).join(', '))

// 正常词条格式对照（无吞并）
console.log('\n===== 正常词条对照 =====')
a.slice(800, 810).forEach(w => console.log(w.word, '|', (w.meaning || '').slice(0, 60)))

// 检查 phonetics 中含数字 1 的（OCR 常把 l 识别成 1）
console.log('\n===== 音标含数字的词 =====')
a.forEach((w, i) => {
  if (w.phonetic && /\d/.test(w.phonetic)) console.log(i, w.id, w.word, w.phonetic, '|', (w.meaning || '').slice(0, 30))
})
