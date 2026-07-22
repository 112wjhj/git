// ==UserScript==
// @name         扇贝单词词库导出器
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  自动遍历扇贝单词书所有页面，一键导出Excel
// @author       You
// @match        https://www.shanbay.com/wordlist/*
// @match        https://web.shanbay.com/wordsweb/*
// @match        https://www.shanbay.com/wordbook/*
// @grant        GM_addStyle
// @grant        GM_setClipboard
// ==/UserScript==

(function() {
    'use strict';

    // ====== 样式 ======
    GM_addStyle(`
        #sb-exporter-panel {
            position: fixed;
            top: 80px;
            right: 20px;
            z-index: 99999;
            background: #fff;
            border: 2px solid #4A90D9;
            border-radius: 12px;
            padding: 16px 20px;
            width: 280px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.15);
            font-family: -apple-system, 'Microsoft YaHei', sans-serif;
            font-size: 14px;
        }
        #sb-exporter-panel h3 {
            margin: 0 0 10px 0;
            color: #4A90D9;
            font-size: 16px;
        }
        #sb-exporter-panel .info {
            color: #666;
            margin: 6px 0;
            font-size: 13px;
        }
        #sb-exporter-panel .count {
            font-weight: bold;
            color: #333;
        }
        #sb-exporter-btn {
            display: block;
            width: 100%;
            padding: 10px;
            margin: 10px 0 5px 0;
            background: #4A90D9;
            color: #fff;
            border: none;
            border-radius: 6px;
            font-size: 15px;
            cursor: pointer;
            font-weight: bold;
        }
        #sb-exporter-btn:hover { background: #357ABD; }
        #sb-exporter-btn:disabled { background: #aaa; cursor: not-allowed; }
        #sb-exporter-status {
            color: #999;
            font-size: 12px;
            margin-top: 6px;
            min-height: 18px;
            word-break: break-all;
        }
        #sb-exporter-close {
            position: absolute;
            top: 8px;
            right: 12px;
            cursor: pointer;
            color: #999;
            font-size: 18px;
            line-height: 1;
        }
        #sb-exporter-close:hover { color: #333; }
    `);

    // ====== 工具：加载 SheetJS ======
    function loadSheetJS(callback) {
        if (typeof XLSX !== 'undefined') {
            callback(XLSX);
            return;
        }
        var script = document.createElement('script');
        script.src = 'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js';
        script.onload = function() { callback(XLSX); };
        document.head.appendChild(script);
    }

    // ====== 工具：模拟点击下一页 ======
    function clickNextPage() {
        // 尝试多种翻页按钮选择器
        var selectors = [
            'a.next', '.next a', '.pagination .next a',
            'a:contains("下一页")', 'a:contains("›")', 'a:contains(">")',
            '.page-item.next a', '[rel="next"]',
            // 扇贝常用翻页
            '.pager .next-page a', '.pagination a.next_page',
            '.wordbook-pagination .next',
            // 一些自定义翻页
            'button.next-page', '.btn-next'
        ];
        for (var sel of selectors) {
            var el = document.querySelector(sel);
            if (el && el.offsetParent !== null) { // 可见
                el.click();
                return true;
            }
        }
        // 尝试找最后一个页码+1
        var pages = document.querySelectorAll('.pagination a, .page-item a, .pager a');
        var maxPage = 0;
        for (var p of pages) {
            var num = parseInt(p.textContent.trim());
            if (!isNaN(num) && num > maxPage) maxPage = num;
        }
        // 如果找不到，返回false
        return false;
    }

    // ====== 提取当前页面的单词 ======
    function extractWords() {
        var words = [];
        
        // 尝试多种提取策略
        // 策略1: span2 + span10 (经典扇贝单词列表)
        var items = document.querySelectorAll('.span2');
        var meanings = document.querySelectorAll('.span10');
        if (items.length > 0 && items.length === meanings.length) {
            for (var i = 0; i < items.length; i++) {
                var en = items[i].textContent.trim();
                var zh = meanings[i].textContent.trim().replace(/\s+/g, ' ');
                if (en) words.push({en: en, zh: zh});
            }
            if (words.length > 0) return words;
        }
        
        // 策略2: table tr td
        var rows = document.querySelectorAll('.main-body table tr, .wordbook-wordlist table tr, .word-list-table tr');
        if (rows.length > 0) {
            for (var row of rows) {
                var cols = row.querySelectorAll('td');
                if (cols.length >= 2) {
                    var en = cols[0].textContent.trim();
                    var zh = cols[1].textContent.trim().replace(/\s+/g, ' ');
                    if (en && en.length > 0) words.push({en: en, zh: zh});
                }
            }
            if (words.length > 0) return words;
        }

        // 策略3: 任意class包含word的条目
        var wordItems = document.querySelectorAll('[class*="word-item"], [class*="wordItem"], .word-entry, .vocab-item');
        for (var item of wordItems) {
            var en = (item.querySelector('.word, [class*="word"], .en, .vocab') || {}).textContent;
            var zh = (item.querySelector('.meaning, [class*="mean"], [class*="def"], .zh, .translation, .definition') || {}).textContent;
            if (en && en.trim()) words.push({en: en.trim(), zh: (zh || '').trim().replace(/\s+/g, ' ')});
        }
        if (words.length > 0) return words;

        // 策略4: 单词书详情页（新版UI）
        var cardItems = document.querySelectorAll('.word-card, [class*="card"]');
        for (var card of cardItems) {
            var en = (card.querySelector('.word-text, [class*="word-text"], .vocab-word') || {}).textContent;
            var zh = (card.querySelector('.definition, .meaning-text, [class*="meaning"]') || {}).textContent;
            if (en && en.trim()) words.push({en: en.trim(), zh: (zh || '').trim().replace(/\s+/g, ' ')});
        }
        if (words.length > 0) return words;

        return words;
    }

    // ====== 获取当前页码 ======
    function getCurrentPage() {
        var url = new URL(window.location.href);
        var page = parseInt(url.searchParams.get('page'));
        return isNaN(page) ? 1 : page;
    }

    // ====== 获取总页数 ======
    function getTotalPages() {
        // 从分页控件获取
        var pageLinks = document.querySelectorAll('.pagination a, .page-item a, .pager a');
        var maxPage = 0;
        for (var a of pageLinks) {
            var num = parseInt(a.textContent.trim());
            if (!isNaN(num) && num > maxPage) maxPage = num;
        }
        // 如果找不到，从页面单词数量估算
        if (maxPage === 0) {
            var wordCount = document.querySelector('.wordbook-wordlist-count, .total-count, [class*="count"]');
            if (wordCount) {
                var match = wordCount.textContent.match(/(\d+)/);
                if (match) {
                    var total = parseInt(match[1]);
                    var perPage = extractWords().length || 20;
                    maxPage = Math.ceil(total / perPage);
                }
            }
        }
        return maxPage || 1;
    }

    // ====== 主流程 ======
    var allWords = [];
    var isRunning = false;
    var totalPages = 1;
    var currentPage = 1;
    var stopFlag = false;

    async function startExport() {
        if (isRunning) return;
        isRunning = true;
        stopFlag = false;
        allWords = [];
        
        var btn = document.getElementById('sb-exporter-btn');
        var status = document.getElementById('sb-exporter-status');
        btn.disabled = true;
        btn.textContent = '⏳ 正在导出...';
        
        // 获取分页信息
        totalPages = getTotalPages();
        currentPage = getCurrentPage();
        status.textContent = `共约 ${totalPages} 页，从第 ${currentPage} 页开始...`;

        // 加载 SheetJS
        loadSheetJS(async function(XLSX) {
            // 循环遍历页面
            var consecutiveEmptyPages = 0;
            var maxPages = Math.max(totalPages, 300); // 最多300页
            
            for (var p = 0; p < maxPages; p++) {
                if (stopFlag) {
                    status.textContent = '⏹️ 已停止';
                    break;
                }

                // 提取单词
                var pageWords = extractWords();
                if (pageWords.length > 0) {
                    // 去重（同一页内可能有重复）
                    var seen = new Set();
                    for (var w of pageWords) {
                        var key = w.en.toLowerCase().trim();
                        if (!seen.has(key)) {
                            seen.add(key);
                            allWords.push(w);
                        }
                    }
                    consecutiveEmptyPages = 0;
                    status.textContent = `第 ${p+1} 页: 已收集 ${allWords.length} 词`;
                } else {
                    consecutiveEmptyPages++;
                    status.textContent = `第 ${p+1} 页: 无数据 (${consecutiveEmptyPages})`;
                }

                // 如果连续3页没有数据，说明到底了
                if (consecutiveEmptyPages >= 3) {
                    status.textContent = `✅ 已到末页，共 ${p+1} 页`;
                    break;
                }

                // 尝试翻页
                var clicked = clickNextPage();
                if (!clicked) {
                    status.textContent = '⚠️ 找不到下一页按钮，尝试URL翻页...';
                    // 尝试通过URL翻页
                    var url = new URL(window.location.href);
                    var nextPage = (parseInt(url.searchParams.get('page')) || 1) + 1;
                    url.searchParams.set('page', nextPage.toString());
                    window.location.href = url.toString();
                    // 页面跳转后会重新加载脚本，需要持久化数据
                    await new Promise(r => {});
                    return;
                }

                // 等待页面加载
                await new Promise(function(resolve) {
                    var timeout = setTimeout(function() {
                        resolve();
                    }, 2000); // 最多等2秒
                    
                    // 监听DOM变化
                    var observer = new MutationObserver(function() {
                        clearTimeout(timeout);
                        timeout = setTimeout(function() {
                            observer.disconnect();
                            resolve();
                        }, 500);
                    });
                    observer.observe(document.body, {childList: true, subtree: true});
                });
                
                // 小延迟确保数据加载完成
                await new Promise(r => setTimeout(r, 300));
            }

            // 导出Excel
            if (allWords.length > 0) {
                // 构建Excel数据
                var data = [['单词', '释义']];
                for (var w of allWords) {
                    data.push([w.en, w.zh]);
                }
                
                var ws = XLSX.utils.aoa_to_sheet(data);
                var wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, '单词表');
                
                // 生成文件名
                var title = document.title.replace(/[\/\\?*\[\]]/g, '_').slice(0, 30) || '扇贝词库';
                var filename = title + '_' + allWords.length + '词.xlsx';
                
                XLSX.writeFile(wb, filename);
                
                btn.textContent = '✅ 导出完成';
                status.textContent = `🎉 共导出 ${allWords.length} 个单词，保存为 ${filename}`;
            } else {
                btn.textContent = '❌ 未找到单词';
                status.textContent = '当前页面没有解析到单词，请确认是否进入词书页面';
            }
            
            btn.disabled = false;
            isRunning = false;
        });
    }

    // ====== 页面跳转后恢复数据（localStorage持久化） ======
    (function restoreFromStorage() {
        var stored = localStorage.getItem('sb_exporter_running');
        if (stored === 'true') {
            // 在URL翻页后重新加载
            var saved = localStorage.getItem('sb_exporter_data');
            if (saved) {
                try {
                    allWords = JSON.parse(saved);
                } catch(e) {}
            }
            // 清除标记，继续执行
            localStorage.removeItem('sb_exporter_running');
            localStorage.removeItem('sb_exporter_data');
            
            // 延迟启动（等页面加载）
            setTimeout(function() {
                var savedTotal = localStorage.getItem('sb_exporter_total');
                if (savedTotal) totalPages = parseInt(savedTotal);
                startExport();
            }, 1500);
        }
    })();

    // ====== 保存进度到localStorage（用于URL翻页后恢复） ======
    function saveProgress() {
        localStorage.setItem('sb_exporter_running', 'true');
        localStorage.setItem('sb_exporter_data', JSON.stringify(allWords));
        localStorage.setItem('sb_exporter_total', totalPages.toString());
    }

    // ====== 注入UI ======
    var panel = document.createElement('div');
    panel.id = 'sb-exporter-panel';
    panel.innerHTML = `
        <span id="sb-exporter-close">✕</span>
        <h3>📚 扇贝词库导出器</h3>
        <div class="info">当前页面: <span id="sb-current-url">${window.location.pathname.split('/').pop() || '/'}</span></div>
        <div class="info" id="sb-page-info">页码: ${getCurrentPage()}</div>
        <button id="sb-exporter-btn">🚀 一键导出所有单词</button>
        <div id="sb-exporter-status">点击按钮开始遍历所有页码</div>
    `;
    document.body.appendChild(panel);

    // 绑定事件
    document.getElementById('sb-exporter-btn').addEventListener('click', function() {
        saveProgress(); // 保存初始状态
        startExport();
    });
    document.getElementById('sb-exporter-close').addEventListener('click', function() {
        panel.style.display = 'none';
    });

    // 更新页面信息
    setInterval(function() {
        var pageInfo = document.getElementById('sb-page-info');
        if (pageInfo) pageInfo.textContent = '页码: ' + getCurrentPage();
    }, 2000);

    console.log('📚 扇贝词库导出器已加载 — 点击右上角面板开始导出');
})();
