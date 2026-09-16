/**
 * AI 语境短文生成工具页
 * ─────────────────────────────
 * ★ 独立 TabBar 页面（第 4 个 Tab），用户主动选词生成 AI 短文
 *
 * ★ 免费/付费逻辑：
 *   免费用户：仅"最近学习"Tab + 固定 20 词 + 1 篇免费额度
 *   付费会员：4 个 Tab 全解锁 + 20-100 词 + 无限生成
 *
 * ★ 数据来源：dataManager 遍历所有词库的 qb_progress_* + qb_bank_*
 *   收集 stage >= 1 的已学单词，按 Tab 筛选后调用云函数生成
 */
var dataManager = require('../../services/dataManager')
var membershipService = require('../../services/membershipService')
var aiArticleService = require('../../services/aiArticleService')
var { getTabBarPad } = require('../../utils/tabBarPad')
var shareImageManager = require('../../utils/shareImageManager')
var ttsService = require('../../services/ttsService')
var lifeStories = require('../../utils/lifeStories')

Page({
  data: {
    // ===== 状态区 =====
    masteredCount: 0,
    totalLearned: 0,
    isPro: false,
    canGenerate: false,
    isGenreVip: false,
    selectedMarvelRole: 'auto',   // ★ 漫威风格选中角色（auto=智能匹配）
    showMarvelRoles: false,        // ★ 漫威风格时展开角色选择器
    marvelRoles: [],                // ★ 漫威角色列表（onLoad 从 service 注入）
    todayGenre: null,
    // ===== 选词（今日所学单词展示 + 跳转独立页面） =====
    selectedMap: {},               // { word: true }
    selectedCount: 0,
    todayWords: [],                // 今日所学单词（倒序，含 word + firstStudyAt）
    poolWords: [],                 // ★ 装饰词池（8 个中等长度词 + 散落布局坐标，不参与选择）
    poolHeight: 0,                 // ★ 词池容器高度（rpx，按散落布局算出来）
    currentBankId: '',             // 当前词库ID（paywall 词库解锁用）

    // ===== 风格选择 =====
    genres: [],
    selectedGenre: 'biling',    // 'biling' = 笔灵自动匹配, 或具体 genreKey = 手动选择
    expandedGroup: '',          // ★ 故事星球分组展开状态：'' = 收起，'story' = 展开
    selectedGroupKey: '',       // ★ 当前选中的风格若属于某分组，则记录分组 key（用于分组卡片高亮）
    selectorItems: [],          // ★ 选择器渲染项：分组(group) + 平铺风格(genre)
    storySubs: [],              // ★ 故事星球面板内的子风格（图标网格）
    autoGenreMatch: null,       // 智能匹配结果
    showGenreMatch: false,
    showBilingDetail: false,
    showGrammarList: false,     // 句型列表折叠
    showTenseList: false,       // 时态列表折叠
    lifeStory: null,            // ★ 人生体验：当前推荐的身份（选 life 风格时随机生成）

    // ===== 语法句型选择（付费） =====
    grammarOptions: [
      { key: 'relative', label: '定语从句', example: 'The book that I bought...' },
      { key: 'adverbial', label: '状语从句', example: 'Although it was raining...' },
      { key: 'passive', label: '被动语态', example: 'The letter was written by...' },
      { key: 'subjunctive', label: '虚拟语气', example: 'If I were you, I would...' },
      { key: 'inversion', label: '倒装句', example: 'Never have I seen...' },
      { key: 'emphatic', label: '强调句', example: 'It was him who broke...' },
      { key: 'nonfinite', label: '非谓语动词', example: 'Walking home, she noticed...' },
      { key: 'noun_clause', label: '名词性从句', example: 'What he said surprised me.' },
      { key: 'parallel', label: '并列结构', example: 'She likes reading, writing, and singing.' },
      { key: 'rhetorical', label: '修辞问句', example: 'Who could have known?' }
    ],
    tenseOptions: [
      { key: 'present_simple', label: '一般现在时', example: 'She works every day.' },
      { key: 'past_simple', label: '一般过去时', example: 'He walked home yesterday.' },
      { key: 'present_perfect', label: '现在完成时', example: 'I have finished my work.' },
      { key: 'past_perfect', label: '过去完成时', example: 'She had left before I arrived.' },
      { key: 'present_continuous', label: '现在进行时', example: 'They are watching TV now.' },
      { key: 'future_simple', label: '一般将来时', example: 'I will call you tomorrow.' },
      { key: 'active_voice', label: '主动语态为主', example: 'The cat chased the mouse.' },
      { key: 'passive_voice', label: '被动语态为主', example: 'The mouse was chased by the cat.' }
    ],
    selectedGrammar: {},        // { key: true }
    selectedGrammarCount: 0,
    showGrammarPanel: false,    // 语法面板折叠状态
    grammarHighlights: [],      // 生成返回的语法高亮数据
    grammarMissing: [],         // 未使用的语法列表

    // ===== 生成 =====
    generating: false,
    genStage: '',                 // ★ 生成等待浮层的阶段文案（构思→打磨→润色→完成）

    // ===== 文章展示 =====
    article: null,
    articleCollapsed: false,   // ★ 文章收起/展开（换文章时不用下拉很远）
    articleGenre: null,
    showArticle: false,
    usedWordCount: 0,
    showStats: false,
    isFavorited: false,
    paragraphs: [],
    // ★ 全屏阅读器（漫威英雄风格专属，按角色主题化）
    fullscreenReader: false,

    fsParagraphs: [],   // 全屏阅读正文（简化版段落）
    fsTitle: '',
    fsTheme: 'marvel',   // ★ 全屏阅读主题（漫威英雄）
    fsTopTitle: '漫威英雄',
    fsSubTitle: '',
    fsRoleTheme: null,   // ★ 角色主题色 {bgTop,bgBottom}（canvas 背景用）
    fsGolden: '',
    fsGoldenZh: '',
    fsStatusBarH: 0,    // 状态栏高度（刘海屏适配）
    fsTopPadding: 105,  // 卡片顶部 padding（px），避免标题被顶栏盖住
    fsFontSize: 14,     // ★ 正文自适应字号（px）
    fsLineH: 24,        // ★ 正文自适应行高（px）
    fsCanvasW: 375,     // 截图 canvas 宽（px，打开时按屏幕更新）
    fsCanvasH: 667,     // 截图 canvas 高（px，打开时按屏幕更新）
    // ★ 长按截图预览弹层
    fsPreviewShow: false,  // 预览弹层是否显示
    fsPreviewPath: '',     // 预览图路径
    fsPreviewFailed: false,// 截图失败（弹层保留，显示失败提示+退出）

    fsCapturing: false,    // ★ 截图 canvas 是否在绘制中（绘制完立即移除，防止真机 opacity:0 失效全屏显示）

    // ===== 智能筛词结果确认弹窗 =====
    showSmartPick: false,   // 是否展示"智能筛出的重点词"列表（用户确认后再生成）
    smartPickList: [],      // 筛出的词列表 [{word, meaning}]

    // ===== 历史 =====
    history: [],
    displayHistory: [],
    historyExpanded: false,
    hiddenHistoryCount: 0,
    favoriteCount: 0,   // ★ 改进11：收藏数量（历史区显示入口条件）

    // ===== 付费弹窗 =====
    showPaywall: false,

    // ===== ★ 热点主题（蜘蛛侠）分享解锁弹窗（每日免费1次 + 严格分享验证） =====
    showQunidaoShare: false,    // 分享解锁弹窗
    qunidaoSharing: false,      // 验证中
    qdShareIcon: '🕷️',
    qdShareTitle: '蜘蛛侠',
    qdShareDesc: '',
    // ★ 长按分享提示（截图分享到群 → 解锁额度）
    showShareHint: false,

    // ===== 成就系统 =====
    achievementInfo: null,
    showStreakGift: false,
    streakGiftCoupon: null,

    // ===== TabBar =====
    tabBarPad: 80,

    // ===== ★ 单词释义浮动弹窗 =====
    wordPopup: { show: false, word: '', meaning: '', phonetic: '', top: 0, left: 0 },
    // ★ 标亮模式
    highlightMode: false,
    highlightedWords: {}
  },

  // 页面级私有变量（不放 data，不触发渲染）
  _allLearnedWords: [],
  _meaningMap: {},
  // ★ 分享解锁模式：'daily'=普通免费额度（清 qb_article_daily_）| 'hot'=热点蜘蛛侠额度（清 qb_hot_daily_）
  _shareUnlockMode: '',

  onLoad(options) {
    // ★ 复制全文按钮：仅开发版/体验版开放（正式版隐藏）——运营用，把生成的短文复制到公众号
    var canCopyArticle = false
    try { canCopyArticle = wx.getAccountInfoSync().miniProgram.envVersion !== 'release' } catch (e) {}
    this.setData({ canCopyArticle: canCopyArticle })
    var genres = aiArticleService.getAllGenres()
    var todayGenre = aiArticleService.getTodayGenre()
    var marvelRoles = aiArticleService.MARVEL_ROLES || []
    // ★ 构建选择器：故事星球 / 漫威英雄 / 人生体验 三个分组都做成「点击展开图标面板」，
    //    仅 kaoyan/ielts 会员风格平铺
    var groupsRaw = aiArticleService.getGenreGroups()
    var groupedGenres = {}
    groupsRaw.forEach(function (g) {
      if (g.type === 'genre') {
        g.subs.forEach(function (s) { groupedGenres[s.key] = true })
      } else {
        // marvel / life：整组即一个 genre，从平铺列表移除
        groupedGenres[g.key] = true
      }
    })
    var ungrouped = genres.filter(function (g) { return !groupedGenres[g.key] })
    var selectorItems = []
    groupsRaw.forEach(function (g) { selectorItems.push({ key: 'group:' + g.key, type: 'group', group: g }) })
    ungrouped.forEach(function (g) { selectorItems.push({ key: 'genre:' + g.key, type: 'genre', genre: g }) })
    // 当前已选风格若属于某分组，则高亮对应分组卡片
    var storyGroup = groupsRaw.filter(function (g) { return g.key === 'story' })[0] || null
    var marvelGroup = groupsRaw.filter(function (g) { return g.key === 'marvel' })[0] || null
    var lifeGroup = groupsRaw.filter(function (g) { return g.key === 'life' })[0] || null
    var sel = this.data.selectedGenre
    var initGroupKey = ''
    if (storyGroup && storyGroup.subs.some(function (s) { return s.key === sel })) initGroupKey = 'story'
    else if (sel === 'marvel') initGroupKey = 'marvel'
    else if (sel === 'life') initGroupKey = 'life'
    this.setData({
      genres: genres,
      todayGenre: todayGenre,
      marvelRoles: marvelRoles,
      selectorItems: selectorItems,
      storySubs: storyGroup ? storyGroup.subs : [],
      marvelSubs: marvelGroup ? marvelGroup.subs : [],
      lifeSubs: lifeGroup ? lifeGroup.subs : [],
      selectedGroupKey: initGroupKey
    })

    // ★ 严格分享验证：从群卡片点回（冷启动）会带 shareTicket
    //   → getShareInfo 解密 → 云函数 verifyShare 验证通过才解锁（点分享按钮本身不会解锁）
    if (options && options.shareTicket) {
      this._verifyQunidaoShare(options.shareTicket)
    }

    // ★ 改进11：从「我的收藏」进入 → 加载收藏的短文
    if (options && options.openFavorite === '1') {
      var favItem = null
      try { favItem = (getApp().globalData && getApp().globalData._favoriteToOpen) || null } catch (e) {}
      if (favItem) {
        try { delete getApp().globalData._favoriteToOpen } catch (e) {}
        var selfF = this
        setTimeout(function () { selfF._openFavoriteArticle(favItem) }, 100)
        return  // 跳过 _initData（收藏回看不进生成流程）
      }
    }

    // ★ 延迟初始化：让 onLoad 立即返回，不阻塞 Tab 切换
    var self = this
    setTimeout(function () { self._initData() }, 0)
  },

  /** ★ 热启动场景：小程序已在后台，从群卡片点回走 onShow 而非 onLoad，同样处理 shareTicket */
  onShow(options) {
    // ★ 热启动：从群卡片点回，处理 shareTicket（分享解锁验证）
    if (options && options.shareTicket) {
      this._verifyQunidaoShare(options.shareTicket)
    }
    // 同步自定义 TabBar 选中态（第 4 个 Tab，索引 3）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 })
    }
    this.setData({ tabBarPad: getTabBarPad() })
    // ★ 选词状态自愈：页面实例被重建后（重编译/系统回收），实例缓存和 selectedMap 会丢失，
    //   但用户并没有主动清空选词 → 从 Storage 恢复，避免"选了 22 词却提示至少需要 3 个单词"
    if (!this.data.selectedCount && (!this._selectedWordsCache || this._selectedWordsCache.length === 0)) {
      try {
        var storedPicked = wx.getStorageSync('qb_ai_selected_words')
        if (storedPicked && Array.isArray(storedPicked) && storedPicked.length > 0) {
          var restoreMap = {}
          for (var si = 0; si < storedPicked.length; si++) restoreMap[storedPicked[si]] = true
          this._selectedWordsCache = storedPicked.slice()
          this.setData({ selectedMap: restoreMap, selectedCount: storedPicked.length })
          console.log('[ai-reader] onShow 自愈 | 从 Storage 恢复选词:', storedPicked.length, '词')
        }
      } catch (e) {}
    }
    // ★ 检测是否有外部传入的待勾选单词（来自单词详解弹窗"生成短文"按钮）
    var app = getApp()
    if (app.globalData.pendingAiWordList && app.globalData.pendingAiWordList.length > 0) {
      var pendingList = app.globalData.pendingAiWordList
      app.globalData.pendingAiWordList = null
      this._autoSelectWords(pendingList)
    }
    // ★ 清除新短文标记（用户已进入AI短文页）
    try { wx.removeStorageSync('qb_ai_article_new') } catch (e) {}
    // ★ 【沉没成本促单】连续打卡礼包检查
    this._checkStreakGift()
    // ★ 刷新免费按钮状态（跨天/解锁后额度变化）
    this._refreshFreeButtonState()
  },

  /** ★ 严格分享验证：shareTicket → getShareInfo → 云函数解密 → 解锁 */
  _verifyQunidaoShare(shareTicket) {
    var self = this
    wx.showLoading({ title: '验证分享...', mask: true })
    wx.getShareInfo({
      shareTicket: shareTicket,
      success: function (res) {
        if (!res.encryptedData || !res.iv) {
          wx.hideLoading()
          wx.showToast({ title: '验证失败，请重新分享', icon: 'none' })
          return
        }
        wx.cloud.callFunction({
          name: 'unlockContent',
          data: { action: 'verifyShare', encryptedData: res.encryptedData, iv: res.iv }
        }).then(function (r) {
          wx.hideLoading()
          var result = r && r.result
          if (result && result.ok && result.verified) {
            // ★ 解锁成功（分享到群 + 从群卡片点回，云端解密 openGId 验证通过才算完成分享）：
            //   按解锁模式清掉对应额度标记，允许再生成 1 篇
            var today = new Date()
            var todayStr = today.getFullYear() + '-' + (today.getMonth() + 1) + '-' + today.getDate()
            try {
              // ★ 修复（审计 AI短文域一般8）：冷启动（从群卡片点回，页面实例重建）时
              //   _shareUnlockMode 为空串会走 else 只清热点 key，导致"解锁无效"。
              //   稳妥做法：daily 模式清 daily，其余情况（含模式未知）两个 key 都清，保证解锁一定生效
              if (self._shareUnlockMode === 'daily') {
                wx.setStorageSync('qb_article_daily_' + todayStr, 0)
              } else {
                wx.setStorageSync('qb_hot_daily_' + todayStr, 0)
                wx.setStorageSync('qb_qunidao_daily_' + todayStr, 0)  // 兼容旧 key
                // ★ 模式未知（冷启动）时也清 daily，避免"解锁了热点但文章额度还是 0"的假失败
                if (!self._shareUnlockMode) {
                  wx.setStorageSync('qb_article_daily_' + todayStr, 0)
                }
              }
            } catch (e) {}
            wx.showModal({
              title: '✅ 分享验证成功',
              content: '感谢分享！已解锁 1 次生成额度，现在可以继续生成啦',
              confirmText: '继续生成',
              cancelText: '稍后',
              success: function (m) {
                if (m.confirm) {
                  self.onGenerate()
                }
              }
            })
          } else {
            var tip = (result && result.error) || '验证失败'
            wx.showModal({
              title: '未能解锁',
              content: tip + '\n请确认：1) 分享到微信群 2) 从群里的卡片点回小程序',
              showCancel: false
            })
          }
        }).catch(function () {
          wx.hideLoading()
          wx.showToast({ title: '验证失败，请重试', icon: 'none' })
        })
      },
      fail: function () {
        wx.hideLoading()
        wx.showToast({ title: '获取分享信息失败', icon: 'none' })
      }
    })
  },


  onUnload() {
    this._stopReadAloud()
    // ★ 释放大数组，防止内存泄漏
    this._allLearnedWords = null
    this._filteredWords = null
    this._allConfusableSections = null
    this._meaningMap = null
  },

  // ===== 数据初始化 =====

  // ===== ★ 全屏阅读器（"蜘蛛侠"风格专属） =====
  _openFullscreenReader(prepared, genre, roleKey) {
    if (!prepared || !prepared.paragraphs) return
    var self = this
    // ★ 主题化：漫威英雄 → 按所选角色换主题（背景渐变 + 标题）；其他 → 默认深色
    //   角色主题色定义在前端 aiArticleService.MARVEL_ROLES（theme.bgTop/bgBottom）
    var fsTheme = 'marvel'
    var fsTopTitle = '漫威英雄'
    var fsSubTitle = '—— 超级英雄的原创故事 ——'
    var roleTheme = null
    var roleLabel = ''
    if (genre && genre.key === 'marvel') {
      try {
        var roles = aiArticleService.MARVEL_ROLES || []
        var rk = roleKey || ''
        for (var ri = 0; ri < roles.length; ri++) {
          if (roles[ri].key === rk || (rk === 'auto' && roles[ri].key === 'auto')) {
            if (roles[ri].key !== 'auto') {
              roleTheme = roles[ri].theme || null
              roleLabel = roles[ri].label || ''
            }
            break
          }
        }
      } catch (e) {}
      if (roleLabel) {
        fsTopTitle = roleLabel
        fsSubTitle = '—— 你成为 ' + roleLabel + ' 的原创故事 ——'
      }
    }
    // ★ 打开全屏阅读器时，关闭可能残留的海报弹层 + 重置预览弹层
    //   （用户反馈：长按时出现"半屏海报"——那是之前点"炫耀一下"没关，被误当成截图）
    this.setData({ posterShow: false, fsPreviewShow: false, fsPreviewPath: '' })
    // 1. 正文：单词带空格拼接 + 保留中文译文
    var fsParas = prepared.paragraphs.map(function (p) {
      var txt = ''
      if (p.words && p.words.length > 0) {
        txt = p.words.map(function (w) {
          return (w.text || '') + (w.space || ' ')
        }).join('').trim()
      }
      return {
        en: txt,
        zh: p.zh || '',
        showZh: false
      }
    }).filter(function (t) { return t.en })

    // 2. 状态栏高度（适配刘海屏）
    var statusBarH = 0
    var winW = 375, winH = 667
    try {
      var sys = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      statusBarH = sys.statusBarHeight || 0
      winW = sys.windowWidth || 375
      winH = sys.windowHeight || 667
    } catch (e) {}
    // ★ topbar 总高 = 状态栏 + 关闭按钮区（60rpx 按钮 + 上下 padding）≈ 状态栏 + 90rpx
    //   卡片顶部 padding 要大于 topbar，避免文章标题被顶栏盖住
    var topbarH = statusBarH + 12 + 90 / 2  // px：状态栏 + 12px + 45px(90rpx)
    var topPad = topbarH + 10

    // ★ 3. 每段拆成行（标点跟词走，不单独成行）+ 计算铺满屏幕的字号
    //   屏幕逻辑宽度（px），正文区 = 屏宽 - 左右 padding(44rpx≈22px×2)
    var contentW = winW - 44
    // 基准字号（px）：13 = 26rpx。内容短 → 放大字号铺满；内容长 → 保持基准可滚动
    var baseFont = 14
    var lineH = baseFont * 1.7
    // 估算总内容高度
    var totalH = topPad + 20 + 28 + 14 + 26  // 顶部标识+标题+副标题+间距
    for (var i = 0; i < fsParas.length; i++) {
      var lines = self._wrapText(fsParas[i].en, contentW - 20, baseFont)
      totalH += lines.length * lineH + 22  // 段落 + 间距
    }
    // 屏幕可用高度（减底部提示区）
    var availH = winH - 60
    // 内容少于屏幕 → 放大字号铺满（最多放大到 1.35 倍）
    var fontScale = Math.min(1.35, Math.max(1, availH / totalH))
    var finalFont = baseFont * fontScale
    var finalLineH = finalFont * 1.7
    // 重新按最终字号拆行
    for (var j = 0; j < fsParas.length; j++) {
      fsParas[j].lines = self._wrapText(fsParas[j].en, contentW - 20, finalFont)
    }

    this.setData({
      fullscreenReader: true,
      fsTheme: fsTheme,
      // ★ 主题标题/副标题：按角色
      fsTopTitle: fsTopTitle,
      fsSubTitle: fsSubTitle,
      fsRoleTheme: roleTheme,   // 角色主题色（canvas 背景用）
      fsParagraphs: fsParas,
      fsTitle: prepared.title || '',
      fsGolden: prepared.goldenLine || '',
      fsGoldenZh: prepared.goldenLineZh || '',
      fsStatusBarH: statusBarH,
      fsTopPadding: topPad,
      fsFontSize: finalFont,    // ★ 自适应字号（px）
      fsLineH: finalLineH,      // ★ 自适应行高（px）
      fsCanvasW: winW,   // 截图 canvas 按屏幕尺寸
      fsCanvasH: winH
    })
    // ★ 背景为纯 CSS 渐变（见 wxss .fs-bg），不再依赖任何图片
  },

  onCloseFullscreenReader() {
    this.setData({ fullscreenReader: false })
  },

  /** ★ 全屏阅读：点击段落切换译文显示 */
  onFsToggleZh(e) {
    var idx = e.currentTarget.dataset.idx
    var paras = this.data.fsParagraphs.slice()
    if (paras[idx]) {
      paras[idx].showZh = !paras[idx].showZh
      this.setData({ fsParagraphs: paras })
    }
  },

  /** ★ 当前是否暗色主题（canvas 配色跟随主题） */
  _fsIsDark() {
    try {
      var theme = require('../../utils/theme')
      return theme.resolveClass(theme.getMode()) === 'theme-dark'
    } catch (e) { return false }
  },

  /** ★ 学习数据一行（分享卡片底部左侧） */
  _fsStatsText() {
    var learned = this.data.totalLearned || 0
    var days = 0
    try { days = Object.keys(wx.getStorageSync('qb_checkin_records') || {}).length } catch (e) {}
    return '我在七遍词已学 ' + learned + ' 词 · 累计打卡 ' + days + ' 天'
  },

  /** ★ 估算内容高度（基准字号 14px 时），用于 canvas 高度自适应（短文=一屏，长文加高） */
  _fsEstimateHeight(W, baseH) {
    var d = this.data
    var basePara = 14, lineH = 22
    var contentW = W - 44
    var estH = 28 + 30 + 18 + 24  // 顶部 + 品牌 + 标题 + 副标题
    for (var i = 0; i < d.fsParagraphs.length; i++) {
      var lines = this._wrapText(d.fsParagraphs[i].en, contentW - 24, basePara)
      estH += lines.length * lineH + 16 + 12
    }
    if (d.fsGolden) {
      estH += 24 + this._wrapText(d.fsGolden, contentW - 30, 13).length * 20
      if (d.fsGoldenZh) estH += this._wrapText(d.fsGoldenZh, contentW - 30, 10).length * 15
    }
    estH += 76  // footer 学习数据 + 小程序码区
    return estH
  },

  /** ★ 长按截图：生成整篇文章卡片图 → 星光效果 → 预览 → 保存/分享 */
  onFsLongPress() {
    var self = this
    // ★ 静默生成：不弹任何卡片/动画（避免"卡片一闪而过"），生成完成直接出图
    this.setData({ fsPreviewShow: false, fsPreviewPath: '', fsPreviewFailed: false, fsCapturing: true })
    var query = wx.createSelectorQuery().in(this)
    query.select('#fsCaptureCanvas').fields({ node: true, size: true }).exec(function (res) {
      if (!res || !res[0] || !res[0].node) {
        // ★ 兜底：首次获取失败，延迟重试一次（真机上节点可能未就绪）
        setTimeout(function () {
          var q2 = wx.createSelectorQuery().in(self)
          q2.select('#fsCaptureCanvas').fields({ node: true, size: true }).exec(function (res2) {
            if (!res2 || !res2[0] || !res2[0].node) {
              self.setData({ fsCapturing: false })
              wx.showToast({ title: '截图失败，请重试', icon: 'none' })
              return
            }
            self._fsDrawToCanvas(res2[0].node)
          })
        }, 300)
        return
      }
      self._fsDrawToCanvas(res[0].node)
    })
  },

  /** ★ 执行 canvas 绘制：短文=正好一屏；长文适度加高（上限 1.5 倍）保证所有段落都显示 */
  _fsDrawToCanvas(canvas) {
    var self = this
    self._fsCanvasNode = canvas
    var ctx = canvas.getContext('2d')
    var sys = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    var W = sys.windowWidth || 375
    var baseH = sys.windowHeight || 667
    // ★ 内容多 → 高度适度加高（上限 1.5 倍），保证阅读器里几段、图里就几段（不截断不合并）
    var estH = self._fsEstimateHeight(W, baseH)
    var H = Math.min(Math.round(baseH * 1.5), Math.max(baseH, Math.round(estH * 0.9)))
    var dpr = sys.pixelRatio || 2
    var maxPx = 4096
    if (H * dpr > maxPx) dpr = Math.max(1, Math.floor(maxPx / H))

    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.scale(dpr, dpr)

    var dark = self._fsIsDark()
    self._fsDrawBg(ctx, W, H, dark, self.data.fsTheme)   // 渐变背景（蜘蛛侠主题色）
    self._drawFsScreen(ctx, W, H, dark)    // 标题/正文/金句/学习数据
    // 小程序码（右下角）加载完成后导出
    self._fsDrawQr(ctx, W, H, function () { self._fsFinishCapture() })
  },

  /** ★ 渐变背景（蜘蛛侠：红蓝；暗色为深色版）+ 极简装饰圆 */
  _fsDrawBg(ctx, W, H, dark, theme) {
    var isSpider = theme === 'spiderman'   // 兼容旧版（已不触发）
    var isMarvel = theme === 'marvel'
    // ★ 漫威英雄：用所选角色的主题色（fsRoleTheme），无角色信息时退回蜘蛛侠红蓝
    var roleTheme = (isMarvel && this.data.fsRoleTheme) || null
    var grad = ctx.createLinearGradient(0, 0, W * 0.3, H)
    if (roleTheme) {
      grad.addColorStop(0, roleTheme.bgTop || '#1a1a2e')
      grad.addColorStop(0.5, roleTheme.bgBottom || roleTheme.bgTop || '#16213e')
      grad.addColorStop(1, roleTheme.bgTop || '#1a1a2e')
    } else if (isSpider || (isMarvel && !roleTheme)) {
      // ★ 蜘蛛侠/漫威默认：红蓝渐变（漫威英雄色）
      if (dark) {
        grad.addColorStop(0, '#0F2A66')
        grad.addColorStop(0.4, '#1D4ED8')
        grad.addColorStop(0.8, '#B91C1C')
        grad.addColorStop(1, '#7F1D1D')
      } else {
        grad.addColorStop(0, '#1E3A8A')
        grad.addColorStop(0.35, '#2563EB')
        grad.addColorStop(0.75, '#DC2626')
        grad.addColorStop(1, '#991B1B')
      }
    } else if (dark) {
      grad.addColorStop(0, '#241B2E')
      grad.addColorStop(0.5, '#2B1F30')
      grad.addColorStop(1, '#3A2536')
    } else {
      grad.addColorStop(0, '#FDF6EC')
      grad.addColorStop(0.5, '#FBEAE0')
      grad.addColorStop(1, '#F9E0E6')
    }
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, W, H)
    // ★ 蜘蛛侠/漫威：红色蛛网装饰圆 + 底部城市剪影（原创几何，非版权形象）
    if (isSpider || isMarvel) {
      ctx.strokeStyle = 'rgba(255,71,87,0.30)'   // ★ 红色蛛网
      ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.arc(W * 0.88, H * 0.12, W * 0.28, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(W * 0.12, H * 0.9, W * 0.24, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(W * 0.6, 0); ctx.lineTo(W * 0.6, H); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, H * 0.12); ctx.lineTo(W, H * 0.12); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, H * 0.12); ctx.lineTo(W * 0.6, H); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(W, H * 0.12); ctx.lineTo(W * 0.6, H); ctx.stroke()
      // ★ 底部城市剪影（深色楼群，蜘蛛侠天际线氛围）
      ctx.fillStyle = 'rgba(5,10,30,0.45)'
      var cityH = Math.round(H * 0.16)
      var cityY = H - cityH
      ctx.fillRect(0, cityY, W, cityH)
      ctx.fillStyle = 'rgba(5,10,30,0.35)'
      var bw = W / 12
      for (var bi = 0; bi < 12; bi++) {
        var bh = cityH * (0.4 + ((bi * 7) % 6) * 0.12)
        var bx = bi * bw + bw * 0.15
        ctx.fillRect(bx, H - bh, bw * 0.7, bh)
      }
      return
    }
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.5)'
    ctx.beginPath(); ctx.arc(W * 0.88, H * 0.1, W * 0.26, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = dark ? 'rgba(255,180,180,0.05)' : 'rgba(244,180,170,0.22)'
    ctx.beginPath(); ctx.arc(W * 0.08, H * 0.88, W * 0.3, 0, Math.PI * 2); ctx.fill()
  },

  /** ★ 小程序码：右下角 88rpx（≈44px），包内图 base64 加载（真机可靠）；失败不阻塞导出 */
  _fsDrawQr(ctx, W, H, done) {
    var canvas = this._fsCanvasNode
    var size = 44, margin = 16
    var dataUrl = ''
    try {
      var bin = wx.getFileSystemManager().readFileSync('/images/qr_code.jpg')
      dataUrl = 'data:image/jpeg;base64,' + (typeof bin === 'string' ? bin : wx.arrayBufferToBase64(bin))
    } catch (e) { done(); return }
    var img = canvas.createImage()
    img.onload = function () {
      try { ctx.drawImage(img, W - size - margin, H - size - margin, size, size) } catch (e) {}
      done()
    }
    img.onerror = function () { done() }
    img.src = dataUrl
  },

  /** ★ 生成完成：关闭星光 → 移除截图 canvas → 显示预览图 */
  _fsFinishCapture() {
    var self = this
    // ★ 等待 canvas 渲染完成（真机需要确保绘制已提交）
    setTimeout(function () {
      wx.canvasToTempFilePath({
        canvas: self._fsCanvasNode,
        success: function (res) {
          self._fsPreviewPath = res.tempFilePath
          // ★ 生成完成：直接显示全屏大图（图片=文章内容+背景，无卡片闪现过程）
          self.setData({ fsPreviewPath: res.tempFilePath, fsPreviewShow: true, fsCapturing: false })
        },
        fail: function (err) {
          console.error('[ai-reader] canvasToTempFilePath 失败:', err)
          // ★ 失败也移除 canvas + 保留弹层（有退出入口），显示失败提示
          self.setData({ fsPreviewFailed: true, fsCapturing: false })
        }
      }, self)
    }, 100)
  },



  /** ★ 关闭预览弹层（同时移除截图 canvas） */
  onFsPreviewClose() {
    this.setData({ fsPreviewShow: false, fsPreviewPath: '', fsPreviewFailed: false, fsCapturing: false })
  },

  /** ★ 保存截图到相册 */
  onFsSave() {
    var self = this
    if (!this._fsPreviewPath) return
    wx.saveImageToPhotosAlbum({
      filePath: this._fsPreviewPath,
      success: function () {
        wx.showToast({ title: '已保存到相册', icon: 'success' })
        self.onFsPreviewClose()
      },
      fail: function (err) {
        if (err.errMsg && err.errMsg.indexOf('auth') >= 0) {
          wx.showModal({
            title: '需要相册权限',
            content: '请在设置中开启"保存到相册"权限',
            confirmText: '去设置',
            success: function (r) {
              if (r.confirm) wx.openSetting()
            }
          })
        } else {
          wx.showToast({ title: '保存失败', icon: 'none' })
        }
      }
    })
  },

  /** ★ 分享给好友：预览图片（长按图片可系统分享/保存，全版本兼容） */
  onFsShare() {
    var self = this
    if (!this._fsPreviewPath) return
    // ★ 热点主题免费额度已用完时：先提示"分享到群可解锁"，再进预览（用户长按系统分享）
    var today = new Date()
    var todayStr = today.getFullYear() + '-' + (today.getMonth() + 1) + '-' + today.getDate()
    var used = 0
    try { used = wx.getStorageSync('qb_hot_daily_' + todayStr) || 0 } catch (e) {}
    if (used >= 1) {
      wx.showModal({
        title: '📣 解锁更多生成机会',
        content: '今日热点主题（蜘蛛侠）免费额度已用完。\n\n点「去解锁」→ 用小程序自带的分享卡片发到微信群，再从群卡片点回，即可解锁再生成 1 篇。',
        confirmText: '去解锁',
        cancelText: '知道了',
        success: function (m) {
          if (m.confirm) {
            // ★ 打开分享解锁弹窗（open-type=share 卡片分享 → 群卡片点回 → 验证解锁）
            self.setData({ showQunidaoShare: true })
          }
        }
      })
      return
    }
    // ★ 修复：wx.shareFileMessage 兼容性差（基础库 2.16.1+ 才支持，部分机型报错）
    //   改用 wx.previewImage 预览 → 用户长按图片 → 系统级"分享给朋友/保存"
    //   全微信版本通用，不会报错
    wx.previewImage({
      urls: [this._fsPreviewPath],
      current: this._fsPreviewPath,
      complete: function () {
        self.onFsPreviewClose()
      }
    })
  },

  noop() {},

  /** ★ 绘制一屏分享卡片：标题 + 正文 + 金句 + 学习数据（底部左） + 小程序码（底部右）
   *  字号策略：短文正常 28rpx；长文自动缩小（最小 22rpx、行高最小 1.2）；仍超长 → 截取前 200 字 + "..." */
  _drawFsScreen(ctx, W, H, dark) {
    var self = this
    var d = self.data
    var padL = 22, padR = 22
    var contentW = W - padL - padR
    var footerH = 76                       // 底部：学习数据 + 小程序码 区域
    var availH = H - footerH - 10

    // ★ 配色（与阅读器渐变背景协调，保证对比度）
    //   ★ 漫威英雄主题：背景是深色角色色 → 强制用浅色文字（即使日间模式）
    var isSpider = d.fsTheme === 'spiderman' || d.fsTheme === 'marvel'
    var C = (dark || isSpider) ? {
      brand: 'rgba(255,255,255,0.70)', title: '#FFFFFF', sub: 'rgba(255,255,255,0.65)',
      cardBg: 'rgba(10,15,30,0.40)', cardBd: 'rgba(255,255,255,0.15)', para: 'rgba(255,255,255,0.96)',
      golden: '#FFE082', goldenZh: 'rgba(255,255,255,0.85)', stats: 'rgba(255,255,255,0.65)', line: 'rgba(255,255,255,0.22)'
    } : {
      brand: 'rgba(122,72,66,0.65)', title: '#4A2E2B', sub: 'rgba(122,72,66,0.55)',
      cardBg: 'rgba(255,255,255,0.55)', cardBd: 'rgba(190,130,120,0.28)', para: '#453130',
      golden: '#C05A3F', goldenZh: 'rgba(122,72,66,0.75)', stats: 'rgba(122,72,66,0.65)', line: 'rgba(190,130,120,0.35)'
    }

    // 基准字号（px）：正文 14 ≈ 28rpx；最小 11 ≈ 22rpx
    var basePara = 14, minScale = 11 / 14
    var baseTop = 11, baseTitle = 24, baseSub = 10, baseGolden = 13, baseZh = 10

    // 文本准备：实在太长 → 截取前 200 字 + ...
    var paras = []
    for (var i = 0; i < d.fsParagraphs.length; i++) paras.push(d.fsParagraphs[i].en)

    function measure(paraFont, lineFactor, list) {
      var lh = paraFont * lineFactor
      var h = 28 + 30 + 18 + 24            // 顶部 + 品牌 + 标题 + 副标题
      for (var k = 0; k < list.length; k++) {
        h += self._wrapText(list[k], contentW - 24, paraFont).length * lh + 16 + 12
      }
      if (d.fsGolden) {
        var gf = baseGolden * (paraFont / basePara)
        h += 24 + self._wrapText(d.fsGolden, contentW - 30, gf).length * gf * 1.5
        if (d.fsGoldenZh) h += self._wrapText(d.fsGoldenZh, contentW - 30, baseZh).length * 15
      }
      return h
    }

    // ① 正常字号能放下 → scale=1；② 否则缩小字号/行高（★ 每段都保留，绝不合并成一段截 200 字）
    var scale = 1
    var lineFactor = 1.7
    if (measure(basePara, 1.7, paras) > availH) {
      scale = Math.max(minScale, Math.min(1, availH / measure(basePara, 1.7, paras)))
      lineFactor = Math.max(1.15, 1.7 * scale)
      // ★ 修复：不再合并段落截 200 字——继续缩小字号直到所有段都放下
      //   用户要求：阅读器里几段，分享图里就几段
      if (measure(basePara * scale, lineFactor, paras) > availH) {
        // 极端长文：字号下限再放宽（最小 7px），行高压缩到 1.1
        var minFont = Math.max(7 / basePara, minScale)
        scale = Math.max(minFont, Math.min(1, availH / measure(basePara, 1.7, paras)))
        lineFactor = Math.max(1.1, 1.7 * scale)
      }
    }

    var fsPara = basePara * scale
    var lineH = fsPara * lineFactor
    var y = 28

    // ★ 铺满：计算内容实际总高（scale 后），剩余空间均分到"顶部+标题后+段间+金句前"槽位
    //   让内容垂直分布到接近底部（footer 之上），不再下半部分空白
    function measureScaled(paraFont, lf, list) {
      var lh = paraFont * lf
      var h = 28 + 30 * scale + 18 * scale + 24 * scale   // 顶部+品牌+标题+副标题
      for (var k = 0; k < list.length; k++) {
        h += self._wrapText(list[k], contentW - 24, paraFont).length * lh + 16 + 12
      }
      if (d.fsGolden) {
        var gf = baseGolden * (paraFont / basePara)
        h += 24 + self._wrapText(d.fsGolden, contentW - 30, gf).length * gf * 1.5
        if (d.fsGoldenZh) h += self._wrapText(d.fsGoldenZh, contentW - 30, baseZh * scale).length * 15
      }
      return h
    }
    var contentTotal = measureScaled(fsPara, lineFactor, paras)
    var usableH = H - footerH - 10
    var extraGap = 0
    if (contentTotal < usableH) {
      // 槽位：顶部 + 品牌后 + 副标题后 + 每段间 + 金句前 ≈ 段落数+3
      var slots = Math.max(1, paras.length + 3)
      extraGap = Math.floor((usableH - contentTotal) / slots)
    }

    // 品牌标识（★ 顶部 + extraGap 第一份）★ 按主题显示（蜘蛛侠）
    ctx.textAlign = 'center'
    ctx.fillStyle = C.brand
    ctx.font = '600 ' + Math.round(baseTop * scale) + 'px sans-serif'
    ctx.fillText(d.fsTopTitle || '蜘蛛侠', W / 2, y + extraGap)
    y += 30 * scale + extraGap

    // 标题
    ctx.fillStyle = C.title
    ctx.font = '800 ' + Math.round(baseTitle * scale) + 'px sans-serif'
    ctx.fillText(self._truncate(d.fsTitle, 20), W / 2, y)
    y += 18 * scale + extraGap

    // 副标题（★ 按主题）
    ctx.fillStyle = C.sub
    ctx.font = Math.round(baseSub * scale) + 'px sans-serif'
    ctx.fillText(d.fsSubTitle || '', W / 2, y)
    y += 24 * scale + extraGap

    // 正文段落卡片
    ctx.textAlign = 'left'
    for (var pi = 0; pi < paras.length; pi++) {
      var lines = self._wrapText(paras[pi], contentW - 24, fsPara)
      var cardH = lines.length * lineH + 16
      if (y + cardH > H - footerH) break     // 兜底：不画进底部区域
      ctx.fillStyle = C.cardBg
      self._roundRect(ctx, padL, y, contentW, cardH, 8)
      ctx.fill()
      ctx.strokeStyle = C.cardBd
      ctx.lineWidth = 0.5
      ctx.stroke()
      ctx.fillStyle = C.para
      ctx.font = Math.round(fsPara) + 'px sans-serif'
      var ty = y + 8 + lineH * 0.72
      for (var j = 0; j < lines.length; j++) {
        ctx.fillText(lines[j], padL + 12, ty)
        ty += lineH
      }
      y += cardH + 12 + extraGap
    }

    // 金句
    if (d.fsGolden && y < H - footerH - 30) {
      y += 8 + extraGap
      ctx.strokeStyle = C.line
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(padL, y)
      ctx.lineTo(W - padR, y)
      ctx.stroke()
      y += 14 * scale
      ctx.textAlign = 'center'
      ctx.fillStyle = C.golden
      ctx.font = 'italic 700 ' + Math.round(baseGolden * scale) + 'px sans-serif'
      var gl = self._wrapText(d.fsGolden, contentW - 30, baseGolden * scale)
      for (var g = 0; g < gl.length && y < H - footerH - 14; g++) {
        ctx.fillText(gl[g], W / 2, y)
        y += baseGolden * scale * 1.5
      }
      if (d.fsGoldenZh) {
        ctx.fillStyle = C.goldenZh
        ctx.font = Math.round(baseZh * scale) + 'px sans-serif'
        var zl = self._wrapText(d.fsGoldenZh, contentW - 30, baseZh * scale)
        for (var z = 0; z < zl.length && y < H - footerH - 6; z++) {
          ctx.fillText(zl[z], W / 2, y)
          y += baseZh * scale * 1.5
        }
      }
    }

    // 底部左侧：学习数据 + 品牌（右侧小程序码由 _fsDrawQr 绘制）
    ctx.textAlign = 'left'
    ctx.fillStyle = C.stats
    ctx.font = '10px sans-serif'
    ctx.fillText(self._fsStatsText(), padL, H - 34)
    ctx.fillText('七遍词 · 每天遇见更坚持的自己', padL, H - 18)
  },

  /** ★ 圆角矩形 */
  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r)
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
  },

  /** ★ 文本换行（按单词切 + 标点不单独成行） */
  _wrapText(text, maxWidth, fontSize) {
    if (!text) return ['']
    // ★ 按单词切分（空格分隔），标点跟随前一个单词
    var words = text.split(/\s+/).filter(function (w) { return w })
    var lines = []
    var line = ''
    var PUNCT = /^[.,;:!?"')\]}\u201d\u2019\u201c»]/
    for (var i = 0; i < words.length; i++) {
      var word = words[i]
      // ★ 单词本身超宽 → 按字符强制切
      if (word.length * fontSize * 0.55 >= maxWidth && !line) {
        lines.push(word)
        continue
      }
      var candidate = line ? (line + ' ' + word) : word
      // 如果当前行 + 新词超宽 → 换行（但标点开头的词并入上一行）
      if (line && candidate.length * fontSize * 0.55 >= maxWidth) {
        if (PUNCT.test(word)) {
          line += ' ' + word  // 标点跟上一行走，不单独成行
        } else {
          lines.push(line)
          line = word
        }
      } else {
        line = candidate
      }
    }
    if (line) lines.push(line)
    // ★ 防止最后一行只有一个标点（合并到上一行）
    if (lines.length > 1) {
      var last = lines[lines.length - 1]
      if (PUNCT.test(last) && last.replace(/[.,;:!?"')\]}\u201d\u2019\u201c»]/g, '').length === 0) {
        lines[lines.length - 2] += ' ' + last
        lines.pop()
      }
    }
    return lines
  },

  /** ★ 截断标题 */
  _truncate(str, maxLen) {
    if (!str) return ''
    return str.length > maxLen ? str.slice(0, maxLen) + '...' : str
  },

  /** ★ concept v4 ③：进入「纸质阅读」页（纸面排版 + 标亮/收藏/朗读/复制全文，独立页面）
   *   文章对象通过 storage 传递，避免 URL 长度限制
   *   opts（可选，直接调用时传）：{ article, genre, fav } */
  onOpenReadPage(opts) {
    var article = (opts && opts.article) || this.data.article
    if (!article || !article.paragraphs || !article.paragraphs.length) {
      wx.showToast({ title: '还没有可阅读的文章', icon: 'none' })
      return
    }
    var genre = (opts && opts.genre) || this.data.articleGenre || null
    var fav = (opts && opts.fav !== undefined) ? !!opts.fav : !!this.data.isFavorited
    try {
      // 先清掉上一次的，避免读到旧文章
      wx.removeStorageSync('qb_reading_article')
      wx.setStorageSync('qb_reading_article', {
        article: article,
        // ★ 收藏需要"原始文章"（prepared 里没有 content/sentences，直接存会变 undefined）
        rawArticle: this._rawArticle || article,
        genre: genre,
        isFavorited: fav,
        canCopy: !!this.data.canCopyArticle   // ★ 复制全文仅开发版可用，随文章一起带过去
      })
    } catch (e) {}
    wx.navigateTo({ url: '/pages/article-read/article-read' })
  },

  /** ★ 从普通视图进入全屏阅读器（仅蜘蛛侠风格） */
  onOpenReaderFromView() {
    var genre = this.data.articleGenre || null
    this._openFullscreenReader(this.data.article, genre, this.data.selectedMarvelRole)
  },

  _initData() {
    var allWords = this._collectAllLearnedWords()
    this._allLearnedWords = allWords

    var mastered = 0
    for (var i = 0; i < allWords.length; i++) {
      if (allWords[i].stage >= 7) mastered++
    }

    // ====== 【付费判断】统一 vipCheck（月卡/永久/词库解锁）======
    // ★ 用 dataManager.getCurrentBankId() 实时取：此时 currentBankId 尚未 setData，且切词库后需取最新值
    var articleCheck = getApp().vipCheck('article', dataManager.getCurrentBankId() || '')
    var vs = membershipService.getVipStatus()
    // ★ 修复：vipCheck('article') 对免费用户也返回 ok:true（每天可免费生成 1 篇），
    //   不能直接用 ok 判断会员——isPaid/isPro 必须是真实会员级（月卡/永久/词库解锁/开发）
    var isPaid = articleCheck.ok && articleCheck.reason !== 'free' && articleCheck.reason !== 'share'
    var maxCount = isPaid ? 100 : 20
    var wordCount = isPaid ? (this.data.wordCount || 30) : 20

    // ★ 今日所学单词（firstStudyAt >= 今天0点，按时间倒序，最近学的在前）
    var todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
    var todayStartTs = todayStart.getTime()
    var todayList = []
    for (var ti = 0; ti < allWords.length; ti++) {
      if (allWords[ti].firstStudyAt && allWords[ti].firstStudyAt >= todayStartTs) {
        todayList.push(allWords[ti])
      }
    }
    todayList.sort(function (a, b) { return (b.firstStudyAt || 0) - (a.firstStudyAt || 0) })
    // ★ concept 定稿词池：散落悬浮词卡（位置/旋转/错峰动效在这里算好，wxml 只负责渲染）
    var laidPool = this._layoutPool(todayList)

    // ★ 免费用户按钮状态：今日免费额度是否已用（决定"免费生成一篇" vs "分享解锁更多"）
    var freeUsedToday = false
    try {
      var dBtn = new Date()
      var dBtnKey = 'qb_article_daily_' + dBtn.getFullYear() + '-' + (dBtn.getMonth() + 1) + '-' + dBtn.getDate()
      freeUsedToday = (wx.getStorageSync(dBtnKey) || 0) >= 1
    } catch (e) {}

    this.setData({
      masteredCount: mastered,
      totalLearned: allWords.length,
      isPaidUser: isPaid,
      freeUsedToday: freeUsedToday,
      // ★ 修复：isPro 必须是真实会员（月卡/永久/词库解锁），免费用户虽然每天能生成 1 篇，
      //   但不应显示"会员无限"——顶部应显示 🔒 锁 + "需开通"
      isPro: isPaid,
      canGenerate: articleCheck.ok,
      isGenreVip: isPaid,                  // 文体风格：月卡/永久/词库解锁可用
      // ★ 保留用户已选词（不再无条件清空！之前生成成功后 _initData 会把 selectedMap 重置为空，导致二次生成"至少需要3个单词"）
      selectedMap: this.data.selectedMap || {},
      selectedCount: this.data.selectedCount || 0,
      todayWords: todayList,        // ★ 今日所学单词（完整列表，供词篮使用）
      poolWords: laidPool.list,     // ★ 装饰词池（8 个中等长度词，带散落布局坐标）
      poolHeight: laidPool.height,  // ★ 词池容器高度（按行数算出来）
      poolHint: !wx.getStorageSync('ai_pool_hint_shown'),  // ★ 首次提示：点词卡=去选词页
      currentBankId: dataManager.getCurrentBankId() || ''  // ★ paywall 词库解锁用
    })

    // ★ 加载上次保存的语法偏好（仅付费会员，share 试用用户不带语法）
    if (isPaid) {
      try {
        var savedGrammar = wx.getStorageSync('lastGrammarSettings') || {}
        var gCount = Object.keys(savedGrammar).filter(function (k) { return savedGrammar[k] }).length
        if (gCount > 0) {
          this.setData({ selectedGrammar: savedGrammar, selectedGrammarCount: gCount })
        }
      } catch (e) {}
    }

    this._refreshHistory()
  },

  /** 简易确定性散列：同一个词每次得到同一个数 → 布局不会来回跳 */
  _poolSeed(str) {
    var h = 2166136261
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i)
      h = (h * 16777619) >>> 0
    }
    return h
  },

  /** 显示宽度：中文/全角按 2 个字宽算，用于估算词卡宽度 */
  _dispWidth(s) {
    var w = 0
    for (var i = 0; i < (s || '').length; i++) {
      w += (s.charCodeAt(i) > 0x2e80 ? 2 : 1)
    }
    return w
  },

  /**
   * ★ concept 定稿「词池」排版：散落悬浮的词卡
   * 规则：不排成整齐网格 —— 行内间距随机、每行行首随机缩进 ±42rpx、
   *       每张卡垂直抖动 ±11rpx、随机微旋转 -4°~+4°、宽度随词/释义长度变化。
   * 确定性：用词本身做种子，同一批词每次渲染位置完全一致（不会跳动）。
   * @returns {{ list: Array, height: number }} list 每项多出 poolLeft/poolTop/poolRot/poolW/poolDelay
   */
  _layoutPool(list) {
    var out = []
    if (!list || !list.length) return { list: out, height: 0 }
    // ★ 这里只是"装饰"：只挑 8 个长度适中（4~9 个字母）的词摆出来，
    //   不做任何选择交互 —— 真正的选词在「选词页」（更多单词 ›）
    var medium = (list || []).filter(function (w) {
      var pure = String(w.word || '').replace(/[^a-zA-Z]/g, '')
      return pure.length >= 4 && pure.length <= 9
    })
    if (!medium.length) medium = list.slice()
    list = medium.slice(0, 6)   // ★ 压缩：6 个就够撑起装饰
    var maxW = 662      // rpx：750 - 页面左右各 44 内边距
    var rowH = 104      // ★ 压缩后的行高基准（原来 124）
    var x = 0
    var row = 0
    var maxH = 0
    for (var i = 0; i < list.length; i++) {
      var it = list[i]
      var word = it.word || ''
      var meaning = it.meaning || ''
      var seed = this._poolSeed(word + '#' + i)
      // 词卡宽度：按"词长 / 释义长度"估算（词 15rpx·字、释义 10rpx·字，含内边距 56rpx）
      var cw = 48 + Math.max(this._dispWidth(word) * 15, this._dispWidth(meaning) * 10)
      cw = Math.max(140, Math.min(300, Math.round(cw)))
      // 放不下 → 换行（行首随机缩进，制造不规则）
      if (x > 0 && x + cw > maxW) {
        x = Math.floor(seed % 42)
        row++
      }
      var item = {
        word: it.word,
        meaning: it.meaning,
        stage: it.stage,
        firstStudyAt: it.firstStudyAt,
        poolLeft: x,
        poolTop: row * rowH + (Math.floor((seed >> 3) % 22) - 11),   // ±11rpx 垂直抖动
        poolRot: ((seed >> 5) % 9) - 4,                              // -4°~+4°
        poolW: cw,
        poolDelay: (seed >> 7) % 2600                                // 浮动动画错峰 0~2.6s
      }
      out.push(item)
      x += cw + 14 + Math.floor((seed >> 9) % 14)                    // 词间距也随机
      if (item.poolTop + rowH > maxH) maxH = item.poolTop + rowH
    }
    return { list: out, height: maxH + 4 }
  },

  /**
   * ★ 遍历所有词库，收集全部已学单词（stage >= 1）
   */
  _collectAllLearnedWords() {
    var allPlans = dataManager.getAllStudyPlans()
    var result = []
    var seen = {}  // ★ 去重：同一单词只保留一条（取 stage 最高的）

    for (var i = 0; i < allPlans.length; i++) {
      var p = allPlans[i]
      var bankId = p.bankId
      var progress = dataManager.getProgress(bankId)
      var words = dataManager.getUnknownWords(bankId)
      if (!words || !progress) continue
      for (var j = 0; j < words.length; j++) {
        var w = words[j]
        var wp = progress[w.id]
        if (wp && wp.stage >= 1) {
          var wordLower = (w.word || '').toLowerCase()
          // ★ 去重：已有该词且 stage 更高 → 跳过；已有但 stage 更低 → 替换
          if (seen[wordLower]) {
            var existing = seen[wordLower]
            if ((wp.stage || 0) > existing.stage) {
              existing.bankId = bankId
              existing.stage = wp.stage || 0
              existing.firstStudyAt = wp.firstStudyAt || 0
              existing.lastReviewedAt = wp.lastReviewedAt || 0
            }
            continue
          }
          var item = {
            word: w.word,
            meaning: w.meaning || '',
            phonetic: w.phonetic || '',
            bankId: bankId,
            stage: wp.stage || 0,
            firstStudyAt: wp.firstStudyAt || 0,
            lastReviewedAt: wp.lastReviewedAt || 0,
            isLong: false,
            isConfusable: false,
            confusableWith: ''
          }
          seen[wordLower] = item
          result.push(item)
        }
      }
    }
    return result
  },

  /** ★ 从外部传入单词列表，自动勾选（仅勾选已学过的词） */
  _autoSelectWords(wordList) {
    var map = Object.assign({}, this.data.selectedMap)
    var hit = 0
    if (this._allLearnedWords) {
      for (var i = 0; i < wordList.length; i++) {
        var w = (wordList[i] || '').toString()
        if (!w) continue
        for (var j = 0; j < this._allLearnedWords.length; j++) {
          if (this._allLearnedWords[j].word === w) { map[w] = true; hit++; break }
        }
      }
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedMap: map, selectedCount: count })
    if (hit > 0) {
      wx.showToast({ title: '已勾选 ' + hit + ' 个难词', icon: 'none' })
    } else {
      wx.showToast({ title: '这些词尚未学习', icon: 'none' })
    }
  },

  /**
   * ★★ 打开选词页面 ★★
   * 将完整已学单词列表和当前已选单词通过 globalData 传递
   */
  /** ★ concept v4：点散落词卡直接选入/移出词篮（不再强制跳筛选页） */
  onTogglePoolWord(e) {
    var word = e.currentTarget.dataset.word
    if (!word) return
    var map = this.data.selectedMap || {}
    if (map[word]) { delete map[word] } else { map[word] = true }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    // ★ 词卡直选以 selectedMap 为准：清掉选词页回传缓存，避免生成时被旧缓存覆盖
    this._selectedWordsCache = null
    try { wx.setStorageSync('qb_ai_selected_words', []) } catch (e2) {}
    this.setData({ selectedMap: map, selectedCount: count })
    if (!wx.getStorageSync('ai_pool_hint_shown')) {
      wx.setStorageSync('ai_pool_hint_shown', 1)
      this.setData({ poolHint: false })
    }
  },

  onOpenWordPicker() {
    // ★ 进过一次选词页后，词池上的引导气泡永久消失
    if (!wx.getStorageSync('ai_pool_hint_shown')) {
      wx.setStorageSync('ai_pool_hint_shown', 1)
      this.setData({ poolHint: false })
    }
    var app = getApp()
    // 构建完整单词列表（含音标、释义、长词标记）
    var allWords = (this._allLearnedWords || []).map(function (w) {
      return {
        word: w.word,
        meaning: w.meaning || '',
        phonetic: w.phonetic || '',
        isLong: w.word.replace(/[^a-zA-Z]/g, '').length >= 8
      }
    })
    // 当前已选单词
    var selectedWords = []
    var map = this.data.selectedMap
    for (var k in map) {
      if (map[k]) selectedWords.push(k)
    }
    app.globalData._wordPickerData = {
      allWords: allWords,
      selectedWords: selectedWords
    }
    wx.navigateTo({ url: '/pages/wordPicker/wordPicker' })
  },

  /**
   * ★★ 选词页面回传回调 ★★
   * 用户在选词页面点"确定"后，通过页面栈调用此方法
   * @param {Array} selectedWords — 用户选中的单词列表
   */
  onWordPickerResult(selectedWords) {
    if (!selectedWords || !Array.isArray(selectedWords)) return
    // 重建 selectedMap
    var map = {}
    for (var i = 0; i < selectedWords.length; i++) {
      map[selectedWords[i]] = true
    }
    // ★ 同步缓存到 JS 层变量 + Storage（避免 setData 时序/页面重建导致丢失）
    this._selectedWordsCache = selectedWords.slice()
    try {
      wx.setStorageSync('qb_ai_selected_words', selectedWords)
    } catch (e) {
      console.warn('[ai-reader] 选词存储写入失败（Storage 可能已满）:', e)
    }
    this.setData({ selectedMap: map, selectedCount: selectedWords.length })
    console.log('[ai-reader] 选词回传 | 选中:', selectedWords.length, '词 | 校验 selectedMap:', Object.keys(this.data.selectedMap).length, '缓存:', this._selectedWordsCache.length)
  },

  _shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1))
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t
    }
  },

  // ===== 今日单词标签：点击切换选中 =====
  onToggleTodayWord(e) {
    var word = e.currentTarget.dataset.word
    var map = Object.assign({}, this.data.selectedMap)
    if (map[word]) {
      delete map[word]
    } else {
      map[word] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedMap: map, selectedCount: count })
  },

  // ===== 风格选择 =====

  /** ★ 切换分组展开/收起（故事星球 / 漫威英雄 / 人生体验 通用） */
  onToggleGenreGroup(e) {
    var key = e.currentTarget.dataset.key
    var willExpand = this.data.expandedGroup !== key
    var patch = { expandedGroup: willExpand ? key : '' }
    if (willExpand) {
      if (key === 'marvel' && this.data.selectedGenre !== 'marvel') {
        patch.selectedGenre = 'marvel'
        patch.selectedMarvelRole = this.data.selectedMarvelRole || 'auto'
        patch.selectedGroupKey = 'marvel'
      } else if (key === 'life' && this.data.selectedGenre !== 'life') {
        patch.selectedGenre = 'life'
        patch.lifeStory = this.data.lifeStory || lifeStories.getRandomLifeStory()
        patch.selectedGroupKey = 'life'
      } else if (key === 'story') {
        // 故事星球无「整组选中」概念：若已选其内部文体则高亮，否则不强制
        var st = this.data.storySubs
        var cur = this.data.selectedGenre
        if (st && st.some(function (s) { return s.key === cur })) patch.selectedGroupKey = 'story'
      }
    }
    this.setData(patch)
  },

  onGenreSelect(e) {
    var key = e.currentTarget.dataset.key
    // ★ 会员专属风格(kaoyan/ielts) 仅会员；漫威英雄(marvel)是热点主题：所有用户可用，
    //   免费用户每天 1 次 + 分享解锁（额度限制在 onGenerate 里走 _checkHotQuota）
    if (key === 'kaoyan' || key === 'ielts') {
      if (!this.data.isGenreVip) {
        this.setData({ showPaywall: true })
        return
      }
    }
    // ★ 若选中的是「故事星球」内的风格，则高亮分组卡片
    var groupKeyForSel = (this.data.storySubs && this.data.storySubs.some(function (s) { return s.key === key })) ? 'story' : ''
    this.setData({
      selectedGenre: key,
      selectedGroupKey: groupKeyForSel,
      showGenreMatch: false
    })
  },

  /** ★ 人生体验：换一个身份 */
  onShuffleLifeStory() {
    var next = lifeStories.getRandomLifeStory()
    // 避免和当前重复
    if (this.data.lifeStory && next.key === this.data.lifeStory.key) {
      next = lifeStories.getRandomLifeStory()
    }
    this.setData({ lifeStory: next })
  },

  // ===== ★ 语法句型选择（付费） =====

  // ★ 漫威英雄角色选择（分组展开后点击图标）
  onMarvelRoleSelect(e) {
    var roleKey = e.currentTarget.dataset.key
    this.setData({ selectedMarvelRole: roleKey })
  },

  // ★ 人生体验：在面板里选择具体身份剧本（展开分组后点图标）
  onLifeStorySelect(e) {
    var sKey = e.currentTarget.dataset.key
    var full = lifeStories.getLifeStoryByKey(sKey)
    if (full) this.setData({ lifeStory: full, selectedGenre: 'life' })
  },

  onToggleGrammarPanel() {
    this.setData({ showGrammarPanel: !this.data.showGrammarPanel })
  },

  onGrammarToggle(e) {
    // ★ 修复（审计 付费域一般6）：语法专项是付费能力——原用 vipCheck('article').ok 判断，
    //   但 article 对免费用户恒返回 ok:true（reason:'free'）→ 拦截永不生效，免费用户可勾选语法。
    //   改为与 isGenreVip 同口径：isPro() 或当前词库已解锁
    var bankId = dataManager.getCurrentBankId() || ''
    var isPro = membershipService.isPro()
    var hasBank = bankId ? membershipService.hasBankUnlock(bankId) : false
    if (!isPro && !hasBank) {
      this.setData({ showPaywall: true })
      return
    }
    var key = e.currentTarget.dataset.key
    var map = Object.assign({}, this.data.selectedGrammar)
    if (map[key]) {
      delete map[key]
    } else {
      map[key] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedGrammar: map, selectedGrammarCount: count })
    // 保存到 localStorage
    try { wx.setStorageSync('lastGrammarSettings', map) } catch (e) {}
  },

  onGrammarTagTap(e) {
    var key = e.currentTarget.dataset.key
    var opt = null
    // 在句型选项和时态选项中查找
    var allOpts = (this.data.grammarOptions || []).concat(this.data.tenseOptions || [])
    for (var i = 0; i < allOpts.length; i++) {
      if (allOpts[i].key === key) { opt = allOpts[i]; break }
    }
    if (opt) {
      wx.showModal({ title: opt.label, content: opt.example, showCancel: false, confirmText: '知道了' })
    }
  },

  // ===== 生成文章 =====

  /**
   * 获取最终用于生成的单词列表
   * 从 selectedMap 中取出已勾选的词
   */
  _getSelectedWords() {
    var map = this.data.selectedMap
    var allWords = this._allLearnedWords || []
    // 构建 word → meaning 映射（小写 key）
    var meaningMap = {}
    for (var i = 0; i < allWords.length; i++) {
      meaningMap[(allWords[i].word || '').toLowerCase()] = allWords[i].meaning || ''
    }
    // ★ 直接从 selectedMap 的 key 取词，不依赖 _allLearnedWords 遍历
    var selected = []
    for (var key in map) {
      if (map[key]) {
        selected.push({
          word: key,
          meaning: meaningMap[key.toLowerCase()] || ''
        })
      }
    }
    return selected
  },

  /** ★ 智能生成：自动筛选"考频高 + 难记"的重点词 → 弹出结果列表，用户确认后再生成 */
  onSmartGenerate() {
    if (this.data.generating) return
    var picks = this._smartPickWords(15)
    if (picks.length < 3) {
      wx.showToast({ title: '词库数据未加载，请稍后再试', icon: 'none' })
      return
    }
    // 写入手动选词同一链路的状态（缓存/Storage/selectedMap），生成流程零改动
    var map = {}
    var words = []
    var list = []
    picks.forEach(function (p) {
      map[p.word] = true
      words.push(p.word)
      list.push({ word: p.word, meaning: p.meaning || '' })
    })
    this._selectedWordsCache = words
    try { wx.setStorageSync('qb_ai_selected_words', words) } catch (e) {}
    this.setData({ selectedMap: map, selectedCount: picks.length, showSmartPick: true, smartPickList: list })
  },

  /** ★ 确认用这批"智能筛出的重点词"生成短文 */
  onSmartPickConfirm() {
    this.setData({ showSmartPick: false })
    this.onGenerate()
  },

  /** ★ 关闭筛词结果弹窗：词已勾选在页面上，可自己增删后再点「生成短文」 */
  onSmartPickClose() {
    this.setData({ showSmartPick: false })
  },

  /**
   * ★ 智能选词打分（系统判定，无需调 AI）：
   *   考频权重：高频(1)>中频(2)>低频(3)
   *   难记信号：答错次数 ×3、犹豫次数 ×2、标记"没印象" +5
   *   已掌握（stage 7）强降权——短文用于巩固薄弱词，不再重复已会的
   *   未学词 +1——高频生词有新知价值
   */
  _smartPickWords(n) {
    var bankId = dataManager.getCurrentBankId() || ''
    var progress = dataManager.getProgress(bankId)
    var pool = []
    var seen = {}
    var addItem = function (word, meaning, frq, wp) {
      if (!word) return
      var key = word.toLowerCase()
      for (var i = 0; i < pool.length; i++) {
        if (pool[i].word.toLowerCase() === key) {
          if (!pool[i].meaning && meaning) pool[i].meaning = meaning
          return
        }
      }
      pool.push({ word: word, meaning: meaning || '', frq: frq || 3, wp: wp })
    }
    // 当前词库全量（自带考频 frq：1 高频 / 2 中频 / 3 低频）
    try {
      var bankObj = require('../../utils/bankStorage').readBank(bankId)
      ;((bankObj && bankObj.words) || []).forEach(function (w) {
        addItem(w.word, w.meaning || '', w.frq, progress[w.id])
      })
    } catch (e) {}
    // 兜底：仅已学词（_collectAllLearnedWords 已带 stage/难度元数据）
    if (!pool.length) {
      ;(this._allLearnedWords || []).forEach(function (w) {
        addItem(w.word, w.meaning || '', 3, { stage: w.stage || 0 })
      })
    }
    if (!pool.length) return []

    // ★ 基础功能词黑名单：a/the/you/are/in… 这类词看一眼就会，永远不配当"重点词"
    var basic = {}
    'a an the and or but if of at by for with about into through during before after to from up down in out on off over under again then once here there when where why how all any both each few more most other some such no nor not only own same so than too very can will just should now must may might shall i me my we our us you your he him his she her it its they them their what which who whom this that these those am is are was were be been being have has had having do does did doing would could ought because while also well even much many like get got make made say said says'.split(' ').forEach(function (w) { basic[w] = true })

    pool.forEach(function (item) {
      var wp = item.wp
      var letters = (item.word || '').replace(/[^a-zA-Z]/g, '').length
      var s = 0
      // 短于 4 字母或在基础词表内 → 直接剔除
      if (letters < 4 || basic[(item.word || '').toLowerCase()]) { item._skip = true; return }
      // 考频：高频 > 中频 > 低频（常用词既好融入故事，也确实是高频考点）
      s += (4 - (item.frq || 3)) * 2
      // 词长：5-9 字母"好写进叙事"适度加分；≥10 的超长词拗口难融入故事，反而降权
      if (letters >= 5 && letters <= 9) s += 3
      if (letters >= 10) s -= 8
      if (letters >= 12) s -= 5
      // 难记信号
      if (wp) {
        s += (wp.failCount || 0) * 3
        s += (wp.hesitateCount || 0) * 2
        if (wp.marked) s += 5
        if (wp.stage >= 7) s -= 100
      } else {
        s += 2
      }
      item._score = s
      item._letters = letters
    })
    var valid = pool.filter(function (item) { return !item._skip })
    valid.sort(function (a, b) {
      if (b._score !== a._score) return b._score - a._score
      return (a.frq || 3) - (b.frq || 3)  // 同分优先高频（常用词更值得当重点）
    })
    var top = valid.slice(0, n || 15)
    // 未学词的释义不在 _allLearnedWords 里，缓存供 onGenerate 注入
    var m = this._smartMeaningMap || (this._smartMeaningMap = {})
    top.forEach(function (item) { m[item.word.toLowerCase()] = item.meaning })
    return top
  },

  async onGenerate() {
    if (this.data.generating) return
    this._stopReadAloud()  // ★ 重新生成前停止朗读（避免旧文章音频压在新文章上）

    // ★ 免费用户今日额度已用完：按钮即分享入口，直接打开分享解锁弹层（不再走"撞额度→弹 modal"的老路）
    if (!this.data.isPaidUser && this.data.freeUsedToday) {
      this._shareUnlockMode = 'daily'
      this.setData({
        showQunidaoShare: true,
        qdShareIcon: '📝',
        qdShareTitle: 'AI 短文',
        qdShareDesc: '今天免费额度已用完。分享到微信群，从群卡片点回小程序，验证通过后即可再生成 1 篇。'
      })
      return
    }

    // ★ 优先用 _selectedWordsCache（选词回传缓存），避免 setData 时序问题
    var words
    var cachedList = this._selectedWordsCache
    // 兜底：实例缓存丢失时从 Storage 恢复（页面重建场景）
    if (!cachedList || cachedList.length === 0) {
      try {
        var stored = wx.getStorageSync('qb_ai_selected_words')
        if (stored && Array.isArray(stored) && stored.length > 0) {
          cachedList = stored
          this._selectedWordsCache = stored.slice()
        }
      } catch (e) {}
    }
    if (cachedList && cachedList.length > 0) {
      var meaningMap = {}
      for (var i = 0; i < (this._allLearnedWords || []).length; i++) {
        meaningMap[(this._allLearnedWords[i].word || '').toLowerCase()] = this._allLearnedWords[i].meaning || ''
      }
      // ★ 智能选词的未学词释义不在 _allLearnedWords，从智能缓存补齐
      var smartMeanings = this._smartMeaningMap || {}
      for (var sk in smartMeanings) {
        if (!meaningMap[sk]) meaningMap[sk] = smartMeanings[sk]
      }
      words = this._selectedWordsCache.map(function (w) {
        return { word: w, meaning: meaningMap[w.toLowerCase()] || '' }
      })
      console.log('[ai-reader] onGenerate | 用缓存 _selectedWordsCache:', words.length, '词')
    } else {
      words = this._getSelectedWords()
      console.log('[ai-reader] onGenerate | 用 selectedMap:', Object.keys(this.data.selectedMap).length, '词')
    }
    console.log('[ai-reader] _getSelectedWords | 返回:', words.length, '词')
    if (!words || words.length === 0) {
      console.warn('[ai-reader] onGenerate | 三处选词存储均为空（cache/selectedMap/Storage），请检查回传校验日志')
    }
    if (!words || words.length < 3) {
      wx.showToast({ title: '至少需要 3 个单词', icon: 'none' })
      return
    }

    // ====== 【付费判断逻辑】统一 vipCheck（月卡/词库解锁/分享额度）======
    var check = getApp().vipCheck('article', dataManager.getCurrentBankId() || '')
    if (!check.ok) {
      this.setData({ showPaywall: true })
      return
    }

    // ★ 免费用户每日 AI 短文限额：每天 1 次（会员/词库解锁用户不限）
    //   判断依据：reason 为 share（分享试用）或 free 时受限；monthly/lifetime/bank 不限
    if (check.reason === 'share' || check.reason === 'free') {
      // ★ 热点主题（漫威英雄）：每日免费 1 次，第 2 次起分享解锁
      var isHotTheme = this.data.selectedGenre === 'marvel' ||
        (this.data.selectedGenre === 'biling' && this._pendingGenreHint === 'marvel')
      if (isHotTheme) {
        if (!this._checkHotQuota()) return
      } else {
        if (!this._checkDailyArticleLimit()) return
      }
    }
    // ====== 调用云函数生成 ======
    // ★ 等待提示用页面自绘浮层（native showLoading 标题长度有限会截断长文案）；阶段文案走 genStage
    this.setData({ generating: true, genStage: '正在构思情节，组织语言...' })

    try {
      // ★ 「笔灵」智能风格匹配
      var genreKey = undefined
      if (this.data.selectedGenre === 'biling') {
        var match = aiArticleService.matchGenre(words)
        genreKey = match.genreKey
        this.setData({
          autoGenreMatch: match,
          showGenreMatch: match.hitCount > 0
        })
      } else {
        genreKey = this.data.selectedGenre
      }

      // ★ 构建语法参数（仅付费会员可选语法，share 试用用户不可）
      var grammarKeys = []
      if (this.data.selectedGrammarCount > 0) {
        for (var gk in this.data.selectedGrammar) {
          if (this.data.selectedGrammar[gk]) grammarKeys.push(gk)
        }
      }

      var opts = {
        genreKey: genreKey,
        role: this.data.selectedGenre === 'marvel' ? this.data.selectedMarvelRole : '',
        // ★ 人生体验：把随机推荐的身份传给云函数写剧本
        lifeStory: genreKey === 'life' ? this.data.lifeStory : undefined,
        count: this.data.selectedCount,
        grammar: grammarKeys.length > 0 ? grammarKeys : undefined,
        // ★ 词库名称 → 云函数锚定语言难度基准（考研词库出考研级句式，高考词库出高考级）
        bankName: (function () {
          try {
            var plan = dataManager.getStudyPlan(dataManager.getCurrentBankId())
            return (plan && plan.bankName) || ''
          } catch (e) { return '' }
        })(),
        useGateway: !!this._useGatewayAndRetry  // ★ 用户确认后走资源点
      }
      // ★ 用完后重置标记（避免影响下次调用）
      this._useGatewayAndRetry = false
      var res = await aiArticleService.generateArticle(words, opts, (poll, max) => {
        // ★ 分阶段进度提示：不报具体秒数（避免与预期形成落差），阶段文案让等待有感知进度
        var stage
        if (poll <= 3) stage = '正在构思情节，组织语言...'
        else if (poll <= 12) stage = '正在逐句打磨，反复斟酌用词...'
        else if (poll <= 25) stage = '正在润色语言，让故事更自然...'
        else stage = '即将完成，最后检查一遍...'
        this.setData({ genStage: stage })
      })

      if (res.ok) {
        // ★ 生成成功：确认当日额度 +1（免费用户每日 1 次限制）
        this._confirmDailyArticle()
        // ★ 热点主题（漫威英雄）：确认额度（每日免费 1 次，第 2 次起分享解锁）
        var genGenre = res.data && res.data.genre && res.data.genre.key
        if (genGenre === 'marvel') {
          this._confirmHotDaily()
        }
        var prepared = aiArticleService.prepareForReader(res.data)
        this._meaningMap = prepared.meaningMap || {}
        this._rawArticle = res.data   // ★ 修复（审计 AI短文域一般9）：保留原始文章，供收藏时序列化（prepared 无 content/sentences）

        this.setData({
          article: prepared,
          articleGenre: res.data.genre,
          showArticle: true,
          usedWordCount: prepared.usedWords.length,
          generating: false,
          showStats: false,
          paragraphs: prepared.paragraphs,
      isFavorited: false
      })
      this._loadHighlights(prepared.title)
      this._refreshHistory()
        // ★ 风格收集（无皮肤）
        var genreKey = res.data.genre ? res.data.genre.key : ''
        if (genreKey) {
          aiArticleService.addGenreToCollection(genreKey)
        }
        this._initData()
        // ★ 本页不再内联展示正文，改为滚到"生成完成卡"（点它进纸质阅读页）
        setTimeout(function () {
          wx.pageScrollTo({ selector: '.gen-done', offsetTop: -120, duration: 300 })
        }, 150)

        // ★ "漫威英雄"风格：自动进入全屏阅读器（角色主题背景 + 沉浸阅读，方便截图分享）
        var genreKey2 = res.data.genre ? res.data.genre.key : ''
        if (genreKey2 === 'marvel') {
          // ★ 用云函数返回的实际角色（用户指定或 auto 自动匹配的），保证主题色/标题正确
          this._openFullscreenReader(prepared, res.data.genre, res.data.role || this.data.selectedMarvelRole)
        }
      } else {
        this.setData({ generating: false })
        // ★ 区分限流（429）和其他错误
        //   云函数把 429 友好化为"AI 服务繁忙或额度不足"（不含 429 字样），需同时匹配中文关键词，
        //   否则会误走"生成遇到瓶颈"分支而不是"切换备用通道"
        var errMsg429 = res.error || ''
        var isRateLimit = errMsg429.indexOf('429') >= 0 || errMsg429.indexOf('繁忙') >= 0 || errMsg429.indexOf('额度不足') >= 0
        var self = this
        if (isRateLimit) {
          // ★ 免费额度限流 → 弹窗让用户确认切资源点
          wx.showModal({
            title: 'AI 服务繁忙',
            content: '当前使用人数较多，是否切换至备用通道继续生成？',
            confirmText: '再次尝试',
            cancelText: '稍后再试',
            success: function (r) {
              if (r.confirm) {
                // ★ 用户确认 → 切资源点重新生成
                self._useGatewayAndRetry = true
                self.onGenerate()
              }
            }
          })
        } else {
          // ★ 其他错误 → 提供重试按钮
          wx.showModal({
            title: '生成遇到瓶颈',
            content: res.error || '请稍后重试',
            confirmText: '重新生成',
            cancelText: '换个风格',
            success: function (r) {
              if (r.confirm) {
                self.onGenerate()
              }
            }
          })
        }
      }
    } catch (e) {
      wx.hideLoading()
      this.setData({ generating: false })
      var errMsg = (e && e.message) || '未知错误'
      var isTimeout = errMsg.indexOf('timeout') >= 0 || errMsg.indexOf('超时') >= 0 || errMsg.indexOf('abort') >= 0
      wx.showModal({
        title: isTimeout ? '生成超时' : '生成失败',
        content: isTimeout ? 'AI 生成需要较长时间，请稍后重试' : (errMsg + '，请稍后重试'),
        showCancel: false
      })
    }
  },

  /** ★ 免费用户每日 AI 短文限额检查：每天 1 次；超限提供「分享解锁（严格验证）」或「开通会员」 */
  _checkDailyArticleLimit() {
    var today = new Date()
    var todayStr = today.getFullYear() + '-' + (today.getMonth() + 1) + '-' + today.getDate()
    var key = 'qb_article_daily_' + todayStr
    try {
      var used = wx.getStorageSync(key) || 0
      if (used >= 1) {
        // ★ 今日额度已用完：两个选择——分享解锁（必须真实分享到群并从群卡片点回才解锁）或开通会员
        this._shareUnlockMode = 'daily'
        wx.showModal({
          title: '今日免费额度已用完',
          content: '每天可免费生成 1 篇 AI 短文。\n\n分享到微信群并点回卡片，即可解锁 1 次；或开通会员不限次数、解锁全部文体！',
          confirmText: '分享解锁',
          cancelText: '开通会员',
          success: (res) => {
            if (res.confirm) {
              // 打开分享解锁弹层：分享到群 → 从群卡片点回 → 云端验证 openGId 通过才解锁（点分享按钮不会解锁）
              this.setData({
                showQunidaoShare: true,
                qdShareIcon: '📝',
                qdShareTitle: 'AI 短文',
                qdShareDesc: '今天免费额度已用完。分享到微信群，从群卡片点回小程序，验证通过后即可再生成 1 篇。'
              })
            } else {
              this.setData({ showPaywall: true })
            }
          }
        })
        return false
      }
      // 记录本次使用（生成成功后才有意义，这里预占位，失败回滚）
      this._dailyLimitPreClaimed = { key: key, used: used }
    } catch (e) {}
    return true
  },

  /** ★ 热点主题额度（蜘蛛侠）：每天免费 1 次，第 2 次起弹分享解锁弹窗（严格验证） */
  _checkHotQuota() {
    var today = new Date()
    var todayStr = today.getFullYear() + '-' + (today.getMonth() + 1) + '-' + today.getDate()
    var key = 'qb_hot_daily_' + todayStr
    try {
      // ★ 兼容旧 key：迁移 qb_qunidao_daily_ 的当日用量到新 key（合并计算，防止旧版本已用额度丢失）
      var oldKey = 'qb_qunidao_daily_' + todayStr
      var used = wx.getStorageSync(key) || 0
      var oldUsed = wx.getStorageSync(oldKey) || 0
      // ★ 旧蜘蛛侠独立额度 qb_hot_daily_ 本身就是这个 key（蜘蛛侠并入漫威后共用），无需迁移
      if (oldUsed > 0 && used === 0) {
        used = oldUsed
        wx.setStorageSync(key, oldUsed)
        wx.setStorageSync(oldKey, 0)
      }
      if (used >= 1) {
        // 今天已用过免费额度 → 弹分享解锁弹窗（漫威英雄；严格验证：分享到群 + 从群卡片点回才解锁）
        this._shareUnlockMode = 'hot'
        this.setData({
          showQunidaoShare: true,
          qdShareIcon: '🦸',
          qdShareTitle: '漫威英雄',
          qdShareDesc: '今天热点主题（漫威英雄）已免费生成 1 篇啦。分享到微信群，从群卡片点回小程序即可解锁再生成 1 篇'
        })
        return false
      }
      this._hotDailyPreClaimed = { key: key, used: used }
    } catch (e) {}
    return true
  },

  /** ★ 热点主题生成成功后记录当日使用（第 2 次起要分享） */
  _confirmHotDaily() {
    try {
      if (this._hotDailyPreClaimed) {
        var key = this._hotDailyPreClaimed.key
        wx.setStorageSync(key, (wx.getStorageSync(key) || 0) + 1)
        this._hotDailyPreClaimed = null
      }
    } catch (e) {}
  },

  /** ★ 刷新免费按钮状态（跨天/解锁后额度变化时由 onShow 调用） */
  _refreshFreeButtonState() {
    if (this.data.isPaidUser) return
    try {
      var dNow = new Date()
      var dKey = 'qb_article_daily_' + dNow.getFullYear() + '-' + (dNow.getMonth() + 1) + '-' + dNow.getDate()
      var used = (wx.getStorageSync(dKey) || 0) >= 1
      if (used !== this.data.freeUsedToday) this.setData({ freeUsedToday: used })
    } catch (e) {}
  },

  /** ★ 分享解锁弹窗：关闭 */
  onQunidaoShareClose() {
    this.setData({ showQunidaoShare: false })
  },

  /** ★ 分享解锁弹窗：分享按钮（open-type=share 触发 onShareAppMessage） */
  onQunidaoShareTap() {
    // 提示用户分享到群（只有群分享才能验证）
    this.setData({ showQunidaoShare: false })
    wx.showToast({ title: '请分享到微信群，再从群卡片点回解锁', icon: 'none', duration: 3000 })
  },

  /** ★ 生成成功后确认当日额度 +1 */
  _confirmDailyArticle() {
    try {
      if (this._dailyLimitPreClaimed) {
        var key = this._dailyLimitPreClaimed.key
        var used = wx.getStorageSync(key) || 0
        wx.setStorageSync(key, used + 1)
        this._dailyLimitPreClaimed = null
      } else {
        // 没有预占位（比如分享额度路径）也正常累计
        var today = new Date()
        var todayStr = today.getFullYear() + '-' + (today.getMonth() + 1) + '-' + today.getDate()
        var k2 = 'qb_article_daily_' + todayStr
        var u2 = wx.getStorageSync(k2) || 0
        wx.setStorageSync(k2, u2 + 1)
      }
    } catch (e) {}
    this.setData({ freeUsedToday: true })  // ★ 按钮切换为分享解锁
  },

  // ===== 历史记录 =====

  _refreshHistory() {
    var hist = aiArticleService.getHistory()
    var favList = []
    try { favList = wx.getStorageSync('favorite_articles') || [] } catch (e) {}
    var favTitles = {}
    for (var fi = 0; fi < favList.length; fi++) {
      favTitles[favList[fi].title] = true
    }
    for (var i = 0; i < hist.length; i++) {
      var d = new Date(hist[i].date)
      hist[i].dateText = (d.getMonth() + 1) + '月' + d.getDate() + '日'
      hist[i].isFavorited = !!favTitles[hist[i].title]
    }
    this.setData({
      history: hist,
      displayHistory: this.data.historyExpanded ? hist : hist.slice(0, 3),
      hiddenHistoryCount: Math.max(0, hist.length - 3),
      favoriteCount: favList.length
    })
  },

  /** ★ 展开/收起历史记录 */
  onToggleHistory() {
    var expanded = !this.data.historyExpanded
    this.setData({
      historyExpanded: expanded,
      displayHistory: expanded ? this.data.history : this.data.history.slice(0, 1)
    })
  },

  /** ★ 历史记录中切换收藏 */
  async onToggleHistoryFav(e) {
    var title = e.currentTarget.dataset.title
    var index = e.currentTarget.dataset.index
    var favKey = 'favorite_articles'
    var list = []
    try { list = wx.getStorageSync(favKey) || [] } catch (e) {}

    var exists = false
    for (var i = 0; i < list.length; i++) {
      if (list[i].title === title) { exists = true; break }
    }

    if (exists) {
      list = list.filter(function (item) { return item.title !== title })
      try { wx.setStorageSync(favKey, list) } catch (e) {}
      wx.showToast({ title: '已取消收藏', icon: 'none' })
      this._refreshHistory()
    } else {
      var hist = aiArticleService.getHistoryDetail(index)
      // ★ 归档文章从云端下载完整数据
      if (hist && hist.archived && !hist.article && hist.archivedId) {
        wx.showLoading({ title: '加载中...', mask: true })
        var archived = await aiArticleService.getArchivedArticleDetail(hist.archivedId)
        wx.hideLoading()
        if (archived) {
          hist.article = archived.article
          hist.inputWords = archived.inputWords || []
        }
      }
      if (hist && hist.article) {
        list.push({
          title: title,
          genre: hist.genre || '',
          date: hist.date || Date.now(),
          article: hist.article,
          genreData: { key: hist.genreKey, label: hist.genre }
        })
        try { wx.setStorageSync(favKey, list) } catch (e) {}
        wx.showToast({ title: '已收藏', icon: 'success' })
      } else {
        wx.showToast({ title: '加载失败，请检查网络', icon: 'none' })
      }
      this._refreshHistory()
    }
  },

  /** ★ 改进12：打开「AI 学习中心」 */
  onOpenAiCenter() {
    wx.navigateTo({ url: '/pages/ai-center/ai-center' })
  },

  /** ★ 改进11：打开「我的收藏」列表 */
  onOpenFavorites() {
    wx.navigateTo({ url: '/pages/favorites/favorites' })
  },

  /** ★ concept v4：打开「历史文章」选择页（先选文章 → 再进纸质阅读页） */
  onOpenArticleList() {
    wx.navigateTo({ url: '/pages/article-list/article-list' })
  },

  /** ★ 改进11：打开收藏的短文（收藏数据含 title/genre/article） */
  _openFavoriteArticle(favItem) {
    if (!favItem || !favItem.article) return
    var data = {
      article: favItem.article,
      genre: favItem.genreData || { key: '', label: favItem.genre || '' },
      generatedAt: favItem.date,
      inputWords: (favItem.article.usedWords || []).map(function (w) { return typeof w === 'string' ? w : (w.word || '') })
    }
    var prepared = aiArticleService.prepareForReader(data)
    this._meaningMap = prepared.meaningMap || {}
    this._rawArticle = data.article
    this.setData({
      article: prepared,
      articleGenre: data.genre,
      showArticle: true,
      usedWordCount: prepared.usedWords.length,
      showStats: false,
      paragraphs: prepared.paragraphs,
      isFavorited: true
    })
    this._loadHighlights(prepared.title)
    this._refreshHistory()
  },

  async onHistoryTap(e) {
    var index = e.currentTarget.dataset.index
    var detail = aiArticleService.getHistoryDetail(index)
    if (!detail) {
      wx.showToast({ title: '记录已过期', icon: 'none' })
      return
    }
    // ★ 归档文章（本地无完整数据）→ 从云端下载
    if (detail.archived && !detail.article && detail.archivedId) {
      wx.showLoading({ title: '加载中...', mask: true })
      var archived = await aiArticleService.getArchivedArticleDetail(detail.archivedId)
      wx.hideLoading()
      if (!archived || !archived.article) {
        wx.showToast({ title: '加载失败，请检查网络后重试', icon: 'none' })
        return
      }
      detail.article = archived.article
      detail.inputWords = archived.inputWords || []
    }
    if (!detail.article) {
      wx.showToast({ title: '记录已过期', icon: 'none' })
      return
    }
    var data = {
      article: detail.article,
      genre: { key: detail.genreKey, label: detail.genre },
      generatedAt: detail.date,
      inputWords: detail.inputWords || []
    }
    var prepared = aiArticleService.prepareForReader(data)
    this._meaningMap = prepared.meaningMap || {}
    this._rawArticle = data.article   // ★ 修复（审计 AI短文域一般9）：历史回看也保留原始文章供收藏
    this.setData({
      article: prepared,
      articleGenre: data.genre,
      showArticle: true,
      usedWordCount: prepared.usedWords.length,
      showStats: false,
      paragraphs: prepared.paragraphs,
      isFavorited: this._checkIsFavorited(detail)
    })
    this._loadHighlights(prepared.title)
    // ★ concept v4 ③(a)：历史文章直接进纸质阅读页（本页不再展示正文，故不需要滚动定位）
    this.onOpenReadPage({
      article: prepared,
      genre: data.genre,
      fav: this._checkIsFavorited(detail)
    })
  },

  // ===== 文章交互 =====

  noop() {},

  /** ★ 点击「译」按钮，切换该句中文翻译显示 */
  onTranslate(e) {
    var index = e.currentTarget.dataset.index
    if (index === undefined || index === null) return
    var key = 'article.paragraphs[' + index + '].showZh'
    var current = this.data.article.paragraphs[index]
    if (!current) return
    this.setData({
      [key]: !current.showZh
    })
  },

  /** ★ 切换「笔灵」匹配依据展开/收起 */
  onToggleBiling() {
    this.setData({ showBilingDetail: !this.data.showBilingDetail })
  },

  /** ★ 收起/展开文章正文（换文章时不用下拉很远） */
  onToggleArticleCollapse() {
    this.setData({ articleCollapsed: !this.data.articleCollapsed })
    // 收起后滚回文章顶部（方便点"换一篇"）
    if (this.data.articleCollapsed) {
      try { wx.pageScrollTo({ scrollTop: 0, duration: 200 }) } catch (e) {}
    }
  },

  /** ★ 复制全文（仅开发版/体验版）：标题 + 英文正文逐段拼接，供公众号等外部分享 */
  onCopyArticle() {
    var a = this.data.article || this._rawArticle
    if (!a) return
    var paras = []
    if ((a.paragraphs || []).length) {
      // 渲染格式：paragraphs[].words[].text/space
      a.paragraphs.forEach(function (p) {
        var t = (p.words || []).map(function (w) { return (w.text || '') + (w.space || '') }).join('').trim()
        if (t) paras.push(t)
      })
    } else if (typeof a.content === 'string' && a.content.trim()) {
      // 原始格式兜底：content 为正文文本
      a.content.split(/\n+/).forEach(function (t) { if (t.trim()) paras.push(t.trim()) })
    }
    if (!paras.length) return
    var text = (a.title ? a.title + '\n\n' : '') + paras.join('\n\n')
    wx.setClipboardData({ data: text })  // 系统自带"内容已复制"提示
  },

  /** ★ 朗读全文：分批合成（规避单次调用超时）+ 队列连播 + 段落高亮联动 */
  async onToggleReadAloud() {
    if (this.data.reading) { this._stopReadAloud(); return }
    var build = this._buildReadSentences()
    if (!build.sentences.length) { wx.showToast({ title: '暂无可朗读的正文', icon: 'none' }); return }
    this.setData({ reading: true, readIdx: 0, readTotal: build.sentences.length })

    // ★ 分批合成：每批 10 句（单次调用 20-40 秒会撞小程序默认 15 秒超时）
    var CHUNK = 10
    var playable = []
    var failedTotal = 0
    try {
      for (var start = 0; start < build.sentences.length; start += CHUNK) {
        var chunk = build.sentences.slice(start, start + CHUNK)
        this.setData({ readIdx: Math.min(start + chunk.length, build.sentences.length) })
        var res = await wx.cloud.callFunction({
          name: 'ttsArticleAudio',
          data: { sentences: chunk },
          config: { timeout: 60000 }
        })
        var r = (res.result || {})
        var okList = (r.audio || []).filter(function (a) { return a.url })
        okList.forEach(function (a) {
          playable.push({ url: a.url, para: build.paraMap[start + a.i] })
        })
        failedTotal += chunk.length - okList.length
      }
    } catch (e) {
      console.warn('[朗读] 批次调用异常:', e.message)
    }

    if (!playable.length) {
      wx.showModal({
        title: '无法朗读',
        content: failedTotal > 0 ? '有 ' + failedTotal + ' 句合成失败，请稍后再试' : '暂无可朗读的内容',
        showCancel: false
      })
      this.setData({ reading: false, readIdx: 0 })
      return
    }
    if (failedTotal > 0) wx.showToast({ title: failedTotal + ' 句合成失败已跳过', icon: 'none' })

    // 播放队列
    this._readQueue = playable
    this._readToken = (this._readToken || 0) + 1
    this._readIdx = 0
    this.setData({ readIdx: 0 })
    this._playNextInQueue(this._readToken)
  },

  /** 队列播放：回调只注册一次；任何异常自动跳下一句，绝不卡死 */
  _playNextInQueue(token) {
    if (token !== (this._readToken || 0)) return
    var queue = this._readQueue || []
    if (this._readIdx >= queue.length) { this._stopReadAloud(); return }
    var item = queue[this._readIdx]
    if (!item || !item.url) { this._readIdx++; return this._playNextInQueue(token) }
    this.setData({ readIdx: this._readIdx + 1, readPara: item.para })
    try { wx.pageScrollTo({ selector: '#para-' + item.para, offsetTop: -120, duration: 300 }) } catch (e) {}

    var self = this
    if (!this._readAudioCtx) {
      var ctx = wx.createInnerAudioContext()
      ctx.obeyMuteSwitch = false
      ctx.onEnded(function () {
        self._readIdx++
        setTimeout(function () { self._playNextInQueue(self._readToken || 0) }, 60)
      })
      ctx.onError(function (err) {
        console.warn('[朗读] 播放异常，跳下一句:', err && err.errMsg || err)
        self._readIdx++
        setTimeout(function () { self._playNextInQueue(self._readToken || 0) }, 60)
      })
      this._readAudioCtx = ctx
    }
    try {
      this._readAudioCtx.src = item.url
      this._readAudioCtx.play()
    } catch (e) {
      this._readIdx++
      setTimeout(function () { self._playNextInQueue(token) }, 60)
    }
  },

  _stopReadAloud() {
    this._readToken = (this._readToken || 0) + 1
    if (this._readAudioCtx) {
      try { this._readAudioCtx.stop() } catch (e) {}
    }
    if (this.data.reading || this.data.readPara >= 0) {
      this.setData({ reading: false, readPara: -1, readIdx: 0 })
    }
  },

  /** 收集朗读句子：按段落顺序，段内按句末标点切分；返回句子与所在段落映射 */
  _buildReadSentences() {
    var sentences = []
    var paraMap = []
    ;(this.data.article.paragraphs || []).forEach(function (p, pi) {
      var text = (p.words || []).map(function (w) { return (w.text || '') + (w.space || '') }).join('').replace(/\s+/g, ' ').trim()
      if (!text) return
      var parts = text.match(/[^.!?]+[.!?]+["']?\s*/g) || []
      var rest = text.replace(/[^.!?]+[.!?]+["']?\s*/g, '').trim()
      if (rest) parts.push(rest)
      if (!parts.length) parts = [text]
      parts.forEach(function (s) {
        var t = s.trim()
        if (t) { sentences.push(t); paraMap.push(pi) }
      })
    })
    return { sentences: sentences, paraMap: paraMap }
  },

  /** ★ 收藏/取消收藏当前短文 */
  onFavorite() {
    var article = this.data.article
    if (!article) return
    var favKey = 'favorite_articles'
    var list = []
    try { list = wx.getStorageSync(favKey) || [] } catch (e) {}

    if (this.data.isFavorited) {
      // 取消收藏
      var newList = list.filter(function (item) {
        return item.title !== article.title
      })
      try { wx.setStorageSync(favKey, newList) } catch (e) {}
      this.setData({ isFavorited: false })
      wx.showToast({ title: '已取消收藏', icon: 'none' })
    } else {
      // 收藏
      // ★ 修复（审计 AI短文域一般9）：用原始文章（_rawArticle）序列化——this.data.article 是
      //   prepareForReader 的输出，不含 content/sentences/grammarHighlights，直接存会存成 undefined
      var raw = this._rawArticle || article || {}
      list.push({
        title: raw.title || article.title || '',
        genre: this.data.articleGenre ? this.data.articleGenre.label : '',
        date: Date.now(),
        article: { content: raw.content || '', sentences: raw.sentences || [], grammarHighlights: raw.grammarHighlights || [], tenseHighlights: raw.tenseHighlights || [], usedWords: raw.usedWords || raw.usedWordsInArticle || [], goldenLine: raw.goldenLine || '' },
        genreData: this.data.articleGenre
      })
      try { wx.setStorageSync(favKey, list) } catch (e) {}
      this.setData({ isFavorited: true })
      wx.showToast({ title: '已收藏', icon: 'success' })
    }
  },

  /** 检查当前短文是否已收藏 */
  _checkIsFavorited(detail) {
    try {
      var list = wx.getStorageSync('favorite_articles') || []
      var title = detail.article ? detail.article.title : (detail.title || '')
      for (var i = 0; i < list.length; i++) {
        if (list[i].title === title) return true
      }
    } catch (e) {}
    return false
  },

  /** ★ 切换句型列表展开/收起 */
  onToggleGrammarList() {
    this.setData({ showGrammarList: !this.data.showGrammarList })
  },

  /** ★ 切换时态列表展开/收起 */
  onToggleTenseList() {
    this.setData({ showTenseList: !this.data.showTenseList })
  },

  // ===== ★ 单词点击查词 =====

  onWordTap(e) {
    var word = e.target.dataset.word
    if (!word) {
      if (this.data.wordPopup.show) this.onCloseWordPopup()
      return
    }
    // ★ 标亮模式：点击单词标亮/取消
    if (this.data.highlightMode) {
      var map = Object.assign({}, this.data.highlightedWords)
      var wl = word.toLowerCase()
      if (map[wl]) delete map[wl]
      else map[wl] = true
      this.setData({ highlightedWords: map })
      var title = this.data.article ? this.data.article.title : ''
      if (title) { try { wx.setStorageSync('article_hl_' + title, Object.keys(map)) } catch (e) {} }
      return
    }

    // 从全局映射表查释义
    var app = getApp()
    var meaning = ''
    if (app && app.getWordMeaning) {
      meaning = app.getWordMeaning(word) || ''
    }
    // 兜底：从本篇 _meaningMap 查
    if (!meaning && this._meaningMap) {
      meaning = this._meaningMap[word] || ''
    }
    // ★ 查不到释义 → 先查本地缓存，再调云函数
    var phonetic = ''
    if (!meaning) {
      var cacheKey = 'word_query_' + word.toLowerCase()
      try {
        var cached = wx.getStorageSync(cacheKey)
        if (cached && cached.meaning) {
          meaning = cached.meaning
          if (cached.phonetic && !phonetic) phonetic = cached.phonetic
        }
      } catch (e) {}
    }
    // 还是查不到 → 显示"查询中..." + 异步调云函数
    if (!meaning) {
      meaning = '查询中...'
      this._queryWordFromCloud(word)
    }

    // ★ 查音标（如果缓存中没有）
    if (!phonetic && app && app.getWordPhonetic) {
      phonetic = app.getWordPhonetic(word) || ''
    }

    // ★ 计算弹窗位置（clientX/clientY = 视口坐标，适合 position:fixed）
    var tapX = 0, tapY = 0
    if (e.changedTouches && e.changedTouches[0]) {
      tapX = e.changedTouches[0].clientX
      tapY = e.changedTouches[0].clientY
    } else if (e.touches && e.touches[0]) {
      tapX = e.touches[0].clientX
      tapY = e.touches[0].clientY
    } else if (e.detail && typeof e.detail.x === 'number') {
      tapX = e.detail.x
      tapY = e.detail.y
    }

    var sysInfo = wx.getWindowInfo()
    var screenWidth = sysInfo.windowWidth
    var screenHeight = sysInfo.windowHeight
    var POPUP_W = screenWidth * 0.72
    var POPUP_H = 120

    var left = tapX - POPUP_W / 2
    if (left < 10) left = 10
    if (left + POPUP_W > screenWidth - 10) left = screenWidth - POPUP_W - 10

    var top = tapY + 24
    if (top + POPUP_H > screenHeight - 10) {
      top = tapY - POPUP_H - 24
    }
    if (top < 10) top = 10

    this.setData({
      wordPopup: {
        show: true,
        word: word,
        meaning: meaning,
        phonetic: phonetic,
        top: top,
        left: left
      }
    })
  },

  /** 关闭单词弹窗 */
  onCloseWordPopup() {
    this.setData({ 'wordPopup.show': false })
  },

  /** ★ 播放单词发音 */
  onPlayWordAudio(e) {
    var word = (e.currentTarget.dataset.word || this.data.wordPopup.word || '').trim()
    if (!word) return
    ttsService.playWord(word, { showError: true })
  },

  /** ★★ 云函数兜底查询单词释义 ★★ */
  async _queryWordFromCloud(word) {
    try {
      var res = await wx.cloud.callFunction({
        name: 'queryWord',
        data: { word: word }
      })
      if (res.result && res.result.ok) {
        var data = res.result
        // 缓存到本地
        try {
          wx.setStorageSync('word_query_' + word.toLowerCase(), {
            meaning: data.meaning,
            phonetic: data.phonetic || '',
            t: Date.now()
          })
        } catch (e) {}
        // 更新弹窗（如果还开着且是同一个词）
        this._updateWordPopup(word, data.meaning, data.phonetic)
      } else {
        // ★ 修复（审计 AI短文域 轻微24）：云函数兜底也查不到 → 明确提示该词不在词库/词典中
        //   （与 practice-article 的"该单词不在你的词库中"口径一致，不再显示含糊的"暂无释义"）
        this._updateWordPopup(word, '该单词不在你的词库中', '')
      }
    } catch (e) {
      this._updateWordPopup(word, '查询失败，请重试', '')
    }
  },

  /** 更新弹窗内容（如果弹窗还开着且是同一个词） */
  _updateWordPopup(word, meaning, phonetic) {
    if (this.data.wordPopup.show && this.data.wordPopup.word === word) {
      var updates = { 'wordPopup.meaning': meaning }
      if (phonetic) updates['wordPopup.phonetic'] = phonetic
      this.setData(updates)
    }
  },

  /** ★ 标亮模式开关 */
  onToggleHighlightMode() {
    this.setData({ highlightMode: !this.data.highlightMode })
    wx.showToast({ title: this.data.highlightMode ? '标亮模式：点击单词标亮' : '标亮模式已关闭', icon: 'none' })
  },

  /** ★ 加载文章的标亮单词 */
  _loadHighlights(title) {
    var hlMap = {}
    if (title) {
      try {
        var hlList = wx.getStorageSync('article_hl_' + title) || []
        hlList.forEach(function (w) { hlMap[w.toLowerCase()] = true })
      } catch (e) {}
    }
    this.setData({ highlightedWords: hlMap })
  },

  /** 页面滚动时关闭弹窗 */
  onPageScroll() {
    if (this.data.wordPopup.show) {
      this.setData({ 'wordPopup.show': false })
    }
  },

  onToggleStats() {
    this.setData({ showStats: !this.data.showStats })
  },

  // ===== 逐句翻译 =====

  // ===== 操作按钮 =====

  /** 重新生成（相同单词和风格） */
  onRegenerate() {
    this.onGenerate()
  },

  /** 换一批单词（清空选择，回到选词区重新勾选）
   *  ★ 之前清空后直接调 onGenerate → 必弹"至少需要3个单词"，功能失效 */
  onChangeWords() {
    this._selectedWordsCache = null
    // ★ 三处存储一起清（漏清 Storage 会导致 onGenerate 的兜底逻辑把旧选词"复活"）
    try { wx.removeStorageSync('qb_ai_selected_words') } catch (e) {}
    this.setData({ selectedMap: {}, selectedCount: 0, article: null })
    // 滚回顶部选词区
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  // ===== 付费弹窗 =====

  /** 支付/解锁成功 → 关闭弹窗，刷新会员态，自动继续生成 */
  onPaywallPaid(e) {
    this.setData({ showPaywall: false })
    this._initData()  // 刷新会员态
    this.onGenerate() // 自动继续生成
  },

  /** 关闭弹窗 */
  onPaywallClose() {
    this.setData({ showPaywall: false })
  },

  // ===== 成就 & 海报 & 报告 =====

  /** 检查连续打卡礼包（app.js 存入 qb_pending_streak_gift_<档位>，支持多档位排队领取） */
  _checkStreakGift() {
    try {
      var pending = this._nextPendingGift()
      if (pending) {
        this.setData({ showStreakGift: true, streakGiftCoupon: pending })
      }
    } catch (e) {}
  },

  /** 取下一个待领取的档位奖励（7/14/21... 顺序） */
  _nextPendingGift() {
    try {
      for (var t = 7; t <= 56; t += 7) {
        var key = 'qb_pending_streak_gift_' + t
        var coupon = wx.getStorageSync(key)
        if (coupon) {
          // ★ 修复（审计 AI短文域严重5）：不再"读取即删除"——用户点"稍后再说"关闭弹窗时
          //   礼包会永久丢失。改为只读取，领取成功后（onStreakGiftClaim）再删除。
          return coupon
        }
      }
      // 兼容旧单键格式
      var old = wx.getStorageSync('qb_pending_streak_gift')
      if (old) {
        return old
      }
    } catch (e) {}
    return null
  },

  /** 领取打卡礼包 → 直接发放会员天数（领完自动弹下一个） */
  onStreakGiftClaim() {
    var self = this
    var coupon = this.data.streakGiftCoupon || {}
    var days = coupon.days || 1
    var r = membershipService.grantVipDays(days)
    this.setData({ showStreakGift: false })
    // ★ 修复（审计 AI短文域严重5）：领取成功后才删除对应档位 key（原"读取即删除"导致
    //   点"稍后再说"关闭弹窗时礼包永久丢失）。旧单键格式一并清理。
    try {
      if (coupon.tier) {
        wx.removeStorageSync('qb_pending_streak_gift_' + coupon.tier)
      } else {
        wx.removeStorageSync('qb_pending_streak_gift')
      }
    } catch (e) {}
    // ★ 云端落账（P0-4）：把本次奖励同步到云端 membership（bonusDays），
    //   避免本地 grantVipDays 被 refreshFromCloud 的云端 free 态覆盖丢失。
    //   失败不阻塞本地发放（离线/弱网降级），仅告警，下次启动刷新对齐。
    try {
      wx.cloud.callFunction({
        name: 'checkinReward',
        data: { streakDays: coupon.tier || 7 }
      }).then(function (res) {
        var rr = res && res.result
        if (!rr || !rr.ok) {
          console.warn('[ai-reader] 打卡奖励云端落账失败（本地已发放）:', rr && rr.error)
        } else {
          console.log('[ai-reader] 打卡奖励云端落账成功 | bonusDays:', rr.bonusDays, '| level:', rr.level)
          // ★ 云端已写 bonusDays → 强制刷新本地会员态（以云端为准，避免被 free 态覆盖）
          membershipService.refreshFromCloud(true).catch(function (e) {
            console.warn('[ai-reader] 刷新云端会员态失败（已落账）:', e.message || e)
          })
        }
      }).catch(function (e) {
        console.warn('[ai-reader] 打卡奖励云端落账异常（本地已发放）:', e.message || e)
      })
    } catch (e) {
      console.warn('[ai-reader] 打卡奖励云端落账调用异常（本地已发放）:', e.message || e)
    }
    wx.showModal({
      title: '🎉 会员奖励已到账',
      content: '连续打卡奖励：' + days + ' 天会员已发放！' + (r.expireAt ? '\n当前会员有效期至 ' + self._fmtExpire(r.expireAt) : ''),
      showCancel: false,
      confirmText: '太棒了',
      success: function () {
        // 刷新会员状态
        var app = getApp()
        if (app && app.globalData) app.globalData.vipStatus = membershipService.getVipStatus()
        // ★ 领取完自动检查下一个待领档位
        var next = self._nextPendingGift()
        if (next) {
          setTimeout(function () {
            self.setData({ showStreakGift: true, streakGiftCoupon: next })
          }, 300)
        }
      }
    })
  },

  /** 格式化会员到期时间 */
  _fmtExpire(ts) {
    if (!ts) return ''
    var d = new Date(ts)
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  },

  /** 关闭打卡礼包 */
  onStreakGiftClose() {
    this.setData({ showStreakGift: false })
  },

  /** ★ 领取礼包弹窗：去语境练习场（学习流入口） */
  onGiftGoPractice() {
    this.setData({ showStreakGift: false })
    try {
      wx.navigateTo({ url: '/pages/practice/practice' })
    } catch (e) {}
  },

  /** 计算总学习天数（供海报用） */
  _getTotalStudyDays() {
    var allPlans = dataManager.getAllStudyPlans()
    var dateSet = {}
    for (var i = 0; i < allPlans.length; i++) {
      var progress = dataManager.getProgress(allPlans[i].bankId)
      if (!progress) continue
      for (var id in progress) {
        var wp = progress[id]
        if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
          var d = new Date(wp.firstStudyAt)
          var key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
          dateSet[key] = true
        }
      }
    }
    return Object.keys(dateSet).length
  },

  /** ★ 炫耀一下 → 生成成绩单海报（半屏弹层，下滑关闭） */
  onPoster() {
    var a = this.data.article
    if (!a) return
    // ★ 组件直传原始值，无需 encodeURIComponent
    this.setData({
      posterShow: true,
      posterOptions: {
        mode: 'ai-article',
        articleTitle: a.title || 'AI 专属短文',
        goldenLine: a.goldenLine || '',
        genreLabel: this.data.articleGenre ? this.data.articleGenre.label : '',
        totalStudyDays: this._getTotalStudyDays()
      }
    })
  },

  /** 海报半屏弹层关闭 */
  onPosterClose() {
    this.setData({ posterShow: false })
  },


  /** ★ 语境练习场入口（所有用户可用，免费用户点"开始新学习流"时弹付费墙） */
  onGoPractice() {
    var bankId = dataManager.getCurrentBankId()
    if (!bankId) {
      wx.showToast({ title: '请先在词库广场添加词库', icon: 'none' })
      return
    }
    var bankName = ''
    try {
      var plan = dataManager.getStudyPlan(bankId)
      bankName = (plan && plan.bankName) || bankId
    } catch (e) { bankName = bankId }
    wx.navigateTo({ url: '/pages/practice/practice?bankId=' + bankId + '&bankName=' + encodeURIComponent(bankName) })
  },



  onShareAppMessage() {
    var img = shareImageManager.getShareImage('ai-reader')
    var a = this.data.article
    // ★ 热点主题（蜘蛛侠）解锁分享：带 from=qunidaoShare 标记，分享路径回 AI 短文页
    //   （分享到群后，好友/自己从群卡片点回 → onLoad 收到 shareTicket → 验证解锁）
    var isQunidaoUnlock = this.data.showQunidaoShare || this._qunidaoShareMode
    this._qunidaoShareMode = false
    return {
      title: isQunidaoUnlock
        ? (this._shareUnlockMode === 'daily'
          ? '我用七遍词生成了一篇 AI 专属短文，快来一起背单词'
          : '我用七遍词写了一篇"蜘蛛侠"风格短文，分享解锁继续生成')
        : (a ? '我用七遍词读了 AI 专属短文：' + a.title : '七遍词 · AI 语境短文'),
      path: isQunidaoUnlock
        ? '/pages/ai-reader/ai-reader?from=qunidaoShare'
        : '/pages/index/index',
      imageUrl: img
    }
  }
})
