/**
 * 词库样式中心 —— 唯一数据源
 * 所有页面/组件通过 require('../utils/bankStyles') 引用，
 * 新增词库只需在此文件中添加一处。
 */
const BANK_STYLE = {
  gaokao:  { color: '#FB923C', bg: '#FFF7ED', border: '#FDBA74', icon: '📚', desc: '高考必备' },
  cet4:    { color: '#34D399', bg: '#ECFDF5', border: '#6EE7B7', icon: '📖', desc: '大学基础' },
  cet6:    { color: '#60A5FA', bg: '#EFF6FF', border: '#93C5FD', icon: '📗', desc: '进阶提升' },
  ky:      { color: '#A78BFA', bg: '#F5F3FF', border: '#C4B5FD', icon: '🎯', desc: '考研冲刺' },
  zhuanba: { color: '#FB7185', bg: '#FFF1F2', border: '#FDA4AF', icon: '🏆', desc: '专业八级' },
  zhuansi: { color: '#FBBF24', bg: '#FFFBEB', border: '#FCD34D', icon: '📘', desc: '专业四级' },
  ielts:   { color: '#22D3EE', bg: '#ECFEFF', border: '#67E8F9', icon: '🌍', desc: '雅思留学' },
  toefl:   { color: '#2DD4BF', bg: '#F0FDFA', border: '#5EEAD4', icon: '🌐', desc: '托福出国' },
  b1:      { color: '#8B5CF6', bg: '#F5F3FF', border: '#A78BFA', icon: '🔵', desc: 'CEFR B1 中级' },
  b2:      { color: '#6366F1', bg: '#EEF2FF', border: '#818CF8', icon: '🟣', desc: 'CEFR B2 中高级' },
  c1:      { color: '#EC4899', bg: '#FDF2F8', border: '#F472B6', icon: '🔴', desc: 'CEFR C1 高级' },
  c2:      { color: '#DC2626', bg: '#FEF2F2', border: '#FCA5A5', icon: '💎', desc: 'CEFR C2 精通' },
  zhongkao:  { color: '#F97316', bg: '#FFF7ED', border: '#FDBA74', icon: '🎒', desc: '中考必备' },
  gaozhikao: { color: '#06B6D4', bg: '#ECFEFF', border: '#67E8F9', icon: '🔧', desc: '高职考冲刺' },
  zhuanshengben: { color: '#10B981', bg: '#ECFDF5', border: '#6EE7B7', icon: '🎓', desc: '专升本上岸' },
  xiaoxue: { color: '#F59E0B', bg: '#FFFBEB', border: '#FCD34D', icon: '✏️', desc: '小学启蒙' },
  xuewei: { color: '#8B5CF6', bg: '#F5F3FF', border: '#A78BFA', icon: '🎓', desc: '学士学位英语' },
}

module.exports = BANK_STYLE
