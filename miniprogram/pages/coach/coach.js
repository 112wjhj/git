var coachProfile = require('../../services/coachProfile')
var studyProfile = require('../../services/studyProfile')
var dataManager = require('../../services/dataManager')
var membershipService = require('../../services/membershipService')

var CACHE_KEY = 'qb_coach_cache_v2_'
var CHAT_KEY = 'qb_coach_chat_'  // ★ 对话持久化
var MAX_CHAT_SEND = 12    // ★ 每次发给云函数的历史条数上限（防 prompt 膨胀/超时）
var MAX_CHAT_STORED = 40  // ★ 本地落盘保留条数上限（防单 key 超 1MB 静默丢失）

// ★ 语法主题关键词（模块级常量：不挂 this，热重载/实例重建都不会丢）
var GRAMMAR_KEYWORDS = ['定语从句', '状语从句', '名词性从句', '主语从句', '宾语从句', '表语从句', '同位语', '时态', '被动语态', '非谓语动词', '虚拟语气', '主谓一致', '倒装', '强调句', '分词', '动名词', '冠词', '介词短语', '从句']

function _today() {
  var d = new Date()
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
}

// ★ 免费用户每日 AI 对话额度（会员不限）
var FREE_DAILY_LIMIT = 5
var QUOTA_KEY_PREFIX = 'qb_ai_coach_usage_'
function _quotaKey() { return QUOTA_KEY_PREFIX + _today() }
function _getUsed() {
  try { return wx.getStorageSync(_quotaKey()) || 0 } catch (e) { return 0 }
}
function _incUsed() {
  var u = _getUsed() + 1
  try { wx.setStorageSync(_quotaKey(), u) } catch (e) {}
  return u
}

Page({
  data: {
    loading: false,
    errorMsg: '',
    diagnosis: '',
    level: '',
    recommendations: [],
    messages: [],
    inputValue: '',
    toView: '',
    bankId: '',
    bankName: '词库',
    practiceHint: false,
    practiceHintText: '',  // ★ 聊完语法后智能推荐的动态文案
    isPro: false,          // ★ 会员态：true 表示会员，AI 对话不限次
    quotaLeft: -1,         // ★ 免费剩余次数（-1 表示会员/不限）
    quotaExhausted: false, // ★ 今日免费次数已用完
    showPaywall: false     // ★ 付费弹窗显隐
  },

  _hasGrammarPoint: function (text) {
    if (!text) return false
    for (var i = 0; i < GRAMMAR_KEYWORDS.length; i++) {
      if (text.indexOf(GRAMMAR_KEYWORDS[i]) >= 0) return true
    }
    return false
  },

  // ★ 判断是否"练谓语动词"类：仅此类才允许进入练习场（语音练习场）
  _isVerbPractice: function (rec) {
    if (!rec) return false
    var s = ((rec.title || '') + ' ' + (rec.grammarKey || '') + ' ' + (rec.template || '')).toLowerCase()
    return s.indexOf('谓语动词') >= 0 || s.indexOf('非谓语动词') >= 0 || s.indexOf('nonfinite') >= 0
  },

  // ★ 聊完语法后，智能推荐去语境练习场生成短文
  //   命中具体语法主题 → 文案带上该主题；命中通用练习信号 → 通用文案；都不命中 → 不显示
  _buildPracticeHint: function (text) {
    if (!text) return { show: false, text: '' }
    var topic = ''
    for (var i = 0; i < GRAMMAR_KEYWORDS.length; i++) {
      if (text.indexOf(GRAMMAR_KEYWORDS[i]) >= 0) { topic = GRAMMAR_KEYWORDS[i]; break }
    }
    var signal = /练习|练一练|练练|短文|运用|巩固|写作|造句|口语|表达|语境/.test(text)
    if (!topic && !signal) return { show: false, text: '' }
    var tpl = topic
      ? ('你刚聊到「' + topic + '」，去「语境练习场」生成一篇短文，在真实语境里把这种用法练熟吧 →')
      : '去「语境练习场」生成一篇短文，把刚聊的内容在真实语境里练练手吧 →'
    return { show: true, text: tpl }
  },

  onLoad: function () {
    if (!coachProfile.isOnboarded()) {
      wx.redirectTo({ url: '/pages/coach-onboarding/coach-onboarding' })
      return
    }
    // ★ 老用户画像 → 结构化档案一次性回填（幂等，缺 identity 才执行）
    coachProfile.seedProfileFromOnboarding()
    var bankId = dataManager.getCurrentBankId() || ''
    this.setData({ bankId: bankId })
    var self = this
    if (bankId) {
      dataManager.getBank(bankId).then(function (b) {
        if (b && b.name) self.setData({ bankName: b.name })
      }).catch(function () {})
    }
    this._loadMessages()   // ★ 恢复历史对话
    this._loadAnalysis()
    // ★ 计算会员态与免费每日对话额度
    var pro = membershipService.isPro()
    var used = _getUsed()
    this.setData({
      isPro: pro,
      quotaLeft: pro ? -1 : Math.max(0, FREE_DAILY_LIMIT - used),
      quotaExhausted: !pro && used >= FREE_DAILY_LIMIT
    })
  },

  /** ★ 对话持久化：恢复 */
  _loadMessages: function () {
    var arr = []
    try { arr = wx.getStorageSync(CHAT_KEY) || [] } catch (e) {}
    if (arr.length) this.setData({ messages: arr })
  },

  /** ★ 对话持久化：保存（裁剪保留最近 MAX_CHAT_STORED 条，防单 key 超 1MB） */
  _saveMessages: function () {
    var arr = this.data.messages
    if (arr.length > MAX_CHAT_STORED) arr = arr.slice(-MAX_CHAT_STORED)
    try { wx.setStorageSync(CHAT_KEY, arr) } catch (e) {}
  },

  _loadAnalysis: function () {
    var cached = null
    try { cached = wx.getStorageSync(CACHE_KEY) } catch (e) {}
    if (cached && cached.date === _today() && cached.analysis) {
      this._applyAnalysis(cached.analysis)
      return
    }
    this._callAnalysis()
  },

  _callAnalysis: function () {
    var self = this
    this.setData({ loading: true, errorMsg: '' })
    var profile = studyProfile.buildProfile()
    wx.cloud.callFunction({
      name: 'aiStudyCoach',
      data: { profile: profile, mode: 'analysis' },
      config: { timeout: 60000 },
      success: function (res) {
        var r = res && res.result
        if (!r || !r.ok) {
          self.setData({ loading: false, errorMsg: (r && r.error) || '生成失败，请重试' })
          return
        }
        var analysis = {
          diagnosis: r.diagnosis || '',
          level: r.level || '',
          recommendations: r.recommendations || []
        }
        // ★ 档案进化：把 AI 抽取的事实写回长期档案
        if (r.extractedFacts && r.extractedFacts.length) coachProfile.addFacts(r.extractedFacts)
        try { wx.setStorageSync(CACHE_KEY, { date: _today(), analysis: analysis }) } catch (e) {}
        self._applyAnalysis(analysis)
      },
      fail: function () {
        self.setData({ loading: false, errorMsg: '网络异常，请稍后重试' })
      }
    })
  },

  _applyAnalysis: function (analysis) {
    // 保留历史对话（不再清空 messages），只更新诊断与推荐
    this.setData({
      loading: false,
      diagnosis: analysis.diagnosis,
      level: analysis.level,
      recommendations: analysis.recommendations,
      errorMsg: ''
    })
  },

  onInput: function (e) {
    this.setData({ inputValue: e.detail.value })
  },

  // ★ 快捷提问：点预设问题按钮，一键填入并直接发送
  onQuickAsk: function (e) {
    var q = (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.q) || ''
    if (!q || this.data.loading) return
    this.setData({ inputValue: q })
    this.onSend()
  },

  onSend: function () {
    var text = (this.data.inputValue || '').trim()
    if (!text || this.data.loading) return

    // ★ 免费用户每日对话额度检查（会员不限）
    if (!this.data.isPro && _getUsed() >= FREE_DAILY_LIMIT) {
      this.setData({
        quotaExhausted: true,
        errorMsg: '今日 AI 对话免费次数已用完（' + FREE_DAILY_LIMIT + '/' + FREE_DAILY_LIMIT + '），升级会员可无限畅聊～'
      })
      return
    }

    var messages = this.data.messages.concat([{ role: 'user', content: text }])
    this.setData({ messages: messages, inputValue: '', loading: true, toView: 'coachBottom' })
    this._saveMessages()   // ★ 用户消息先落盘
    var self = this
    var profile = studyProfile.buildProfile()
    // ★ 注入实时学习摘要（让教练的回答更贴合当前状态）
    try {
      var dm = dataManager
      var st = dm.getStats()
      var streak = dm.getStreakInfo()
      profile.realtime = {
        streakDays: streak.streakDays || 0,
        todayWords: streak.todayWords || 0,
        totalLearned: st.totalLearned || 0,
        totalMastered: st.totalMastered || 0,
        markedCount: st.markedCount || 0,
        reviewDue: st.reviewDue || 0
      }
    } catch (e) {}
    wx.cloud.callFunction({
      name: 'aiStudyCoach',
      data: { profile: profile, mode: 'chat', messages: messages.slice(-MAX_CHAT_SEND) },
      config: { timeout: 60000 },
      success: function (res) {
        var r = res && res.result
        if (!r || !r.ok || !r.reply) {
          self.setData({ loading: false, errorMsg: (r && r.error) || '回复失败，请重试' })
          return
        }
        // ★ 档案进化：对话中抽取的事实写回长期档案
        
        // ★ 去 Markdown 符号（**、## 等），小程序 text 不渲染
        var replyText = (r.reply || '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/###+/g, '')
        if (r.extractedFacts && r.extractedFacts.length) coachProfile.addFacts(r.extractedFacts)
        // ★ 免费用户：消耗一次每日额度
        var ph = self._buildPracticeHint(r.reply)
        var patch = {
          messages: self.data.messages.concat([{ role: 'assistant', content: replyText }]),
          loading: false,
          errorMsg: '',
          toView: 'coachBottom',
          practiceHint: ph.show,
          practiceHintText: ph.text
        }
        if (!self.data.isPro) {
          var u = _incUsed()
          patch.quotaLeft = Math.max(0, FREE_DAILY_LIMIT - u)
          patch.quotaExhausted = u >= FREE_DAILY_LIMIT
        }
        self.setData(patch)
        self._saveMessages()   // ★ 回复落盘
      },
      fail: function () {
        self.setData({ loading: false, errorMsg: '网络异常，请稍后重试' })
      }
    })
  },

  onRecommendTap: function (e) {
    var idx = e.currentTarget.dataset.index
    var rec = (idx !== undefined && this.data.recommendations) ? this.data.recommendations[idx] : null
    if (!rec) return
    var bankId = this.data.bankId || ''

    // ★ 只有"练谓语动词"类才进入练习场（语音练习场）
    if (this._isVerbPractice(rec)) {
      // ★ 付费拦截：免费用户不进练习场、不弹付费墙，直接提示"这是会员项目"
      if (!this.data.isPro) {
        wx.showToast({ title: '这是会员项目', icon: 'none' })
        return
      }
      var base = '/pages/practice-article/practice-article?bankId=' + encodeURIComponent(bankId) + '&fromCoach=1'
      var gk = String(rec.grammarKey || '').replace(/[^\x00-\x7F]/g, '').trim()
      var url = base
      if (gk) {
        url += '&grammar=' + encodeURIComponent(gk) + '&grammarLabel=' + encodeURIComponent(rec.title || '')
      } else {
        var genre = this._mapTemplateToGenre(rec.template, bankId)
        url += '&genre=' + encodeURIComponent(genre)
        if (rec.template) url += '&genreLabel=' + encodeURIComponent(rec.template)
      }
      wx.navigateTo({ url: url })
      return
    }

    // ★ 其余（生成短文 / 其他语法专项）：优先跳「AI短文」页（免费直接生成），不再跳练习场
    //   注意：ai-reader 是 tabBar 页，必须用 switchTab，且不能带 query（页面自行读当前词库）
    wx.switchTab({ url: '/pages/ai-reader/ai-reader' })
  },

  // 把 AI 给的模板名映射到语境练习场的风格 key（映射不到则用该词库真题风，再退 story）
  _mapTemplateToGenre: function (template, bankId) {
    var t = String(template || '').toLowerCase()
    var map = {
      '真题风': 'exam',       // 真题风 → 按词库校正为对应真题 key
      '故事星球·科幻': 'story',
      '故事星球·悬疑': 'story',
      '故事星球·旅行': 'daily',
      '故事星球·抒情': 'essay',
      '故事星球·商业': 'argument',
      '漫威': 'marvel',
      '人生体验': 'daily',
      '雅思考试风': 'exam'    // 雅思风同属真题体系，按词库校正（仅 quanya 有 ielts 风）
    }
    var g = null
    for (var k in map) {
      if (t.indexOf(k.toLowerCase()) >= 0) { g = map[k]; break }
    }
    if (!g) {
      // 考试词库默认真题风
      var examMap = { cet4: 'cet4exam', cet6: 'cet6exam', gaokao: 'gaokaoexam', quanya: 'ielts', ky: 'kaoyan' }
      g = examMap[bankId] || 'story'
    } else if (g === 'exam') {
      // 真题风 / 雅思风：映射为当前词库的真题 key（考试词库才有真题风，否则兜底 story）
      var em = { cet4: 'cet4exam', cet6: 'cet6exam', gaokao: 'gaokaoexam', quanya: 'ielts', ky: 'kaoyan' }
      g = em[bankId] || 'story'
    }
    return g
  },

  onGoPractice: function () {
    // ★ 付费拦截：免费用户不跳进练习场、不弹付费墙，直接提示"这是会员项目"
    if (!this.data.isPro) {
      wx.showToast({ title: '这是会员项目', icon: 'none' })
      return
    }
    wx.navigateTo({ url: '/pages/practice/practice' })
  },

  onRetry: function () {
    this._callAnalysis()
  },

  // ★ 升级引导：打开付费弹窗（AI 无限畅聊）
  onOpenPaywall: function () {
    this.setData({ showPaywall: true })
  },
  onPaywallPaid: function () {
    // 升级成功：刷新会员态，恢复无限畅聊
    var pro = membershipService.isPro()
    this.setData({
      showPaywall: false,
      isPro: pro,
      quotaLeft: pro ? -1 : Math.max(0, FREE_DAILY_LIMIT - _getUsed()),
      quotaExhausted: false,
      errorMsg: ''
    })
    wx.showToast({ title: '已开通，畅聊吧！', icon: 'success' })
  },
  onPaywallClose: function () {
    this.setData({ showPaywall: false })
  }
})
