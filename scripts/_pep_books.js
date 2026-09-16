/* 临时：列出「小学英语」节点下的全部词书 */
const fs = require('fs')
const lines = fs.readFileSync('_pep_tmp/book.csv', 'utf8').split(/\r?\n/).filter(Boolean)
const header = lines[0].split('>')
const rows = lines.slice(1).map((l) => {
  const c = l.split('>')
  return { id: c[0], parent: c[1], level: c[2], order: +c[3], name: c[4], num: +c[5] }
})
const PRIMARY = '45c48cce2e2d7fbdea1afc51'   // 小学英语
const kids = rows.filter((r) => r.parent === PRIMARY)
console.log('=== 小学英语 下的分册/词书：' + kids.length + ' 本 ===')
kids.sort((a, b) => a.order - b.order).forEach((r) => {
  console.log('  ' + String(r.num).padStart(6) + ' 词  ' + r.name + '   [' + r.id + ']')
})
const pep = kids.filter((r) => /人教|PEP|pep/.test(r.name))
console.log('\n=== 其中人教/PEP 相关：' + pep.length + ' 本，合计 ' + pep.reduce((s, r) => s + r.num, 0) + ' 词 ===')
pep.forEach((r) => console.log('  ' + String(r.num).padStart(6) + '  ' + r.name))
const total = kids.reduce((s, r) => s + r.num, 0)
console.log('\n所有小学词书条目数合计:', total)
