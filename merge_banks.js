// 将所有分包的词库 chunk 合并成单个 JSON 文件
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'miniprogram');
const OUT_DIR = path.join(ROOT, 'cloudBanks');
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

// 分包 -> 词库列表
const pkgs = {
  subpkg_bank1: ['zhuanba', 'cet6'],
  subpkg_bank2: ['gaokao', 'cet4', 'toefl'],
  subpkg_bank3: ['ky', 'zhuansi', 'ielts'],
};

const allBanks = [];

for (const [pkg, ids] of Object.entries(pkgs)) {
  for (const id of ids) {
    const manifestPath = path.join(ROOT, pkg, 'wordBanks_data', '_manifest.js');
    const manifest = require(manifestPath);
    const bankMeta = manifest[id];
    if (!bankMeta) { console.log('SKIP:', id); continue; }

    // 合并所有 chunk
    const words = [];
    for (const chunkRel of bankMeta.chunks) {
      const chunkAbs = path.join(ROOT, pkg, chunkRel);
      const chunkWords = require(chunkAbs);
      words.push(...chunkWords);
    }

    const bank = {
      id: bankMeta.id,
      name: bankMeta.name,
      count: bankMeta.count,
      words,
    };

    // 输出单个 JSON
    const outPath = path.join(OUT_DIR, id + '.json');
    fs.writeFileSync(outPath, JSON.stringify(bank), 'utf8');

    const sizeKB = (Buffer.byteLength(JSON.stringify(bank)) / 1024).toFixed(0);
    console.log(`✓ ${id}.json — ${bank.name} — ${words.length}词 — ${sizeKB}KB`);

    allBanks.push({ id, name: bankMeta.name, count: bankMeta.count, sizeKB: Number(sizeKB) });
  }
}

// 生成索引文件
const index = { banks: allBanks, updated: new Date().toISOString() };
fs.writeFileSync(path.join(OUT_DIR, '_index.json'), JSON.stringify(index, null, 2), 'utf8');

console.log(`\n✅ 全部完成！文件在 cloudBanks/ 目录`);
console.log(`   总大小: ${(allBanks.reduce((s, b) => s + b.sizeKB, 0) / 1024).toFixed(1)}MB`);
