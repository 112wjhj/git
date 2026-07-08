const fs = require('fs')
const path = require('path')

const BASE = path.join(__dirname, 'miniprogram')
const OLD_PKG = path.join(BASE, 'subpkg_wordBanks')
const OLD_DATA = path.join(OLD_PKG, 'wordBanks_data')
const OLD_PAGES = path.join(OLD_PKG, 'pages')

// ========== 词库分组（每组 < 2048KB）==========
const GROUPS = [
  ['zhuanba', 'cet6'],           // ~1694KB → subpkg_bank1
  ['toefl', 'gaokao', 'cet4'],   // ~1670KB → subpkg_bank2
  ['ky', 'zhuansi', 'ielts'],    // ~1408KB → subpkg_bank3
]

// ========== 1. 先读取旧分组中的所有块文件 ==========
const allChunks = {}
try {
  fs.readdirSync(OLD_DATA).filter(f => /^[a-z]+\d*_\d+\.js$/.test(f)).forEach(f => {
    const bank = f.split('_')[0]
    if (!allChunks[bank]) allChunks[bank] = []
    allChunks[bank].push(f)
  })
} catch(e) {
  console.error('读取旧数据失败:', e.message)
  process.exit(1)
}
console.log('读取块文件: ' + Object.keys(allChunks).length + ' 个词库')

// ========== 2. 为每组生成子分包 ==========
const subpackageNames = []

GROUPS.forEach((banks, idx) => {
  const pkgRoot = `subpkg_bank${idx + 1}`
  const pkgDir = path.join(BASE, pkgRoot)

  // 如果已存在则跳过（安全措施）
  if (fs.existsSync(pkgDir)) {
    fs.rmSync(pkgDir, { recursive: true, force: true })
  }

  const dataDir = path.join(pkgDir, 'wordBanks_data')
  const pagesDir = path.join(pkgDir, 'pages')
  const svcDir = path.join(pkgDir, 'services')

  // 创建目录
  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(path.join(pagesDir, 'exam'), { recursive: true })
  fs.mkdirSync(path.join(pagesDir, 'study'),  { recursive: true })
  fs.mkdirSync(path.join(pagesDir, 'blank'),  { recursive: true })
  fs.mkdirSync(svcDir, { recursive: true })

  // 复制 exam/study 页面文件
  for (const page of ['exam', 'study']) {
    const srcDir = path.join(OLD_PAGES, page)
    const dstDir = path.join(pagesDir, page)
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      const src = path.join(srcDir, `${page}.${ext}`)
      const dst = path.join(dstDir, `${page}.${ext}`)
      if (fs.existsSync(src)) fs.copyFileSync(src, dst)
    }
  }

  // 创建空白占位页
  fs.writeFileSync(path.join(pagesDir, 'blank', 'blank.js'),    'Page({})')
  fs.writeFileSync(path.join(pagesDir, 'blank', 'blank.json'),  '{}')
  fs.writeFileSync(path.join(pagesDir, 'blank', 'blank.wxml'),  '<!-- blank -->')
  fs.writeFileSync(path.join(pagesDir, 'blank', 'blank.wxss'),  '')

  // 移动块文件（mv 而非 cp，减少后续清理工作）
  let totalSize = 0
  banks.forEach(bank => {
    (allChunks[bank] || []).forEach(chunkFile => {
      const src = path.join(OLD_DATA, chunkFile)
      const dst = path.join(dataDir, chunkFile)
      fs.renameSync(src, dst)
      totalSize += fs.statSync(dst).size
    })
  })
  console.log(`✅ ${pkgRoot}: ${banks.join(', ')} → ${Math.round(totalSize / 1024)}KB`)

  // 生成 _chunk_loader.js
  let loaderCode = '// 自动生成\n'
  banks.forEach(bank => {
    const chunks = (allChunks[bank] || []).sort()
    loaderCode += `const ${bank} = [].concat(\n`
    chunks.forEach((f, i) => {
      loaderCode += `  require('./wordBanks_data/${f}')${i < chunks.length - 1 ? ',' : ''}\n`
    })
    loaderCode += ')\n'
  })
  loaderCode += '\nmodule.exports = {\n  ' + banks.join(',\n  ') + '\n}\n'
  fs.writeFileSync(path.join(pkgDir, '_chunk_loader.js'), loaderCode)

  // 生成 _manifest.js（仅本组词库）
  const origManifest = require(path.join(OLD_DATA, '_manifest.js'))
  const subManifest = {}
  banks.forEach(bank => {
    if (origManifest[bank]) subManifest[bank] = origManifest[bank]
  })
  fs.writeFileSync(path.join(dataDir, '_manifest.js'),
    '// 自动生成\nmodule.exports = ' + JSON.stringify(subManifest, null, 2) + '\n')

  // 生成 services/wordBanks.js
  const wb = [
    'const manifest = require("../wordBanks_data/_manifest")',
    'const chunkLoader = require("../_chunk_loader")',
    'const _cache = {}',
    'function loadBank(id) {',
    '  if (_cache[id]) return _cache[id]',
    '  const c = manifest[id]; if (!c) return null',
    '  const w = chunkLoader[id]; if (!w || !Array.isArray(w)) return null',
    '  const b = { id: c.id, name: c.name, words: w }; _cache[id] = b',
    '  console.log("[wordBanks]", id, w.length, "词")',
    '  return b',
    '}',
    'function getBankList() { return Object.values(manifest).map(b=>({id:b.id,name:b.name,count:b.count})) }',
    'function getBank(id) { return loadBank(id) }',
    'module.exports = { getBankList, getBank }',
  ].join('\n')
  fs.writeFileSync(path.join(svcDir, 'wordBanks.js'), wb)

  subpackageNames.push({
    root: pkgRoot,
    name: `bank${idx + 1}`,
    pages: ['pages/exam/exam', 'pages/study/study', 'pages/blank/blank']
  })
})

// ========== 3. 清理旧的 subpkg_wordBanks ==========
fs.rmSync(OLD_PKG, { recursive: true, force: true })
console.log('\n删除旧分包 subpkg_wordBanks')

// ========== 4. 更新 app.json ==========
const appJsonPath = path.join(BASE, 'app.json')
const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'))
appJson.pages = ['pages/index/index', 'pages/review/review']
appJson.subpackages = subpackageNames
appJson.preloadRule = {
  'pages/index/index': { network: 'all', packages: subpackageNames.map(p => p.name) }
}
fs.writeFileSync(appJsonPath, JSON.stringify(appJson, null, 2) + '\n')
console.log('app.json →', subpackageNames.length, '个分包')

// ========== 5. 更新主包 wordBanks.js ==========
const bank2pkg = {}
GROUPS.forEach((banks, i) => banks.forEach(b => bank2pkg[b] = `bank${i + 1}`))
const prefixMap = GROUPS.map((_, i) => `  'bank${i + 1}': 'subpkg_bank${i + 1}'`).join(',\n')

const mainWB = `\
// 词库聚合入口（主包轻量版）
// getBankList() 返回词库列表 + 所属子分包路由
const manifest = require('./wordBanks_data/_manifest')

const BANK_SUBPKG = ${JSON.stringify(bank2pkg, null, 2)}
const BANK_PREFIX = {
${prefixMap}
}

function getBankList() {
  return Object.values(manifest).map(b => ({
    id: b.id, name: b.name, count: b.count,
    subpkgName: BANK_SUBPKG[b.id] || null
  }))
}

function getBankPkg(bankId) {
  const name = BANK_SUBPKG[bankId]
  return name ? BANK_PREFIX[name] : null
}

function getBank(bankId) { return null }

module.exports = { getBankList, getBankPkg, getBank }
`
fs.writeFileSync(path.join(BASE, 'services', 'wordBanks.js'), mainWB)

console.log('更新 services/wordBanks.js')

// ========== 6. 更新 index.js 导航 ==========
const indexPath = path.join(BASE, 'pages', 'index', 'index.js')
let indexContent = fs.readFileSync(indexPath, 'utf8')

// 修改 onSelectBank
indexContent = indexContent.replace(
  /wx\.navigateTo\(\{ url: `\/subpkg_wordBanks\/pages\/exam\/exam\?bankId=\$\{e\.currentTarget\.dataset\.id\}` \}\)/,
  `wx.navigateTo({ url: \`/\${wordBanks.getBankPkg(e.currentTarget.dataset.id)}/pages/exam/exam?bankId=\${e.currentTarget.dataset.id}\` })`
)

// 修改 study 跳转（默认用 subpkg_bank1）
indexContent = indexContent.replace(
  /wx\.navigateTo\(\{ url: `\/subpkg_wordBanks\/pages\/study\/study\?part=\$\{part\}` \}\)/,
  `wx.navigateTo({ url: \`/${subpackageNames[0].root}/pages/study/study?part=\${part}\` })`
)

// 修改 onNextPart 中的 study 跳转
indexContent = indexContent.replace(
  /wx\.navigateTo\(\{ url: `\/subpkg_wordBanks\/pages\/study\/study\?part=\$\{next\}` \}\)/,
  `wx.navigateTo({ url: \`/${subpackageNames[0].root}/pages/study/study?part=\${next}\` })`
)

fs.writeFileSync(indexPath, indexContent)
console.log('更新 pages/index/index.js')

// ========== 7. 汇总 ==========
console.log('\n' + '='.repeat(60))
console.log('✅ 全部完成！')
GROUPS.forEach((banks, i) => {
  console.log(`  subpkg_bank${i + 1}: ${banks.join(', ')}`)
})
console.log('='.repeat(60))
