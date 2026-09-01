/**
 * ★ 夜间模式 · 主题管理工具
 * ────────────────────────────────────────
 * 存储 key: themeMode，取值 'light' | 'dark'（默认 'light'）
 * 全局重写 Page 时在每个页面 onShow 自动调用 applyTo()，
 * 将 themeClass 同步到根节点 <view class="page {{themeClass}}">。
 * 同时驱动原生导航栏 / 页面背景色，保证平板两侧与弹动时不撕裂。
 */
const STORAGE_KEY = 'themeMode'

/* 与 theme.wxss 中 --color-bg 保持一致，用于原生页面背景 */
const BG_LIGHT = '#F3F4F8'
const BG_DARK = '#1A1B21'
const BAR_LIGHT = '#FFFFFF'
const BAR_DARK = '#26272F'

function getMode() {
  try {
    return wx.getStorageSync(STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch (e) {
    return 'light'
  }
}

function setMode(mode) {
  const value = mode === 'dark' ? 'dark' : 'light'
  try { wx.setStorageSync(STORAGE_KEY, value) } catch (e) {}
  const app = getApp()
  if (app && app.globalData) app.globalData.themeMode = value
  return value
}

function resolveClass(mode) {
  return mode === 'dark' ? 'theme-dark' : ''
}

/* 应用到页面实例：根节点 class + 原生导航栏 + 页面背景色 */
function applyTo(page) {
  if (!page || typeof page.setData !== 'function') return
  const mode = getMode()
  const isDark = mode === 'dark'
  page.setData({ themeClass: isDark ? 'theme-dark' : '' })

  try {
    wx.setNavigationBarColor({
      frontColor: isDark ? '#FFFFFF' : '#000000',
      backgroundColor: isDark ? BAR_DARK : BAR_LIGHT,
      animation: { duration: 200, timingFunc: 'easeIn' }
    })
  } catch (e) {}

  try {
    wx.setBackgroundColor({
      backgroundColor: isDark ? BG_DARK : BG_LIGHT,
      backgroundColorTop: isDark ? BG_DARK : BG_LIGHT,
      backgroundColorBottom: isDark ? BG_DARK : BG_LIGHT
    })
  } catch (e) {}
}

/* 切换主题后，立即刷新当前栈顶页面（设置页调用） */
function refreshCurrent() {
  try {
    const pages = getCurrentPages()
    const top = pages[pages.length - 1]
    if (top) applyTo(top)
    // ★ getTabBar 是 Page 实例方法（App 实例没有），从栈顶页面取；
    //   自定义 tabBar 组件自身也有 pageLifetimes.show 兜底刷新
    if (top && typeof top.getTabBar === 'function') {
      const bar = top.getTabBar()
      if (bar && typeof bar.onThemeChange === 'function') bar.onThemeChange(getMode())
    }
  } catch (e) {}
}

module.exports = {
  STORAGE_KEY,
  getMode,
  setMode,
  resolveClass,
  applyTo,
  refreshCurrent
}