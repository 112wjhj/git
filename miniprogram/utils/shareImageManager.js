/**
 * 分享图管理器
 * ─────────────────────────────
 * ★ 首次调用时调 generateImage-ujRnxk 生成图片 → 下载 → 上传云存储 → 缓存 fileID
 * ★ 后续直接用缓存的 fileID，秒出
 * ★ 不同场景生成不同风格的图片
 * ★ onShareAppMessage 中同步调用 getShareImage() 获取 fileID
 */

// 内存缓存
var _cache = {}

// 各场景的生图 prompt
var PROMPTS = {
  study: '英语学习主题插画，翻开的书本上飘出英文字母，温暖阳光色调，简约扁平风格，适合做分享卡片',
  'ai-reader': 'AI 语境短文主题插画，发光的书页和笔，紫色科技感背景，简约插画风格，适合做分享卡片',
  index: '英语单词记忆主题插画，七个光点代表七遍重复，靛蓝渐变背景，简约扁平风格，适合做分享卡片',
  profile: '学习成长主题插画，小树苗长成大树，绿色温暖色调，简约扁平风格，适合做分享卡片',
  review: '英语复习打卡主题插画，时钟和书本组合，蓝色清新色调，简约扁平风格，适合做分享卡片',
  banks: '英语词库选择主题插画，多本彩色书本排列，暖色渐变背景，简约扁平风格，适合做分享卡片',
  exam: '英语测试主题插画，试卷和铅笔，绿色鼓励色调，简约扁平风格，适合做分享卡片'
}

/**
 * ★ 预加载分享图（页面 onLoad/onShow 时调用）
 * @param {string} scene - 场景：study / ai-reader / index / profile
 * @returns {Promise<string|null>} fileID
 */
async function preloadShareImage(scene) {
  if (!scene) scene = 'index'
  var cacheKey = 'share_image_' + scene

  // 1. 检查内存缓存
  if (_cache[scene]) return _cache[scene]

  // 2. 检查 localStorage 缓存
  try {
    var cached = wx.getStorageSync(cacheKey)
    if (cached && cached.fileID) {
      _cache[scene] = cached.fileID
      return cached.fileID
    }
  } catch (e) {}

  // 3. 调 AI 生图
  try {
    console.log('[shareImage] 生成分享图:', scene)
    var res = await wx.cloud.callFunction({
      name: 'generateImage-ujRnxk',
      data: { prompt: PROMPTS[scene] || PROMPTS.index }
    })

    if (!res.result || !res.result.success || !res.result.imageUrl) {
      console.warn('[shareImage] 生图失败:', res.result)
      return null
    }

    // 4. 下载图片到临时文件
    var downloadRes = await wx.downloadFile({ url: res.result.imageUrl })
    if (!downloadRes.tempFilePath) {
      console.warn('[shareImage] 下载失败')
      return null
    }

    // 5. 上传到云存储（持久化）
    var uploadRes = await wx.cloud.uploadFile({
      cloudPath: 'share_images/' + scene + '_' + Date.now() + '.png',
      filePath: downloadRes.tempFilePath
    })

    if (!uploadRes.fileID) {
      console.warn('[shareImage] 上传失败')
      return null
    }

    // 6. 缓存
    _cache[scene] = uploadRes.fileID
    try {
      wx.setStorageSync(cacheKey, { fileID: uploadRes.fileID, t: Date.now() })
    } catch (e) {}

    console.log('[shareImage] ✅ 缓存成功:', scene, uploadRes.fileID)
    return uploadRes.fileID

  } catch (e) {
    console.warn('[shareImage] 异常:', e.message || e)
    return null
  }
}

/**
 * ★ 同步获取分享图 fileID（onShareAppMessage 中调用）
 *   先查内存缓存，没有则查 localStorage 并恢复到内存
 * @param {string} scene - 场景
 * @returns {string|null} fileID 或 null
 */
function getShareImage(scene) {
  // 1. 内存缓存命中
  if (_cache[scene]) return _cache[scene]
  // 2. 从 localStorage 恢复到内存
  try {
    var cached = wx.getStorageSync('share_image_' + scene)
    if (cached && cached.fileID) {
      _cache[scene] = cached.fileID
      return cached.fileID
    }
  } catch (e) {}
  return null
}

/** 清空缓存（storageCleaner 可调用） */
function clearCache() {
  _cache = {}
}

module.exports = {
  preloadShareImage: preloadShareImage,
  getShareImage: getShareImage,
  clearCache: clearCache
}
