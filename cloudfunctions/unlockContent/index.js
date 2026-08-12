/**
 * 云函数：解锁内容（分享解锁 / 额度消耗）
 * ─────────────────────────────
 * 输入：{ action: 'share'|'consume' }
 *   share   → 【裂变解锁】分享好友，AI 短文试用 +1
 *   consume → 消耗 1 次试用额度（仅 shareUnlocks）
 *
 * 输出：{ ok, remaining?: { shareUnlocks }, error? }
 *
 * ★ 云数据库集合 membership（与 checkMembership 共用）
 * ★ 首发版已移除 freeQuota，consume 只扣 shareUnlocks
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const COL = 'membership'

exports.main = async function (event, context) {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { ok: false, error: '无 openid' }

  const action = event.action

  try {
    const queryRes = await db.collection(COL).where({ openid: openid }).limit(1).get()
    let rec = queryRes.data[0]

    if (!rec) {
      // 记录不存在 → 尝试创建一个免费记录后重读
      try {
        await db.collection(COL).add({
          data: {
            openid: openid,
            level: 'free',
            expireAt: 0,
            bankUnlocks: {},
            shareUnlocks: 0,
            coupon: null,
            createdAt: db.serverDate(),
            updatedAt: db.serverDate()
          }
        })
        const r = await db.collection(COL).where({ openid: openid }).limit(1).get()
        rec = r.data[0]
      } catch (e) {
        // 集合不存在 → 降级返回
        if (e.errCode === -502005 || (e.message && e.message.includes('collection not found'))) {
          return { ok: false, error: 'no_collection', degraded: true }
        }
        throw e
      }
    }
    if (!rec) return { ok: false, error: 'record_not_found' }

    if (action === 'share') {
      // 【裂变解锁】分享好友，AI 短文试用 +1（原子操作）
      await db.collection(COL).where({ openid: openid }).update({
        data: { shareUnlocks: db.command.inc(1), updatedAt: db.serverDate() }
      })
      // 回读确认剩余额度
      const updatedRec = await db.collection(COL).where({ openid: openid }).limit(1).get()
      const remaining = (updatedRec.data[0] && updatedRec.data[0].shareUnlocks) || 0
      return {
        ok: true,
        remaining: { shareUnlocks: remaining }
      }
    }

    if (action === 'consume') {
      // 【消耗额度】原子扣减 -1
      if ((rec.shareUnlocks || 0) <= 0) {
        return { ok: false, error: 'no_quota', remaining: { shareUnlocks: 0 } }
      }
      await db.collection(COL).where({ openid: openid }).update({
        data: { shareUnlocks: db.command.inc(-1), updatedAt: db.serverDate() }
      })
      return { ok: true, remaining: { shareUnlocks: (rec.shareUnlocks || 0) - 1 } }
    }

    if (action === 'verifyShare') {
      // 【严格分享验证】解密 shareTicket 对应的群信息，确认用户确实分享到了真实群
      // 前端流程：分享到群 → 从群卡片点回 → onLoad 带 shareTicket → wx.getShareInfo 拿到 encryptedData/iv
      // → 本函数用 session_key 解密 → 有 openGId 即证明分享真实发生 → shareUnlocks +1
      const crypto = require('crypto')
      const { SESSION_KEY } = cloud.getWXContext()
      if (!event.encryptedData || !event.iv || !SESSION_KEY) {
        return { ok: false, error: '缺少解密参数', needShare: true }
      }
      try {
        const sessionKeyBuf = Buffer.from(SESSION_KEY, 'base64')
        const encryptedBuf = Buffer.from(event.encryptedData, 'base64')
        const ivBuf = Buffer.from(event.iv, 'base64')
        const decipher = crypto.createDecipheriv('aes-128-cbc', sessionKeyBuf, ivBuf)
        decipher.setAutoPadding(true)
        let decrypted = decipher.update(encryptedBuf, 'base64', 'utf8') + decipher.final('utf8')
        const shareInfo = JSON.parse(decrypted)
        // 解密结果含 openGId（群唯一ID）+ watermark.appid → 证明分享到真实群
        if (!shareInfo.openGId) {
          return { ok: false, error: 'share_not_group', needShare: true }
        }
        // 验证 appid 匹配（防止伪造）
        if (shareInfo.watermark && shareInfo.watermark.appid !== cloud.getWXContext().APPID) {
          return { ok: false, error: 'appid_mismatch', needShare: true }
        }
        // 验证通过 → 分享解锁 +1（原子）
        await db.collection(COL).where({ openid: openid }).update({
          data: { shareUnlocks: db.command.inc(1), updatedAt: db.serverDate() }
        })
        const verifiedRec = await db.collection(COL).where({ openid: openid }).limit(1).get()
        const remaining2 = (verifiedRec.data[0] && verifiedRec.data[0].shareUnlocks) || 0
        return { ok: true, verified: true, remaining: { shareUnlocks: remaining2 } }
      } catch (e) {
        console.error('[unlockContent] verifyShare 解密失败:', e.message)
        return { ok: false, error: '解密失败，请重新从群卡片进入', needShare: true }
      }
    }

    return { ok: false, error: '未知 action: ' + action }
  } catch (e) {
    console.error('[unlockContent] 异常:', e.message)
    return { ok: false, error: e.message }
  }
}
