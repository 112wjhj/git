const fs = require('fs')
const files = ['bank1', 'bank2', 'bank3', 'bank4']
const content = {}
files.forEach(p => {
  const path = 'd:/七遍词/miniprogram/subpkg_' + p + '/pages/exam/exam.js'
  content[p] = fs.readFileSync(path, 'utf8')
})
console.log('文件大小:', Object.keys(content).map(k => k + ':' + content[k].length).join(' '))
const base = content.bank3
files.forEach(p => {
  if (p === 'bank3') return
  let diff = 0
  const linesA = base.split('\n')
  const linesB = content[p].split('\n')
  const max = Math.max(linesA.length, linesB.length)
  for (let i = 0; i < max; i++) {
    if ((linesA[i] || '') !== (linesB[i] || '')) {
      diff++
      if (diff <= 5) console.log(p, '差异行', i, ':', (linesA[i] || '').trim(), '||', (linesB[i] || '').trim())
    }
  }
  console.log(p, '总差异行数:', diff)
})
