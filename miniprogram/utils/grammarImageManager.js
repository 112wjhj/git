/**
 * 语法图解图片管理器（云存储优先）
 * ─────────────────────────────
 * 设计：混元生图 → 下载 → 上传云存储(grammar_images/) → 缓存 fileID；
 *      组件按 key 解析图片源：云 fileID 优先（平台自动缓存下载 = 按需拉取），
 *      本地预览图兜底（立即可见，无需联网），缺失时按需调混元生成并上传。
 *
 * 复用项目既有的混元生图云函数 generateImage-ujRnxk（见 shareImageManager.js）。
 */

var STORAGE_PREFIX = 'grammar_img_'
var CLOUD_DIR = 'grammar_images/'
var CLOUD_MAP = (require('./grammarImageMap')).CLOUD_MAP

function _cacheKey(key) {
  return STORAGE_PREFIX + key
}

function getCachedFileID(key) {
  try {
    var v = wx.getStorageSync(_cacheKey(key))
    return (v && v.fileID) || ''
  } catch (e) { return '' }
}

function setCachedFileID(key, fileID) {
  try { wx.setStorageSync(_cacheKey(key), { fileID: fileID, t: Date.now() }) } catch (e) {}
}

/**
 * 解析某语法点的图片源。
 * @param {string} key 唯一图 key（如 present_simple / relative）
 * @param {string} genPrompt 混元生图 prompt（无则不自动生成）
 * @param {string} localFallback 本地预览图路径（如 /images/grammar/xxx.png）
 * @param {boolean} autoGen 是否允许按需调用混元生成（默认 true）
 * @returns {Promise<{src:string, cloud:boolean}|null>}
 */
function resolveImage(key, genPrompt, localFallback, autoGen) {
  if (autoGen === undefined) autoGen = true
  // 0) 静态云端映射（已上传至云存储，所有用户共享，最高优先级）
  if (CLOUD_MAP[key]) return Promise.resolve({ src: CLOUD_MAP[key], cloud: true })
  // 1) 云存储缓存优先（已生成过 → 直接拉 fileID，平台按需下载并缓存）
  var fid = getCachedFileID(key)
  if (fid) return Promise.resolve({ src: fid, cloud: true })
  // 2) 本地预览兜底（立即可见，无需联网）
  if (localFallback) return Promise.resolve({ src: localFallback, cloud: false })
  // 3) 按需调用混元生图 → 下载 → 上传云存储 → 缓存 fileID
  if (autoGen && genPrompt && wx.cloud && wx.cloud.callFunction) {
    return _generateAndUpload(key, genPrompt)
  }
  // 4) 仅有本地兜底（前面未返回时再给一次）
  if (localFallback) return Promise.resolve({ src: localFallback, cloud: false })
  return Promise.resolve(null)
}

function _generateAndUpload(key, genPrompt) {
  return wx.cloud.callFunction({ name: 'generateImage-ujRnxk', data: { prompt: genPrompt } })
    .then(function (res) {
      if (!res || !res.result || !res.result.success || !res.result.imageUrl) {
        console.warn('[grammarImg] 生图失败:', key, res && res.result)
        return null
      }
      return wx.downloadFile({ url: res.result.imageUrl }).then(function (dl) {
        if (!dl || !dl.tempFilePath) return null
        return wx.cloud.uploadFile({
          cloudPath: CLOUD_DIR + key + '_' + Date.now() + '.png',
          filePath: dl.tempFilePath
        }).then(function (up) {
          if (up && up.fileID) { setCachedFileID(key, up.fileID); return { src: up.fileID, cloud: true } }
          return null
        })
      })
    })
    .catch(function (e) {
      console.warn('[grammarImg] 生成异常', key, e)
      return null
    })
}

/**
 * 调试用：遍历 promptMap 全量预生成并上传云存储（一次性把全部图推到云端）。
 * @param {Object} promptMap { key: prompt }
 */
function prewarmAll(promptMap) {
  if (!wx.cloud || !wx.cloud.callFunction) {
    return Promise.reject(new Error('cloud not init'))
  }
  var keys = Object.keys(promptMap || {})
  var chain = Promise.resolve()
  keys.forEach(function (key) {
    chain = chain.then(function () {
      if (getCachedFileID(key)) return
      return _generateAndUpload(key, promptMap[key]).then(function () {})
    })
  })
  return chain
}

module.exports = {
  resolveImage: resolveImage,
  prewarmAll: prewarmAll,
  getCachedFileID: getCachedFileID
}
