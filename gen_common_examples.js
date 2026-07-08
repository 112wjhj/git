/**
 * 构建公共例句库 + 生成缺失词库例句文件
 *
 * 策略：
 * 1. 从所有已有 *_examples.json 中提取例句，以 word 小写文本为 key 建立共享索引
 * 2. 为小学 (xiaoxue) 和专升本 (zhuanshengben) 生成各自 _examples.json
 * 3. 保存 _common_examples.json 作为公共例句资源
 *
 * 使用：node gen_common_examples.js
 */

const fs = require('fs')
const path = require('path')

const BANKS_DIR = path.join(__dirname, 'cloudBanks')

// 已有的含例句词库
const SOURCE_BANKS = [
  'b1', 'b2', 'c1', 'c2',
  'cet4', 'cet6', 'gaokao', 'gaozhikao',
  'ielts', 'ky', 'toefl',
  'zhongkao', 'zhuanba', 'zhuansi'
]

// 目标缺失例句的词库
const TARGET_BANKS = ['xiaoxue', 'zhuanshengben']

// 公共例句存储路径
const COMMON_OUTPUT = path.join(BANKS_DIR, '_common_examples.json')

function loadJSON(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (e) {
    console.warn(`  ⚠ 加载失败: ${filePath}`)
    return null
  }
}

function saveJSON(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
  console.log(`  ✅ 已保存: ${path.relative(BANKS_DIR, filePath)} (${Object.keys(data).length} 条)`)
}

function buildCommonExamples() {
  console.log('\n📦 构建公共例句库...')
  // { lowercase_word: "english|chinese" }
  const common = {}
  let totalProcessed = 0
  let totalMatched = 0

  for (const bankId of SOURCE_BANKS) {
    // 加载词库 JSON（需要 word → id 映射，以 id 去例句 JSON 查值）
    const bankPath = path.join(BANKS_DIR, `${bankId}.json`)
    const bank = loadJSON(bankPath)
    if (!bank || !bank.words) {
      console.log(`  ⊘ ${bankId}: 词库无数据，跳过`)
      continue
    }

    // 加载例句 JSON（key = word id）
    const examplesPath = path.join(BANKS_DIR, `${bankId}_examples.json`)
    const examples = loadJSON(examplesPath)
    if (!examples) {
      console.log(`  ⊘ ${bankId}: 无例句文件，跳过`)
      continue
    }

    for (const w of bank.words) {
      const raw = examples[w.id]
      if (raw && raw.includes('|')) {
        const wordKey = w.word.toLowerCase().trim()
        // 取第一个有效例句
        const idx = raw.indexOf('|')
        if (idx > 0 && raw.substring(0, idx).length >= 6) {
          if (!common[wordKey]) {
            common[wordKey] = raw
            totalMatched++
          }
          // 如果已有，保留现有的（质量可能更好）
        }
      }
      totalProcessed++
    }
    console.log(`  📖 ${bankId}: ${bank.words.length} 词 → 例句覆盖 ${Object.keys(examples).length}`)
  }

  saveJSON(COMMON_OUTPUT, common)
  console.log(`📊 公共例句库: ${Object.keys(common).length} 个独立单词 (共处理 ${totalProcessed} 条词目)`)

  return common
}

function generateBankExamples(common, bankId) {
  console.log(`\n🔧 生成 ${bankId}_examples.json ...`)

  const bankPath = path.join(BANKS_DIR, `${bankId}.json`)
  const bank = loadJSON(bankPath)
  if (!bank || !bank.words) {
    console.log(`  ❌ 词库 ${bankId} 无数据`)
    return
  }

  const output = {}
  let matchCount = 0
  let missCount = 0
  const missWords = []

  for (const w of bank.words) {
    const wordKey = w.word.toLowerCase().trim()
    const example = common[wordKey]
    if (example) {
      output[w.id] = example
      matchCount++
    } else {
      missCount++
      missWords.push(w.word)
    }
  }

  const outputPath = path.join(BANKS_DIR, `${bankId}_examples.json`)
  saveJSON(outputPath, output)

  const coverage = ((matchCount / bank.words.length) * 100).toFixed(1)
  console.log(`  📊 ${bankId}: ${matchCount}/${bank.words.length} (${coverage}%) 例句命中, ${missCount} 缺失`)

  if (missWords.length > 0 && missWords.length <= 20) {
    console.log(`  ⚠ 缺失单词: ${missWords.join(', ')}`)
  } else if (missWords.length > 20) {
    console.log(`  ⚠ 缺失单词 (前20): ${missWords.slice(0, 20).join(', ')} ... 共 ${missWords.length} 个`)
  }

  return { matchCount, missCount, missWords }
}

function syncToCloudDir() {
  // 可选：同步到 cloudfunctions 目录
  const cloudBanksDir = path.join(__dirname, 'cloudfunctions', 'initBanks', 'banks')
  if (!fs.existsSync(cloudBanksDir)) {
    console.log('\n  ⊘ cloudfunctions/initBanks/banks 目录不存在，跳过同步')
    return
  }

  console.log('\n☁️ 同步到云函数目录...')
  const filesToSync = [
    ...TARGET_BANKS.map(id => `${id}_examples.json`),
    '_common_examples.json'
  ]

  for (const f of filesToSync) {
    const src = path.join(BANKS_DIR, f)
    const dst = path.join(cloudBanksDir, f)
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dst)
      console.log(`  ✅ ${f} → cloudfunctions/initBanks/banks/`)
    }
  }
}

// ===== 主流程 =====
function main() {
  console.log('🎯 公共例句库生成脚本')
  console.log('=' .repeat(50))

  // 1. 构建公共例句索引
  const common = buildCommonExamples()

  // 2. 为缺失词库生成例句文件
  let totalGenMatch = 0
  let totalGenMiss = 0

  for (const bankId of TARGET_BANKS) {
    const result = generateBankExamples(common, bankId)
    totalGenMatch += result.matchCount
    totalGenMiss += result.missCount
  }

  // 3. 同步到云函数目录
  syncToCloudDir()

  // 4. 输出总结
  console.log('\n' + '='.repeat(50))
  console.log('📋 总结:')
  console.log(`  公共例句库: ${Object.keys(common).length} 条`)
  console.log(`  生成例句: ${totalGenMatch} 命中, ${totalGenMiss} 缺失`)
  if (totalGenMiss === 0) {
    console.log('  🎉 所有目标词库单词例句 100% 覆盖！')
  } else {
    console.log(`  ⚠ 有 ${totalGenMiss} 个冷门单词需要单独补充例句`)
  }
  console.log('\n💡 后续步骤:')
  console.log('  1. 将 cloudBanks/ 下的新 _examples.json 和 _common_examples.json 上传到云存储')
  console.log('  2. 确认 cloudBanks/_index.json 版本号已更新')
  console.log('  3. 在小程序端清除例句缓存后重新下载测试')
}

main()
