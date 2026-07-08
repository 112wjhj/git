/**
 * 云函数：按单词文本查询例句
 * 
 * 策略：
 * - 首次冷启动时从云存储加载 _common_examples.json 到内存
 * - 后续热调用直接 O(1) 查 Map
 * - 返回单个单词的中英双语例句
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/** 内存缓存：{ wordLower: "en|zh" } */
let _examplesMap = null
let _loading = null

async function loadExamplesMap() {
  if (_examplesMap) return _examplesMap
  // 防止并发冷启动时重复加载
  if (_loading) return _loading

  _loading = (async () => {
    try {
      // 上传探测文件获取真实 fileID 格式
      const probe = await cloud.uploadFile({
        cloudPath: 'cloudBanks/_probe_word_example.json',
        fileContent: Buffer.from(JSON.stringify({ t: Date.now() }))
      })
      const fileID = probe.fileID.replace('_probe_word_example.json', '_common_examples.json')
      console.log('[getWordExample] 探测 fileID:', probe.fileID)
      console.log('[getWordExample] 目标 fileID:', fileID)

      const res = await cloud.downloadFile({ fileID })
      if (res.statusCode !== 200) {
        console.error('[getWordExample] 下载失败, status:', res.statusCode)
        _examplesMap = {}
        return {}
      }
      const text = res.fileContent.toString('utf8')
      _examplesMap = JSON.parse(text)
      console.log('[getWordExample] ✅ 公共例句库加载完成:', Object.keys(_examplesMap).length, '条')
      return _examplesMap
    } catch (e) {
      console.error('[getWordExample] ❌ 加载公共例句库失败:', e.message || String(e))
      _examplesMap = {}
      return {}
    } finally {
      _loading = null
    }
  })()

  return _loading
}

exports.main = async (event) => {
  const { word } = event
  if (!word || typeof word !== 'string' || !word.trim()) {
    return { ok: false, error: '缺少 word 参数' }
  }

  const map = await loadExamplesMap()
  const key = word.toLowerCase().trim()
  const raw = map[key]

  if (!raw) {
    return { ok: true, found: false }
  }

  const idx = raw.indexOf('|')
  if (idx > 0) {
    return {
      ok: true,
      found: true,
      en: raw.substring(0, idx).trim(),
      zh: raw.substring(idx + 1).trim()
    }
  }
  return { ok: true, found: true, en: raw, zh: '' }
}
