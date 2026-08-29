/**
 * 选词页薄壳 — 逻辑在 services/examEngine（四分包共享，v2 收敛）
 * ★ 分享路径区分分包：bank2
 */
const { createExamPage } = require('../../../services/examEngine')

Page(createExamPage('/subpkg_bank2/pages/exam/exam'))
