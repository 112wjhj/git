/**
 * 触感反馈封装（P0 质感层）
 * ─────────────────────────────
 * ★ wx.vibrateShort 的静默安全封装：设备不支持时静默失败，绝不打扰主流程。
 *
 * ★ 平台差异（官方文档 + 实测共识）：
 *   - iOS：Taptic 引擎对 type（heavy/medium/light）分级清晰，手感细腻，完整使用三档。
 *   - Android：type 分级大多被 ROM 忽略，无论传什么都表现为同一种全强度短震（15ms），
 *     且实际强度还受系统"触摸震动"设置影响。因此安卓统一请求 'light'——
 *     支持分级的机型会更轻，不支持的无变化，是能做的最保守请求。
 *   - 开发者工具模拟器 / PC 端：没有振动硬件，直接跳过（模拟器映射的震动不代表真机）。
 *
 * ★ 语义约定（全项目统一，勿混用）：
 *   light  记得了/推进（答对）
 *   medium 没印象/答错
 *   heavy  完成一遍/打卡达成
 *
 * ★ 校准原则：以 iOS 真机 + 主流安卓真机为准，模拟器只看功能不调手感。
 */

var _platform = ''
try {
  var di = wx.getDeviceInfo ? wx.getDeviceInfo() : wx.getSystemInfoSync()
  _platform = di.platform || ''
} catch (e) {}

var _enabled = true

/** 模拟器 / PC 端无振动硬件，全部跳过 */
var _noop = (_platform === 'devtools' || _platform === 'windows' || _platform === 'mac')

function _vibrate(type) {
  if (_noop || !_enabled) return
  try {
    wx.vibrateShort({ type: type, fail: function () {} })
  } catch (e) {}
}

function light() { _vibrate('light') }

function medium() {
  // Android 强度分级不可靠 → 统一请求最轻档
  _vibrate(_platform === 'android' ? 'light' : 'medium')
}

function heavy() {
  _vibrate(_platform === 'android' ? 'light' : 'heavy')
}

/** 全局开关（后续可暴露为设置项，默认开） */
function setEnabled(v) { _enabled = !!v }

module.exports = { light: light, medium: medium, heavy: heavy, setEnabled: setEnabled }
