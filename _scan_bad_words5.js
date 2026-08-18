const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 检测拼写错误：word 含数字、大写字母(非专有名词)、或非标准字母
// 用音标反推正确拼写
const suspicious = []
a.forEach((w, i) => {
  const word = w.word || ''
  // 含数字/大写非专有/可疑组合
  if (/\d/.test(word) || (w.phonetic && /\d/.test(w.phonetic))) {
    suspicious.push({ i, id: w.id, word, phonetic: w.phonetic, meaning: (w.meaning || '').slice(0, 50) })
  }
})
console.log('含数字音标/单词的词:', suspicious.length)
suspicious.forEach(s => console.log(JSON.stringify(s)))

// 检查所有单词在常见英语单词列表中的存在性——用一个简单启发式：
// OCR 错误通常产生"视觉相似但非真实单词"的拼写，例如 D 代替 T/H、C 代替 E、l 代替 i
const knownPatterns = [
  { re: /^D[a-z]*$/, msg: 'D开头(疑似OCR误识)' },
]
console.log('\n========== 已知 OCR 错误词（从释义/音标反推） ==========')
const fixes = {
  'Celevcn': 'eleven',
  'Cbhim': 'him',
  'Dhinself': 'himself',
  'Doieset': 'oneself',
  'Dour': 'our',
  'Dlonight': 'tonight',
  'OTV': 'TV',
  'electrlcal': 'electrical',
  'dephiant': 'defiant',
  'ilongside': 'alongside',
  'automatiex': 'automatic'
}
Object.keys(fixes).forEach(k => {
  const found = a.findIndex(w => w.word === k)
  if (found >= 0) console.log('@' + found, '|', k, '→', fixes[k], '| 音标:', a[found].phonetic, '| 释义:', (a[found].meaning || '').slice(0, 50))
  else console.log(k, '未找到')
})
