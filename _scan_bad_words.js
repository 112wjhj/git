const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 1. 释义吞并检测：meaning 长度异常大（正常 < 80，吞并会 > 150）
console.log('========== 释义吞并（meaning > 150 字符）==========')
a.forEach((w, i) => {
  if (w.meaning && w.meaning.length > 150) {
    console.log('@' + i, w.id, w.word, '| len:', w.meaning.length)
    console.log('   ', w.meaning.slice(0, 120))
  }
})

// 2. 单词含非标准字母（OCR 错误特征：数字、斜杠、全角）
console.log('\n========== 单词含数字/特殊字符 ==========')
a.forEach((w, i) => {
  if (/[^a-zA-Z\-\s\'\.\u00c0-\u024f]/.test(w.word)) {
    console.log('@' + i, w.id, JSON.stringify(w.word))
  }
})

// 3. 首字母大写且非专有名词（已知专有名词：Christmas/Easter/Latin/X-ray/Catholic/Marxist/Internet/Christ/OTV）
const proper = ['Christmas', 'Easter', 'Latin', 'X-ray', 'Catholic', 'Marxist', 'Internet', 'Christ']
console.log('\n========== 疑似 OCR 错误（首字母大写非专有名词）==========')
a.forEach((w, i) => {
  const first = w.word[0]
  if (first && first !== first.toLowerCase() && proper.indexOf(w.word) < 0) {
    console.log('@' + i, w.id, w.word, '|', w.phonetic, '|', (w.meaning || '').slice(0, 40))
  }
})

// 4. 音标异常（含数字 1、l 代替 / 等）
console.log('\n========== 音标异常（含数字或可疑字符）==========')
a.forEach((w, i) => {
  const p = w.phonetic || ''
  if (/\d/.test(p) || /l'|1'/.test(p)) {
    console.log('@' + i, w.id, w.word, '|', p)
  }
})

// 5. 释义含英文原词混乱（吞并导致多词释义挤在一行：包含 2+ 个单词定义）
console.log('\n========== 释义含疑似多词挤在一起（含 "；" 且含 "n."/"v." 超 4 个）==========')
a.forEach((w, i) => {
  const m = w.meaning || ''
  const parts = m.split(/[；;]/)
  if (parts.length >= 5) {
    console.log('@' + i, w.id, w.word, '| 分号段数:', parts.length, '|', m.slice(0, 80))
  }
})
