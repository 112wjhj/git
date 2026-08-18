const fs = require('fs')
const list = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words
const spot = ['choke', 'sting', 'successful', 'fee', 'locate', 'abrupt', 'eleven', 'automatic', 'himself']
spot.forEach(g => {
  const f = list.find(w => w.word === g)
  console.log('===', g, '===')
  console.log(' ', f ? (f.word + ' | ' + (f.phonetic || '') + ' | ' + (f.meaning || '')) : '缺失')
})
