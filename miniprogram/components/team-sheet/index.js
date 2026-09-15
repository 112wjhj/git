/**
 * 搭子打卡 · 半屏弹层组件（从 pages/team 迁移）
 * ─────────────────────────────
 * ★ 上滑弹出，下滑手势/点遮罩/点 ✕ 关闭，不再跳转页面
 * ★ 用法：<team-sheet show="{{teamSheetShow}}" options="{{teamSheetOptions}}" bind:close="onTeamSheetClose" />
 *   options.joinTeamId — 邀请卡片进入时自动加入队伍
 * ★ 邀请分享：open-type="share" 触发宿主页面 onShareAppMessage，
 *   组件先把分享配置写入 getApp().globalData._teamShare（宿主读取后清除）
 * ★ 每日打卡由学习完成自动触发（study 页 fire-and-forget 调 teamService.checkin）
 */
const subscribeMessage = require('../../utils/subscribeMessage')

/** 今天日期 YYYY-MM-DD（与云端 checkins 日期键格式一致） */
function _todayStr() {
  const d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

Component({
  properties: {
    show: { type: Boolean, value: false },
    options: { type: Object, value: {} }
  },

  data: {
    loading: true,
    hasTeam: false,
    errMsg: '',
    teamName: '',
    isLeader: false,
    members: [],
    currentStreak: 0,
    progressText: '',
    teamFull: false,
    todayCheckedIn: false,
    showCreate: false,
    createName: '',
    showJoin: false,
    joinCode: '',
    membersExpanded: false,  // ★ 成员列表默认收起（摘要行显示人数）
    dragY: 0,
    showTeamReward: false,   // ★ 搭子连续打卡奖励弹窗
    teamRewardCoupon: null,
    themeClass: ''
  },

  observers: {
    show(val) {
      this._syncTheme()
      if (!val) return
      var opts = this.data.options || {}
      if (opts.joinTeamId) {
        // ★ 邀请卡片进入：自动加入队伍
        this._joinByCode(opts.joinTeamId, true)
      } else if (this.data.hasTeam) {
        // 已有队伍：静默刷新成员打卡状态
        this._loadMyTeam(true)
      } else {
        this._loadMyTeam()
      }
    }
  },

  lifetimes: {
    created() {
      this._myOpenid = ''       // 自己的 openid（异步获取，用于队长/自己标记）
      this._shareTeamId = ''    // 分享卡片用 teamId
      this._joining = false
      // 异步获取自己的 openid（拿不到不影响主流程）
      // ★ 云成本审计：openid 已被 membershipService 缓存在 qb_dev_openid，先读本地；没有再调云函数
      var self = this
      var cachedOpenid = ''
      try { cachedOpenid = wx.getStorageSync('qb_dev_openid') || '' } catch (e) {}
      if (cachedOpenid) {
        this._myOpenid = cachedOpenid
      } else {
        wx.cloud.callFunction({ name: 'getOpenid' })
          .then(function (res) {
            var oid = (res.result && res.result.openid) || ''
            self._myOpenid = oid
            if (oid) { try { wx.setStorageSync('qb_dev_openid', oid) } catch (e) {} }
          })
          .catch(function () {})
      }
    }
  },

  methods: {
    /** 夜间模式同步 */
    _syncTheme() {
      try {
        var dark = wx.getStorageSync('themeMode') === 'dark'
        var tc = dark ? 'theme-dark' : ''
        if (this.data.themeClass !== tc) this.setData({ themeClass: tc })
      } catch (e) {}
    },

    // ===== 弹层交互 =====
    onMaskTap() { this.onClose() },
    noop() {},
    onClose() {
      this.setData({ show: false, dragY: 0 })
      this.triggerEvent('close')
    },
    onGripTouchStart(e) { this._gripY = e.touches[0].clientY },
    onGripTouchMove(e) {
      var dy = e.touches[0].clientY - this._gripY
      if (dy > 0) this.setData({ dragY: dy })
    },
    onGripTouchEnd() {
      if (this.data.dragY > 100) this.onClose()
      else this.setData({ dragY: 0 })
    },

    // ===== 加载我的队伍 =====
    _loadMyTeam(silent) {
      var self = this
      if (!silent) this.setData({ loading: true })
      wx.cloud.callFunction({ name: 'teamService', data: { action: 'getMyTeam' } })
        .then(function (res) {
          var r = res.result || {}
          if (r.ok && r.team) self._applyTeam(r.team)
          else self.setData({ loading: false, hasTeam: false, errMsg: '' })
        })
        .catch(function (err) {
          console.warn('[team-sheet] getMyTeam 失败:', err)
          self.setData({ loading: false, hasTeam: false, errMsg: '队伍服务暂不可用，请稍后重试' })
        })
    },

    // ===== 应用队伍数据 =====
    _applyTeam(team) {
      var today = _todayStr()
      var checkins = (team && team.checkins) || {}
      var todayList = checkins[today] || []
      var leaderOpenid = (team && (team.leaderOpenid || team.leader)) || ''
      var myOpenid = this._myOpenid
      var members = (team && team.members) || []

      var list = members.map(function (m) {
        var checked = todayList.indexOf(m.openid) >= 0
        if (m.checkedInToday !== undefined) checked = !!m.checkedInToday
        return {
          openid: m.openid,
          nickName: m.nickName || '搭子',
          avatarUrl: m.avatarUrl || '',
          checkedInToday: checked,
          isLeader: !!(leaderOpenid && m.openid === leaderOpenid),
          isSelf: !!(myOpenid && m.openid === myOpenid)
        }
      })

      var myChecked = !!(myOpenid && todayList.indexOf(myOpenid) >= 0)
      var streak = (team && team.currentStreak) || 0

      this._shareTeamId = (team && (team._id || team.teamId)) || ''
      this._prefetchInvite()
      this._writeShareConfig()

      // ★ 搭子连续打卡奖励：检测云端 coupon（vip_days + source=team）→ 弹窗领取
      this._checkTeamReward()

      this.setData({
        loading: false,
        hasTeam: true,
        errMsg: '',
        teamName: (team && team.teamName) || '我的队伍',
        isLeader: !!(team && team.isLeader) || !!(myOpenid && leaderOpenid === myOpenid),
        members: list,
        currentStreak: streak,
        progressText: streak + '/7 天',
        teamFull: members.length >= 5,
        todayCheckedIn: myChecked,
        showCreate: false,
        showJoin: false
      })
    },

    /** 预取邀请用的 teamId（静默，失败不影响） */
    _prefetchInvite() {
      var self = this
      if (this._shareTeamId) { this._writeShareConfig(); return }
      wx.cloud.callFunction({ name: 'teamService', data: { action: 'invite' } })
        .then(function (res) {
          var r = res.result || {}
          if (r.ok && (r.teamId || (r.team && r.team._id))) {
            self._shareTeamId = r.teamId || (r.team && r.team._id)
            self._writeShareConfig()
          }
        })
        .catch(function () {})
    },

    /** ★ 把邀请分享配置写入 globalData（宿主页面 onShareAppMessage 读取） */
    _writeShareConfig() {
      try {
        var app = getApp()
        if (!app || !app.globalData) return
        if (this._shareTeamId) {
          app.globalData._teamShare = {
            title: '和我一起打卡背单词！',
            path: '/pages/profile/profile?joinTeamId=' + this._shareTeamId
          }
        } else {
          app.globalData._teamShare = { title: '七遍词 · 搭子打卡', path: '/pages/profile/profile' }
        }
      } catch (e) {}
    },

    /** 展开/收起成员列表 */
    onToggleMembers() { this.setData({ membersExpanded: !this.data.membersExpanded }) },

    // ===== 创建 / 加入输入 =====
    onShowCreate() { this.setData({ showCreate: true, showJoin: false }) },
    onShowJoin() { this.setData({ showJoin: true, showCreate: false }) },
    onCreateInput(e) { this.setData({ createName: e.detail.value }) },
    onJoinInput(e) { this.setData({ joinCode: e.detail.value }) },

    // ===== 创建队伍 =====
    onCreateTeam() {
      var name = (this.data.createName || '').trim()
      var self = this
      wx.cloud.callFunction({ name: 'teamService', data: { action: 'create', teamName: name } })
        .then(function (res) {
          var r = res.result || {}
          if (r.ok && r.team) {
            self._applyTeam(r.team)
            self._requestTeamSubscribe()
            wx.showToast({ title: '队伍创建成功 🎉', icon: 'none' })
          } else {
            wx.showToast({ title: r.error || '创建失败', icon: 'none' })
          }
        })
        .catch(function (err) {
          console.warn('[team-sheet] create 失败:', err)
          wx.showToast({ title: '创建失败，请稍后重试', icon: 'none' })
        })
    },

    // ===== 加入队伍（输入邀请码）=====
    onJoinTeam() {
      var code = (this.data.joinCode || '').trim()
      if (!code) { wx.showToast({ title: '请输入邀请码', icon: 'none' }); return }
      this._joinByCode(code, false)
    },

    /** 加入队伍（code = teamId；分享进入时 auto=true，失败回退到无队伍入口） */
    _joinByCode(code, auto) {
      var self = this
      this._joining = true
      wx.showLoading({ title: '加入中...', mask: true })
      wx.cloud.callFunction({ name: 'teamService', data: { action: 'join', teamId: code } })
        .then(function (res) {
          wx.hideLoading()
          self._joining = false
          var r = res.result || {}
          if (r.ok && r.team) {
            self._applyTeam(r.team)
            self._requestTeamSubscribe()
            if (!auto) wx.showToast({ title: '加入成功 🎉', icon: 'none' })
          } else {
            wx.showModal({ title: '加入失败', content: r.error || '队伍不存在或已满', showCancel: false })
            self.setData({ loading: false, hasTeam: false })
          }
        })
        .catch(function (err) {
          wx.hideLoading()
          self._joining = false
          console.warn('[team-sheet] join 失败:', err)
          wx.showModal({ title: '加入失败', content: '网络异常，请稍后重试', showCancel: false })
          self.setData({ loading: false, hasTeam: false })
        })
    },

    // ===== 邀请队友 =====
    onInviteTap() {
      var self = this
      if (this.data.teamFull) { wx.showToast({ title: '队伍已满（最多 5 人）', icon: 'none' }); return }
      // 调 invite 确保拿到分享用的 teamId（open-type=share 会自动拉起分享面板，宿主页面 onShareAppMessage 读取 globalData._teamShare）
      wx.cloud.callFunction({ name: 'teamService', data: { action: 'invite' } })
        .then(function (res) {
          var r = res.result || {}
          if (r.ok && (r.teamId || (r.team && r.team._id))) {
            self._shareTeamId = r.teamId || (r.team && r.team._id)
            self._writeShareConfig()
            wx.showToast({ title: '选择好友，发送邀请卡片', icon: 'none' })
          } else {
            wx.showToast({ title: r.error || '邀请失败', icon: 'none' })
          }
        })
        .catch(function () { wx.showToast({ title: '邀请失败，请稍后重试', icon: 'none' }) })
    },

    // ===== 退出队伍 =====
    onQuitTeam() {
      var self = this
      wx.showModal({
        title: '退出队伍',
        content: '退出后需重新邀请才能加入，确定退出吗？',
        confirmText: '退出',
        confirmColor: '#EF4444',
        success: function (res) {
          if (!res.confirm) return
          wx.cloud.callFunction({ name: 'teamService', data: { action: 'quit' } })
            .then(function (res2) {
              var r = res2.result || {}
              if (r.ok) {
                self._shareTeamId = ''
                self._writeShareConfig()
                self.setData({ loading: false, hasTeam: false, errMsg: '', showCreate: false, showJoin: false })
                wx.showToast({ title: '已退出队伍', icon: 'none' })
              } else {
                wx.showToast({ title: r.error || '退出失败', icon: 'none' })
              }
            })
            .catch(function () { wx.showToast({ title: '退出失败，请稍后重试', icon: 'none' }) })
        }
      })
    },

    // ===== 请求搭子订阅授权（每天可弹一次补额度，失败静默）=====
    _requestTeamSubscribe() {
      try {
        subscribeMessage.requestTeamSubscribe().catch(function () {})
      } catch (e) {}
    },

    // ===== ★ 搭子连续打卡奖励：检测云端 coupon 并弹窗领取 =====
    _checkTeamReward() {
      var self = this
      try {
        var membershipService = require('../../services/membershipService')
        // ★ 先强制同步云端会员态（拿到刚发放的搭子奖励 coupon，避免 24h 缓存延迟）
        membershipService.refreshFromCloud(true).then(function (m) {
          var coupon = (m && m.coupon) || null
          if (!coupon || coupon.type !== 'vip_days' || coupon.source !== 'team') return
          // 已领取过（本地标记）或非本队来源 → 跳过
          var claimedKey = 'qb_team_reward_claimed_' + (coupon.tier || '')
          try {
            if (wx.getStorageSync(claimedKey)) return
          } catch (e) {}
          self.setData({ showTeamReward: true, teamRewardCoupon: coupon })
        }).catch(function () {})
      } catch (e) {}
    },

    /** 领取搭子奖励 → 直接发放会员天数 */
    onTeamRewardClaim() {
      var self = this
      var coupon = this.data.teamRewardCoupon || {}
      var days = coupon.days || 2
      try {
        var membershipService = require('../../services/membershipService')
        var r = membershipService.grantVipDays(days)
        var claimedKey = 'qb_team_reward_claimed_' + (coupon.tier || '')
        try { wx.setStorageSync(claimedKey, Date.now()) } catch (e) {}
        this.setData({ showTeamReward: false })
        wx.showModal({
          title: '🎉 搭子奖励已到账',
          content: (coupon.title || '搭子连续打卡奖励') + '：' + days + ' 天会员已发放！',
          showCancel: false,
          confirmText: '太棒了'
        })
      } catch (e) {
        wx.showToast({ title: '领取失败，请稍后重试', icon: 'none' })
      }
    },

    /** 关闭搭子奖励弹窗（不领取，稍后再说） */
    onTeamRewardClose() {
      this.setData({ showTeamReward: false })
    },

    // ===== 搭子打卡实时提醒（手动开启 / 补充今日额度）=====
    onTapTeamRemind() {
      wx.showLoading({ title: '请求授权...', mask: true })
      try {
        subscribeMessage.requestTeamSubscribe().then(function (res) {
          wx.hideLoading()
          if (res && res.subscribed) {
            wx.showToast({ title: '已开启，搭子打卡实时提醒你', icon: 'none' })
          } else if (res && res.reason === 'cooldown') {
            wx.showModal({
              title: '暂无法再次请求',
              content: '你最近拒绝过订阅，3 天后可再次授权。',
              showCancel: false
            })
          } else if (res && res.reason === 'daily_done') {
            wx.showToast({ title: '今天已授权过，明天可再补充次数', icon: 'none' })
          } else if (res && res.reason === 'rejected') {
            wx.showModal({
              title: '未开启实时提醒',
              content: '需要在微信弹窗中选择「允许」，才能收到搭子打卡的实时提醒。',
              showCancel: false
            })
          } else {
            wx.showModal({ title: '请求失败', content: '未能拉起订阅授权，请稍后重试。', showCancel: false })
          }
        }).catch(function () {
          wx.hideLoading()
          wx.showToast({ title: '授权失败，请稍后重试', icon: 'none' })
        })
      } catch (e) {
        wx.hideLoading()
      }
    }
  }
})
