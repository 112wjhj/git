const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event) => {
  const { type } = event

  try {
    switch (type) {
      case 'getBanks':
        return await getBanks()
      case 'getBank':
        return await getBank(event.bankId)
      case 'getWords':
        return await getWords(event.bankId)
      case 'getWordsByIds':
        return await getWordsByIds(event.wordIds)
      default:
        return { code: -1, message: `未知类型: ${type}` }
    }
  } catch (err) {
    return { code: -1, message: err.message }
  }
}

async function getBanks() {
  const res = await db.collection('word_banks')
    .orderBy('name', 'asc')
    .get()
  return { code: 0, data: res.data }
}

async function getBank(bankId) {
  const res = await db.collection('word_banks')
    .doc(bankId)
    .get()
  return { code: 0, data: res.data }
}

async function getWords(bankId) {
  const res = await db.collection('words')
    .where({ bankId })
    .orderBy('index', 'asc')
    .get()
  return { code: 0, data: res.data }
}

async function getWordsByIds(wordIds) {
  if (!wordIds || wordIds.length === 0) {
    return { code: 0, data: [] }
  }
  // 分批查询，每批不超过 100
  const batchSize = 100
  let allWords = []
  for (let i = 0; i < wordIds.length; i += batchSize) {
    const batch = wordIds.slice(i, i + batchSize)
    const res = await db.collection('words')
      .where({ _id: _.in(batch) })
      .get()
    allWords = allWords.concat(res.data)
  }
  return { code: 0, data: allWords }
}
