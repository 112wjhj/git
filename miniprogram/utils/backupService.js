/**
 * 数据备份恢复服务（手动跨设备迁移）
 * ─────────────────────────────
 * 备份：收集本地学习数据 → 上传云存储 backup/{openid}/backup.json
 * 恢复：检测云端备份 → 下载 → 校验 → 覆盖写入本地 Storage → 重启
 *
 * ★ 调试：所有步骤 console.log('[backup]')，可在开发者工具控制台查看完整链路
 * ★ 依赖：需部署 getOpenid 云函数（返回 cloud.getWXContext().OPENID）
 * ★ 权限：云存储需允许用户读写自己的 backup/ 目录（默认"仅创建者可读写"即可）
 */

var EXCLUDE_PREFIXES = ['tts_addr_', 'qb_study_save_', 'qb_review_progress_']
var EXCLUDE_KEYS = ['qb_reminded_reviews', 'qb_migrated_v2', '__seed_demo_needed', 'tutorialShown', 'guideShown', 'qb_ai_article_new', 'free_trial_used', 'lastBackupTime', 'lastBackupFileID']
var EXTRA_KEYS = ['lastGrammarSettings', 'favorite_articles']

function shouldBackup(key) {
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

function validateData(data) {
  if (!data || typeof data !== 'object') return false
  var keys = Object.keys(data)
  if (keys.length === 0) return false
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].indexOf('qb_') === 0) return true
  }
  return false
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
async function checkCloudBackup() {
  console.log('[backup] checkCloudBackup 开始...')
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
        return { has: true, fileID: fileID, cloudTime: cloudTime }
      } catch (e) {
        console.warn('[backup] 下载备份文件获取时间失败:', e.message || e)
        return { has: true, fileID: fileID, cloudTime: 0 }
      }
    }
  } catch (e) {
    console.error('[backup] getTempFileURL 异常:', e.errMsg || e.message || e)
  }
  console.log('[backup] ❌ 云端无备份')
  return { has: false }
}

/**
 * 备份：收集 → 上传云存储 → 记录本地
 */
async function backup() {
  console.log('[backup] ===== 备份开始 =====')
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
  // 4. 写临时文件
  var fs = wx.getFileSystemManager()
  var tmpPath = wx.env.USER_DATA_PATH + '/' + BACKUP_FILENAME
  try {
    fs.writeFileSync(tmpPath, payload, 'utf-8')
    console.log('[backup] 3/5 临时文件已写:', tmpPath)
  } catch (e) {
    console.error('[backup] ❌ 写临时文件失败:', e.message || e)
    return { ok: false, error: '写文件失败：' + (e.message || e) }
  }
  // 5. 上传云存储
  var cloudPath = getCloudPath(openid)
  console.log('[backup] 4/5 上传云存储:', cloudPath)
  var upRes
  try {
    upRes = await wx.cloud.uploadFile({ cloudPath: cloudPath, filePath: tmpPath })
  } catch (e) {
    console.error('[backup] ❌ uploadFile 异常:', e.errMsg || e.message || e)
    try { fs.unlinkSync(tmpPath) } catch (e2) {}
    return { ok: false, error: '上传失败：' + (e.errMsg || e.message || '网络错误') }
  }
  console.log('[backup] uploadFile 返回 fileID:', upRes.fileID)
  // ★ 严格检查 fileID 有效性（防止静默失败误判成功）
  if (!upRes.fileID || upRes.fileID.indexOf('cloud://') !== 0) {
    console.error('[backup] ❌ fileID 无效，上传未真正成功:', upRes.fileID)
    try { fs.unlinkSync(tmpPath) } catch (e2) {}
    return { ok: false, error: '上传失败：未返回有效文件ID，数据未到达云存储' }
  }
  // 6. 记录本地
  wx.setStorageSync('lastBackupTime', backupTime)
  wx.setStorageSync('lastBackupFileID', upRes.fileID)
  try { fs.unlinkSync(tmpPath) } catch (e) {}
  console.log('[backup] 5/5 ✅ 备份成功! fileID:', upRes.fileID)
  console.log('[backup] 验证：去云开发控制台→存储→backup/ 目录应能看到文件')
  return { ok: true, time: backupTime }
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
    return { ok: false, error: '备份文件内容不完整' }
  }
  // 7. 写入本地 Storage（覆盖现有）
  var keys = Object.keys(parsed.data)
  console.log('[backup] 写入', keys.length, '项到本地')
  for (var i = 0; i < keys.length; i++) {
    try { wx.setStorageSync(keys[i], parsed.data[keys[i]]) } catch (e) {}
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
  formatTime: formatTime
}
