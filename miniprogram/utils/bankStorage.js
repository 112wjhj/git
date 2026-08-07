/**
 * 大对象分块存储层 — 突破微信单 key 1MB 上限
 * ─────────────────────────────
 * 背景：微信单条 storage key 上限 1MB（按 UTF-8 字节计），超限 setStorageSync
 *       报 "exceed storage item max length" 永远写不进。
 *       踩坑数据：专八词库(1.66MB)/托福(1.13MB)/C2(1.05MB)/公共例句库(2.28MB)。
 * 方案：超过 ~950KB（UTF-8 字节）的对象自动切块存储：
 *   {key}      → 清单 { __chunks: N }（小对象仍存原始 JSON，格式不变）
 *   {key}__0   → 第 0 块（原始 JSON 字符串片段，本身不是合法 JSON）
 *   {key}__1   → 第 1 块 …
 *
 * ★★ API：
 *   通用：readChunked(key) / writeChunked(key, obj) / removeChunked(key)
 *   词库：readBank(id) / writeBank(id, obj) / removeBank(id)（qb_bank_ 前缀的薄封装）
 * ★★ 大对象读写【必须】走本模块，禁止裸 wx.getStorageSync / wx.setStorageSync
 *    （分块数据裸读会读到清单对象或 JSON 片段）。
 * ★ 遍历 qb_bank_ 前缀的代码（孤儿清理/app 词表构建）需跳过 "__N" 分块后缀 key；
 *   备份排除清单需用前缀匹配（如 qb_common_examples 需排除其 __N 分块）。
 */

var PREFIX = 'qb_bank_'
var CHUNK_BYTES = 950 * 1024  // 单块上限（微信单 key 1MB = 1048576 字节，留余量）
var MAX_CHUNKS = 50           // 分块数量保护上限

/** 计算字符串的 UTF-8 字节数（微信按字节限制存储，中文 3 字节/字） */
function _utf8Bytes(str) {
  var n = 0
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++ }  // 代理对（emoji 等）
    else n += 3
  }
  return n
}

/** 按 UTF-8 字节上限切分字符串（不在代理对中间切开） */
function _splitByBytes(str, limit) {
  var chunks = []
  var start = 0
  var n = 0
  var i = 0
  while (i < str.length) {
    var c = str.charCodeAt(i)
    var size = c < 0x80 ? 1 : (c < 0x800 ? 2 : (c >= 0xD800 && c <= 0xDBFF ? 4 : 3))
    var units = size === 4 ? 2 : 1
    if (n + size > limit && i > start) {
      chunks.push(str.slice(start, i))
      start = i
      n = 0
    }
    n += size
    i += units
  }
  if (start < str.length) chunks.push(str.slice(start))
  return chunks
}

/** 原始字符串写入（走 safeSet 统一空间检查），失败抛异常由调用方处理 */
function _rawSet(key, str) {
  var storageCleaner = require('./storageCleaner')
  var res = storageCleaner.safeSet(key, str, { silent: true })
  if (!res.ok) throw new Error(res.error || '存储写入失败')
}

/** 删除第 keep 块及之后的所有分块（keep=0 即删除全部块） */
function _removeChunksFromKey(key, keep) {
  for (var i = keep; i < MAX_CHUNKS; i++) {
    var k = key + '__' + i
    try {
      if (!wx.getStorageSync(k)) break
      wx.removeStorageSync(k)
    } catch (e) { break }
  }
}

/**
 * 通用分块读：自动识别清单并拼装
 * @returns {object|null} 不存在/损坏/缺块返回 null（调用方据此重新拉取数据）
 */
function readChunked(key) {
  if (!key) return null
  var raw
  try { raw = wx.getStorageSync(key) } catch (e) { return null }
  if (!raw) return null
  var data = raw
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw) } catch (e) { return null }
  }
  // ★ 分块清单 → 拼装
  if (data && data.__chunks) {
    var str = ''
    for (var i = 0; i < data.__chunks; i++) {
      var chunk
      try { chunk = wx.getStorageSync(key + '__' + i) } catch (e) { return null }
      if (!chunk) {
        console.warn('[bankStorage] 缺块:', key, '(第', i + 1, '/', data.__chunks, '块)，触发重新拉取')
        return null
      }
      str += chunk
    }
    try { return JSON.parse(str) } catch (e) {
      console.warn('[bankStorage] 拼块解析失败:', key)
      return null
    }
  }
  return data
}

/**
 * 通用分块写：超 950KB 自动分块；失败抛异常（调用方负责清理重试）
 */
function writeChunked(key, obj) {
  var str = JSON.stringify(obj)
  var totalBytes = _utf8Bytes(str)
  if (totalBytes <= CHUNK_BYTES) {
    _removeChunksFromKey(key, 0)  // 曾分块则清理旧块，回到单 key 格式
    _rawSet(key, str)
    return
  }
  var chunks = _splitByBytes(str, CHUNK_BYTES)
  // ★ 顺序：先写所有数据块，最后写清单（清单存在 = 数据完整的标记）
  for (var i = 0; i < chunks.length; i++) {
    _rawSet(key + '__' + i, chunks[i])
  }
  _removeChunksFromKey(key, chunks.length)  // 删除多余旧块（如旧 3 块 → 新 2 块）
  _rawSet(key, JSON.stringify({ __chunks: chunks.length }))
  console.log('[bankStorage] 大对象分块存储:', key, chunks.length, '块,', Math.round(totalBytes / 1024) + 'KB')
}

/** 通用分块删：主 key + 全部分块 */
function removeChunked(key) {
  try { wx.removeStorageSync(key) } catch (e) {}
  _removeChunksFromKey(key, 0)
}

// ====== 词库薄封装（qb_bank_ 前缀）======
function readBank(id) { return id ? readChunked(PREFIX + id) : null }
function writeBank(id, obj) { writeChunked(PREFIX + id, obj) }
function removeBank(id) { removeChunked(PREFIX + id) }

module.exports = {
  readBank: readBank, writeBank: writeBank, removeBank: removeBank,
  readChunked: readChunked, writeChunked: writeChunked, removeChunked: removeChunked
}
