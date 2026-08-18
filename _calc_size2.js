const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 完整词对象含 example/exampleZh/etymText/syllables，取真实均值
let totalBytes = 0
a.forEach(w => totalBytes += Buffer.byteLength(JSON.stringify(w), 'utf8'))
console.log('全库词对象平均:', Math.round(totalBytes / a.length), 'bytes/词')

// 极端场景：用户对 3000 词中 2000 个点了"不认识"（onForgot 存完整词对象）
// + history 3000 条（含跨词库跳过的完整对象）
const unknownWords = a.slice(0, 2000)
const history = []
for (let i = 0; i < 3000; i++) {
  history.push(i % 4 === 0 ? { word: a[i], action: 'forgot' } : { action: 'remember' })
}
const saveData = {
  wordIndex: 3000, rememberedCount: 1000, forgottenCount: 2000,
  unknownWords, history, bankId: 'liuxiaoyan'
}
const size = Buffer.byteLength(JSON.stringify(saveData), 'utf8')
console.log('SAVE_KEY(2000生词完整对象 + 3000history含750完整对象):', (size / 1024 / 1024).toFixed(2), 'MB')
console.log('超1MB单key限制:', size > 1024 * 1024 ? '❗ 是' : '否')

// 更常见：跨词库跳过 1000 词（history 存完整对象）+ 1000 生词完整对象
const history2 = []
for (let i = 0; i < 1000; i++) history2.push({ word: a[i], action: 'remember' })
for (let i = 1000; i < 3000; i++) history2.push({ action: 'remember' })
const saveData2 = {
  wordIndex: 3000, rememberedCount: 2000, forgottenCount: 1000,
  unknownWords: a.slice(0, 1000), history: history2, bankId: 'liuxiaoyan'
}
const size2 = Buffer.byteLength(JSON.stringify(saveData2), 'utf8')
console.log('SAVE_KEY(1000生词 + 1000跳过完整对象history):', (size2 / 1024 / 1024).toFixed(2), 'MB 超限:', size2 > 1024 * 1024)
