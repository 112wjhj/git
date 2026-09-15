/**
 * 例句查询工具 · 统一入口（本地 JSON 查找，不再调用云函数）
 *
 * 设计：
 * - 所有词库（小学/专升本/原有全部词库）统一使用同一套查询逻辑
 * - 从 wordBanks.downloadCommonExamples() 下载整份公共例句库到本地
 * - 例句库以单词小写文本为 key，加载后缓存在 wx.setStorageSync（键名 qb_common_examples）
 * - 后续优先读取本地缓存，不发起网络请求
 * - 引入版本号机制，例句库更新时用户自动重新下载
 *
 * 调用链：
 *   _updateCurrentExample(cw)
 *     → fetchExample(cw.word)
 *       → 内存缓存命中 → 直接返回
 *       → 缓存未命中 → 从本地 storage 或下载公共例句库 → 保存内存缓存 → 返回
 */

/**
 * 例句库版本号 — 升级后强制重新下载
 * v1→v2：修复 _common_examples.json 的 "en|zh" 字符串未解析为对象 {en,zh} 的 bug
 * @type {number}
 */
const EXAMPLE_VERSION = 3  // ★ v3：合并北师大版高中例句，强制用户端重新下载
const EXAMPLE_VERSION_KEY = 'qb_example_version'

/** 本地内存缓存：{ wordLower: { en, zh } } */
const _cache = {}

/** 公共例句库已加载到内存的 flag */
let _commonLoaded = false

/** ★ AI 修复例句覆盖表已加载的 flag */
let _overridesLoaded = false

/** 加载中的 Promise（防并发重复加载） */
let _loadingPromise = null

/**
 * 将单条例句值统一解析为 { en, zh } 对象
 * 支持两种输入：
 *   "Joan is absolutely right.|琼绝对正确。"  → { en: "Joan is absolutely right.", zh: "琼绝对正确。" }
 *   { en: "...", zh: "..." }                 → 原样返回
 */
function _parseEntry(val) {
  if (!val) return { en: '', zh: '' }
  if (typeof val === 'object' && val.en !== undefined && val.zh !== undefined) {
    return val
  }
  if (typeof val === 'string') {
    const idx = val.indexOf('|')
    if (idx > 0) {
      return { en: val.substring(0, idx).trim(), zh: val.substring(idx + 1).trim() }
    }
  }
  return { en: '', zh: '' }
}

/**
 * 将整份原始数据 { word: "en|zh", ... } 转为 { word: {en, zh}, ... }
 */
function _convertData(rawData) {
  if (!rawData || typeof rawData !== 'object') return {}
  const converted = {}
  let sampleCount = 0
  for (const [key, val] of Object.entries(rawData)) {
    const parsed = _parseEntry(val)
    converted[key] = parsed
    if (sampleCount < 3 && parsed.en) {
      console.log(`[exampleLookup] 样本解析: "${key}" → en="${parsed.en.substring(0, 30)}..." zh="${parsed.zh.substring(0, 30)}..."`)
      sampleCount++
    }
  }
  console.log(`[exampleLookup] 格式转换完成: ${Object.keys(converted).length} 条 → ${Object.values(converted).filter(v => v.en).length} 条有效`)
  return converted
}

/**
 * 检查版本号，必要时清除旧缓存
 */
function _checkVersion() {
  try {
    const cachedVer = wx.getStorageSync(EXAMPLE_VERSION_KEY) || 0
    if (cachedVer < EXAMPLE_VERSION) {
      console.log(`[exampleLookup] 例句库版本升级 ${cachedVer} → ${EXAMPLE_VERSION}，清除旧缓存`)
      try { require('./bankStorage').removeChunked('qb_common_examples') } catch (e) {}
      try { wx.setStorageSync(EXAMPLE_VERSION_KEY, EXAMPLE_VERSION) } catch (e) {}
      // 同时清空内存缓存
      Object.keys(_cache).forEach(k => delete _cache[k])
      _commonLoaded = false
    }
  } catch (e) {
    // storage 不可用时忽略
  }
}

/**
 * 确保公共例句库已加载到内存
 * @returns {Promise<Object>} 例句库对象 { wordLower: { en, zh } }
 */
async function _ensureExamplesLoaded() {
  if (_commonLoaded) return _cache

  if (_loadingPromise) return _loadingPromise

  _loadingPromise = (async () => {
    _checkVersion()

    // 1. 从本地缓存读取（★ 走 bankStorage 分块读：2.3MB 超单 key 上限，裸写从未生效过）
    try {
      const stored = require('./bankStorage').readChunked('qb_common_examples')
      if (stored && typeof stored === 'object' && Object.keys(stored).length > 0) {
        console.log('[exampleLookup] 📖 storage 缓存命中:', Object.keys(stored).length, '条')
        // ⚠️ 旧版缓存可能是 "en|zh" 字符串格式，统一转为 {en,zh} 对象
        const converted = _convertData(stored)
        Object.assign(_cache, converted)
        _commonLoaded = true
        return _cache
      }
    } catch (e) {}

    // ★ 防重复下载：storage 未命中时，若内存 _cache 已有数据（如 AI 修复例句覆盖表已加载，
    // 或本会话内例句库已加载过但 storage 被清空），直接标记已加载并返回，避免重复走
    // wordBanks.downloadCommonExamples() 重新下载整份例句库
    if (Object.keys(_cache).length > 0) {
      console.log('[exampleLookup] 内存缓存已有数据:', Object.keys(_cache).length, '条，跳过下载')
      _commonLoaded = true
      return _cache
    }

    // 2. 缓存未命中，通过 wordBanks 下载
    const wordBanks = require('../services/wordBanks')
    console.log('[exampleLookup] ⬇️ 下载公共例句库...')
    const data = await wordBanks.downloadCommonExamples()
    if (data && typeof data === 'object' && Object.keys(data).length > 0) {
      console.log('[exampleLookup] ✅ 公共例句库下载成功:', Object.keys(data).length, '条')
      // ⚠️ _common_examples.json 原始值是 "en|zh" 字符串，需要解析为 {en,zh}
      const converted = _convertData(data)
      Object.assign(_cache, converted)
      _commonLoaded = true
      return _cache
    }

    console.warn('[exampleLookup] ⚠️ 公共例句库加载失败，例句不可用')
    _commonLoaded = true // 标记已尝试过，避免反复重试
    return _cache
  })()

  try {
    return await _loadingPromise
  } finally {
    _loadingPromise = null
  }
}

/**
 * 按单词文本查询例句（本地 JSON 查找，不发起云函数请求）
 * ★ v2: 传入释义 meaning，对一词多义单词做匹配检查，不匹配则不显示
 * @param {string} word - 单词原文
 * @param {string} [meaning] - 该单词在当前词库中的释义（用于一词多义匹配检查）
 * @returns {Promise<{en: string, zh: string}>}
 */
async function fetchExample(word, meaning) {
  if (!word || typeof word !== 'string') {
    return { en: '', zh: '' }
  }

  const key = word.toLowerCase().trim()
  if (!key) return { en: '', zh: '' }

  // ★ 0. 优先加载 AI 修复例句覆盖表（合并到内存缓存，优先于公共例句库）
  if (!_overridesLoaded) {
    try {
      var raw = wx.getStorageSync('qb_example_overrides')
      if (raw) {
        var overrides = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (overrides && typeof overrides === 'object') {
          for (var k in overrides) {
            if (!_cache[k]) _cache[k] = overrides[k]  // 不覆盖已有的公共例句库数据
          }
        }
      }
    } catch (e) {}
    _overridesLoaded = true
  }

  // 1. 内存缓存命中
  if (_cache[key]) {
    const entry = _parseEntry(_cache[key])
    if (entry.en && meaning && !_isExampleMatching(key, entry, meaning)) {
      return { en: '', zh: '' }  // ★ 一词多义不匹配，不显示
    }
    return entry
  }

  // 2. 从本地缓存/下载加载例句库
  await _ensureExamplesLoaded()

  // 3. 再次检查（刚加载完成）
  if (_cache[key]) {
    const entry = _parseEntry(_cache[key])
    if (entry.en && meaning && !_isExampleMatching(key, entry, meaning)) {
      return { en: '', zh: '' }  // ★ 一词多义不匹配，不显示
    }
    return entry
  }

  // 4. 单词在例句库中不存在，缓存空结果避免重复查找
  _cache[key] = { en: '', zh: '' }
  return { en: '', zh: '' }
}

/**
 * ★ 一词多义匹配检查
 * 对于已知的一词多义单词，检查例句翻译是否与当前释义匹配
 * 如果释义的关键含义与例句翻译明显不匹配，返回 false
 *
 * @param {string} wordLower - 单词小写
 * @param {{en:string, zh:string}} entry - 例句
 * @param {string} meaning - 当前词库的释义
 * @returns {boolean} true=匹配(显示), false=不匹配(不显示)
 */
function _isExampleMatching(wordLower, entry, meaning) {
  if (!meaning || !entry.zh) return true  // 无释义信息，默认显示

  // ★ 一词多义检查表：单词 → { 释义关键词: [例句翻译中应包含的关键词] }
  // 如果释义含某关键词，但例句翻译不含对应的任一关键词，则不匹配
  var POLYSEMY = {
    'match': {
      '火柴': ['火柴'],
      '比赛': ['比赛', '竞赛', '赛'],
      '相配': ['相配', '配', '匹配', '合适'],
      '对手': ['对手', '敌手']
    },
    'mine': {
      '矿': ['矿', '开采', '地雷'],
      '我的': ['我的']  // 默认匹配，不需要特殊检查
    },
    'race': {
      '种族': ['种族', '人种', '民族'],
      '比赛': ['比赛', '赛跑', '竞赛'],
      '赛跑': ['赛跑', '跑']
    },
    'mean': {
      '卑鄙': ['卑鄙', '低劣', '刻薄'],
      '平均': ['平均', '中间'],
      '意指': ['意思', '意味', '指']  // 默认匹配
    },
    'tire': {
      '轮胎': ['轮胎', '车胎'],
      '疲劳': ['疲劳', '累', '厌倦'],
      '厌倦': ['厌倦', '厌烦', '疲倦']
    },
    'wind': {
      '风': ['风'],
      '缠绕': ['缠', '绕', '卷', '蜿蜒'],
      '卷曲': ['卷', '弯']
    },
    'will': {
      '意志': ['意志', '决心', '意愿'],
      '遗嘱': ['遗嘱']
      // '将要' 是助动词用法，默认匹配
    },
    'train': {
      '火车': ['火车', '列车'],
      '训练': ['训练', '培训', '锻炼'],
      '培训': ['培训', '训练']
    },
    'well': {
      '井': ['井', '泉'],
      '涌出': ['涌', '流出']
      // '好地' 是副词用法，默认匹配
    },
    'book': {
      '预定': ['预定', '预订', '预约', '订'],
      '预订': ['预订', '预定', '预约', '订']
    },
    'club': {
      '棍棒': ['棍', '棒', '球棒'],
      '梅花': ['梅花', '纸牌']
    },
    'pound': {
      '英镑': ['英镑', '磅'],
      '重击': ['重击', '猛击', '捣'],
      '兽栏': ['兽栏', '栏']
    },
    'square': {
      '平方': ['平方'],
      '正方形': ['正方形', '方形'],
      '广场': ['广场']
    },
    'suit': {
      '诉讼': ['诉讼', '起诉', '官司'],
      '套装': ['套装', '西装', '衣服'],
      '适合': ['适合', '合适', '相称']
    },
    'tank': {
      '坦克': ['坦克'],
      '槽': ['槽', '箱', '柜', '容器'],
      '池塘': ['池塘', '水池']
    },
    'term': {
      '术语': ['术语', '专有名词'],
      '学期': ['学期'],
      '期限': ['期限', '期', '条款']
    },
    'address': {
      '地址': ['地址', '住址'],
      '演说': ['演说', '致辞', '讲话', '演讲'],
      '对付': ['对付', '处理']
    },
    'ring': {
      '环': ['环', '圈', '戒指', '环形'],
      '铃': ['铃', '响', '打电话'],
      '按铃': ['按铃', '铃', '响']
    },
    'spell': {
      '拼写': ['拼写', '拼字'],
      '符咒': ['符咒', '咒语', '魅力'],
      '轮值': ['轮值', '轮班']
    },
    'tie': {
      '领带': ['领带', '带子'],
      '系': ['系', '绑', '拴', '打结'],
      '不分胜负': ['平', '不分胜负']
    },
    'plant': {
      '工厂': ['工厂', '车间', '设备'],
      '植物': ['植物', '种植', '栽种'],
      '栽种': ['栽种', '种植', '播种']
    },
    'stick': {
      '棍': ['棍', '棒', '枝条'],
      '粘贴': ['粘', '贴', 'stick'],
      '刺': ['刺', '戳', '插']
    },
    'stone': {
      '宝石': ['宝石'],
      '果核': ['果核', '核'],
      '石头': ['石头', '石']
    },
    'conception': {
      '怀孕': ['怀孕', '受孕'],
      '概念': ['概念', '观念', '想法']
    }
  }

  var checks = POLYSEMY[wordLower]
  if (!checks) return true  // 不在一词多义表中，默认显示

  // 遍历释义关键词：如果释义含某关键词，检查例句翻译是否包含对应的关键词
  for (var meaningKey in checks) {
    if (meaning.indexOf(meaningKey) >= 0) {
      var exampleKeywords = checks[meaningKey]
      var found = false
      for (var i = 0; i < exampleKeywords.length; i++) {
        if (entry.zh.indexOf(exampleKeywords[i]) >= 0) {
          found = true
          break
        }
      }
      if (!found) {
        console.log('[exampleLookup] 一词多义不匹配: ' + wordLower + ' 释义含"' + meaningKey + '" 但例句翻译不含' + JSON.stringify(exampleKeywords) + ' → 不显示')
        return false
      }
    }
  }

  return true  // 匹配
}

/**
 * 同步查询本地缓存（不发起网络请求/异步加载）
 * 用于页面快速渲染，未命中返回空
 */
function getCached(word) {
  if (!word) return { en: '', zh: '' }
  const key = word.toLowerCase().trim()
  const val = _cache[key]
  return val ? _parseEntry(val) : { en: '', zh: '' }
}

/**
 * 清除所有本地缓存
 */
function clearCache() {
  Object.keys(_cache).forEach(k => delete _cache[k])
  _commonLoaded = false
  try { require('./bankStorage').removeChunked('qb_common_examples') } catch (e) {}
}

/**
 * 预热一组单词的例句（仅做本地缓存预填充，不发起网络请求）
 * 例句库已整体加载时无需额外操作
 * @param {string[]} words - 单词数组
 */
async function preload(words) {
  if (!words || !words.length) return

  // 先确保例句库已加载
  if (!_commonLoaded) {
    await _ensureExamplesLoaded()
  }

  // 未命中缓存的单词，标记为空结果避免下次重复查找
  const toMark = [...new Set(words)]
    .filter(w => w && !_cache[w.toLowerCase().trim()])

  for (const w of toMark.slice(0, 50)) {
    const key = w.toLowerCase().trim()
    if (!_cache[key]) {
      _cache[key] = { en: '', zh: '' }
    }
  }
}

module.exports = { fetchExample, getCached, clearCache, preload }
