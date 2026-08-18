const fs = require('fs')
const words = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words

// 列出所有疑似拼写错误词的完整信息
const suspectIdx = [1536, 1789, 1819, 2123, 2124, 2125, 2296, 2297, 2423, 2542, 2554, 2673, 2959, 2967, 3179, 3450, 4443]
suspectIdx.forEach(i => {
  const w = words[i]
  if (!w) return
  console.log('@' + i, '|', w.id, '|', w.word, '| 音标:', w.phonetic)
  console.log('  释义:', (w.meaning || '').slice(0, 80))
})

// 检查 qick/tropie/mathematieal/hroom 是否正确拼写
console.log('\n===== 检查上下文相邻词 =====')
const checkRange = [2670, 2673, 2957, 2959, 2421, 2423, 3177, 3179]
checkRange.forEach(i => {
  const w = words[i]
  if (w) console.log(i, w.word, '|', (w.meaning || '').slice(0, 40))
})
