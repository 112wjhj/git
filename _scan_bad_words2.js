const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

console.log('========== 全部可疑词完整列表 ==========')
// 特征：word 含大写字母（非专有名词）、音标含数字、释义含吞并特征（含 * / 等 OCR 标记）
a.forEach((w, i) => {
  const word = w.word || ''
  const p = w.phonetic || ''
  const m = w.meaning || ''
  let flag = []
  // 首字母大写但非专有名词（用词典常识判断：全部小写字母组成的词首字母不应大写）
  if (/^[A-Z]/.test(word)) flag.push('大写')
  if (/\d/.test(p)) flag.push('音标数字')
  if (m.length > 150) flag.push('吞并:' + m.length)
  if (/(\*|\uFF0C\uFF0C|\uFF0Cv\uff0c|，v，)/.test(m)) flag.push('OCR乱码')
  if (flag.length) {
    console.log(i, '|', w.id, '|', word, '|', p.slice(0, 30), '|', m.slice(0, 50), '|', flag.join(','))
  }
})
console.log('\n========== 所有释义含"*"标记或明显OCR噪声的词 ==========')
let cnt = 0
a.forEach((w, i) => {
  const m = w.meaning || ''
  if (/\*/.test(m) || /[a-z]{4,}[（(]\/|，[a-z]+\/[a-z]+\//.test(m)) {
    cnt++
    if (cnt <= 50) console.log(i, w.id, w.word, '|', m.slice(0, 60))
  }
})
console.log('共', cnt, '条含*或吞并')
