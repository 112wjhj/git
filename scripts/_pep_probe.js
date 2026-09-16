/* 临时：排查 145 个词为什么没释义，并试算"小学化"释义清洗 */
const fs = require('fs')
const t = fs.readFileSync('_pep_tmp/word_translation.csv', 'utf8')
const lines = t.split(/\r?\n/)

const probe = ['cat', 'toy', 'pencil box', 'living room', 'grandmother', 'maths book']
console.log('=== 直接按行首精确匹配 ===')
probe.forEach((w) => {
  const hit = lines.find((l) => l.toLowerCase().startsWith('"' + w + '"'))
  console.log((hit ? 'OK   ' : 'MISS ') + w + (hit ? '  →  ' + hit.slice(0, 64) : ''))
})

console.log('\n=== 大小写/复数等变体（模糊包含） ===')
probe.forEach((w) => {
  const hits = lines.filter((l) => l.toLowerCase().includes('"' + w + '"')).slice(0, 3)
  console.log(w + ' → ' + (hits.length ? hits.map((h) => h.slice(0, 50)).join('  ||  ') : '（无）'))
})

// ===== 试算清洗：只留第 1-2 个义项、去掉 <俚>[军] 之类标签、截断到 28 字 =====
function cleanMeaning(raw) {
  if (!raw) return ''
  let s = String(raw)
  s = s.replace(/<[^>]{0,12}>/g, '')          // <俚> <口> 等
  s = s.replace(/\[[^\]]{0,12}\]/g, '')        // [军] [生] 等
  s = s.replace(/\s+/g, ' ').trim()
  // 找到第 2 个词性标记（n. v. adj. ...）后就截断
  const posRe = /(^|[\s,;；])(n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|a)\.\s/gi
  let count = 0, cut = -1
  let m
  while ((m = posRe.exec(s)) !== null) {
    count++
    if (count === 2) { cut = m.index; break }
  }
  if (cut > 0) s = s.slice(0, cut).trim()
  s = s.replace(/[，,；;、\s]+$/, '').trim()
  if (s.length > 28) s = s.slice(0, 28).replace(/[，,；;、\s]+$/, '') + '…'
  return s
}

console.log('\n=== 清洗前后对比 ===')
const samples = [
  'n.鸭子,急忙蹲下,闪避,<俚> 人,家伙vi.没入水中,闪避vt.猛按...入水,躲避',
  'n.臂,臂状物,衣袖,海湾,武器vt.供给,提供,武装,装备vi.武装起来',
  'n.熊v.负担,忍受,带给,具有,挤,向',
  'n.黑色,黑颜料,黑人adj.黑色的,弄脏了的,忧郁的vt.(使)变黑,涂黑'
]
samples.forEach((s) => console.log('  前: ' + s.slice(0, 60) + '\n  后: ' + cleanMeaning(s)))
