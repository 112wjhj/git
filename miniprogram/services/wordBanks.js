// 词库加载：云端下载 + storage 缓存
const dataManager = require('./dataManager')

const BANK_META = [
  { id: 'xiaoxue',       name: '小学英语 · 人教版教材 818 词（含词组）', count: 818, pkg: 'subpkg_bank4', cat: 'xiaochuzhong' },
  { id: 'xiaoxue_core',  name: '小学英语 · 核心词 672 词（纯单词）', count: 672, pkg: 'subpkg_bank4', cat: 'xiaochuzhong' },
  { id: 'yilin',         name: '译林牛津版初中英语', count: 2048, pkg: 'subpkg_bank4', cat: 'xiaochuzhong' },
  { id: 'zhongkao',      name: '中考核心词',  count: 2016, pkg: 'subpkg_bank4', cat: 'xiaochuzhong' },
  { id: 'gaokao',  name: '高考核心词', count: 3668, pkg: 'subpkg_bank2', cat: 'gaozhong' },
  { id: 'bswx',    name: '北师大版高中英语词汇', count: 1868, pkg: 'subpkg_bank4', cat: 'gaozhong' },

  { id: 'taoran',      name: '陶然高考核心词', count: 2049,  pkg: 'subpkg_bank4', cat: 'gaozhong' },
  { id: 'gaozhikao',    name: '高职考核心词',count: 2200, pkg: 'subpkg_bank4', cat: 'gaozhong' },
  { id: 'cet4',    name: '四级核心词', count: 3739, pkg: 'subpkg_bank2', cat: 'siliuji' },
  { id: 'cet6',    name: '六级核心词', count: 2078, pkg: 'subpkg_bank1', cat: 'siliuji' },
  { id: 'ky',      name: '考研核心词', count: 6815, pkg: 'subpkg_bank3', cat: 'kaoyan' },
  { id: 'liuxiaoyan',  name: '刘晓艳考研词汇', count: 4550, pkg: 'subpkg_bank3', cat: 'kaoyan' },
  { id: 'kydg',       name: '考研大纲词表',    count: 5697, pkg: 'subpkg_bank3', cat: 'kaoyan' },
  { id: 'zhuansi', name: '专四核心词', count: 4025, pkg: 'subpkg_bank3', cat: 'zhuansi_zhuangba' },
  { id: 'zhuanba', name: '专八核心词', count: 12197, pkg: 'subpkg_bank1', cat: 'zhuansi_zhuangba' },
  { id: 'ielts',   name: '雅思核心词', count: 3427, pkg: 'subpkg_bank3', cat: 'chuguo' },
  { id: 'quanya',      name: '全雅思词汇', count: 4467, pkg: 'subpkg_bank3', cat: 'chuguo' },
  { id: 'toefl',   name: '托福核心词', count: 9213, pkg: 'subpkg_bank2', cat: 'chuguo' },
  { id: 'pte',         name: 'PTE核心词汇',    count: 3156,  pkg: 'subpkg_bank4', cat: 'chuguo' },
  { id: 'b1',      name: 'B1核心词',    count: 1267, pkg: 'subpkg_bank4', cat: 'cefr' },
  { id: 'b2',      name: 'B2核心词',    count: 3740, pkg: 'subpkg_bank4', cat: 'cefr' },
  { id: 'c1',      name: 'C1核心词',    count: 2905, pkg: 'subpkg_bank4', cat: 'cefr' },
  { id: 'c2',       name: 'C2核心词',     count: 7213, pkg: 'subpkg_bank4', cat: 'cefr' },
  { id: 'zhuanshengben', name: '专升本核心词', count: 4985, pkg: 'subpkg_bank4', cat: 'xueli' },
  { id: 'xuewei',       name: '学位英语核心词', count: 3831, pkg: 'subpkg_bank1', cat: 'xueli' },
  { id: 'pets3',       name: '公共英语三级',   count: 3590,  pkg: 'subpkg_bank4', cat: 'xueli' },
  { id: 'awl',        name: 'AWL 学术核心词',  count: 2242, pkg: 'subpkg_bank3', cat: 'tongyong' },
  { id: 'bnc3000',    name: '高频核心词（语料库排行）', count: 2919, pkg: 'subpkg_bank3', cat: 'tongyong' },
  { id: 'oxford3000', name: '牛津3000核心词（权威）',   count: 3344, pkg: 'subpkg_bank3', cat: 'tongyong' },
  { id: 'coca20000',  name: 'COCA 美式高频 20000 词',   count: 20000, pkg: 'subpkg_bank3', cat: 'tongyong' },
]

// ★ 词库分类（词库广场按此分组展示，找词库更方便）
//   ★ 热门分类（高中/四六级/考研）排最前——目标用户以高中生、四六级、考研人群为主
const BANK_CATEGORIES = [
  { key: 'gaozhong',       label: '高中' },
  { key: 'siliuji',        label: '四六级' },
  { key: 'kaoyan',         label: '考研' },
  { key: 'xiaochuzhong',   label: '小学初中' },
  { key: 'zhuansi_zhuangba', label: '专四专八' },
  { key: 'chuguo',         label: '出国留学' },
  { key: 'cefr',           label: '英语水平（CEFR）' },
  { key: 'xueli',          label: '学历学位' },
  { key: 'tongyong',       label: '通用词汇' },
  { key: 'custom',         label: '自定义词库' }
]

const PKG_MAP = {}
BANK_META.forEach(b => { PKG_MAP[b.id] = b.pkg })

// ★ 词库版本管理 — 默认 v1，扩充单词后递增
// 只需在此添加已更新的词库，未列出的默认 version=1
var BANK_VERSIONS = {
  'zhongkao': 2,
  'gaozhikao': 2,
  'xiaoxue': 3,     // ★ 3：内容整体换成人教版教材词表（818），老缓存必须重下
  'b1': 2,
  'pets3': 2,
  'ky': 2,
}
var BANK_NEW_WORDS = {
  'zhongkao': 400,
  'gaozhikao': 590,
  'xiaoxue': 0,
  'b1': 159,
  'pets3': 31,
  'ky': 2183,
}

/** 获取词库当前版本号 */
function getBankVersion(bankId) {
  return BANK_VERSIONS[bankId] || 1
}

/** 获取词库新增单词数（相比 v1） */
function getNewWordsCount(bankId) {
  return BANK_NEW_WORDS[bankId] || 0
}

const FILE_MAP_KEY = 'qb_cloud_file_map'

// 从已上传文件的 fileID 提取的 bucket 标识
const BUCKET_TAG = '636c-cloud1-d8gj73kil262dd09a-1440357107'
const ENV_ID = 'cloud1-d8gj73kil262dd09a'

const ALL_BANK_IDS = ['_index', 'cet4', 'cet6', 'gaokao', 'ky', 'zhuanba', 'zhuansi', 'ielts', 'toefl', 'b1', 'b2', 'c1', 'c2', 'zhongkao', 'gaozhikao', 'zhuanshengben', 'xiaoxue', 'xiaoxue_core', 'xuewei', 'pets3', 'taoran', 'pte', 'yilin', 'quanya', 'liuxiaoyan', 'awl', 'bnc3000', 'oxford3000', 'coca20000', 'kydg', 'bswx']
const EXAMPLE_BANK_IDS = ALL_BANK_IDS.filter(id => id !== '_index')
// 公共例句文件 key（单独存储，多词库共享）
const COMMON_EXAMPLES_KEY = '_common_examples'

/** 根据已知 bucket tag 构造默认 fileMap */
function buildDefaultFileMap() {
  const map = {}
  ALL_BANK_IDS.forEach(id => {
    map[id] = `cloud://${ENV_ID}.${BUCKET_TAG}/cloudBanks/${id}.json`
  })
  EXAMPLE_BANK_IDS.forEach(id => {
    map[id + '_examples'] = `cloud://${ENV_ID}.${BUCKET_TAG}/cloudBanks/${id}_examples.json`
  })
  // 公共例句库
  map[COMMON_EXAMPLES_KEY] = `cloud://${ENV_ID}.${BUCKET_TAG}/cloudBanks/_common_examples.json`
  return map
}

function getBankList() {
  var list = BANK_META.map(b => ({
    id: b.id, name: b.name, count: b.count,
    subpkgName: PKG_MAP[b.id],
    cat: b.cat || 'tongyong'
  }))
  // ★ 合并自定义词库（从 localStorage 读取，归入"自定义词库"分类）
  try {
    var customBanks = wx.getStorageSync('qb_custom_banks') || []
    customBanks.forEach(b => {
      list.push({
        id: b.id, name: b.name, count: b.count,
        subpkgName: 'subpkg_bank1',
        cat: 'custom'
      })
    })
  } catch (e) {}
  return list
}

function getBankPkg(bankId) {
  // ★ 自定义词库默认分配到 subpkg_bank1（4 个分包 exam/study 页完全一致）
  return PKG_MAP[bankId] || 'subpkg_bank1'
}

/** 获取例句文件的 cloud fileID */
function getExampleFileID(bankId) {
  const fileMap = getFileMap()
  // 公共例句
  if (bankId === COMMON_EXAMPLES_KEY) {
    return fileMap[COMMON_EXAMPLES_KEY] || null
  }
  // 例句文件与词库同路径，加 _examples 后缀
  const exampleId = bankId + '_examples'
  if (fileMap[exampleId]) return fileMap[exampleId]
  // 兜底：从 bank fileID 推导
  if (fileMap[bankId]) {
    return fileMap[bankId].replace(/\.json$/, '_examples.json')
  }
  return null
}

/** 下载例句 JSON（带缓存）— 优先通过云函数代理 */
async function downloadExamples(bankId) {
  const cacheKey = 'qb_examples_' + bankId
  try {
    // ★ 走分块读（大词库例句可能超单 key 1MB，裸写必失败 → 每次重下）
    const cached = require('../utils/bankStorage').readChunked(cacheKey)
    if (cached && Object.keys(cached).length > 0) {
      console.log('[examples] 缓存命中:', bankId, Object.keys(cached).length, '条')
      return cached
    }
  } catch (e) {}

  // 通过云函数代理下载
  try {
    console.log('[examples] 通过云函数下载:', bankId)
    const cfRes = await wx.cloud.callFunction({
      name: 'getExamples',
      data: { bankId }
    })
    const result = cfRes.result
    if (result && result.ok && result.data) {
      console.log('[examples] ✅ 云函数下载成功:', bankId, result.count, '条')
      try { require('../utils/bankStorage').writeChunked(cacheKey, result.data) } catch (e) {}
      return result.data
    }
    console.warn('[examples] 云函数返回异常:', JSON.stringify(result))
  } catch (e) {
    console.warn('[examples] 云函数调用失败:', e.errMsg || e.message)
  }

  // 降级：直接通过云存储下载
  const fileMap = getFileMap()
  let fileID = null
  const exampleId = bankId + '_examples'
  if (fileMap[exampleId]) {
    fileID = fileMap[exampleId]
  } else if (fileMap[bankId]) {
    fileID = fileMap[bankId].replace(/\.json$/, '_examples.json')
  }
  console.log('[examples] 降级fileID:', fileID || '无', 'bankId:', bankId)
  if (!fileID) {
    console.warn('[examples] 无法构造例句 fileID, bankId:', bankId)
    return null
  }
  try {
    const res = await wx.cloud.downloadFile({ fileID })
    if (res.statusCode === 200) {
      const fs = wx.getFileSystemManager()
      const content = fs.readFileSync(res.tempFilePath, 'utf8')
      const data = JSON.parse(content)
      const keyCount = Object.keys(data).length
      console.log('[examples] ✅ 直接下载成功:', bankId, keyCount, '条')
      try { require('../utils/bankStorage').writeChunked(cacheKey, data) } catch (e) {}
      return data
    }
  } catch (e) {
    console.warn('[examples] 直接下载也失败:', bankId, e.errMsg || e.message)
  }
  return null
}

/** 下载公共例句库（多词库共享，以 word 小写文本为 key） */
async function downloadCommonExamples() {
  const cacheKey = 'qb_common_examples'

  try {
    // ★ 走 bankStorage 分块读（例句库 2.3MB 超单 key 1MB 上限，裸写必失败 → 之前缓存从未生效）
    const cached = require('../utils/bankStorage').readChunked(cacheKey)
    if (cached && typeof cached === 'object' && Object.keys(cached).length > 0) {
      console.log('[common-examples] 缓存命中:', Object.keys(cached).length, '条')
      return cached
    }
  } catch (e) {}

  // 尝试云存储直接下载（如果文件存在）
  try {
    const fileMap = getFileMap()
    const fileID = fileMap[COMMON_EXAMPLES_KEY] || buildDefaultFileMap()[COMMON_EXAMPLES_KEY]
    if (fileID) {
      console.log('[common-examples] ⬇️ 尝试云存储:', fileID)
      const res = await wx.cloud.downloadFile({ fileID })
      if (res.statusCode === 200) {
        const fs = wx.getFileSystemManager()
        const content = fs.readFileSync(res.tempFilePath, 'utf8')
        const data = JSON.parse(content)
        console.log('[common-examples] ✅ 云存储下载:', Object.keys(data).length, '条')
        try { require('../utils/bankStorage').writeChunked(cacheKey, data) } catch (e) { console.warn('[common-examples] 缓存写入失败:', e.message) }
        return data
      }
    }
  } catch (e) { /* 忽略，走云函数兜底 */ }

  // 兜底：从云函数分片获取例句库（并行 3 片，仅首屏调用一次后 localStorage 缓存）
  try {
    console.log('[common-examples] ☁️ 调用 initBanks 分片获取例句库...')
    const chunkResults = await Promise.all([0, 1, 2].map(chunk =>
      wx.cloud.callFunction({
        name: 'initBanks',
        data: { action: 'getCommonExamples', chunk }
      })
    ))
    // 合并所有分片
    const data = {}
    let total = 0
    for (const res of chunkResults) {
      if (res.result && res.result.ok && res.result.data) {
        Object.assign(data, res.result.data)
        total += res.result.count || 0
        console.log('[common-examples]  chunk', res.result.chunk, ':', res.result.count, '条')
      }
    }
    console.log('[common-examples] ✅ 云函数合并完成:', total, '条')
    if (total > 0) {
      try { require('../utils/bankStorage').writeChunked(cacheKey, data) } catch (e) { console.warn('[common-examples] 缓存写入失败:', e.message) }
      return data
    }
  } catch (e) {
    console.warn('[common-examples] 云函数调用失败:', e.errMsg || e.message)
  }

  console.warn('[common-examples] 所有方式均下载失败')
  return null
}

function getFileMap() {
  try {
    const stored = wx.getStorageSync(FILE_MAP_KEY)
    if (stored && Object.keys(stored).length > 0) return stored
  } catch (e) {}
  return buildDefaultFileMap()
}

async function downloadBank(id) {
  // ★★ 云成本审计（最大单项优化）：改为「客户端直连云存储」优先。
  //   原来优先走 getBank 云函数分块，而该函数每收到一个分块都会在函数内把整份词库文件
  //   完整下载 + JSON.parse 一遍（zhuanba 12197 词 → 5 块 × 2.07MB）。27 个词库全量算下来：
  //   54 次云函数调用 + 42.0MB 云函数内下载，而真正要交付的数据只有 16.1MB（放大 2.6×）。
  //   直连一次拉完（CDN 流量，与 staticDataLoader 一致的做法），失败再回落云函数分块。
  const directFileID = getFileMap()[id]
  if (directFileID) {
    try {
      const res = await wx.cloud.downloadFile({ fileID: directFileID })
      if (res.statusCode === 200) {
        const content = wx.getFileSystemManager().readFileSync(res.tempFilePath, 'utf8')
        const data = JSON.parse(content)
        const cnt = (data && data.words) ? data.words.length : 0
        if (cnt > 0) {
          console.log('[wordBanks] ✅ 直连云存储下载成功:', id, cnt, '词')
          return data
        }
        console.warn('[wordBanks] 直连下载内容为空:', id)
      } else {
        console.warn('[wordBanks] 直连下载状态码异常:', res.statusCode)
      }
    } catch (e) {
      console.warn('[wordBanks] 直连下载失败，回落云函数:', id, e.errMsg || e.message)
    }
  }

  // —— 兜底：云函数分块下载（自动处理大词库 / 无 fileID 的自定义词库）——
  try {
    console.log('[wordBanks] 云函数下载:', id)
    // ★ 前端把 fileID 传给云函数，免去云函数每次探测上传（省云存储写操作）
    //   getFileMap() 无此词库时（如自定义词库）fileID 为 undefined，云函数内部会自行探测兜底
    const fileID = getFileMap()[id]
    // 先请求第一块，获取元信息
    const firstRes = await wx.cloud.callFunction({
      name: 'getBank',
      data: { bankId: id, chunkIndex: 0, fileID }
    })
    const first = firstRes.result
    if (!first || !first.ok) {
      console.warn('[wordBanks] 云函数返回异常:', JSON.stringify(first))
      // 继续走降级路径
    } else if (first.totalChunks <= 1) {
      // 小词库：单块搞定
      console.log('[wordBanks] ✅ 云函数下载成功:', id, first.totalCount, '词')
      return { name: first.name, words: first.words }
    } else {
      // 大词库：并行请求剩余块
      console.log('[wordBanks] 📦 分块下载:', id, '共', first.totalChunks, '块')
      const allWords = [...first.words]

      const remaining = []
      for (let i = 1; i < first.totalChunks; i++) remaining.push(i)

      // ★ 改串行下载（避免大词库并发被微信限流）
      const chunkResults = []
      for (let ci = 0; ci < remaining.length; ci++) {
        const cr = await wx.cloud.callFunction({
          name: 'getBank',
          data: { bankId: id, chunkIndex: remaining[ci], fileID }
        })
        chunkResults.push(cr)
      }

      for (const cr of chunkResults) {
        if (cr.result && cr.result.ok && cr.result.words) {
          allWords.push(...cr.result.words)
        } else {
          console.warn('[wordBanks] 分块', cr.result && cr.result.chunkIndex, '失败:', cr.result)
        }
      }
      console.log('[wordBanks] ✅ 分块合并完成:', id, allWords.length, '/', first.totalCount, '词')
      return { name: first.name, words: allWords }
    }
  } catch (e) {
    console.warn('[wordBanks] 云函数调用失败:', id, e.errMsg || e.message)
  }

  // 降级：直接通过云存储下载（使用本地 fileMap）
  const fileMap = getFileMap()
  const fileID = fileMap[id]
  console.log('[wordBanks] 降级 fileID:', fileID, 'for:', id)
  if (!fileID) {
    console.warn('[wordBanks] 无此词库 fileID:', id)
    return null
  }
  try {
    const res = await wx.cloud.downloadFile({ fileID })
    if (res.statusCode === 200) {
      const fs = wx.getFileSystemManager()
      const content = fs.readFileSync(res.tempFilePath, 'utf8')
      const data = JSON.parse(content)
      console.log('[wordBanks] ✅ 直接下载成功:', id, data.words ? data.words.length : 0, '词')
      return data
    }
    console.warn('[wordBanks] 直接下载状态码:', res.statusCode)
  } catch (e) {
    console.warn('[wordBanks] 直接下载失败:', id, e.errMsg || e.message)
  }
  console.error('[wordBanks] ❌ 下载失败:', id)
  return null
}

// 词库数据版本号 — 升级后自动刷新所有缓存
// ★ v21: 考研词库（ky）例句重建——原例句文件 ID 错位（7-22 词库扩容 4533→6716 未同步例句），改用 _common_examples 按单词文本重建 6277 条例句，强制老用户刷新缓存
// ★ v20: 新增「全雅思词汇」词库（quanya.json, 4467词），触发老用户缓存刷新拉取新词库
// ★ v19: 高考词库（gaokao.json）释义全面修订（陶然词库替换/补充常考义项，共修改1691词），强制老用户刷新词库缓存拉取新释义
// ★ v18: 修复 _common_examples.json 编码损坏（GBK→UTF-8），强制清掉用户本地乱码缓存
const BANK_DATA_VERSION = 24   // v24: 新增考研大纲词表(kydg)；ky 词库 4801 词释义替换为大纲应试版 + 双前缀修复，强制刷新缓存   // v23: 刘晓艳考研词汇（liuxiaoyan）OCR 数据修复——修正 16 个拼写错误词（eleven/himself/tonight 等）+ 截断 400+ 条释义吞并 + 清理 45 条例句混入，强制老用户刷新词库缓存
const BANK_VERSION_KEY = 'qb_bank_version'

function _getCachedVersion() {
  try { return wx.getStorageSync(BANK_VERSION_KEY) || 0 } catch (e) { return 0 }
}

function _setCachedVersion(v) {
  try { wx.setStorageSync(BANK_VERSION_KEY, v) } catch (e) {}
}

function _invalidateCacheIfNeeded() {
  const cachedVer = _getCachedVersion()
  if (cachedVer >= BANK_DATA_VERSION) return
  console.log(`[wordBanks] 词库版本升级 ${cachedVer} → ${BANK_DATA_VERSION}，清除旧缓存...`)
  for (const b of BANK_META) {
    try { require('../utils/bankStorage').removeBank(b.id) } catch (e) {}
    // ★ 同步清除例句缓存（v18 修复 GBK 乱码；含分块）
    try { require('../utils/bankStorage').removeChunked('qb_examples_' + b.id) } catch (e) {}
  }
  // ★★ 自定义词库【绝不可】随版本号清理：用户本地导入的数据云端不存在，
  //   无法重新下载，清掉缓存 = 词库永久丢失（v20 事故：用户反馈"导入的词库不能用了"）。
  //   系统词库释义修订与自定义词库无关，直接跳过。
  // ★ 清除公共例句库缓存（v18 重点修复；含分块）
  try { require('../utils/bankStorage').removeChunked('qb_common_examples') } catch (e) {}
  _setCachedVersion(BANK_DATA_VERSION)
}

/**
 * ★ 单库缓存版本：只让「指定词库」重新下载，不牵动其它词库。
 * 与上面的 BANK_DATA_VERSION 区别：那个是全局的（一改所有用户重下所有词库，
 * 云额度消耗大），这里只用于"某个词库数据修订了、但要立刻让老用户拿到"的场景。
 * 用法：修订某词库数据后把它加进这张表并 +1。
 */
var BANK_CACHE_VERSIONS = {
  'liuxiaoyan': 2,  // v2: 真题例句 OCR 清洗（拼接被硬切的 example/exampleZh、修复缺空格、剔除残损条目）
}

function _invalidateBankCacheIfNeeded(bankId) {
  var target = BANK_CACHE_VERSIONS[bankId]
  if (!target) return
  var key = 'qb_bank_cachever_' + bankId
  var cached = 0
  try { cached = wx.getStorageSync(key) || 0 } catch (e) {}
  if (cached >= target) return
  console.log('[wordBanks] 词库数据修订 ' + bankId + ' v' + cached + ' → v' + target + '，清除该库缓存')
  try { require('../utils/bankStorage').removeBank(bankId) } catch (e) {}
  try { require('../utils/bankStorage').removeChunked('qb_examples_' + bankId) } catch (e) {}
  try { wx.setStorageSync(key, target) } catch (e) {}
}

// ★ 定期自动刷新间隔（30天）— 词库为静态数据，30天刷新一次即可；
//   内容更新走 BANK_DATA_VERSION 版本号机制强制刷新
var AUTO_REFRESH_INTERVAL = 30 * 24 * 3600 * 1000

async function getBank(id) {
  _invalidateCacheIfNeeded()
  _invalidateBankCacheIfNeeded(id)
  const cached = await dataManager.getBank(id)

  // ★ 检查是否需要自动刷新（每30天重新下载一次，获取最新释义）
  var checkKey = 'qb_bank_check_' + id
  var lastCheck = 0
  try { lastCheck = wx.getStorageSync(checkKey) || 0 } catch (e) {}
  var needRefresh = (Date.now() - lastCheck) > AUTO_REFRESH_INTERVAL

  if (cached && cached.words && cached.words.length > 0 && !needRefresh) {
    console.log('[wordBanks] 缓存命中:', id)
    return cached
  }

  // 无缓存 或 需要刷新 → 下载最新
  console.log('[wordBanks] ' + (cached ? '定期刷新' : '首次下载') + ':', id)
  const data = await downloadBank(id)
  if (data && data.words) {
    const bank = { id, name: data.name, words: data.words }
    await dataManager.saveBank(id, bank)
    try { wx.setStorageSync(checkKey, Date.now()) } catch (e) {}
    return bank
  }

  // 下载失败 → 回退到缓存（有总比没有好）
  if (cached && cached.words && cached.words.length > 0) {
    console.log('[wordBanks] 下载失败，回退缓存:', id)
    return cached
  }
  return null
}

/** ★ 手动强制刷新词库（用户在词库广场点"刷新"时调用） */
async function forceRefreshBank(id) {
  console.log('[wordBanks] 强制刷新:', id)
  // 先删除本地缓存（含分块）
  try { require('../utils/bankStorage').removeBank(id) } catch (e) {}
  try { wx.removeStorageSync('qb_bank_check_' + id) } catch (e) {}
  // ★ 同步清除该词库的例句缓存（分块），确保刷新后例句也是最新
  try { require('../utils/bankStorage').removeChunked('qb_examples_' + id) } catch (e) {}
  // 重新下载
  const data = await downloadBank(id)
  if (data && data.words) {
    const bank = { id, name: data.name, words: data.words }
    await dataManager.saveBank(id, bank)
    try { wx.setStorageSync('qb_bank_check_' + id, Date.now()) } catch (e) {}
    return bank
  }
  return null
}

module.exports = {
  getBankList, getBankPkg, getBank,
  getFileMap, getExampleFileID,
  downloadExamples, downloadCommonExamples,
  getBankVersion, getNewWordsCount,
  forceRefreshBank,
  BANK_CATEGORIES
}
