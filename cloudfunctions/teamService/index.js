const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

var MAX_MEMBERS = 5

/**
 * 搭子打卡系统 - 队伍服务
 * 动作分发：create / join / checkin / getMyTeam / quit / invite
 */
exports.main = async (event, context) => {
  var wxContext = cloud.getWXContext()
  var openid = wxContext.OPENID
  var action = event && event.action

  if (!openid) return { ok: false, error: 'no_openid' }

  try {
    switch (action) {
      case 'create':
        return await _create(openid, event)
      case 'join':
        return await _join(openid, event)
      case 'checkin':
        return await _checkin(openid, event)
      case 'getMyTeam':
        return await _getMyTeam(openid)
      case 'quit':
        return await _quit(openid)
      case 'invite':
        return await _invite(openid)
      default:
        return { ok: false, error: 'unknown_action' }
    }
  } catch (e) {
    console.error('[teamService]', action, 'error:', e.message)
    return { ok: false, error: e.message }
  }
}

/** 创建队伍 */
async function _create(openid, event) {
  // 检查用户是否已有队伍
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (mine.data && mine.data.length > 0) return { ok: false, error: '已有队伍' }

  var teamName = (event.teamName || '').toString().trim() || '我的搭子队伍'
  var now = Date.now()

  var addRes = await db.collection('teams').add({
    data: {
      leaderOpenid: openid,
      teamName: teamName,
      members: [{
        openid: openid,
        nickName: event.nickName || '',
        avatarUrl: event.avatarUrl || '',
        joinedAt: now
      }],
      checkins: {},
      currentStreak: 0,
      lastCheckinDate: '',
      createdAt: now
    }
  })
  var teamId = addRes._id

  // 写 user_teams 索引
  await db.collection('user_teams').add({
    data: { openid: openid, teamId: teamId, joinedAt: now }
  })

  console.log('[teamService] create ok | teamId:', teamId, '| leader:', openid)
  return { ok: true, teamId: teamId }
}

/** 加入队伍 */
async function _join(openid, event) {
  var teamId = event.teamId
  if (!teamId) return { ok: false, error: '队伍不存在' }

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) return { ok: false, error: '队伍不存在' }
  var team = teamRes.data

  var members = team.members || []
  if (members.length >= MAX_MEMBERS) return { ok: false, error: '队伍已满' }

  // 已在队伍里（防重复加入）
  var inTeam = members.some(function (m) { return m.openid === openid })
  if (inTeam) return { ok: false, error: '已有队伍' }

  // 用户是否已有其他队伍
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (mine.data && mine.data.length > 0) return { ok: false, error: '已有队伍' }

  var now = Date.now()
  await db.collection('teams').doc(teamId).update({
    data: {
      members: _.push([{
        openid: openid,
        nickName: event.nickName || '',
        avatarUrl: event.avatarUrl || '',
        joinedAt: now
      }])
    }
  })

  // 写 user_teams 索引
  await db.collection('user_teams').add({
    data: { openid: openid, teamId: teamId, joinedAt: now }
  })

  console.log('[teamService] join ok | teamId:', teamId, '| openid:', openid)
  return { ok: true }
}

/** 今日打卡 */
async function _checkin(openid, event) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) return { ok: false, error: '队伍不存在' }
  var team = teamRes.data

  var today = _formatDate(Date.now())
  var checkins = team.checkins || {}
  var todayList = checkins[today] || []

  // 今日已打卡
  if (todayList.indexOf(openid) >= 0) return { ok: false, error: '今日已打卡' }

  // 写入打卡记录
  todayList.push(openid)
  var newCheckins = Object.assign({}, checkins)
  newCheckins[today] = todayList

  // 计算连续打卡：昨天打过 → streak+1；否则从1开始
  var streak = (team.currentStreak || 0)
  var lastDate = team.lastCheckinDate || ''
  if (_isYesterday(lastDate, today)) {
    streak = streak + 1
  } else {
    streak = 1
  }

  await db.collection('teams').doc(teamId).update({
    data: {
      checkins: newCheckins,
      lastCheckinDate: today,
      currentStreak: streak
    }
  })

  console.log('[teamService] checkin ok | teamId:', teamId, '| openid:', openid, '| streak:', streak)
  return { ok: true, streak: streak }
}

/** 查询我的队伍状态 */
async function _getMyTeam(openid) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) {
    // 队伍已被删除/解散，清理索引
    await db.collection('user_teams').where({ openid: openid }).remove().catch(function () {})
    return { ok: false, error: '无队伍' }
  }
  var team = teamRes.data

  var today = _formatDate(Date.now())
  var checkins = team.checkins || {}
  var todayChecked = checkins[today] || []

  return {
    ok: true,
    team: {
      teamId: teamId,
      teamName: team.teamName || '',
      leaderOpenid: team.leaderOpenid || '',
      members: team.members || [],
      checkins: checkins,
      currentStreak: team.currentStreak || 0,
      lastCheckinDate: team.lastCheckinDate || '',
      todayChecked: todayChecked,
      myOpenid: openid
    }
  }
}

/** 退出队伍 */
async function _quit(openid) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) {
    // 队伍已不存在，直接清索引
    await db.collection('user_teams').where({ openid: openid }).remove().catch(function () {})
    return { ok: true }
  }
  var team = teamRes.data

  var members = (team.members || []).filter(function (m) { return m.openid !== openid })

  if (members.length === 0) {
    // 只剩自己 → 解散队伍
    await db.collection('teams').doc(teamId).remove().catch(function () {})
  } else {
    var updateData = { members: members }
    // 队长退出 → 移交给 members[0]
    if (team.leaderOpenid === openid) {
      updateData.leaderOpenid = members[0].openid
    }
    await db.collection('teams').doc(teamId).update({ data: updateData })
  }

  // 清 user_teams 索引
  await db.collection('user_teams').where({ openid: openid }).remove().catch(function () {})

  console.log('[teamService] quit ok | teamId:', teamId, '| openid:', openid)
  return { ok: true }
}

/** 邀请信息（校验人数） */
async function _invite(openid) {
  var mine = await db.collection('user_teams').where({ openid: openid }).limit(1).get()
  if (!mine.data || mine.data.length === 0) return { ok: false, error: '无队伍' }
  var teamId = mine.data[0].teamId

  var teamRes = await db.collection('teams').doc(teamId).get().catch(function () { return null })
  if (!teamRes || !teamRes.data) return { ok: false, error: '队伍不存在' }
  var team = teamRes.data

  var members = team.members || []
  if (members.length >= MAX_MEMBERS) return { ok: false, error: '队伍已满' }

  return { ok: true, teamId: teamId, teamName: team.teamName || '', memberCount: members.length }
}

/** YYYY-MM-DD */
function _formatDate(ts) {
  var d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/** lastDate 是否是 today 的昨天 */
function _isYesterday(lastDate, today) {
  if (!lastDate) return false
  var t = new Date(today + 'T00:00:00')
  t.setDate(t.getDate() - 1)
  var y = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
  return lastDate === y
}
