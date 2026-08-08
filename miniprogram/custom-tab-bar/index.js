/**
 * 自定义 TabBar 组件
 * ─────────────────────────────
 * 1. 默认显示（visible=true），仅在非 tabBar 页面隐藏
 * 2. 平板（屏幕宽度 ≥ 768px）自动放大图标/文字
 * 3. 手机端保持原生尺寸观感
 * 4. ★ 计算并共享 tabBar 总高度到 app.globalData.tabBarHeight（px），
 *      供 tabBar 页面设置 padding-bottom 避免底部内容被遮挡
 *
 * ★ 设计要点：visible 默认 true（容错设计）。
 *   若路由检测失败、组件延迟加载、生命周期时序异常，
 *   TabBar 宁可多显示也不消失，避免用户完全无法导航。
 */
// ★ TabBar 图标（base64 内嵌，规避 iOS PNG 文件渲染/缓存问题）
const tabIcons = require('./icons-data')

Component({
  data: {
    selected: 0,
    isTablet: false,
    themeClass: '',
    // ★ 默认显示，仅非 tabBar 页面才隐藏（容错优先）
    visible: true,
    list: [
      { pagePath: '/pages/index/index', text: '首页', icon: tabIcons.home.inactive, iconActive: tabIcons.home.active, dot: false },
      { pagePath: '/pages/ai-reader/ai-reader', text: 'AI短文', icon: tabIcons.article.inactive, iconActive: tabIcons.article.active, dot: false },
      { pagePath: '/pages/profile/profile', text: '成长足迹', icon: tabIcons.sprout.inactive, iconActive: tabIcons.sprout.active, dot: false }
    ]
  },

  lifetimes: {
    attached() {
      this.detectDevice()
      // ★ 不在 attached 中调用 updateVisibility()
      // attached 触发时 getCurrentPages() 可能尚未更新（页面栈仍包含上一个页面），
      // 若上一个页面是非 tabBar 页面（study/review），isTab 会错误地为 false，
      // 导致 visible 被设为 false，TabBar 消失。
      // visible 默认 true，TabBar 组件只在 tabBar 页面存在（微信自动注入），无需在此检查。
    }
  },

  pageLifetimes: {
    show() {
      this.detectDevice()
      this.syncTheme()
      this.updateVisibility()
    }
  },

  methods: {
    /**
     * 仅在非 tabBar 页面隐藏 TabBar
     */
    updateVisibility() {
      const pages = getCurrentPages()
      if (!pages || pages.length === 0) {
        if (!this.data.visible) this.setData({ visible: true })
        return
      }

      // ★ 容错：去掉前导 /，统一格式（部分版本 route 可能带前导斜杠）
      const route = (pages[pages.length - 1].route || '').replace(/^\//, '')
      const tabRoutes = ['pages/index/index', 'pages/ai-reader/ai-reader', 'pages/profile/profile']
      const isTab = tabRoutes.some(r => route === r)

      // ★ 只在状态变化时才 setData，避免不必要的重新渲染导致 TabBar 闪烁/消失
      if (this.data.visible !== isTab) {
        this.setData({ visible: isTab })
      }

      // ★ 检查 AI 短文新消息红点
      try {
        var hasNew = wx.getStorageSync('qb_ai_article_new')
        var list = this.data.list.slice()
        list[1].dot = !!hasNew
        this.setData({ list: list })
      } catch (e) {}
    },

    /**
     * ★ 设备检测 + 计算 TabBar 实际总高度（px）写入全局数据
     *
     * 页面需要根据 tabBar 总高度设置 padding-bottom，
     * 避免内容被遮挡。高度 = 栏高(rpx→px换算) + 底部安全区。
     */
    detectDevice() {
      try {
        const info = wx.getSystemInfoSync()
        const { windowWidth, screenHeight, safeArea, platform } = info

        const isTablet = windowWidth >= 768
        if (isTablet !== this.data.isTablet) {
          this.setData({ isTablet })
        }

        // ★ 计算 TabBar 总高度（px），写入 app.globalData
        // 栏高：手机 100rpx、平板 120rpx（与 WXSS 保持一致）
        const barRpx = isTablet ? 120 : 100
        // rpx → px：1rpx = windowWidth / 750 px
        const barPx = barRpx * (windowWidth / 750)
        // 底部安全区（刘海屏额外高度）
        const safeBottom = screenHeight - safeArea.bottom
        const totalHeight = Math.round(barPx + safeBottom)

        const app = getApp()
        app.globalData.tabBarHeight = totalHeight

        console.log('[custom-tab-bar]', platform, 'w:', windowWidth, 'tablet:', isTablet,
          'barH:', totalHeight, 'px (bar:', barPx.toFixed(1), '+ safe:', safeBottom, ')',
          'visible:', this.data.visible)
      } catch (e) {
        console.warn('[custom-tab-bar] detectDevice error:', e)
      }
    },

    switchTab(e) {
      const { index, path } = e.currentTarget.dataset
      if (this.data.selected === index) return
      this.setData({ selected: index })
      wx.switchTab({ url: path })
    },

    /* ★ 夜间模式：同步主题到 tabBar 根节点（组件不经全局 Page 重写，需自行管理） */
    syncTheme() {
      let mode = 'light'
      try { if (wx.getStorageSync('themeMode') === 'dark') mode = 'dark' } catch (e) {}
      const tc = mode === 'dark' ? 'theme-dark' : ''
      if (this.data.themeClass !== tc) this.setData({ themeClass: tc })
    },

    /* 主题切换时由 utils/theme.refreshCurrent() 回调刷新 */
    onThemeChange(mode) {
      const tc = mode === 'dark' ? 'theme-dark' : ''
      if (this.data.themeClass !== tc) this.setData({ themeClass: tc })
    }
  }
})
