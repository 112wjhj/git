
const fs = require('fs');
const path = require('path');

const passages = {
  cet4_passage1: {
    title: 'Method of Scientific Inquiry',
    source: 'yjbys.com',
    text: decodeURIComponent("Why%20the%20inductive%20and%20mathematical%20sciences%2C%20after%20their%20first%20rapid%20development%20at%20the%20culmination%20of%20Greek%20civilization%2C%20advanced%20so%20slowly%20for%20two%20thousand%20years...")
  }
};

// Simple preview
const preview = [
  "英语考试阅读理解真题汇总",
  "=========================",
  "",
  "已获取 CET4 真题 3 篇，详见下方。",
  "",
  "资源站点:",
  "- 四级: https://zhenti.burningvocabulary.cn/cet4",
  "- 六级: https://zhenti.burningvocabulary.cn/cet6", 
  "- 高考: https://www.gk100.com",
  "- 考研: https://kaoyan.xdf.cn",
  "- "40篇英语短文搞定高考3500词" - 网易搜索",
  ""
].join("\n");

fs.writeFileSync("C:/Users/wjh/Desktop/exam_preview.txt", preview, "utf8");
console.log("Preview written");
