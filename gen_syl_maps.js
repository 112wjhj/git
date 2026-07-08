// 从 cloudBanks 提取 word→syllables 映射，生成 JS 模块
// 1) 主包 services/syllables.js（全量，供 review 页使用）
// 2) 各子包 services/syllables.js（按组分，供 exam/study 页使用）
const fs = require('fs')
const path = require('path')

const ALL_BANKS = ['zhuanba', 'cet6', 'toefl', 'gaokao', 'cet4', 'ky', 'zhuansi', 'ielts', 'b1', 'b2', 'c1', 'c2']
const GROUPS = [
  { dir: 'subpkg_bank1', banks: ['zhuanba', 'cet6'] },
  { dir: 'subpkg_bank2', banks: ['toefl', 'gaokao', 'cet4'] },
  { dir: 'subpkg_bank3', banks: ['ky', 'zhuansi', 'ielts'] },
  { dir: 'subpkg_bank4', banks: ['b1', 'b2', 'c1', 'c2'] },
]

function buildMap(bankIds) {
  const map = {}
  let total = 0, withSyl = 0
  bankIds.forEach(id => {
    const filePath = path.join(__dirname, 'cloudBanks', id + '.json')
    if (!fs.existsSync(filePath)) {
      console.warn('  ⚠ 词库缺失:', filePath)
      return
    }
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    const words = data.words || []
    total += words.length
    words.forEach(w => {
      if (w.word && w.syllables) { map[w.word] = w.syllables; withSyl++ }
    })
  })
  return { map, total, withSyl }
}

function writeOut(dirPath, map) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true })
  const content = `// word->syllables map (built ${new Date().toISOString().split('T')[0]})\nmodule.exports=${JSON.stringify(map)};`
  const outPath = path.join(dirPath, 'syllables.js')
  fs.writeFileSync(outPath, content, 'utf8')
  return fs.statSync(outPath).size
}

// 1. 主包全量
{
  const { map, total, withSyl } = buildMap(ALL_BANKS)
  const dest = path.join(__dirname, 'miniprogram', 'services')
  const size = writeOut(dest, map)
  console.log(`主包 services/syllables.js → ${(size / 1024).toFixed(0)}KB (${withSyl}/${total} 有音节)`)
}

// 2. 子包分组
GROUPS.forEach(group => {
  const { map, total, withSyl } = buildMap(group.banks)
  const dest = path.join(__dirname, 'miniprogram', group.dir, 'services')
  const size = writeOut(dest, map)
  console.log(`${group.dir}/services/syllables.js → ${(size / 1024).toFixed(0)}KB (${withSyl}/${total} 有音节)`)
})
