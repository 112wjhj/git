// 云函数：从云存储读取例句 JSON，返回给客户端
// 用探测上传获取真实 fileID 格式，避免拼接 cloud.DYNAMIC_CURRENT_ENV（Symbol）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

// ★ 云成本审计：fileID 前缀只探测一次并缓存到模块级变量，
//   原来每次调用都上传一个探测文件（每次都是云存储写操作）
let _fileIDPrefix = null
async function _getFileIDPrefix() {
  if (_fileIDPrefix) return _fileIDPrefix
  const probe = await cloud.uploadFile({
    cloudPath: 'cloudBanks/_probe_examples.json',
    fileContent: Buffer.from('{"t":' + Date.now() + '}')
  })
  console.log('[getExamples] 探测 fileID:', probe.fileID)
  const m = probe.fileID.match(/^(cloud:\/\/[^/]+\/cloudBanks\/)[^/]+\.json$/)
  if (!m) throw new Error('无法解析探测 fileID: ' + probe.fileID)
  _fileIDPrefix = m[1]
  return _fileIDPrefix
}

exports.main = async (event) => {
  const { bankId } = event
  if (!bankId) return { ok: false, error: '缺少 bankId' }

  const fileName = bankId + '_examples.json'
  console.log('[getExamples] 请求:', bankId)

  try {
    // ★ 云成本审计：前缀只探测一次并缓存，不再每次调用都上传探测文件
    // probe.fileID = cloud://envId.bucketTag/cloudBanks/_probe_examples.json
    const exampleFileID = await _getFileIDPrefix() + fileName
    console.log('[getExamples] 推导 fileID:', exampleFileID)

    // 下载例句
    const res = await cloud.downloadFile({ fileID: exampleFileID })
    if (res.statusCode !== 200) {
      return { ok: false, error: '状态码 ' + res.statusCode }
    }
    const content = res.fileContent.toString('utf8')
    const data = JSON.parse(content)
    console.log('[getExamples] ✅', bankId, Object.keys(data).length, '条')
    return { ok: true, count: Object.keys(data).length, data }
  } catch (e) {
    console.error('[getExamples] ❌', bankId, e.message || String(e))
    return { ok: false, error: e.message || String(e) }
  }
}
