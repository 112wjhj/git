const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

var TEMPLATE_ID_TEAM = 'Xu9X7CjpqG1dNNivxsZZDa6Zqc-ipi6Dav8RzUzovUI'
var PAGE_SIZE = 100

/**
 * 定时触发器：每天 21:00 执行（config.json triggers）
 * 查所有队伍 → 找出今日还有成员未打卡的队伍
 * → 给【已打卡成员】发订阅消息提醒「你的搭子还没打卡」
 * 订阅消息为一次性额度，43101（未订阅/额度耗尽）静默跳过
 */
exports.main = async (event, context) => {
  var today = _formatDate(Date.now())
  var sent = 0
  var teamsScanned = 0
  var page = 0

  console.log('[sendTeamReminder] 执行 | 日期:', today)

  try {
    // 分页查所有队伍
    while (true) {
      var teamRes = await db.collection('teams')
        .skip(page * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .get()

      var teams = teamRes.data || []
      if (teams.length === 0) break
      teamsScanned += teams.length

      for (var i = 0; i < teams.length; i++) {
        var team = teams[i]
        var members = team.members || []
        if (members.length === 0) continue

        var checkins = team.checkins || {}
        var todayList = checkins[today] || []

        // 全队已打卡 → 跳过
        var allChecked = members.every(function (m) { return todayList.indexOf(m.openid) >= 0 })
        if (allChecked) continue

        // 已打卡成员（收提醒的人）、未打卡人数
        var checkedMembers = members.filter(function (m) { return todayList.indexOf(m.openid) >= 0 })
        var uncheckedCount = members.length - checkedMembers.length
        if (uncheckedCount === 0) continue

        // 给每个已打卡成员发提醒
        for (var j = 0; j < checkedMembers.length; j++) {
          var target = checkedMembers[j].openid
          try {
            var result = await cloud.openapi.subscribeMessage.send({
              touser: target,
              templateId: TEMPLATE_ID_TEAM,
              page: 'pages/index/index',
              data: {
                // 模板字段：thing4(事项描述≤20字)、time23(提醒时间)、time2(事项时间)、number16(事项数目)
                thing4: { value: '你的搭子还没打卡，喊TA一起背词吧' },
                time23: { value: '21:00' },
                time2: { value: '今天 21:00' },
                number16: { value: String(uncheckedCount) }
              }
            })
            if (result.errCode === 0) {
              sent++
            } else if (result.errCode !== 43101) {
              console.warn('[sendTeamReminder] 发送返回非0 openid:', target, 'errCode:', result.errCode)
            }
          } catch (sendErr) {
            // 43101 = 用户未订阅/额度耗尽，静默跳过
            if (sendErr.errCode !== 43101) {
              console.warn('[sendTeamReminder] 发送异常 openid:', target, 'errCode:', sendErr.errCode)
            }
          }
          // 限速
          await new Promise(function (r) { setTimeout(r, 200) })
        }
      }

      if (teams.length < PAGE_SIZE) break
      page++
    }

    console.log('[sendTeamReminder] 完成 | 队伍:', teamsScanned, '| 发送:', sent)
    return { ok: true, teamsScanned: teamsScanned, sent: sent }

  } catch (err) {
    console.error('[sendTeamReminder] ❌ 失败:', err.message)
    return { ok: false, error: err.message, teamsScanned: teamsScanned, sent: sent }
  }
}

/** YYYY-MM-DD */
function _formatDate(ts) {
  var d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}
