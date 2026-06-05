/**
 * ttsService — 单词发音服务
 * 
 * 使用有道词典免费发音接口播放英文单词读音
 * 美式: type=0  英式: type=1  自动: type=2
 * 
 * 微信 InnerAudioContext 可直接播放外部音频 URL
 */

let audioContext = null

/**
 * 获取或创建全局音频上下文（单例，避免多个实例冲突）
 */
function getAudio() {
  if (!audioContext) {
    audioContext = wx.createInnerAudioContext()
    // 只在出错时静默处理，不弹 Toast 以免频繁打扰
    audioContext.onError(() => {})
  }
  return audioContext
}

/**
 * 播放单词发音
 * @param {string} word - 要播放的单词
 * @param {object} options
 * @param {number} [options.type=0] - 0=美式 1=英式
 * @param {function} [options.onEnd] - 播放完成回调
 */
function playWord(word, options = {}) {
  if (!word) return
  const type = options.type || 0
  const audio = getAudio()

  // 如果正在播放，先停止
  audio.stop()

  // 有道发音接口
  audio.src = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${type}`

  // 移除旧监听避免重复
  audio.offEnded()
  audio.onEnded(() => {
    if (options.onEnd) options.onEnd()
  })

  audio.play()
}

/**
 * 停止当前播放
 */
function stop() {
  if (audioContext) {
    audioContext.stop()
  }
}

/**
 * 切换美式/英式
 * @param {'us'|'uk'} accent
 */
function setAccent(accent = 'us') {
  return accent === 'uk' ? 1 : 0
}

module.exports = {
  playWord,
  stop,
  setAccent
}
