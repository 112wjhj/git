/**
 * ECDICT 下载脚本 - 尝试多个镜像源
 */
const fs = require('fs');
const https = require('https');
const path = require('path');

const EC_PATH = path.join(__dirname, '_ecdict.csv');

// 多个下载源（GitHub raw + 国内镜像）
const URLS = [
  'https://gh-proxy.com/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://ghproxy.net/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://mirror.ghproxy.com/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
  'https://github.com/skywind3000/ECDICT/raw/master/ecdict.csv',
];

function downloadFrom(url, timeoutMs) {
  return new Promise(function(resolve, reject) {
    const req = https.get(url, { timeout: timeoutMs }, function(res) {
      // 跟随重定向
      if (res.statusCode === 301 || res.statusCode === 302) {
        res.resume();
        if (res.headers.location) {
          downloadFrom(res.headers.location, timeoutMs).then(resolve).catch(reject);
        } else {
          reject(new Error('重定向但无 Location'));
        }
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error('HTTP ' + res.statusCode));
        return;
      }

      const total = parseInt(res.headers['content-length'] || '0', 10);
      let downloaded = 0;
      let lastLog = 0;
      const file = fs.createWriteStream(EC_PATH);

      res.on('data', function(chunk) {
        downloaded += chunk.length;
        if (Date.now() - lastLog > 2000) {
          lastLog = Date.now();
          const pct = total > 0 ? (downloaded / total * 100).toFixed(0) : '?';
          const mb = (downloaded / 1024 / 1024).toFixed(1);
          process.stdout.write('\r  下载中... ' + mb + 'MB' + (total > 0 ? ' (' + pct + '%)' : ''));
        }
      });

      res.pipe(file);
      file.on('finish', function() {
        file.close();
        const sizeMB = (fs.statSync(EC_PATH).size / 1024 / 1024).toFixed(1);
        resolve(sizeMB);
      });
      file.on('error', function(e) {
        fs.unlinkSync(EC_PATH);
        reject(e);
      });
    });

    req.on('timeout', function() {
      req.destroy(new Error('超时'));
    });
    req.on('error', function(e) {
      try { fs.unlinkSync(EC_PATH); } catch (x) {}
      reject(e);
    });
  });
}

async function main() {
  console.log('ECDICT 下载脚本');
  console.log('目标: ' + EC_PATH + '\n');

  for (let i = 0; i < URLS.length; i++) {
    const url = URLS[i];
    console.log('\n[源 ' + (i + 1) + '/' + URLS.length + '] ' + url.substring(0, 80) + '...');
    try {
      const sizeMB = await downloadFrom(url, 180000);  // 3 分钟超时
      console.log('\n  ✅ 成功! 大小: ' + sizeMB + 'MB');
      console.log('\n下载完成，可以运行: node gen_freq_tags.js');
      return;
    } catch (e) {
      console.log('\n  ❌ 失败: ' + (e.message || e.code || e));
    }
  }

  console.error('\n❌ 所有下载源均失败。');
  console.error('请手动下载 ecdict.csv:');
  console.error('  方式1: 浏览器打开 https://github.com/skywind3000/ECDICT/releases');
  console.error('  方式2: git clone https://github.com/skywind3000/ECDICT.git');
  console.error('下载后保存为: ' + EC_PATH);
  process.exit(1);
}

main();
