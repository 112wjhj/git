const fs = require('fs')
const raw = fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')
const j = JSON.parse(raw)
const words = j.words

// 1. 检查 meaning 中是否含乱码/异常字符
let badMeaning = []
words.forEach((w, i) => {
  if (!w.meaning) { badMeaning.push({ i, id: w.id, word: w.word, issue: '无释义' }); return }
  if (/[，；。]v，|[；;]\s*[a-z]\.\s*$|，\s*[,，]/.test(w.meaning)) {
    badMeaning.push({ i, id: w.id, word: w.word, issue: '疑似脏数据', meaning: w.meaning.slice(0, 60) })
  }
})
console.log('疑似脏释义:', badMeaning.length)
badMeaning.slice(0, 40).forEach(b => console.log(' ', JSON.stringify(b)))

// 2. 检查重复的 word
const seen = new Map()
let dup = []
words.forEach((w, i) => {
  const k = (w.word || '').toLowerCase()
  if (seen.has(k)) dup.push({ i, word: w.word, firstIdx: seen.get(k) })
  else seen.set(k, i)
})
console.log('重复单词:', dup.length)
dup.slice(0, 20).forEach(d => console.log(' ', JSON.stringify(d)))

// 3. 单个词对象大小
let maxObj = 0, maxW = null
words.forEach(w => {
  const s = JSON.stringify(w).length
  if (s > maxObj) { maxObj = s; maxW = w }
})
console.log('最大词对象:', maxObj, 'bytes, word:', maxW.word)

// 4. 模拟 SAVE_KEY 膨胀
const fullHistory = words.slice(0, 100).map(w => ({ word: w, action: 'remember' }))
const historySize = JSON.stringify(fullHistory).length
const unknownWords = words.slice(0, 500).map(w => ({ id: w.id, word: w.word, phonetic: w.phonetic, meaning: w.meaning, frq: w.frq }))
const unknownSize = JSON.stringify(unknownWords).length
console.log('history 100条(含完整词):', historySize, 'bytes')
console.log('unknownWords 500条:', unknownSize, 'bytes')
const total = historySize * 30 + unknownSize * 6
console.log('SAVE_KEY 总量估算(3000history含词+3000unknown):', Math.round(total / 1024), 'KB 超1MB:', total > 1024 * 1024)
