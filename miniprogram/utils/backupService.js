/**
 * 数据备份恢复服务（手动跨设备迁移）
 * ─────────────────────────────
 * ★ v2.2 多文件备份：
 *   核心 backup.json（<1MB，云函数直传/上传安全）+ articles.json（AI 短文历史/收藏）
 *   + sessions.json（语境练习场学习流）。大内容单独文件，避免撑爆核心 payload 的
 *   1MB 直传上限；备份时等待附带文件上传完成，恢复时逐个下载合并。
 *
 * 备份：收集本地学习数据 → 上传云存储 backup/{openid}/backup.json
 *       文章类内容（AI 短文历史/收藏）→ backup/{openid}/articles.json
 *       语境练习场学习流 → backup/{openid}/sessions.json
 * 恢复：检测云端备份 → 下载 → 校验 → 覆盖写入本地 Storage → 重启
 *
 * ★ 调试：所有步骤 console.log('[backup]')，可在开发者工具控制台查看完整链路
 * ★ 依赖：需部署 getOpenid 云函数（返回 cloud.getWXContext().OPENID）；
 *         uploadBackupString 云函数需支持 filename 参数（v2.2 起，用于 devtools 大内容直传）
 * ★ 权限：云存储需允许用户读写自己的 backup/ 目录（默认"仅创建者可读写"即可）
 *
 * ★★ 备份范围策略（只备份"无法从云端恢复的核心学习数据"）：
 *   ✅ backup.json：qb_progress_* / qb_study_plan_* / qb_unknown_words_* / qb_checkin_records /
 *           qb_makeup_days / qb_current_bank / user_notes_* / qb_pending_streak_gift /
 *           qb_daily_activity / ai_articles_index_*（文章索引）等小数据（控制 <1MB）
 *   ✅ articles.json：qb_ai_article_history / favorite_articles（体积大，单独文件）
 *   ✅ sessions.json：learning_sessions_{bankId}（语境练习场学习流，体积大，单独文件）
 *   ❌ 排除：qb_bank_*（词库可从云端 getBank 重新下载）
 *           context_articles_* / qb_ai_article_latest（已云端归档/可重新生成）
 *           qb_syncq_*（同步队列临时数据）
 *           tts_addr_*（发音缓存可重新获取）
 *           qb_study_save_* / qb_review_progress_* / qb_exam_save_*（学习/复习/考试保存点临时数据）
 */

// ★ 排除前缀：这些前缀的 key 不备份（可从云端恢复或临时数据）
var EXCLUDE_PREFIXES = [
  'tts_addr_',              // 发音缓存（可重新获取）
  'qb_study_save_',         // 学习保存点（临时）
  'qb_review_progress_',    // 复习保存点（临时）
  'qb_exam_save_',           // ★ 考试模式保存点（临时，每5秒存，考试结束即删；最终生词已写入正式生词本）
  'qb_bank_',               // ★ 词库数据（可从云端 getBank 重新下载，是大头）
  'temp_session_',           // ★ 学习流 in_progress 临时缓存（可从云端重新下载）
  'context_articles_',      // ★ AI 文章历史（已云端归档）
  'qb_syncq_',               // 同步队列（临时）
  'qb_common_examples',      // ★ 公共例句库缓存（含 __N 分块，共 2.3MB，可从云端重新下载）
                             //   ★ 必须前缀匹配：分块 key（qb_common_examples__0 等）也要排除
  'qb_static_',              // ★ 静态数据缓存（基础词表/音节/词根，可从云端 staticDataLoader 重新下载）
  'qb_examples_'             // ★ 分词库例句缓存（可从云端重新下载，单库数百 KB，排除防备份膨胀）
  // ★ 注意：learning_sessions_ 不再排除！
  //   当前版本学习流完整数据存 learning_sessions_{bankId}（本地最多保留 20 个，超出才归档云端），
  //   属用户核心数据，必须备份；旧格式索引 learning_sessions_index_* 在 shouldBackup 中优先包含（保留兼容）
]
// ★ 排除单 key
var EXCLUDE_KEYS = [
  'qb_reminded_reviews', 'qb_migrated_v2', '__seed_demo_needed',
  'tutorialShown', 'guideShown', 'qb_ai_article_new', 'free_trial_used',
  'lastBackupTime', 'lastBackupFileID',
  'qb_ai_article_latest',    // ★ 最新一篇 AI 文章（可重新生成）
  'qb_ai_genre_collection',  // 风格图鉴（可重新收集）
  'qb_word_detail_cache'     // ★ AI 详解缓存（可重新生成）
  // ★ 注意：qb_ai_article_history 不排除（含本地保留的文章；体积大，走 articles.json 单独上传）
]
var EXTRA_KEYS = ['lastGrammarSettings', 'favorite_articles']
// ★ 文章类内容 key（体积大，单 key 可能接近 1MB 存储上限，且会让核心备份 payload 超 1MB 云函数直传上限）：
//   不进核心备份，单独 best-effort 上传 articles.json（v2.2 起等待其完成，devtools 也直传，
//   不再 fire-and-forget 导致"备份成功但文章丢失"）
var CONTENT_KEYS = ['qb_ai_article_history', 'favorite_articles']
var ARTICLES_FILENAME = 'articles.json'
// ★ 语境练习场学习流（learning_sessions_{bankId}，本地最多 20 个完整数据）：
//   不进核心备份（体积大），单独上传 sessions.json，避免撑爆核心 payload
var SESSIONS_FILENAME = 'sessions.json'

function shouldBackup(key) {
  // ★ 学习流旧索引：极小，保留备份（新格式 learning_sessions_{bankId} 走 sessions.json 单独上传，
  //   不进核心备份——体积大，会撑爆 backup.json 的 1MB 直传上限）
  if (key.indexOf('learning_sessions_index_') === 0) return true
  // ★ 索引列表必须备份（核心数据，极小）
  if (key.indexOf('ai_articles_index_') === 0) return true

  // ★ 自定义词库必须备份：用户本地导入，云端无法重新下载，丢失即永久丢失
  //   （优先级高于下面的 qb_bank_ 排除规则；分块 key __N 单独排除——恢复主 key 后缺块会触发重新导入提示）
  if (key.indexOf('qb_bank_custom_') === 0 && !/__\d+$/.test(key)) return true
  if (key === 'qb_custom_banks') return true
  // ★ 标记词组成词本（marked_*）同样本地生成：云端无文件可下载，必须备份
  if (key.indexOf('qb_bank_marked_') === 0 && !/__\d+$/.test(key)) return true
  // ★ P1-5：大词库进度分块 key（qb_progress_x__0）不单独备份——主 key 收集时用 readChunked 拼全量
  if (key.indexOf('qb_progress_') === 0 && /__\d+$/.test(key)) return false

  if (EXCLUDE_KEYS.indexOf(key) >= 0) return false
  for (var i = 0; i < EXCLUDE_PREFIXES.length; i++) {
    if (key.indexOf(EXCLUDE_PREFIXES[i]) === 0) return false
  }
  if (key.indexOf('qb_') === 0) return true
  if (key.indexOf('user_notes_') === 0) return true  // ★ 用户笔记（体积小但珍贵，必须备份）
  if (EXTRA_KEYS.indexOf(key) >= 0) return true
  return false
}

// ★ 记录本次收集时“存储为 JSON 字符串”的 key（dataManager 约定：存 JSON.stringify、读 JSON.parse），
//   恢复时按同样格式写回，保证学习数据读取兼容
var _lastCollectJsonKeys = []

function collectData() {
  var info = wx.getStorageInfoSync()
  var data = {}
  var jsonKeys = []
  var keys = info.keys || []
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]
    if (!shouldBackup(key)) continue
    var raw
    // ★ 自定义词库 / 标记词词本分块处理：主 key 只是 {__chunks:N} 清单，
    //   直接备份清单会导致恢复后缺块丢失（云端无法重新下载自定义词库 / 标记词本）
    //   → 用 readBank 读拼装后的全量数据入备份
    if ((key.indexOf('qb_bank_custom_') === 0 || key.indexOf('qb_bank_marked_') === 0) && !/__\d+$/.test(key)) {
      try {
        var bankStorage = require('./bankStorage')
        var fullBank = bankStorage.readBank(key.substring('qb_bank_'.length))
        if (fullBank) {
          data[key] = fullBank
          jsonKeys.push(key)
          continue
        }
      } catch (e) {}
    }
    // ★ P1-5：大词库进度分块（qb_progress_x + __N 块）→ 用 readChunked 拼装全量入备份
    if (key.indexOf('qb_progress_') === 0 && !/__\d+$/.test(key)) {
      try {
        var progStorage = require('./bankStorage')
        var fullProg = progStorage.readChunked(key)
        if (fullProg && typeof fullProg === 'object' && !Array.isArray(fullProg)) {
          data[key] = fullProg
          jsonKeys.push(key)
          continue
        }
      } catch (e) {}
    }
    try { raw = wx.getStorageSync(key) } catch (e) { continue }
    // ★ 兼容 dataManager 的 JSON 字符串存储：解析成对象/数组后备份，瘦身才能生效、体积最小
    if (typeof raw === 'string') {
      var trimmed = raw.replace(/^\s+/, '').replace(/\s+$/, '')
      var first = trimmed.charAt(0)
      if (first === '{' || first === '[') {
        var parsed = _safeParse(raw)
        if (parsed !== null) {
          data[key] = parsed
          jsonKeys.push(key)
          continue
        }
      }
    }
    data[key] = raw
  }
  _lastCollectJsonKeys = jsonKeys
  return data
}

// ★ dataManager 管理的核心 key 固定按 JSON 字符串存储（兼容旧备份：无 _meta.jsonKeys 时也能正确写回）
function _isJsonStringKey(key) {
  if (key.indexOf('qb_progress_') === 0) return true
  if (key.indexOf('qb_study_plan_') === 0) return true
  if (key.indexOf('qb_unknown_words_') === 0) return true
  if (key.indexOf('qb_hard_words_') === 0) return true
  if (key === 'qb_current_bank') return true
  return false
}

/** ★ 核心数据：去掉文章类内容（体积大，单独走 articles.json） */
function collectCoreData(data) {
  var core = {}
  for (var k in data) {
    if (CONTENT_KEYS.indexOf(k) >= 0) continue
    core[k] = data[k]
  }
  return core
}

/** ★ 文章类内容数据（best-effort 单独上传，失败不影响核心备份） */
function collectContentData(data) {
  var content = {}
  for (var k in data) {
    if (CONTENT_KEYS.indexOf(k) >= 0 && data[k] !== undefined && data[k] !== null) {
      content[k] = data[k]
    }
  }
  return content
}

/** ★ 日志：备份数据 Top5 大 key（定位体积来源） */
function _logTopSizes(data, label) {
  try {
    var arr = []
    for (var k in data) {
      arr.push({ key: k, size: JSON.stringify(data[k]).length })
    }
    arr.sort(function (a, b) { return b.size - a.size })
    var top = arr.slice(0, 5).map(function (it) { return it.key + '=' + Math.round(it.size / 1024) + 'KB' }).join(', ')
    console.log('[backup] ' + label + ' Top5:', top)
  } catch (e) {}
}

/** ★ 备份瘦身（只影响备份副本，不改本地数据）
 *  1. qb_progress_*：去掉"无任何学习痕迹"的空条目（stage=0 且从未学过、也从未标记过），
 *     恢复后自然回到未学状态。
 *     ⚠️ 但 marked（难词本标记）/ known（我认识的词）是用户**主动标记**的数据，必须保留 ——
 *        这里曾经漏掉这两项，导致"只标记、还没开始学"的词在备份/恢复后标记消失。
 *  2. qb_unknown_words_*：去掉可从词库缓存恢复的详情字段（phonetic/meaning），
 *     保留 id/word/part/frq 等学习字段；恢复时/学习流中从 qb_bank_* 缓存补全
 */
function _slimForBackup(data) {
  for (var k in data) {
    if (k.indexOf('qb_progress_') === 0 && data[k] && typeof data[k] === 'object' && !Array.isArray(data[k])) {
      var before = Object.keys(data[k]).length
      var slim = {}
      for (var wid in data[k]) {
        var wp = data[k][wid]
        if (!wp) continue
        var hasTrace = wp.stage > 0 || wp.firstStudyAt || wp.lastReviewedAt || wp.modifiedAt ||
                       wp.forgottenCount || wp.marked || wp.known || wp.markedAt
        if (hasTrace) slim[wid] = wp
      }
      data[k] = slim
      if (Object.keys(data[k]).length !== before) {
        console.log('[backup] 进度瘦身:', k, before + '→' + Object.keys(data[k]).length, '条')
      }
    } else if (k.indexOf('qb_unknown_words_') === 0) {
      // ★ 诊断：非数组（对象/字符串等旧结构）时不瘦身，明确打印原因
      if (!Array.isArray(data[k])) {
        console.warn('[backup] ⚠️ 生词本非数组，跳过瘦身:', k, '| 类型:', typeof data[k], (data[k] && typeof data[k] === 'object') ? 'keys=' + Object.keys(data[k]).slice(0, 5).join(',') : '')
        continue
      }
      // ★ 先浅拷贝数组，确保绝不改动本地 storage 数据
      data[k] = data[k].slice()
      var rawLen = JSON.stringify(data[k]).length
      var removedFields = {}
      for (var i = 0; i < data[k].length; i++) {
        var w = data[k][i]
        if (w && typeof w === 'object') {
          // ★ 生词本词条 = 词库词条全字段 + part；词库可云端重新下载，
          //   备份只保留学习所需最小字段，其余（例句/释义/音标等）恢复时从词库补全
          var slimW = { id: w.id || w.word, word: w.word, part: w.part, frq: w.frq || 0 }
          if (i === 0) {
            for (var f in w) {
              if (!(f in slimW)) removedFields[f] = true
            }
          }
          data[k][i] = slimW
        }
      }
      var slimLen = JSON.stringify(data[k]).length
      console.log('[backup] 生词本瘦身:', k, data[k].length + '词', Math.round(rawLen / 1024) + 'KB→' + Math.round(slimLen / 1024) + 'KB', '| 删除字段:', Object.keys(removedFields).join('/'))
    }
  }
}

/**
 * ★ 备份数据校验（加强版）：
 *   不只检查"有任意 qb_ 前缀 key"，还要求核心 key 存在且结构正确，
 *   防止截断/损坏的备份通过校验后被恢复。
 */
function validateData(data) {
  if (!data || typeof data !== 'object') return false
  var keys = Object.keys(data)
  if (keys.length === 0) return false
  // 1. 至少有一个结构正确的核心 key（进度/计划/生词/当前词库/打卡记录）
  var hasValidCore = false
  for (var i = 0; i < keys.length; i++) {
    if (_isCoreKey(keys[i]) && _isValidCoreValue(keys[i], data[keys[i]])) {
      hasValidCore = true
      break
    }
  }
  if (!hasValidCore) {
    console.error('[backup] ❌ 校验失败：备份中缺少结构正确的核心数据（qb_progress_*/qb_study_plan_*/qb_current_bank 等）')
    return false
  }
  // 2. 所有 qb_ 值不能是 null/undefined 占位（截断备份的典型特征）
  for (var j = 0; j < keys.length; j++) {
    if (keys[j].indexOf('qb_') === 0 && (data[keys[j]] === null || data[keys[j]] === undefined)) {
      console.error('[backup] ❌ 校验失败：核心数据存在空值:', keys[j])
      return false
    }
  }
  return true
}

// ★ 核心 key 判定：这些 key 是恢复后必须可用的关键数据
function _isCoreKey(key) {
  if (key.indexOf('qb_progress_') === 0) return true      // 学习进度表
  if (key.indexOf('qb_study_plan_') === 0) return true    // 学习计划
  if (key.indexOf('qb_unknown_words_') === 0) return true // 生词本
  if (key === 'qb_current_bank' || key === 'qb_checkin_records' ||
      key === 'qb_makeup_days' || key === 'qb_pending_streak_gift') return true
  return false
}

/** 安全解析 JSON 字符串，失败返回 null */
function _safeParse(str) {
  try { return JSON.parse(str) } catch (e) { return null }
}

/** 核心 key 的结构校验 */
function _isValidCoreValue(key, value) {
  if (value === null || value === undefined) return false
  // qb_progress_{bankId}：进度表必须是对象（词条 → 进度）
  if (key.indexOf('qb_progress_') === 0) {
    return typeof value === 'object' && !Array.isArray(value)
  }
  // qb_study_plan_{bankId}：学习计划必须是对象且含 bankId（兼容无 bankId 的旧计划）
  if (key.indexOf('qb_study_plan_') === 0) {
    return typeof value === 'object' && !Array.isArray(value) &&
      (!!value.bankId || Object.keys(value).length > 0)
  }
  // qb_unknown_words_{bankId}：生词本必须是数组
  if (key.indexOf('qb_unknown_words_') === 0) {
    return Array.isArray(value)
  }
  // qb_current_bank：{bankId} 对象（兼容字符串存储）
  if (key === 'qb_current_bank') {
    var obj = typeof value === 'string' ? _safeParse(value) : value
    return !!obj && typeof obj === 'object' && !!obj.bankId
  }
  // qb_checkin_records：打卡记录是"日期字符串 → {count,time}" 的对象
  //   （旧实现误判为数组，虽然不影响"至少一个核心 key 有效"的主校验，但会误报）
  if (key === 'qb_checkin_records') {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  }
  // qb_makeup_days：补签日期数组
  if (key === 'qb_makeup_days') {
    return Array.isArray(value)
  }
  return true
}

// ★ 云存储 fileID 完整前缀（含 cos bucket 标识，不能只用 envId）
//    从 uploadFile 返回的真实 fileID 提取：cloud://{envId}.{cos-bucket}/
var CLOUD_PREFIX = 'cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/'
var BACKUP_FILENAME = 'backup.json'

function getCloudPath(openid) {
  return 'backup/' + openid + '/' + BACKUP_FILENAME
}
/** ★ devtools(Windows) 已知坑：USER_DATA_PATH 可能返回 http://usr，uploadFile 不认，需换 wxfile://usr */
function _normalizeUploadPath(p) {
  if (typeof p === 'string' && p.indexOf('http://usr') === 0) {
    return 'wxfile://usr' + p.slice('http://usr'.length)
  }
  return p
}
function getCloudFileID(openid, filename) {
  return CLOUD_PREFIX + 'backup/' + openid + '/' + (filename || BACKUP_FILENAME)
}

/** 获取 openid（优先本地缓存，其次云函数）
 *  ★ 云成本审计：原来每次都调 getOpenid 云函数（备份流程一天要跑好几次）。
 *    openid 一辈子不变，membershipService 早就把它缓存在 qb_dev_openid，这里直接复用。 */
async function getOpenid() {
  try {
    var cached = wx.getStorageSync('qb_dev_openid') || ''
    if (cached) return cached
  } catch (e) {}
  try {
    var res = await wx.cloud.callFunction({ name: 'getOpenid' })
    var openid = (res.result && res.result.openid) || ''
    if (openid) { try { wx.setStorageSync('qb_dev_openid', openid) } catch (e) {} }
    console.log('[backup] getOpenid:', openid ? '成功(' + openid.slice(0, 8) + '...)' : '失败(返回空)')
    return openid
  } catch (e) {
    console.error('[backup] getOpenid 异常（云函数可能未部署）:', e.errMsg || e.message || e)
    return ''
  }
}

/**
 * 检测云端是否有备份（换设备后也能检测，不依赖本地 fileID）
 */
/** ★ devtools(Windows) 已知坑：cloud.downloadFile 返回 http://tmp 网络路径，readFileSync 可能不认。
 *   封装：先直接读本地路径；http:// 路径读取失败时，用 wx.downloadFile 下载到本地再读。真机不受影响 */
function _downloadFileP(url) {
  return new Promise(function (resolve, reject) {
    wx.downloadFile({
      url: url,
      success: function (res) {
        if (res.statusCode === 200 && res.tempFilePath) resolve(res.tempFilePath)
        else reject(new Error('wx.downloadFile 状态异常 statusCode=' + (res && res.statusCode)))
      },
      fail: function (e) { reject(e) }
    })
  })
}
/** ★ wx.request 兜底：devtools 的 http://tmp/xxx.json 是可直接 GET 的网络路径 */
function _requestText(url) {
  return new Promise(function (resolve, reject) {
    wx.request({
      url: url,
      success: function (res) {
        if (res.statusCode === 200) resolve(typeof res.data === 'string' ? res.data : JSON.stringify(res.data))
        else reject(new Error('wx.request 状态异常 statusCode=' + (res && res.statusCode)))
      },
      fail: function (e) { reject(e) }
    })
  })
}
async function _readDownloadedContent(filePath) {
  var fsm = wx.getFileSystemManager()
  try {
    return fsm.readFileSync(filePath, 'utf-8')
  } catch (e) {
    // devtools 模拟器：http://tmp 网络路径 → 先试 wx.request，再试 wx.downloadFile
    if (filePath && filePath.indexOf('http') === 0) {
      try {
        return await _requestText(filePath)
      } catch (e2) {
        var localPath = await _downloadFileP(filePath)
        return fsm.readFileSync(localPath, 'utf-8')
      }
    }
    throw e
  }
}

async function checkCloudBackup(force) {
  console.log('[backup] checkCloudBackup 开始...')

  // ★ 缓存修正：不再缓存检查结果（云端文件被删/替换后会拿到陈旧数据），
  //   每次调用都重新查云端；本地只记录"上次检查时间"（force 参数保留兼容，本实现总是强制刷新）
  try { wx.setStorageSync('qb_backup_check_cache', { timestamp: Date.now() }) } catch (e) {}

  var openid = await getOpenid()
  if (!openid) {
    console.log('[backup] checkCloudBackup: 无 openid，无法检测')
    return { has: false }
  }
  var fileID = getCloudFileID(openid)
  console.log('[backup] 检测云端文件:', fileID)
  try {
    var res = await wx.cloud.getTempFileURL({ fileList: [fileID] })
    var item = res.fileList && res.fileList[0]
    console.log('[backup] getTempFileURL 返回: status=' + (item ? item.status : '无'), '| errMsg=' + (item ? item.errMsg : ''))
    if (item && item.status === 0) {
      console.log('[backup] ✅ 云端有备份')
      // ★ 下载备份文件获取 backupTime
      try {
        var dlRes = await wx.cloud.downloadFile({ fileID: fileID })
        // ★ devtools(Windows) 的 downloadFile 可能返回 http://tmp 网络路径，_readDownloadedContent 内部处理
        var content = await _readDownloadedContent(dlRes.tempFilePath)
        var parsed = JSON.parse(content)
        var cloudTime = parsed.backupTime || 0
        console.log('[backup] 云端备份时间:', formatTime(cloudTime))
        var result = { has: true, fileID: fileID, cloudTime: cloudTime }
        return result
      } catch (e) {
        // ★ 降噪：这一步只影响"云端备份时间"的显示，devtools 下可能拿不到临时路径；真机正常
        console.log('[backup] 云端备份时间读取失败（仅影响时间显示，已忽略）:', e.message || e)
        var result2 = { has: true, fileID: fileID, cloudTime: 0 }
        return result2
      }
    }
  } catch (e) {
    console.error('[backup] getTempFileURL 异常:', e.errMsg || e.message || e)
  }
  console.log('[backup] ❌ 云端无备份')
  return { has: false }
}

/** ★ 写临时文件前清理无用缓存腾空间（Storage和文件系统共享10MB限额）
 *   ★ 改用 storageCleaner.autoClean 统一清理（force=true 强制清理） */
function _freeUpSpace() {
  try {
    var storageCleaner = require('./storageCleaner')
    var res = storageCleaner.autoClean({ force: true })
    console.log('[backup] 清理腾空间: 释放', res.freedKB, 'KB | 仍不足:', res.stillFull)
    return res.freedKB
  } catch (e) {
    console.warn('[backup] 清理异常:', e.message)
    return 0
  }
}

/**
 * 备份：收集 → 上传云存储 → 记录本地
 * ★ 紧急修复：写本地临时文件失败时降级为字符串直传云存储
 *
 * 流程：
 *   1. 收集数据 → 打包 JSON
 *   2. 强制清理腾空间
 *   3a. 尝试写本地临时文件 → 上传云存储（正常路径）
 *   3b. 写文件失败 → 调用 uploadBackupString 云函数直传字符串（降级路径）
 *   4. 记录本地 lastBackupTime/FileID
 */
async function backup(opts) {
  console.log('[backup] ===== 备份开始 =====')
  console.log('[backup] ★ 代码版本: v2.1.0 (方案B + 生词本瘦身) | 2026-08-05')
  var storageCleaner = require('./storageCleaner')

  // 1. 收集
  var data = collectData()
  var keyCount = Object.keys(data).length
  console.log('[backup] 1/5 收集数据:', keyCount, '项')
  if (!validateData(data)) {
    console.log('[backup] ❌ 无可备份数据')
    return { ok: false, error: '没有可备份的学习数据' }
  }
  // 2. openid
  var openid = await getOpenid()
  if (!openid) {
    return { ok: false, error: '无法获取用户身份（getOpenid 云函数可能未部署，请在开发者工具右键 cloudfunctions/getOpenid 上传部署）' }
  }
  // 3. 打包（★ 核心数据与文章内容分开：核心必须快而小，文章 best-effort）
  var backupTime = Date.now()
  var coreData = collectCoreData(data)
  var contentData = collectContentData(data)
  // ★ 备份瘦身：progress 去无学习痕迹空条目、生词本去词库冗余字段（恢复时从词库缓存补全）
  _slimForBackup(coreData)
  // ★ 备份附加 _meta.jsonKeys：记录哪些 key 在本地存储为 JSON 字符串，恢复时按同格式写回
  var jsonKeys = _lastCollectJsonKeys.filter(function (k) { return CONTENT_KEYS.indexOf(k) < 0 })
  var payload = JSON.stringify({ version: 1, backupTime: backupTime, _meta: { jsonKeys: jsonKeys }, data: coreData })
  console.log('[backup] 2/5 打包完成(核心), 大小:', payload.length, '字节')
  _logTopSizes(coreData, '核心')

  // 4. ★ 清理腾空间（统一调用 storageCleaner）
  //    ★ 修复（审计 S12）：autoBackup 传 forceClean:false 时原逻辑 `!(false===false)` 恒为 true，
  //      每次自动备份都强制全量清理（含孤儿词库扫描）。改为：显式传 false 时温和清理
  //      （不强制；仅当空间确实紧张时由 safeSet 内部节流清理兜底）
  try {
    var cleanRes = storageCleaner.autoClean({ force: (opts && opts.forceClean === true) })
    console.log('[backup] 清理腾空间:', cleanRes.freedKB, 'KB | 仍不足:', cleanRes.stillFull)
  } catch (e) { console.warn('[backup] 清理异常:', e.message) }

  var fs = wx.getFileSystemManager()
  // ★ devtools(Windows) 已知坑：USER_DATA_PATH 可能是 http://usr
  //   - writeFileSync 只认 http://usr（wxfile://usr 会 permission denied）
  //   - uploadFile 只认 wxfile://usr（http://usr 报 file not found）
  //   所以：写文件用原始路径，上传用归一化路径（两者指向同一物理目录）
  var tmpPath = (wx.env.USER_DATA_PATH || '') + '/' + BACKUP_FILENAME
  var useDirectUpload = false
  // ★ 方案B：devtools(Windows) 的 USER_DATA_PATH 是 http://usr，uploadFile 三条路径全失败
  //   检测到 http:// 前缀即跳过 uploadFile 尝试，直接字符串直传（真机是 wxfile://usr，不受影响）
  var isDevtoolsPath = (wx.env.USER_DATA_PATH || '').indexOf('http://') === 0
  if (isDevtoolsPath) {
    console.log('[backup] 4/5 检测到开发者工具(USER_DATA_PATH=http://usr)，跳过 uploadFile，直接字符串直传 | 大小:', Math.round(payload.length / 1024), 'KB')
    useDirectUpload = true
  }

  // 5a. 尝试写本地临时文件（devtools 下跳过，写了也无法上传）
  if (!useDirectUpload) {
    try {
      fs.writeFileSync(tmpPath, payload, 'utf-8')
      console.log('[backup] 3/5 临时文件已写:', tmpPath)
    } catch (e) {
      console.error('[backup] ❌ 写临时文件失败:', e.message || e)
      console.log('[backup] → 降级为字符串直传云存储，内容:', Math.round(payload.length / 1024), 'KB（上传需数秒~数十秒）')
      useDirectUpload = true
    }
  }

  // 5b. ★ 降级方案：字符串直传云存储（不写本地临时文件）
  if (useDirectUpload) {
    try {
      var directRes = await wx.cloud.callFunction({
        name: 'uploadBackupString',
        data: {
          openid: openid,
          content: payload,
          cloudPath: getCloudPath(openid)
        },
        config: { timeout: 120000 }
      })
      if (directRes.result && directRes.result.ok && directRes.result.fileID) {
        console.log('[backup] ✅ 字符串直传成功:', directRes.result.fileID)
        storageCleaner.safeSet('lastBackupTime', backupTime, { silent: true })
        storageCleaner.safeSet('lastBackupFileID', directRes.result.fileID, { silent: true })
        // ★ v2.2：等待附带内容（文章/学习流）上传完成，不再 fire-and-forget
        var extrasD = await _uploadExtras(contentData, openid, backupTime)
        return { ok: true, time: backupTime, mode: 'direct_upload', extras: extrasD }
      } else {
        console.error('[backup] ❌ 字符串直传返回失败:', directRes.result && directRes.result.error)
        return {
          ok: false,
          error: '本地存储空间不足，且云端直传失败：' + (directRes.result && directRes.result.error || '请部署 uploadBackupString 云函数')
        }
      }
    } catch (e) {
      console.error('[backup] ❌ 字符串直传异常:', e.errMsg || e.message)
      return { ok: false, error: '本地存储和云端直传均失败，请清理缓存后重试' }
    }
  }

  // 6. 正常路径：上传云存储（★ 加 timeout + 路径前缀兼容重试）
  //    devtools(Windows) 已知坑：USER_DATA_PATH 可能是 http://usr，uploadFile 不认 → 自动换 wxfile://usr 重试
  var cloudPath = getCloudPath(openid)
  console.log('[backup] 4/5 上传云存储:', cloudPath, '| 大小:', payload.length, '字节')
  var upRes
  // 上传候选：优先归一化 wxfile://usr，失败再试原始 http://usr，最后试纯本地路径（/usr）
  var uploadCandidates = [_normalizeUploadPath(tmpPath), tmpPath, tmpPath.replace('http://usr', '/usr')]
  var uploadPaths = []
  for (var ci = 0; ci < uploadCandidates.length; ci++) {
    if (uploadPaths.indexOf(uploadCandidates[ci]) < 0) uploadPaths.push(uploadCandidates[ci])
  }
  var uploadAttempts = 0
  var maxUploadAttempts = uploadPaths.length  // 每个候选路径各试 1 次

  while (uploadAttempts < maxUploadAttempts) {
    uploadAttempts++
    try {
      upRes = await wx.cloud.uploadFile({
        cloudPath: cloudPath,
        filePath: uploadPaths[uploadAttempts - 1],
        config: { timeout: 120000 }  // ★ 2 分钟超时（默认 60s 对大文件不够）
      })
      break  // 上传成功，跳出重试循环
    } catch (e) {
      console.error('[backup] ❌ uploadFile 异常 (尝试 ' + uploadAttempts + '/' + maxUploadAttempts + ', 路径: ' + uploadPaths[uploadAttempts - 1] + '):', e.errMsg || e.message)
      if (uploadAttempts >= maxUploadAttempts) {
        // 重试耗尽 → 降级字符串直传
        console.log('[backup] → uploadFile 重试耗尽，降级为字符串直传云存储，内容:', Math.round(payload.length / 1024), 'KB（上传需数秒~数十秒）')
        try { fs.unlinkSync(tmpPath) } catch (e2) {}
        try {
          var fallbackRes = await wx.cloud.callFunction({
            name: 'uploadBackupString',
            data: {
              openid: openid,
              content: payload,
              cloudPath: cloudPath
            },
            config: { timeout: 120000 }
          })
          if (fallbackRes.result && fallbackRes.result.ok && fallbackRes.result.fileID) {
            console.log('[backup] ✅ 降级字符串直传成功:', fallbackRes.result.fileID)
            storageCleaner.safeSet('lastBackupTime', backupTime, { silent: true })
            storageCleaner.safeSet('lastBackupFileID', fallbackRes.result.fileID, { silent: true })
            // ★ v2.2：等待附带内容（文章/学习流）上传完成，不再 fire-and-forget
            var extrasFb = await _uploadExtras(contentData, openid, backupTime)
            return { ok: true, time: backupTime, mode: 'direct_upload_fallback', extras: extrasFb }
          }
          return { ok: false, error: '上传失败（已重试 + 降级均失败）：' + (e.errMsg || e.message || '网络错误') }
        } catch (e2) {
          return { ok: false, error: '上传失败且降级异常：' + (e2.errMsg || e2.message || '网络错误') }
        }
      }
      // 还有候选路径，等 500ms 再试
      await new Promise(function (resolve) { setTimeout(resolve, 500) })
    }
  }
  console.log('[backup] uploadFile 返回 fileID:', upRes.fileID)
  // ★ 严格检查 fileID 有效性（防止静默失败误判成功）
  if (!upRes.fileID || upRes.fileID.indexOf('cloud://') !== 0) {
    console.error('[backup] ❌ fileID 无效:', upRes.fileID)
    try { fs.unlinkSync(tmpPath) } catch (e2) {}
    return { ok: false, error: '上传失败：未返回有效文件ID，数据未到达云存储' }
  }

  // 7. 记录本地（★ 用 safeSet 防止写入失败）
  storageCleaner.safeSet('lastBackupTime', backupTime, { silent: true })
  storageCleaner.safeSet('lastBackupFileID', upRes.fileID, { silent: true })
  try { fs.unlinkSync(tmpPath) } catch (e) {}
  // ★ v2.2：等待附带内容（文章/学习流）上传完成，不再 fire-and-forget
  var extras = await _uploadExtras(contentData, openid, backupTime)
  console.log('[backup] 5/5 ✅ 备份成功! fileID:', upRes.fileID)
  return { ok: true, time: backupTime, mode: 'file_upload', extras: extras }
}

/** ★ 恢复补全：用本地词库缓存（qb_bank_{bankId}）给生词本补回 meaning/phonetic（备份时已瘦身） */
function _enrichUnknownWords(words, bankId, restoredBank) {
  try {
    if (!words || words.length === 0) return
    // 优先使用传入的（本次备份恢复的）词库对象，否则回退到本地存储读取
    var bankObj = (restoredBank && restoredBank.words) ? restoredBank : (require('./bankStorage').readBank(bankId) || null)
    if (!bankObj) return
    var list = bankObj.words ? bankObj.words : null
    if (!list) return
    var map = {}
    for (var i = 0; i < list.length; i++) {
      var bw = list[i]
      if (bw && bw.id) map[bw.id] = bw
    }
    var added = 0
    for (var j = 0; j < words.length; j++) {
      var w = words[j]
      if (!w || !w.id) continue
      var src = map[w.id]
      if (!src) continue
      if (w.meaning === undefined && src.meaning !== undefined) { w.meaning = src.meaning; added++ }
      if (w.phonetic === undefined && src.phonetic !== undefined) { w.phonetic = src.phonetic; added++ }
    }
    if (added > 0) console.log('[backup] 生词本补全详情:', added, '字段')
  } catch (e) {
    console.warn('[backup] 生词本补全异常（忽略）:', e.message || e)
  }
}

/**
 * ★ 大内容文件上传（articles.json / sessions.json）— v2.2 加固
 *  - 返回 Promise，backup() 等待其完成（不再 fire-and-forget 导致"备份成功但内容丢失"）
 *  - devtools（USER_DATA_PATH=http://usr）下 uploadFile 路径异常 → 走 uploadBackupString 云函数直传（已支持 filename）
 *  - 超 1MB（云函数直传上限 / storage 单 key 1MB 上限的保守阈值）→ 截断为最近条目，保证至少传上最近内容
 *  - 上传失败不阻塞核心备份结果，但通过返回结果告知调用方
 * @param {string} filename 目标文件名（articles.json / sessions.json）
 * @param {Object} contentData 内容数据（key → 值）
 * @param {string} openid
 * @param {number} backupTime
 * @returns {Promise<{ok: boolean, skipped?: boolean, uploaded?: number, error?: string}>}
 */
function _uploadContentFile(filename, contentData, openid, backupTime) {
  return new Promise(function (resolve) {
    try {
      var keys = Object.keys(contentData)
      if (keys.length === 0) { resolve({ ok: true, skipped: true }); return }
      var MAX_BYTES = 1024 * 1024  // ★ 1MB：devtools 云函数直传 + storage 单 key 上限的保守阈值
      var isDevtools = (wx.env.USER_DATA_PATH || '').indexOf('http://') === 0
      var contentPayload = JSON.stringify({ version: 1, backupTime: backupTime, data: contentData })
      // ★ 修复（审计 数据管理域 G3）：截断仅在 devtools 直传路径需要（云函数 1MB 入参上限）——
      //   真机走 uploadFile（云存储单文件远超 1MB）无条件截断会把文章历史/学习流丢到只剩 10 条
      if (isDevtools && contentPayload.length > MAX_BYTES) {
        // ★ 截断：每个 key 只保留最近 MAX_ITEMS 条（数组按 createdAt/date 排序取最新；
        //   JSON 字符串 value（learning_sessions_*）解析为数组后同样截断），保证至少传上最近内容
        var MAX_ITEMS = 10
        console.warn('[backup] ' + filename + ' 过大(' + Math.round(contentPayload.length / 1024) + 'KB)，截断为每个 key 最近 ' + MAX_ITEMS + ' 条')
        for (var k in contentData) {
          if (Array.isArray(contentData[k])) {
            var arr = contentData[k].slice()
            arr.sort(function (a, b) { return ((b.createdAt || b.date || 0)) - ((a.createdAt || a.date || 0)) })
            contentData[k] = arr.slice(0, MAX_ITEMS)
          } else if (typeof contentData[k] === 'string' && contentData[k].charAt(0) === '[') {
            // ★ 字符串型 JSON 数组（learning_sessions_{bankId} 以 JSON.stringify 存储）→ 解析后按条目截断
            try {
              var parsedArr = JSON.parse(contentData[k])
              if (Array.isArray(parsedArr)) {
                parsedArr.sort(function (a, b) { return ((b.createdAt || b.date || 0)) - ((a.createdAt || a.date || 0)) })
                contentData[k] = JSON.stringify(parsedArr.slice(0, MAX_ITEMS))
              }
            } catch (e) { /* 解析失败保持原样 */ }
          }
        }
        contentPayload = JSON.stringify({ version: 1, backupTime: backupTime, data: contentData })
      }
      var finish = function (ok, extra) {
        var r = { ok: ok, skipped: false, uploaded: ok ? contentPayload.length : 0 }
        if (extra && extra.error) r.error = extra.error
        resolve(r)
      }
      if (isDevtools) {
        // ★ devtools：uploadFile 路径异常 → 云函数直传（uploadBackupString 已支持 filename）
        console.log('[backup] 开发者工具模式，云函数直传', filename, contentPayload.length, '字节')
        wx.cloud.callFunction({
          name: 'uploadBackupString',
          data: { filename: filename, content: contentPayload },
          config: { timeout: 120000 }
        }).then(function (res) {
          if (res.result && res.result.ok) { console.log('[backup] ✅', filename, '已上传'); finish(true) }
          else { console.warn('[backup] ⚠️', filename, '直传失败:', res.result && res.result.error); finish(false, { error: res.result && res.result.error }) }
        }).catch(function (e) {
          console.warn('[backup] ⚠️', filename, '直传异常:', e && (e.errMsg || e.message))
          finish(false, { error: (e && e.errMsg) || String(e) })
        })
        return
      }
      // ★ 真机：uploadFile 到云存储
      var cloudPath = 'backup/' + openid + '/' + filename
      var rawPath = wx.env.USER_DATA_PATH + '/' + filename
      var fsM = wx.getFileSystemManager()
      try { fsM.writeFileSync(rawPath, contentPayload, 'utf-8') } catch (e) { finish(false, { error: 'write temp failed' }); return }
      wx.cloud.uploadFile({
        cloudPath: cloudPath,
        filePath: _normalizeUploadPath(rawPath),
        config: { timeout: 120000 },
        success: function (res) {
          try { fsM.unlinkSync(rawPath) } catch (e) {}
          console.log('[backup] ✅', filename, '已上传:', res.fileID)
          finish(true)
        },
        fail: function (e) {
          try { fsM.unlinkSync(rawPath) } catch (e2) {}
          console.warn('[backup] ⚠️', filename, '上传失败:', e.errMsg || e.message)
          finish(false, { error: (e && e.errMsg) || 'upload failed' })
        }
      }).catch(function (e) {
        try { fsM.unlinkSync(rawPath) } catch (e2) {}
        console.warn('[backup] ⚠️', filename, '上传 promise 异常:', e && (e.errMsg || e.message))
        finish(false, { error: 'upload promise error' })
      })
    } catch (e) {
      console.warn('[backup] ⚠️', filename, '附带上传异常（忽略）:', e.message)
      resolve({ ok: false, error: e.message || 'error' })
    }
  })
}

/** ★ 上传文章历史（articles.json）：qb_ai_article_history / favorite_articles */
function _uploadArticlesIfAny(contentData, openid, backupTime) {
  return _uploadContentFile(ARTICLES_FILENAME, contentData, openid, backupTime)
}

/** ★ 上传语境练习场学习流（sessions.json）：收集 learning_sessions_{bankId} 全量数据 */
function _uploadSessionsIfAny(openid, backupTime) {
  try {
    var sessions = {}
    var info = wx.getStorageInfoSync()
    var keys = info.keys || []
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf('learning_sessions_') === 0) {
        try { sessions[keys[i]] = wx.getStorageSync(keys[i]) } catch (e) {}
      }
    }
    return _uploadContentFile(SESSIONS_FILENAME, sessions, openid, backupTime)
  } catch (e) {
    return Promise.resolve({ ok: false, error: e.message || 'collect sessions failed' })
  }
}

/** ★ 等待所有附带内容上传完成（articles + sessions），返回各自结果 */
async function _uploadExtras(contentData, openid, backupTime) {
  var extras = {}
  try { extras.articles = await _uploadArticlesIfAny(contentData, openid, backupTime) } catch (e) { extras.articles = { ok: false, error: e.message } }
  try { extras.sessions = await _uploadSessionsIfAny(openid, backupTime) } catch (e) { extras.sessions = { ok: false, error: e.message } }
  return extras
}

/**
 * ★ 下载并合并一个附带备份文件（articles.json / sessions.json）到 parsed.data
 * 文件不存在/下载失败/解析失败均静默跳过，绝不影响核心恢复
 * @returns {Promise<number>} 合并了多少个 key
 */
async function _downloadAndMergeCloudFile(openid, filename, parsed) {
  try {
    var fileID = getCloudFileID(openid, filename)
    var urlRes = await wx.cloud.getTempFileURL({ fileList: [fileID] })
    var item = urlRes.fileList && urlRes.fileList[0]
    if (item && item.status === 0 && item.tempFileURL) {
      var dl = await wx.cloud.downloadFile({ fileID: fileID })
      if (dl && dl.tempFilePath) {
        var content = await _readDownloadedContent(dl.tempFilePath)
        var p = JSON.parse(content)
        if (p && p.data && typeof p.data === 'object') {
          for (var ak in p.data) {
            parsed.data[ak] = p.data[ak]
          }
          console.log('[backup] 附加恢复', filename, ':', Object.keys(p.data).length, '项')
          return Object.keys(p.data).length
        }
      }
    }
  } catch (e) {
    console.warn('[backup] 附加恢复', filename, '失败（忽略）:', e.message || e)
  }
  return 0
}

/**
 * ★ P1-9：计算本地最近一次学习活动时间（跨所有词库 progress 的 firstStudyAt/lastReviewedAt +
 *         计划 updatedAt + 最近备份时间）。用于恢复前"备份 vs 本地"新旧校验。
 */
function _getLocalLatestActivityTime() {
  var latest = 0
  try {
    var info = wx.getStorageInfoSync()
    var keys = info.keys || []
    var bankStorage = require('./bankStorage')
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i]
      if (k.indexOf('qb_progress_') === 0 && !/__\d+$/.test(k)) {
        var p = bankStorage.readChunked(k)
        if (!p || typeof p !== 'object') continue
        for (var wid in p) {
          var wp = p[wid]
          if (!wp) continue
          if (wp.lastReviewedAt && wp.lastReviewedAt > latest) latest = wp.lastReviewedAt
          if (wp.firstStudyAt && wp.firstStudyAt > latest) latest = wp.firstStudyAt
        }
      } else if (k.indexOf('qb_study_plan_') === 0) {
        try {
          var plan = wx.getStorageSync(k)
          var planObj = typeof plan === 'string' ? JSON.parse(plan) : plan
          if (planObj && planObj.updatedAt && planObj.updatedAt > latest) latest = planObj.updatedAt
          if (planObj && planObj.createdAt && planObj.createdAt > latest) latest = planObj.createdAt
        } catch (e) {}
      }
    }
  } catch (e) {}
  // 兜底：本地最近备份时间
  try {
    var lb = wx.getStorageSync('lastBackupTime')
    if (lb && lb > latest) latest = lb
  } catch (e) {}
  return latest
}

/**
 * 恢复：检测云端 → 下载 → 校验 → 写入本地
 * @param {boolean} force 为 true 时跳过"备份早于本地"校验（用户已二次确认）
 */
async function restore(force) {
  console.log('[backup] ===== 恢复开始 =====')
  // 1. 获取 openid
  var openid = await getOpenid()
  if (!openid) {
    return { ok: false, error: '无法获取用户身份（getOpenid 云函数可能未部署）' }
  }
  // 2. 拼接云存储文件路径
  var fileID = getCloudFileID(openid)
  console.log('[backup] 云存储文件路径：', fileID)

  // 3. getTempFileURL 获取临时下载链接（兼容 backup.json 和 data.json 两种文件名）
  var tempFileURL = ''
  var filenames = ['backup.json', 'data.json']
  for (var fi = 0; fi < filenames.length; fi++) {
    var tryFileID = getCloudFileID(openid, filenames[fi])
    console.log('[backup] 步骤1：检测', filenames[fi], '→', tryFileID)
    try {
      var urlRes = await wx.cloud.getTempFileURL({ fileList: [tryFileID] })
      var item = urlRes.fileList && urlRes.fileList[0]
      console.log('[backup] getTempFileURL 返回:', JSON.stringify({ file: filenames[fi], status: item && item.status, errMsg: item && item.errMsg }))
      if (item && item.status === 0 && item.tempFileURL) {
        tempFileURL = item.tempFileURL
        fileID = tryFileID
        console.log('[backup] 步骤1成功：找到备份文件', filenames[fi], '| 链接:', tempFileURL.slice(0, 70) + '...')
        break
      }
    } catch (e) {
      console.error('[backup] getTempFileURL 异常:', e.errMsg || e.message || e)
    }
  }
  if (!tempFileURL) {
    console.error('[backup] ❌ 未找到备份文件（backup.json 和 data.json 均不存在）')
    return { ok: false, error: '云端暂无备份，请先在旧设备上备份' }
  }

  // 4. wx.cloud.downloadFile 用 fileID 下载（cloud API，无需配置合法域名）
  var dlRes
  try {
    console.log('[backup] 步骤2：调用 wx.cloud.downloadFile 下载，fileID:', fileID)
    dlRes = await wx.cloud.downloadFile({ fileID: fileID })
  } catch (e) {
    console.error('[backup] wx.cloud.downloadFile 失败:', e.errMsg || e.message || e)
    return { ok: false, error: '网络异常，请检查网络后重试' }
  }
  console.log('[backup] 步骤2返回：tempFilePath=', dlRes.tempFilePath)
  if (!dlRes.tempFilePath) {
    console.error('[backup] 下载失败：未返回 tempFilePath')
    return { ok: false, error: '下载失败，请稍后重试' }
  }

  // 5. 读取并解析（devtools 下 tempFilePath 可能是 http://tmp 网络路径，_readDownloadedContent 自动处理）
  var fs = wx.getFileSystemManager()
  var content
  try {
    content = await _readDownloadedContent(dlRes.tempFilePath)
  } catch (e) {
    console.error('[backup] 读取备份文件失败:', e.message || e)
    return { ok: false, error: '下载失败：' + ((e && e.message) || '网络异常，请稍后重试') }
  }
  console.log('[backup] 备份文件大小:', content.length, '字节')
  var parsed
  try {
    parsed = JSON.parse(content)
  } catch (e) {
    console.error('[backup] ❌ JSON 解析失败')
    return { ok: false, error: '备份文件已损坏，请重新备份' }
  }
  // 6. 格式校验
  if (!parsed || !parsed.data || typeof parsed.data !== 'object') {
    return { ok: false, error: '备份文件已损坏，请重新备份' }
  }
  if (!validateData(parsed.data)) {
    console.error('[backup] ❌ 备份校验失败，取消恢复')
    return { ok: false, error: '备份文件校验失败：核心数据缺失或结构损坏，已取消恢复。请重新备份' }
  }
  // ★ P1-9 修复：新旧校验——备份时间早于本地最近学习时间时，返回 needConfirm 让页面二次确认，
  //   防止用旧备份静默覆盖新数据（多设备/误操作场景）。force=true（用户已确认）则跳过。
  var backupTime = parsed.backupTime || 0
  var localLatest = _getLocalLatestActivityTime()
  if (!force && backupTime > 0 && localLatest > 0 && backupTime < localLatest) {
    console.warn('[backup] 备份早于本地数据 | 备份:', backupTime, '| 本地最新:', localLatest, '→ 需二次确认')
    return {
      ok: false,
      needConfirm: true,
      error: '云端备份早于当前设备数据',
      backupTime: backupTime,
      localLatest: localLatest
    }
  }
  // 6.5 ★ 附加恢复内容（articles.json 文章历史 / sessions.json 学习流，存在则合并；失败不影响核心恢复）
  await _downloadAndMergeCloudFile(openid, ARTICLES_FILENAME, parsed)
  await _downloadAndMergeCloudFile(openid, SESSIONS_FILENAME, parsed)
  // 7. 写入本地 Storage（覆盖现有）
  // ★ 备份内记录的 JSON 字符串 key（新备份）＋ dataManager 核心 key 白名单（兼容旧备份）→ 写回 JSON 字符串
  var jsonKeys = (parsed._meta && parsed._meta.jsonKeys) || []
  var keys = Object.keys(parsed.data)
  console.log('[backup] 写入', keys.length, '项到本地')
  // ★ 修复：不再空 catch 吞异常 — 记录失败 key；核心 key 失败立即中止恢复
  var failedKeys = []
  var coreFailedKeys = []
  // ★ P1-9 原子性：写前快照所有待写 key 的旧值（含分块），核心 key 失败时回滚已写 key，
  //   避免"恢复失败"后本地数据半新半旧
  var _snapshot = {}
  var _snapshotChunked = {}
  for (var si = 0; si < keys.length; si++) {
    var sk = keys[si]
    if (sk.indexOf('qb_progress_') === 0 || sk.indexOf('qb_bank_custom_') === 0 || sk.indexOf('qb_bank_marked_') === 0) {
      _snapshotChunked[sk] = true
    }
    try { _snapshot[sk] = wx.getStorageSync(sk) } catch (e) { _snapshot[sk] = undefined }
  }
  function _rollbackRestore() {
    var bankStorage = require('./bankStorage')
    for (var rk in _snapshot) {
      try {
        if (_snapshotChunked[rk]) {
          if (_snapshot[rk]) bankStorage.writeChunked(rk, _snapshot[rk])
          else bankStorage.removeChunked(rk)
        } else {
          if (_snapshot[rk] !== undefined && _snapshot[rk] !== '') wx.setStorageSync(rk, _snapshot[rk])
          else wx.removeStorageSync(rk)
        }
      } catch (e) { console.warn('[backup] 回滚失败（尽力而为）:', rk, e.message || e) }
    }
  }
  for (var i = 0; i < keys.length; i++) {
    var bk = keys[i]
    var writeVal = parsed.data[bk]
    // ★ 恢复补全：生词本从本地词库缓存补回 meaning/phonetic（备份时已瘦身）
    if (bk.indexOf('qb_unknown_words_') === 0 && Array.isArray(writeVal)) {
      // ★ 修复：优先用本次备份里同词库的数据做补全，避免「先写 unknown_words 后写 bank」时读到旧词库导致缺释义/音标
      var _bid = bk.substring('qb_unknown_words_'.length)
      var _restoredBank = parsed.data['qb_bank_' + _bid]
      _enrichUnknownWords(writeVal, _bid, _restoredBank)
    }
    // ★ 自定义词库 / 标记词词本：走 writeBank（超 950KB 自动分块），直接 setStorageSync 大单 key 会写失败
    if ((bk.indexOf('qb_bank_custom_') === 0 || bk.indexOf('qb_bank_marked_') === 0) && !/__\d+$/.test(bk) && writeVal && typeof writeVal === 'object') {
      try {
        require('./bankStorage').writeBank(bk.substring('qb_bank_'.length), writeVal)
        continue
      } catch (e) {
        console.error('[backup] ❌ 写入失败:', bk, '|', e.message || e)
        failedKeys.push(bk)
        continue
      }
    }
    // ★ P1-5 修复：大词库进度（qb_progress_*）恢复也走分块写（writeChunked 兼容单 key 格式），
    //   否则专八/COCA 等大进度恢复时超单 key 1MB 必失败 → 恢复中止
    if (bk.indexOf('qb_progress_') === 0 && !/__\d+$/.test(bk) && writeVal && typeof writeVal === 'object' && !Array.isArray(writeVal)) {
      try {
        require('./bankStorage').writeChunked(bk, writeVal)
        continue
      } catch (e) {
        console.error('[backup] ❌ 写入失败:', bk, '|', e.message || e)
        failedKeys.push(bk)
        continue
      }
    }
    // ★ 写回格式与本地存储约定一致：JSON 字符串 key → JSON.stringify；其他（微信原生对象/数组/字符串）→ 原样
    var writeRaw = writeVal
    if (writeVal !== null && typeof writeVal === 'object') {
      if (jsonKeys.indexOf(bk) >= 0 || _isJsonStringKey(bk)) {
        writeRaw = JSON.stringify(writeVal)
      }
    }
    try {
      wx.setStorageSync(bk, writeRaw)
    } catch (e) {
      console.error('[backup] ❌ 写入失败:', bk, '|', e.errMsg || e.message || e)
      failedKeys.push(bk)
      if (_isCoreKey(bk)) {
        coreFailedKeys.push(bk)
        // ★ 核心 key 写入失败 → 中止恢复，避免半恢复状态
        break
      }
    }
  }
  // 核心 key 失败：回滚已写 key + 中止并提示
  if (coreFailedKeys.length > 0) {
    console.error('[backup] ❌ 恢复中止：核心数据写入失败，回滚已写入数据:', coreFailedKeys.join(', '))
    _rollbackRestore()
    return {
      ok: false,
      error: '恢复失败：核心数据（' + coreFailedKeys.join(', ') + '）写入失败，已回滚恢复操作，本地数据保持原状。请清理存储空间后重试',
      failedKeys: failedKeys
    }
  }
  // 非核心 key 失败：汇总返回失败列表
  if (failedKeys.length > 0) {
    console.warn('[backup] ⚠️ 恢复不完整:', failedKeys.length, '项写入失败:', failedKeys.join(', '))
    // 8. 记录备份时间到本地（用于展示"上次备份时间"）
    if (parsed.backupTime) {
      try { wx.setStorageSync('lastBackupTime', parsed.backupTime) } catch (e) {}
      try { wx.setStorageSync('lastBackupFileID', fileID) } catch (e) {}
    }
    return {
      ok: false,
      error: '恢复不完整：' + failedKeys.length + ' 项数据写入失败，请清理存储空间后重试',
      failedKeys: failedKeys,
      time: parsed.backupTime
    }
  }
  // 8. 恢复成功后，记录备份时间到本地（用于展示"上次备份时间"）
  if (parsed.backupTime) {
    try { wx.setStorageSync('lastBackupTime', parsed.backupTime) } catch (e) {}
    try { wx.setStorageSync('lastBackupFileID', fileID) } catch (e) {}
  }
  console.log('[backup] ✅ 恢复成功, 备份时间:', formatTime(parsed.backupTime))
  // ★ 改进：恢复后主动触发当前词库下载——生词本恢复只存 id/word（瘦身），
  //   释义/音标依赖词库缓存补全；新设备恢复后词库未下载会"有词无释义"
  try {
    var curBank = wx.getStorageSync('qb_current_bank')
    var curBankId = (curBank && (typeof curBank === 'string' ? JSON.parse(curBank).bankId : curBank.bankId)) || ''
    if (curBankId) {
      var wordBanks = require('../services/wordBanks')
      wordBanks.getBank(curBankId).then(function () {
        // 词库就绪后补全生词本释义
        try { require('../services/dataManager').enrichUnknownWords(curBankId) } catch (e2) {}
      }).catch(function (e) { console.warn('[backup] 恢复后词库下载失败（生词本释义待手动补全）:', e && e.message) })
    }
  } catch (e) {}
  return { ok: true, time: parsed.backupTime }
}

function getLastBackupTime() {
  try { return wx.getStorageSync('lastBackupTime') || 0 } catch (e) { return 0 }
}

function hasBackup() {
  try { return !!wx.getStorageSync('lastBackupFileID') } catch (e) { return false }
}

/** ★ 本地是否有核心学习数据（用于云端恢复检测：数据丢失/新设备时提示恢复） */
function hasLocalCoreData() {
  try {
    var info = wx.getStorageInfoSync()
    var keys = info.keys || []
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i]
      if (!_isCoreKey(k)) continue
      try {
        if (_isValidCoreValue(k, wx.getStorageSync(k))) return true
      } catch (e) {}
    }
  } catch (e) {}
  return false
}

function formatTime(ts) {
  if (!ts) return ''
  var d = new Date(ts)
  var pad = function (n) { return n < 10 ? '0' + n : '' + n }
  return d.getFullYear() + '年' + pad(d.getMonth() + 1) + '月' + pad(d.getDate()) + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

// ==================== 自动备份（学习/复习完成时调用）====================
// 设计：任务完成即备份（全量快照，覆盖云端同一文件）
//   - 同一任务（taskId）成功备份后不再重复上传（去重）
//   - 上传中再次触发 → 记 pending，交给补偿同步兜底
//   - 上传失败 → 记 pending，onShow/onHide 补偿重试
var AUTO_DONE_KEY = 'qb_auto_backup_done'
var AUTO_PENDING_KEY = 'qb_auto_backup_pending'
var AUTO_MARK_TTL = 3 * 24 * 3600 * 1000   // 去重标记保留 3 天
var AUTO_MARK_MAX = 30                     // 去重标记最多保留 30 条
var _autoBusy = false

function _readAutoJSON(key) {
  try { return wx.getStorageSync(key) || [] } catch (e) { return [] }
}

function _isAutoDone(taskId) {
  if (!taskId) return false
  var now = Date.now()
  var done = _readAutoJSON(AUTO_DONE_KEY).filter(function (d) {
    return d && d.id && now - (d.t || 0) < AUTO_MARK_TTL
  })
  for (var i = 0; i < done.length; i++) {
    if (done[i].id === taskId) return true
  }
  return false
}

function _markAutoDone(taskId) {
  if (!taskId) return
  try {
    var now = Date.now()
    var done = _readAutoJSON(AUTO_DONE_KEY).filter(function (d) {
      return d && d.id !== taskId && now - (d.t || 0) < AUTO_MARK_TTL
    })
    done.push({ id: taskId, t: now })
    if (done.length > AUTO_MARK_MAX) done = done.slice(-AUTO_MARK_MAX)
    wx.setStorageSync(AUTO_DONE_KEY, done)
  } catch (e) {}
}

function _setAutoPending(flag) {
  try {
    if (flag) wx.setStorageSync(AUTO_PENDING_KEY, Date.now())
    else wx.removeStorageSync(AUTO_PENDING_KEY)
  } catch (e) {}
}

function _hasAutoPending() {
  try { return !!wx.getStorageSync(AUTO_PENDING_KEY) } catch (e) { return false }
}

/** ★ 自动备份失败温和提示（节流：10 分钟内只弹一次，避免频繁打扰） */
var BACKUP_FAIL_TIP_KEY = 'qb_backup_fail_tip_at'
var BACKUP_FAIL_TIP_INTERVAL = 10 * 60 * 1000  // 10 分钟
function _showBackupFailTip(error) {
  // ★ 节流：10 分钟内只弹一次（storage 读写均 try-catch，失败不影响主流程）
  var last = 0
  try { last = wx.getStorageSync(BACKUP_FAIL_TIP_KEY) || 0 } catch (e) {}
  var now = Date.now()
  if (now - last < BACKUP_FAIL_TIP_INTERVAL) return
  try { wx.setStorageSync(BACKUP_FAIL_TIP_KEY, now) } catch (e) {}
  var errText = error || '未知错误'
  if (typeof errText !== 'string') {
    try { errText = JSON.stringify(errText) } catch (e2) { errText = String(errText) }
  }
  // ★ 截断超长错误日志（≤100 字符），防止撑爆弹窗
  if (errText.length > 100) errText = errText.slice(0, 99) + '…'
  wx.showModal({
    title: '备份提醒',
    content: '这次自动备份没有成功，你的学习数据可能还没有同步到云端。\n\n错误信息：' + errText + ' \n\n如果反复出现，请截图此提示发给开发者，我们会尽快帮你处理。',
    showCancel: false,
    confirmText: '知道了'
  })
}

/**
 * ★ 自动备份：完成一份学习/复习后调用（不阻塞 UI）
 * 同一任务只备份一次；失败自动进入补偿队列
 */
function autoBackup(taskId) {
  if (_autoBusy) {
    // 正在上传中 → 当前快照可能不含本次任务数据，标记补偿
    _setAutoPending(true)
    return
  }
  if (_isAutoDone(taskId)) {
    console.log('[backup] ★ 自动备份跳过（同一任务已备份）:', taskId)
    return
  }
  _autoBusy = true
  backup({ forceClean: false }).then(function (res) {
    if (res && res.ok) {
      _markAutoDone(taskId)
      console.log('[backup] ★ 自动备份成功 | taskId:', taskId)
    } else if (res && res.error && res.error.indexOf('没有可备份') >= 0) {
      console.log('[backup] ★ 自动备份跳过（无学习数据）')
    } else {
      console.warn('[backup] ★ 自动备份失败，进入补偿队列:', res && res.error)
      _setAutoPending(true)
      // ★ 温和提示用户（节流 10 分钟）
      _showBackupFailTip(res && res.error)
    }
  }).catch(function (e) {
    console.warn('[backup] ★ 自动备份异常，进入补偿队列:', e && e.message || e)
    _setAutoPending(true)
    // ★ 温和提示用户（节流 10 分钟）
    _showBackupFailTip(e && (e.message || e))
  }).then(function () {
    _autoBusy = false
  })
}

/** ★ 补偿同步：有失败标记时重传一次全量快照（app onShow/onHide 调用） */
function autoBackupCompensate() {
  if (_autoBusy || !_hasAutoPending()) return
  _autoBusy = true
  backup({ forceClean: false }).then(function (res) {
    if (res && res.ok) {
      _setAutoPending(false)
      console.log('[backup] ★ 补偿备份成功')
    } else if (res && res.error && res.error.indexOf('没有可备份') >= 0) {
      _setAutoPending(false)
    } else {
      console.warn('[backup] ★ 补偿备份失败，保持待补偿:', res && res.error)
      // ★ 温和提示用户（节流 10 分钟）
      _showBackupFailTip(res && res.error)
    }
  }).catch(function (e) {
    console.warn('[backup] ★ 补偿备份异常:', e && e.message || e)
    // ★ 温和提示用户（节流 10 分钟）
    _showBackupFailTip(e && (e.message || e))
  }).then(function () {
    _autoBusy = false
  })
}

module.exports = {
  backup: backup,
  restore: restore,
  checkCloudBackup: checkCloudBackup,
  getLastBackupTime: getLastBackupTime,
  hasBackup: hasBackup,
  hasLocalCoreData: hasLocalCoreData,
  autoBackup: autoBackup,
  autoBackupCompensate: autoBackupCompensate,
  formatTime: formatTime,
  freeUpSpace: _freeUpSpace
}
