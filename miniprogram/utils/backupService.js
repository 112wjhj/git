/**
 * 数据备份恢复服务（手动跨设备迁移）
 * ─────────────────────────────
 * 备份：收集本地学习数据 → 上传云存储 backup/{openid}/backup.json
 * 恢复：检测云端备份 → 下载 → 校验 → 覆盖写入本地 Storage → 重启
 *
 * ★ 调试：所有步骤 console.log('[backup]')，可在开发者工具控制台查看完整链路
 * ★ 依赖：需部署 getOpenid 云函数（返回 cloud.getWXContext().OPENID）
 * ★ 权限：云存储需允许用户读写自己的 backup/ 目录（默认"仅创建者可读写"即可）
 *
 * ★★ 备份范围策略（只备份"无法从云端恢复的核心学习数据"）：
 *   ✅ 备份：qb_progress_* / qb_study_plan_* / qb_unknown_words_* / qb_checkin_records /
 *           qb_makeup_days / qb_current_bank / user_notes_* / qb_pending_streak_gift 等
 *   ❌ 排除：qb_bank_*（词库可从云端 getBank 重新下载）
 *           learning_sessions_*（completed 已云端归档，in_progress 可丢弃）
 *           context_articles_* / qb_ai_article_history / qb_ai_article_latest（已云端归档）
 *           qb_syncq_*（同步队列临时数据）
 *           tts_addr_*（发音缓存可重新获取）
 *           qb_study_save_* / qb_review_progress_*（学习保存点临时数据）
 */

// ★ 排除前缀：这些前缀的 key 不备份（可从云端恢复或临时数据）
var EXCLUDE_PREFIXES = [
  'tts_addr_',              // 发音缓存（可重新获取）
  'qb_study_save_',         // 学习保存点（临时）
  'qb_review_progress_',    // 复习保存点（临时）
  'qb_bank_',               // ★ 词库数据（可从云端 getBank 重新下载，是大头）
  'learning_sessions_',     // ★ 学习流旧格式完整数据（已云端归档）
                             //   注意：learning_sessions_index_ 在 shouldBackup 中优先包含
  'temp_session_',           // ★ 学习流 in_progress 临时缓存（可从云端重新下载）
  'context_articles_',      // ★ AI 文章历史（已云端归档）
  'qb_syncq_'               // 同步队列（临时）
]
// ★ 排除单 key
var EXCLUDE_KEYS = [
  'qb_reminded_reviews', 'qb_migrated_v2', '__seed_demo_needed',
  'tutorialShown', 'guideShown', 'qb_ai_article_new', 'free_trial_used',
  'lastBackupTime', 'lastBackupFileID',
  'qb_ai_article_latest',    // ★ 最新一篇 AI 文章（可重新生成）
  'qb_ai_genre_collection',  // 风格图鉴（可重新收集）
  'qb_word_detail_cache'     // ★ AI 详解缓存（可重新生成）
  // ★ 注意：qb_ai_article_history 不排除（含本地保留的文章，需备份）
]
var EXTRA_KEYS = ['lastGrammarSettings', 'favorite_articles']

function shouldBackup(key) {
  // ★ 索引列表必须备份（核心数据，极小）
  if (key.indexOf('learning_sessions_index_') === 0) return true
  if (key.indexOf('ai_articles_index_') === 0) return true

  if (EXCLUDE_KEYS.indexOf(key) >= 0) return false
  for (var i = 0; i < EXCLUDE_PREFIXES.length; i++) {
    if (key.indexOf(EXCLUDE_PREFIXES[i]) === 0) return false
  }
  if (key.indexOf('qb_') === 0) return true
  if (EXTRA_KEYS.indexOf(key) >= 0) return true
  return false
}

function collectData() {
  var info = wx.getStorageInfoSync()
  var data = {}
  var keys = info.keys || []
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]
    if (!shouldBackup(key)) continue
    try { data[key] = wx.getStorageSync(key) } catch (e) {}
  }
  return data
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
  // qb_checkin_records / qb_makeup_days：日期数组
  if (key === 'qb_checkin_records' || key === 'qb_makeup_days') {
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
function getCloudFileID(openid, filename) {
  return CLOUD_PREFIX + 'backup/' + openid + '/' + (filename || BACKUP_FILENAME)
}

/** 获取 openid（通过云函数，加容错） */
async function getOpenid() {
  try {
    var res = await wx.cloud.callFunction({ name: 'getOpenid' })
    var openid = (res.result && res.result.openid) || ''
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
        var content = wx.getFileSystemManager().readFileSync(dlRes.tempFilePath, 'utf-8')
        var parsed = JSON.parse(content)
        var cloudTime = parsed.backupTime || 0
        console.log('[backup] 云端备份时间:', formatTime(cloudTime))
        var result = { has: true, fileID: fileID, cloudTime: cloudTime }
        return result
      } catch (e) {
        console.warn('[backup] 下载备份文件获取时间失败:', e.message || e)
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
async function backup() {
  console.log('[backup] ===== 备份开始 =====')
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
  // 3. 打包
  var backupTime = Date.now()
  var payload = JSON.stringify({ version: 1, backupTime: backupTime, data: data })
  console.log('[backup] 2/5 打包完成, 大小:', payload.length, '字节')

  // 4. ★ 强制清理腾空间（统一调用 storageCleaner）
  try {
    var cleanRes = storageCleaner.autoClean({ force: true })
    console.log('[backup] 清理腾空间:', cleanRes.freedKB, 'KB | 仍不足:', cleanRes.stillFull)
  } catch (e) { console.warn('[backup] 清理异常:', e.message) }

  var fs = wx.getFileSystemManager()
  var tmpPath = wx.env.USER_DATA_PATH + '/' + BACKUP_FILENAME
  var useDirectUpload = false

  // 5a. 尝试写本地临时文件
  try {
    fs.writeFileSync(tmpPath, payload, 'utf-8')
    console.log('[backup] 3/5 临时文件已写:', tmpPath)
  } catch (e) {
    console.error('[backup] ❌ 写临时文件失败:', e.message || e)
    console.log('[backup] → 降级为字符串直传云存储')
    useDirectUpload = true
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
        config: { timeout: 30000 }
      })
      if (directRes.result && directRes.result.ok && directRes.result.fileID) {
        console.log('[backup] ✅ 字符串直传成功:', directRes.result.fileID)
        storageCleaner.safeSet('lastBackupTime', backupTime, { silent: true })
        storageCleaner.safeSet('lastBackupFileID', directRes.result.fileID, { silent: true })
        return { ok: true, time: backupTime, mode: 'direct_upload' }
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

  // 6. 正常路径：上传云存储（★ 加 timeout + 失败重试一次）
  var cloudPath = getCloudPath(openid)
  console.log('[backup] 4/5 上传云存储:', cloudPath, '| 大小:', payload.length, '字节')
  var upRes
  var uploadAttempts = 0
  var maxUploadAttempts = 2  // 最多重试 1 次

  while (uploadAttempts < maxUploadAttempts) {
    uploadAttempts++
    try {
      upRes = await wx.cloud.uploadFile({
        cloudPath: cloudPath,
        filePath: tmpPath,
        config: { timeout: 120000 }  // ★ 2 分钟超时（默认 60s 对大文件不够）
      })
      break  // 上传成功，跳出重试循环
    } catch (e) {
      console.error('[backup] ❌ uploadFile 异常 (尝试 ' + uploadAttempts + '/' + maxUploadAttempts + '):', e.errMsg || e.message)
      if (uploadAttempts >= maxUploadAttempts) {
        // 重试耗尽 → 降级字符串直传
        console.log('[backup] → uploadFile 重试耗尽，降级为字符串直传云存储')
        try { fs.unlinkSync(tmpPath) } catch (e2) {}
        try {
          var fallbackRes = await wx.cloud.callFunction({
            name: 'uploadBackupString',
            data: {
              openid: openid,
              content: payload,
              cloudPath: cloudPath
            },
            config: { timeout: 60000 }
          })
          if (fallbackRes.result && fallbackRes.result.ok && fallbackRes.result.fileID) {
            console.log('[backup] ✅ 降级字符串直传成功:', fallbackRes.result.fileID)
            storageCleaner.safeSet('lastBackupTime', backupTime, { silent: true })
            storageCleaner.safeSet('lastBackupFileID', fallbackRes.result.fileID, { silent: true })
            return { ok: true, time: backupTime, mode: 'direct_upload_fallback' }
          }
          return { ok: false, error: '上传失败（已重试 + 降级均失败）：' + (e.errMsg || e.message || '网络错误') }
        } catch (e2) {
          return { ok: false, error: '上传失败且降级异常：' + (e.errMsg || e.message || '网络错误') }
        }
      }
      // 还有重试机会，等 1 秒再试
      await new Promise(function (resolve) { setTimeout(resolve, 1000) })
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
  console.log('[backup] 5/5 ✅ 备份成功! fileID:', upRes.fileID)
  return { ok: true, time: backupTime, mode: 'file_upload' }
}

/**
 * 恢复：检测云端 → 下载 → 校验 → 写入本地
 */
async function restore() {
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

  // 5. 读取并解析
  var fs = wx.getFileSystemManager()
  var content = fs.readFileSync(dlRes.tempFilePath, 'utf-8')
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
  // 7. 写入本地 Storage（覆盖现有）
  var keys = Object.keys(parsed.data)
  console.log('[backup] 写入', keys.length, '项到本地')
  // ★ 修复：不再空 catch 吞异常 — 记录失败 key；核心 key 失败立即中止恢复
  var failedKeys = []
  var coreFailedKeys = []
  for (var i = 0; i < keys.length; i++) {
    var bk = keys[i]
    try {
      wx.setStorageSync(bk, parsed.data[bk])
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
  // 核心 key 失败：中止并提示
  if (coreFailedKeys.length > 0) {
    console.error('[backup] ❌ 恢复中止：核心数据写入失败:', coreFailedKeys.join(', '))
    return {
      ok: false,
      error: '恢复失败：核心数据（' + coreFailedKeys.join(', ') + '）写入失败，请清理存储空间后重试',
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
    wx.setStorageSync('lastBackupTime', parsed.backupTime)
    wx.setStorageSync('lastBackupFileID', fileID)
  }
  console.log('[backup] ✅ 恢复成功, 备份时间:', formatTime(parsed.backupTime))
  return { ok: true, time: parsed.backupTime }
}

function getLastBackupTime() {
  try { return wx.getStorageSync('lastBackupTime') || 0 } catch (e) { return 0 }
}

function hasBackup() {
  try { return !!wx.getStorageSync('lastBackupFileID') } catch (e) { return false }
}

function formatTime(ts) {
  if (!ts) return ''
  var d = new Date(ts)
  var pad = function (n) { return n < 10 ? '0' + n : '' + n }
  return d.getFullYear() + '年' + pad(d.getMonth() + 1) + '月' + pad(d.getDate()) + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

module.exports = {
  backup: backup,
  restore: restore,
  checkCloudBackup: checkCloudBackup,
  getLastBackupTime: getLastBackupTime,
  hasBackup: hasBackup,
  formatTime: formatTime,
  freeUpSpace: _freeUpSpace
}
