// 云函数：从云存储读取例句 JSON，返回给客户端
// 用探测上传获取真实 fileID 格式，避免拼接 cloud.DYNAMIC_CURRENT_ENV（Symbol）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event) => {
  const { bankId } = event
  if (!bankId) return { ok: false, error: '缺少 bankId' }

  const fileName = bankId + '_examples.json'
  console.log('[getExamples] 请求:', bankId)

  try {
    // 上传探测文件 → 获取真实的 fileID 格式（包含正确的 env + bucket tag）
    const probe = await cloud.uploadFile({
      cloudPath: 'cloudBanks/_probe_examples.json',
      fileContent: Buffer.from('{"t":' + Date.now() + '}')
    })
    // 从探测 fileID 推导例句 fileID
    // probe.fileID = cloud://envId.bucketTag/cloudBanks/_probe_examples.json
    const exampleFileID = probe.fileID.replace('_probe_examples.json', fileName)
    console.log('[getExamples] 探测 fileID:', probe.fileID)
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
