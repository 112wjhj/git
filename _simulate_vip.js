// ★ 模拟 membershipService.hasBankUnlock / canAccess 逻辑，验证词库解锁会员场景
//   无法直接 require 小程序代码（依赖 wx），这里复刻核心逻辑

function hasBankUnlock(bankId, bankUnlocks) {
  if (!bankId) return false
  if (!bankUnlocks) return false
  var effectiveId = bankId
  if (effectiveId.indexOf('marked_') === 0) {
    effectiveId = effectiveId.substring(7)
  }
  return !!(bankUnlocks[effectiveId])
}

function canAccess(feature, bankId, level, expireAt, bankUnlocks) {
  // 全局会员
  if (level === 'lifetime') return { ok: true, reason: 'lifetime' }
  if (level === 'monthly' && expireAt > Date.now()) return { ok: true, reason: 'monthly' }
  // 词库解锁
  if (bankId && hasBankUnlock(bankId, bankUnlocks)) return { ok: true, reason: 'bank' }
  return { ok: false, reason: 'paywall' }
}

console.log('===== 场景测试：词库解锁会员（level=free, 但 bankUnlocks.liuxiaoyan=true） =====')
console.log('1. 学习 liuxiaoyan 词库 → 判断 wordDetailAi:',
  JSON.stringify(canAccess('wordDetailAi', 'liuxiaoyan', 'free', 0, { liuxiaoyan: true })))

console.log('2. 学习 liuxiaoyan 词库，但解锁的是 cet4 → 判断:',
  JSON.stringify(canAccess('wordDetailAi', 'liuxiaoyan', 'free', 0, { cet4: true })))

console.log('3. 学习 cet4 词库，解锁 cet4 → 判断:',
  JSON.stringify(canAccess('wordDetailAi', 'cet4', 'free', 0, { cet4: true })))

console.log('4. 月卡会员（level=monthly）→ 判断:',
  JSON.stringify(canAccess('wordDetailAi', 'liuxiaoyan', 'monthly', Date.now() + 86400000, {})))

console.log('5. bankId 为空 → 判断:',
  JSON.stringify(canAccess('wordDetailAi', '', 'free', 0, { liuxiaoyan: true })))

console.log('6. 学习标记词本 marked_liuxiaoyan，解锁 liuxiaoyan → 判断:',
  JSON.stringify(canAccess('wordDetailAi', 'marked_liuxiaoyan', 'free', 0, { liuxiaoyan: true })))
