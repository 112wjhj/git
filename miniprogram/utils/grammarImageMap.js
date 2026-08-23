/**
 * 语法图解云端映射表（静态，由构建脚本上传后生成）
 * ─────────────────────────────
 * key = 语法点 genKey（与 grammarDiagrams.js 的 GEN_PROMPTS 对齐）
 * value = 云存储 fileID（cloud://...）
 *
 * 所有图片已上传至云存储 grammar_images/<key>.png，
 * 运行时按 key 直接拉取，无需打包本地图。
 */
var CLOUD_MAP = {
  "present_simple": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/present_simple.png",
  "past_simple": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/past_simple.png",
  "past_continuous": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/past_continuous.png",
  "past_perfect": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/past_perfect.png",
  "present_continuous": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/present_continuous.png",
  "present_perfect": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/present_perfect.png",
  "present_perfect_continuous": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/present_perfect_continuous.png",
  "future_simple": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/future_simple.png",
  "relative": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/relative.png",
  "adverbial": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/adverbial.png",
  "noun_clause": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/noun_clause.png",
  "passive": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/passive.png",
  "subjunctive": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/subjunctive.png",
  "nonfinite": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/nonfinite.png",
  "inversion": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/inversion.png",
  "emphatic": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/emphatic.png",
  "parallel": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/parallel.png",
  "rhetorical": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/rhetorical.png",
  "modal_perfect": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/modal_perfect.png",
  "absolute": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/absolute.png",
  "mixed_conditional": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/mixed_conditional.png",
  "prep_relative": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/prep_relative.png",
  "as_relative": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/as_relative.png",
  "appositive": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/appositive.png",
  "ellipsis": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/ellipsis.png",
  "parenthesis": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/parenthesis.png",
  "not_until": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/not_until.png",
  "perfect_participle": "cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/grammar_images/perfect_participle.png"
}

module.exports = { CLOUD_MAP: CLOUD_MAP }
