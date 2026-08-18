// ★ 手工修正 liuxiaoyan 词库 OCR 拼写错误词（基于音标/释义人工确认）
const fs = require('fs')

const FIXES = [
  // [错误词, 正确词, 正确音标]
  ['ilongside', 'alongside', '/ə\'lɒŋ.saɪd/'],
  ['automatiex', 'automatic', '/ˌɔː.təˈmæt.ɪk/'],
  ['electrlcal', 'electrical', '/iˈlek.trɪ.kəl/'],
  ['dephiant', 'elephant', '/ˈel.ɪ.fənt/'],
  ['Celevcn', 'eleven', '/ɪˈlev.ən/'],
  ['Cbhim', 'him', '/hɪm/'],
  ['Dhinself', 'himself', '/hɪmˈself/'],
  ['mathematieal', 'mathematical', '/ˌmæθ.ɪˈmæt.ɪ.kəl/'],
  ['Doieset', 'oneself', '/wʌnˈself/'],
  ['Dour', 'our', '/aʊər/'],
  ['qick', 'quick', '/kwɪk/'],
  ['tropie', 'tropic', '/ˈtrɒp.ɪk/'],
  ['hroom', 'broom', '/bruːm/'],
  ['Oxide', 'oxide', '/ˈɒk.saɪd/'],
  ['Dlonight', 'tonight', '/təˈnaɪt/'],
  ['OTV', 'TV', '/ˌtiːˈviː/'],
]

const paths = [
  'd:/七遍词/cloudBanks/liuxiaoyan.json',
  'd:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json'
]

let fixed = 0
for (const p of paths) {
  const bank = JSON.parse(fs.readFileSync(p, 'utf8'))
  let count = 0
  bank.words.forEach(w => {
    const fix = FIXES.find(f => f[0] === w.word)
    if (fix) {
      console.log(p.split('/').pop(), '修复:', w.word, '→', fix[1])
      w.word = fix[1]
      w.phonetic = fix[2]
      count++
    }
  })
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
  fixed += count
}
console.log('共修复:', fixed, '个拼写错误词')

// 修复 biodiversity 音标数字
for (const p of paths) {
  const bank = JSON.parse(fs.readFileSync(p, 'utf8'))
  bank.words.forEach(w => {
    if (w.word === 'biodiversity') w.phonetic = '/ˌbaɪ.oʊ.daɪˈvɜː.sə.ti/'
  })
  fs.writeFileSync(p, JSON.stringify(bank, null, 1), 'utf8')
}
console.log('biodiversity 音标已修复')
