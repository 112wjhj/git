const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

/**
 * 应用初始化云函数
 * 
 * 功能：
 * 1. 检查/创建必要的数据库集合
 * 2. 检查是否已导入示例词库
 * 3. 返回环境状态
 * 
 * 在小程序启动时或云开发控制台手动调用
 */
exports.main = async (event) => {
  const { type } = event

  try {
    switch (type) {
      case 'setup':
        return await setupCollections()
      case 'status':
        return await checkStatus()
      default:
        // 默认执行完整初始化
        const setupRes = await setupCollections()
        const statusRes = await checkStatus()
        return { ...setupRes, ...statusRes }
    }
  } catch (err) {
    return { code: -1, message: err.message }
  }
}

const REQUIRED_COLLECTIONS = [
  'word_banks',
  'words',
  'user_study',
  'word_progress',
  'study_sessions'
]

async function setupCollections() {
  const results = []

  for (const name of REQUIRED_COLLECTIONS) {
    try {
      await db.createCollection(name)
      results.push({ collection: name, created: true })
    } catch (err) {
      // 集合已存在会报错，属于正常情况
      if (err.errCode === 'DATABASE_COLLECTION_ALREADY_EXIST' ||
          err.message && err.message.includes('already exists')) {
        results.push({ collection: name, created: false, existed: true })
      } else {
        results.push({ collection: name, created: false, error: err.message })
      }
    }
  }

  return { code: 0, collections: results }
}

async function checkStatus() {
  // 检查是否有词库
  let bankCount = 0
  try {
    const bankRes = await db.collection('word_banks').count()
    bankCount = bankRes.total
  } catch (e) {
    // 集合可能不存在
  }

  let wordCount = 0
  try {
    const wordRes = await db.collection('words').count()
    wordCount = wordRes.total
  } catch (e) {}

  return {
    code: 0,
    data: {
      ready: bankCount > 0 && wordCount > 0,
      banksCount: bankCount,
      wordsCount: wordCount,
      hint: bankCount === 0
        ? '请先在云开发控制台运行 seedData 云函数导入示例词库'
        : '环境就绪'
    }
  }
}
