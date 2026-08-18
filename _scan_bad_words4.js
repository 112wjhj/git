const fs = require('fs')
const a = JSON.parse(fs.readFileSync('d:/七遍词/cloudfunctions/initBanks/banks/liuxiaoyan.json', 'utf8')).words

// 所有异常词位置汇总
console.log('========== 全部异常词（拼写/吞并/乱码）位置 ==========')
const badIdx = []
a.forEach((w, i) => {
  const word = w.word || ''
  const m = w.meaning || ''
  const p = w.phonetic || ''
  let issues = []
  if (/^[A-Z]/.test(word)) issues.push('大写')
  if (m.length > 150) issues.push('吞并')
  if (/，[a-z]+[/(]/.test(m)) issues.push('混入音标')
  if (/(\uFF0C\uFF0C|，，|，v，)/.test(m)) issues.push('乱码')
  if (/\d/.test(p)) issues.push('音标数字')
  if (issues.length) {
    badIdx.push(i)
    console.log(i, '|', w.id, '|', word, '|', issues.join(','))
  }
})
console.log('异常总数:', badIdx.length)

// 计算间隔，寻找规律
console.log('\n========== 异常词间隔 ==========')
for (let i = 1; i < badIdx.length; i++) {
  console.log('间隔', badIdx[i] - badIdx[i-1], '(从', badIdx[i-1], '到', badIdx[i], ')')
}
