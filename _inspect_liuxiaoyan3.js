const fs = require('fs')
function load(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')).words } catch (e) { console.log('load fail', p, e.message); return null }
}
const a = load('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json')
const b = load('d:/七遍词/cloudBanks/liuxiaoyan.json')
console.log('initBanks:', a ? a.length : 'null', ' cloudBanks:', b ? b.length : 'null')

// 与本地副本对比，检查单词是否一致
if (a && b) {
  let diff = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i].word !== b[i].word || a[i].id !== b[i].id) {
      diff++
      if (diff <= 20) console.log('差异@', i, a[i].word, 'vs', b[i].word, '|', a[i].id, 'vs', b[i].id)
    }
  }
  console.log('两副本词序差异数:', diff)
}

// 检查 meaning 为空 / 过短 / 异常
let emptyMeaning = [], shortMeaning = []
a.forEach((w, i) => {
  if (!w.meaning || !w.meaning.trim()) emptyMeaning.push({ i, id: w.id, word: w.word })
  else if (w.meaning.length < 3) shortMeaning.push({ i, id: w.id, word: w.word, meaning: w.meaning })
})
console.log('释义为空:', emptyMeaning.length)
emptyMeaning.slice(0, 30).forEach(x => console.log('  空:', JSON.stringify(x)))
console.log('释义过短(<3):', shortMeaning.length)
shortMeaning.slice(0, 30).forEach(x => console.log('  短:', JSON.stringify(x)))

// 检查 word 是否有首字母大写/含撇号等（可能与 TTS/display 相关）
let upper = 0
a.forEach((w, i) => {
  const first = w.word[0]
  if (first && first !== first.toLowerCase()) { upper++; if (upper <= 15) console.log('首字母大写:', i, w.word) }
})
console.log('首字母大写单词:', upper)

// 检查 id 序号是否与数组索引对齐
let idMisalign = 0
a.forEach((w, i) => {
  const num = parseInt((w.id || '').replace(/\D/g, ''), 10)
  if (num !== i + 1) { idMisalign++; if (idMisalign <= 20) console.log('id错位@', i, w.id, w.word) }
})
console.log('id 与索引错位:', idMisalign)
