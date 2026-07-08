const fs = require('fs')
const path = require('path')

const dir = path.join(__dirname, 'miniprogram', 'subpkg_wordBanks')
const banks = [
  { id: 'gaokao',  chunks: 8 },
  { id: 'cet4',    chunks: 8 },
  { id: 'cet6',    chunks: 5 },
  { id: 'ky',      chunks: 10 },
  { id: 'zhuansi', chunks: 9 },
  { id: 'zhuanba', chunks: 25 },
  { id: 'ielts',   chunks: 7 },
  { id: 'toefl',   chunks: 19 }
]

// Delete old big loader
const oldLoader = path.join(dir, '_chunk_loader.js')
if (fs.existsSync(oldLoader)) fs.unlinkSync(oldLoader)

// Generate 8 small loaders
banks.forEach(({ id, chunks }) => {
  let code = '// ' + id + ' 词库块加载器\nmodule.exports = {\n'
  for (let i = 0; i < chunks; i++) {
    const key = id + '_' + i
    const filePath = './wordBanks_data/' + key
    code += `  '${key}': function() { return require('${filePath}') },\n`
  }
  code += '}\n'
  
  const outPath = path.join(dir, '_loader_' + id + '.js')
  fs.writeFileSync(outPath, code, 'utf8')
  console.log('OK: _loader_' + id + '.js (' + chunks + ' chunks)')
})

console.log('\nDone: 8 loader files generated')
