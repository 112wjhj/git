const fs = require('fs')
const e = 'd:/七遍词/_ecdict.csv'
console.log(fs.existsSync(e) ? 'ECDICT存在,大小:' + (fs.statSync(e).size / 1024 / 1024).toFixed(1) + 'MB' : 'ECDICT不存在')
const r = 'd:/七遍词/_final_report.txt'
console.log(fs.existsSync(r) ? '_final_report存在' : '_final_report不存在')
// 检查 ECDICT 是否有这些词
if (fs.existsSync(e)) {
  const lines = fs.readFileSync(e, 'utf8').split('\n').slice(0, 5)
  console.log('ECDICT 表头:', lines[0] ? lines[0].slice(0, 100) : '空')
}
