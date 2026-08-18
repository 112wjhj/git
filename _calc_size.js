const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 模拟 exam 保存的数据结构：3000+ 词时 unknownWords 和 history
// onForgot 存完整词对象，onRemember 只存 {action}
const avg = JSON.stringify(a[0]).length
console.log('单个完整词对象大小:', avg, 'bytes')

// 场景模拟：3000 词，假设 40% 不认识 = 1200 个完整词对象
const unknownWords = a.slice(0, 1200)
const history = []
for (let i = 0; i < 3000; i++) history.push({ action: i % 3 === 0 ? 'forgot' : 'remember' })

const saveData = {
  wordIndex: 3000,
  rememberedCount: 1800,
  forgottenCount: 1200,
  unknownWords: unknownWords,
  history: history,
  bankId: 'liuxiaoyan'
}
const size = Buffer.byteLength(JSON.stringify(saveData), 'utf8')
console.log('SAVE_KEY 数据量(3000词, 1200生词):', (size / 1024).toFixed(1), 'KB')
console.log('微信单key 1MB 限制:', 1024 * 1024, 'bytes')
console.log('是否超限:', size > 1024 * 1024 ? '❗ 超限' : 'OK')

// 如果 50% 不认识
const unknownWords2 = a.slice(0, 1500)
const saveData2 = {
  wordIndex: 3000, rememberedCount: 1500, forgottenCount: 1500,
  unknownWords: unknownWords2, history: history, bankId: 'liuxiaoyan'
}
const size2 = Buffer.byteLength(JSON.stringify(saveData2), 'utf8')
console.log('SAVE_KEY 数据量(3000词, 1500生词):', (size2 / 1024).toFixed(1), 'KB 超限:', size2 > 1024 * 1024)
