const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 找出所有"单词本身拼写错误"的词：word 含大写字母（非已知专有名词），或 word 有非字母字符
const proper = new Set(['Christmas', 'Easter', 'Latin', 'X-ray', 'Catholic', 'Marxist', 'Internet', 'Christ', 'English', 'America', 'Europe', 'African', 'Australian', 'British', 'Canada', 'Greek', 'Indian', 'Italian', 'Japanese', 'Russian', 'Spanish', 'TV'])
console.log('========== word 含大写（排除专有名词）= 拼写错误词 ==========')
a.forEach((w, i) => {
  const word = w.word || ''
  if (/^[A-Z]/.test(word) && !proper.has(word)) {
    console.log(i, w.id, word)
  }
})
console.log('\n========== 释义吞并（meaning 含 \'*\' 或长度>150 或含 "…"）分布 ==========')
let count = 0
let ranges = []
let start = -1
a.forEach((w, i) => {
  const m = w.meaning || ''
  const isBad = m.length > 150 || /[a-z]{3,}[（(]\//.test(m) || /，[a-z]+\/[a-z]+，/.test(m)
  if (isBad) {
    count++
    if (start < 0) start = i
  } else if (start >= 0) {
    ranges.push(start + '-' + (i - 1))
    start = -1
  }
})
if (start >= 0) ranges.push(start + '-' + (a.length - 1))
console.log('吞并总条数:', count, '| 连续区间:', ranges.join(', '))

// 检查每个词的 meaning 是否以完整中文句子结尾（吞并检测：以英文音标结束）
console.log('\n========== 释义吞并（以英文音标/英文单词结尾）==========')
let badEnd = []
a.forEach((w, i) => {
  const m = (w.meaning || '').trim()
  if (/[a-zA-Z（(]\/[^]]+[)）]?$/.test(m) && m.length > 60) {
    badEnd.push(i)
  }
})
console.log('以英文结尾且较长:', badEnd.length)
console.log('示例:', badEnd.slice(0, 10).map(i => i + ':' + a[i].word).join(', '))
