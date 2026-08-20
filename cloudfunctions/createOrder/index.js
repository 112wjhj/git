/**
 * 云函数：创建订单 + 生成虚拟支付签名（微信官方 虚拟支付-道具直购）
 * ─────────────────────────────
 * 输入：{ code, productId, bankId }
 *   code      小程序端 wx.login 的 code（换取 session_key 用于生成 signature）
 *   productId vip_monthly | unlock_bank
 *   bankId    unlock_bank（词库永久解锁）必传
 *
 * 输出：
 *   成功 { ok:true, offerId, signData, paySig, signature, outTradeNo }
 *   失败 { ok:false, error }
 *
 * ★ 签名算法（官方规范）：
 *   signData  = 下单参数 JSON 字符串（字段顺序固定，勿调整）
 *   paySig    = HMAC-SHA256(appKey, 'requestVirtualPayment&' + signData)  hex
 *   signature = HMAC-SHA256(session_key, signData)                        hex
 * ★ appKey 按环境选择：env=0 现网 key / env=1 沙箱 key
 * ★ 本函数只创建订单（status='pending'），权益发放由 payCallback 回调完成
 * ★ offerId / appKey 为服务端代码，不下发客户端
 */
const https = require('https')
const crypto = require('crypto')
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const ORDER_COL = 'orders'

// 商品价格表（单位：分）
const PRICE_TABLE = {
  vip_monthly: { id: 'vip_monthly', fee: 990,  days: 30 }, // 月卡 ¥9.9 / 30 天
  vip_quarterly: { id: 'vip_quarterly', fee: 2490, days: 90 }, // 季卡 ¥24.9 / 90 天
  unlock_bank: { id: 'unlock_bank', fee: 1800, days: 0 }   // 词库永久解锁 ¥18
}

// 小程序凭据（服务端代码，不下发客户端）
// ★ 修复：密钥不再硬编码进源码，改为从 config.js / 环境变量读取（config.js 已加入 .gitignore，切勿提交）
let _secretCfg = {}
try { _secretCfg = require('./config') } catch (e) { _secretCfg = {} }
const APPID = _secretCfg.APPID || process.env.APPID || ''
const APPSECRET = _secretCfg.APPSECRET || process.env.APPSECRET || ''

// 虚拟支付商户配置（服务端代码，不下发客户端）
const OFFER_ID = _secretCfg.OFFER_ID || process.env.OFFER_ID || ''
const APP_KEYS = _secretCfg.APP_KEYS || {
  0: process.env.APP_KEY_PROD || '', // 现网
  1: process.env.APP_KEY_SANDBOX || '' // 沙箱
}

/**
 * 用 code 换取 session_key（HTTP 直调微信标准接口，替代 cloud.openapi 云调用）
 * @param {string} code wx.login 返回的临时登录凭证
 * @returns {Promise<{openid: string, session_key: string, unionid?: string}>}
 */
function code2Session(code) {
  return new Promise((resolve, reject) => {
    const url = 'https://api.weixin.qq.com/sns/jscode2session?appid=' + APPID +
      '&secret=' + APPSECRET +
      '&js_code=' + encodeURIComponent(code) +
      '&grant_type=authorization_code'
    const req = https.get(url, (res) => {
      let body = ''
      res.on('data', (chunk) => { body += chunk })
      res.on('end', () => {
        try {
          const json = JSON.parse(body)
          if (json.errcode) {
            reject(new Error(json.errmsg || ('errcode: ' + json.errcode)))
            return
          }
          resolve(json)
        } catch (e) {
          reject(new Error('响应解析失败: ' + e.message))
        }
      })
    })
    req.setTimeout(10000, () => {
      req.destroy(new Error('code2Session 请求超时'))
    })
    req.on('error', (e) => { reject(e) })
  })
}

exports.main = async function (event, context) {
  try {
    const openid = cloud.getWXContext().OPENID
    if (!openid) return { ok: false, error: '无 openid' }

    const productId = event.productId
    const bankId = event.bankId || ''
    const product = PRICE_TABLE[productId]
    if (!product) return { ok: false, error: '未知产品: ' + productId }
    if (productId === 'unlock_bank' && !bankId) {
      return { ok: false, error: '词库解锁需提供 bankId' }
    }
    if (!event.code) return { ok: false, error: '缺少 code' }

    // 1. code 换 session_key
    let sessionKey = ''
    try {
      const sessionRes = await code2Session(event.code)
      sessionKey = sessionRes.session_key
    } catch (e) {
      console.warn('[createOrder] code2Session 失败:', e.message)
      return { ok: false, error: '登录态失效，请重试' }
    }
    if (!sessionKey) return { ok: false, error: '登录态失效，请重试' }

    // 2. 生成订单号：QB + 时间戳 + 4位随机数（共 19 位，满足 8-32 字符）
    const outTradeNo = 'QB' + Date.now() + String(Math.floor(Math.random() * 10000)).padStart(4, '0')

    // 3. 环境：env=0 现网（正式版），env=1 沙箱（开发/体验版）
    //    用前端传入的 event.envVersion 判断（wx.getAccountInfoSync 才返回真实版本，
    //    云端上下文拿到的 ENV 是云环境ID，永远不等于 'release'，会导致永远走沙箱）
    const env = (event.envVersion === 'release') ? 0 : 1

    // 4. 构造签名串（字段顺序固定，勿调整）
    const signData = {
      offerId: OFFER_ID,
      buyQuantity: 1,
      env: env,
      currencyType: 'CNY',
      productId: productId,
      goodsPrice: product.fee,
      outTradeNo: outTradeNo,
      attach: JSON.stringify({ productId: productId, bankId: bankId })
    }
    const signDataStr = JSON.stringify(signData)

    // 5. 计算签名
    const appKey = APP_KEYS[env]
    const paySig = crypto.createHmac('sha256', appKey)
      .update('requestVirtualPayment&' + signDataStr).digest('hex')
    const signature = crypto.createHmac('sha256', sessionKey)
      .update(signDataStr).digest('hex')

    // 6. 落库订单（pending，等待微信支付回调发货）
    try { await db.createCollection(ORDER_COL) } catch (e) { /* 已存在则忽略 */ }
    await db.collection(ORDER_COL).doc(outTradeNo).set({
      data: {
        outTradeNo: outTradeNo,
        openid: openid,
        productId: productId,
        bankId: bankId,
        fee: product.fee,
        env: env,
        status: 'pending',
        createdAt: db.serverDate(),
        updatedAt: db.serverDate()
      }
    })

    console.log('[createOrder] 下单成功 | outTradeNo:', outTradeNo,
      '| product:', productId, '| fee:', product.fee, '| env:', env)

    return {
      ok: true,
      offerId: OFFER_ID,
      signData: signDataStr,
      paySig: paySig,
      signature: signature,
      outTradeNo: outTradeNo
    }
  } catch (e) {
    console.error('[createOrder] 异常:', e.message)
    return { ok: false, error: '下单失败，请重试' }
  }
}
