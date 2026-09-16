const fs = require('fs')
const B = 'cloudfunctions/initBanks/banks/'
const core = JSON.parse(fs.readFileSync(B + 'xiaoxue_core.json', 'utf8'))
const full = JSON.parse(fs.readFileSync(B + 'xiaoxue.json', 'utf8'))

const ws = (s) => /\s/.test(s)
console.log('=== 精简版 xiaoxue_core（' + core.count + ' 词）===')
console.log('含空格的条目:', core.words.filter((w) => ws(w.word)).length, '（应为 0）')
console.log('含连字符的:', core.words.filter((w) => w.word.indexOf('-') >= 0).map((w) => w.word).join(', '))
console.log('含撇号/句点的:', core.words.filter((w) => /['.]/.test(w.word)).map((w) => w.word).join(', '))
console.log('看起来像"两个词粘一起"的复合词（示例）:',
  core.words.map((w) => w.word).filter((w) => /^(note|story|post|black|water|basket|foot|play|bed|bath|class|sun|grand|every|some|any|news|week|home|super)/i.test(w) && w.length > 6).slice(0, 24).join(', '))

console.log('\n=== 教材版 xiaoxue（' + full.count + ' 词）===')
console.log('含空格（真·词组）:', full.words.filter((w) => ws(w.word)).length)
console.log(' 前 10 个:', full.words.filter((w) => ws(w.word)).slice(0, 10).map((w) => w.word).join(' | '))
