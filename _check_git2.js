const fs = require('fs')
const exec = require('child_process').execSync
const maxBuffer = 10 * 1024 * 1024

// 将 HEAD 版本写到临时文件
try {
  exec('git -C "d:/七遍词" show HEAD:cloudBanks/liuxiaoyan.json > d:/七遍词/_head_liuxiaoyan.json', { encoding: 'utf8', maxBuffer })
  console.log('已导出 HEAD 版本')
  const head = JSON.parse(fs.readFileSync('d:/七遍词/_head_liuxiaoyan.json', 'utf8'))
  const words = head.words
  console.log('HEAD 版本词数:', words.length)
  const headMerged = words.filter(w => (w.meaning || '').length > 150)
  console.log('HEAD meaning>150:', headMerged.length)
  const badWords = ['Celevcn', 'eleven', 'accent', 'accept', 'himself', 'automatic', 'alongside', 'acquaintance']
  badWords.forEach(t => {
    const f = words.find(w => w.word === t)
    console.log(t, f ? '存在: ' + (f.meaning || '').slice(0, 40) : '缺失')
  })
  // 对比 HEAD 与工作区
  const cur = JSON.parse(fs.readFileSync('d:/七遍词/cloudBanks/liuxiaoyan.json', 'utf8')).words
  console.log('\n工作区版本词数:', cur.length)
  // 逐词对比
  let diff = 0
  const maxLen = Math.min(words.length, cur.length)
  for (let i = 0; i < maxLen; i++) {
    if (words[i].word !== cur[i].word || words[i].meaning !== cur[i].meaning) {
      diff++
      if (diff <= 10) console.log('差异@', i, 'HEAD:', words[i].word, '| 工作区:', cur[i].word)
    }
  }
  console.log('词条差异总数:', diff)
} catch (e) { console.log('失败:', e.message) }
