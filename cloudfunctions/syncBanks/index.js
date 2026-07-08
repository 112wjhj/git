// 云函数：自动发现云存储中已有的词库文件，返回 fileID 映射
// 策略：先上传一个小文件来获取 bucket tag，再批量验证所有词库
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const BANK_IDS = ['_index', 'cet4', 'cet6', 'gaokao', 'ky', 'zhuanba', 'zhuansi', 'ielts', 'toefl', 'b1', 'b2', 'c1', 'c2']
const EXAMPLE_IDS = ['cet4', 'cet6', 'gaokao', 'ky', 'zhuanba', 'zhuansi', 'ielts', 'toefl', 'b1', 'b2', 'c1', 'c2']

exports.main = async () => {
  const envId = cloud.DYNAMIC_CURRENT_ENV
  console.log('[syncBanks] 环境ID:', envId)

  // Step 1: 上传 _index.json 来获取正确的 bucket tag
  // _index.json 很小 (926B)，即使已存在也会覆盖，返回完整 fileID
  try {
    const _indexData = { updated: Date.now(), banks: BANK_IDS }
    const uploadRes = await cloud.uploadFile({
      cloudPath: 'cloudBanks/_index.json',
      fileContent: Buffer.from(JSON.stringify(_indexData), 'utf8')
    })

    const probeFileID = uploadRes.fileID
    console.log('[syncBanks] 探测 fileID:', probeFileID)

    // 从 fileID 提取 bucket tag
    // 格式: cloud://envId.bucketTag/cloudBanks/_index.json
    const match = probeFileID.match(/^cloud:\/\/[^.]+\.(.+?)\//)
    if (!match) {
      return { ok: false, error: '无法解析 bucket tag: ' + probeFileID }
    }
    const bucketTag = match[1]
    console.log('[syncBanks] bucket tag:', bucketTag)

    // Step 2: 构造所有词库 + 例句文件的完整 fileID
    const allIds = BANK_IDS.concat(EXAMPLE_IDS.map(id => id + '_examples'))
    const fileList = allIds.map(id => `cloud://${envId}.${bucketTag}/cloudBanks/${id}.json`)
    console.log('[syncBanks] 验证', fileList.length, '个文件...')

    // Step 3: 批量获取 fileID
    const result = await cloud.getTempFileURL({ fileList })
    const fileMap = {}
    const errors = []

    result.fileList.forEach((item, i) => {
      if (item.status === 0 && item.fileID) {
        fileMap[allIds[i]] = item.fileID
      } else {
        errors.push({ id: allIds[i], errMsg: item.errMsg || '文件不存在' })
      }
    })

    console.log('[syncBanks] ✅ 发现:', Object.keys(fileMap).length, '缺失:', errors.length)
    if (errors.length) console.log('[syncBanks] 缺失列表:', JSON.stringify(errors))

    return { ok: true, fileMap, errors: errors.length > 0 ? errors : undefined }
  } catch (e) {
    console.error('[syncBanks] 异常:', e)
    return { ok: false, error: e.message || String(e) }
  }
}
