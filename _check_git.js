const fs = require('fs')
const exec = require('child_process').execSync

// 用 git show 查看 HEAD 版本的 liuxiaoyan.json
try {
  const head = exec('git -C "d:/七遍词" show HEAD:cloudBanks/liuxiaoyan.json', { encoding: 'utf8' })
  const j = JSON.parse(head)
  const words = j.words
  console.log('HEAD 版本词数:', words.length)
  // 检查 HEAD 版本是否也吞并
  const headMerged = words.filter(w => (w.meaning || '').length > 150)
  console.log('HEAD 版本 meaning>150 词条数:', headMerged.length)
  console.log('HEAD 版本 Celevcn 存在:', words.some(w => w.word === 'Celevcn'))
  console.log('HEAD 版本 eleven 存在:', words.some(w => w.word === 'eleven'))
  console.log('HEAD 版本 accent 存在:', words.some(w => w.word === 'accent'))
  // 检查几个词
  const test = ['eleven', 'himself', 'automatic', 'alongside', 'acquaintance']
  test.forEach(t => {
    const f = words.find(w => w.word === t)
    console.log(t, f ? '存在: ' + (f.meaning || '').slice(0, 40) : '缺失')
  })
  // HEAD 与工作区 diff
  try {
    const diffOut = exec('git -C "d:/七遍词" diff cloudBanks/liuxiaoyan.json -- | head -100', { encoding: 'utf8' })
    console.log('\n===== diff 前 100 行 =====\n', diffOut)
  } catch (e) { console.log('diff 失败:', e.message) }
} catch (e) { console.log('git show 失败:', e.message) }
