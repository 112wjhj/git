/**
 * TabBar 底部留白工具
 * ─────────────────────
 * 所有 tabBar 页面通过此函数获取自定义 TabBar 的实际总高度（px），
 * 用于设置页面的 padding-bottom，避免底部内容被遮挡。
 *
 * 高度值由 custom-tab-bar 组件在 detectDevice() 中计算并写入
 * app.globalData.tabBarHeight，已包含栏高 + 底部安全区。
 */

/** 获取 TabBar 总高度（px），带默认兜底值 */
function getTabBarPad() {
  const app = getApp()
  // 手机 100rpx@375w ≈ 50px，加一点安全区余量 ≈ 60px
  return app.globalData.tabBarHeight || 60
}

module.exports = { getTabBarPad }
