// ==UserScript==
// @name         扇贝单词词库导出器 v3
// @namespace    http://tampermonkey.net/
// @version      3.0
// @description  支持新版web.shanbay.com SPA页面，一键导出Excel
// @author       You
// @match        https://web.shanbay.com/wordsweb/*
// @match        https://www.shanbay.com/*
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

    GM_addStyle(`
        #sb-v3-panel {
            position: fixed; bottom: 20px; right: 20px; z-index: 999999;
            background: #fff; border: 2px solid #4A90D9; border-radius: 12px;
            padding: 12px 16px; width: 280px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.2);
            font-family: 'Microsoft YaHei', sans-serif; font-size: 13px;
        }
        #sb-v3-panel h3 { margin: 0 0 6px; color: #4A90D9; font-size: 14px; }
        #sb-v3-btn {
            width: 100%; padding: 8px; margin: 6px 0 2px;
            background: #4A90D9; color: #fff; border: none; border-radius: 6px;
            font-size: 14px; cursor: pointer;
        }
        #sb-v3-btn:hover { background: #357ABD; }
        #sb-v3-btn:disabled { background: #aaa; }
        #sb-v3-st { color: #999; font-size: 12px; min-height: 14px; margin: 4px 0; }
        #sb-v3-log { max-height: 80px; overflow-y: auto; font-size: 11px; color: #888; background: #f5f5f5; border-radius: 4px; padding: 4px 6px; }
        #sb-v3-close { position: absolute; top: 5px; right: 8px; cursor: pointer; color: #999; font-size: 14px; }
        #sb-v3-close:hover { color: #333; }
    `);

    function L(m){var e=document.getElementById("sb-v3-log");if(e)e.innerHTML+="<div>"+m+"</div>";console.log("[扇贝]",m)}
    function S(m){var e=document.getElementById("sb-v3-st");if(e)e.textContent=m}

    function loadXLSX(cb){
        if(typeof XLSX!="undefined"){cb(XLSX);return}
        var s=document.createElement("script");
        s.src="https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js";
        s.onload=function(){cb(XLSX)};document.head.appendChild(s);
    }

    // ====== 从当前页面DOM提取单词（SPA版本） ======
    function extractFromPage() {
        var words = [];
        // 策略1: 查找表格
        document.querySelectorAll('table tr, .el-table__body-wrapper tr, .ant-table-tbody tr, [class*="table"] tr').forEach(function(tr) {
            var td = tr.querySelectorAll('td');
            if (td.length >= 2) {
                var en = td[0].textContent.trim();
                var zh = td[td.length-1].textContent.trim().replace(/\s+/g, ' ');
                if (en && en.length > 0 && !en.match(/^\d+$/)) words.push(en + '\t' + zh);
            }
        });
        if (words.length > 20) return words;
        words = [];

        // 策略2: 查找单词卡片
        document.querySelectorAll('[class*="word"], [class*="vocab"], .word-item, .word-card').forEach(function(item) {
            var text = item.textContent.trim();
            var parts = text.split(/\n/);
            if (parts.length >= 2) {
                var en = parts[0].trim();
                var zh = parts[parts.length-1].trim().replace(/\s+/g, ' ');
                if (en && !en.match(/^\d+$/)) words.push(en + '\t' + zh);
            }
        });
        if (words.length > 20) return words;
        words = [];

        // 策略3: 直接抓所有文本中有英文+中文的行
        var allText = document.body.innerText;
        var lines = allText.split('\n');
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) continue;
            // 检测是否包含英文字母和中文
            if (/[a-zA-Z]{2,}/.test(line) && /[\u4e00-\u9fff]/.test(line)) {
                words.push(line);
            }
        }
        return words;
    }

    // ====== 通过旧版API获取（利用浏览器已有cookie） ======
    function fetchViaAPI(cb) {
        var allWords = [];
        L("尝试通过API获取词书列表...");
        
        // 先获取分类
        GM_xmlhttpRequest({
            method: 'GET',
            url: 'https://www.shanbay.com/wordbook/books/mine/',
            onload: function(res) {
                var d = new DOMParser().parseFromString(res.responseText, 'text/html');
                var cats = [];
                var lst = d.getElementById('wordbook-category-list');
                if (lst) {
                    lst.querySelectorAll('li').forEach(function(li) {
                        var id = li.getAttribute('data'), name = li.textContent.trim();
                        if (id && name) cats.push({id: id, name: name});
                    });
                }
                L("分类: " + cats.map(function(c){return c.name}).join(', '));

                // 取第一个分类的词书
                if (cats.length > 0) {
                    var cat = cats[0];
                    L("获取分类[" + cat.name + "]下的词书...");
                    GM_xmlhttpRequest({
                        method: 'GET',
                        url: 'https://www.shanbay.com/wordbook/category/' + cat.id + '/',
                        onload: function(r) {
                            var d2 = new DOMParser().parseFromString(r.responseText, 'text/html');
                            var books = [];
                            d2.querySelectorAll('[class*="wordbook"] a[href*="wordlist"]').forEach(function(a) {
                                var h = a.getAttribute('href');
                                var t = a.textContent.trim();
                                if (h && t && !books.some(function(b){return b.href==h})) {
                                    books.push({title: t, href: 'https://www.shanbay.com' + (h.startsWith('/')?'':'/') + h});
                                }
                            });
                            
                            if (books.length === 0) {
                                // 备用：直接尝试从当前页面URL推断
                                S("⚠️ API获取不到，改用页面提取");
                                cb('page');
                                return;
                            }

                            L(cat.name + ": " + books.length + "本词书");
                            // 取第一本词书
                            var book = books[0];
                            L("开始爬取: " + book.title);
                            S("爬取 " + book.title + "...");
                            fetchBookWords(book.href, function(words) {
                                if (words.length > 0) {
                                    cb({title: book.title, words: words});
                                } else {
                                    cb('page');
                                }
                            });
                        }
                    });
                } else {
                    cb('page');
                }
            }
        });
    }

    function fetchBookWords(url, cb, words, page) {
        words = words || [];
        page = page || 1;
        var fullUrl = url + (url.includes('?')?'&':'?') + 'page=' + page;
        L("第" + page + "页...");
        
        GM_xmlhttpRequest({
            method: 'GET',
            url: fullUrl,
            onload: function(res) {
                var d = new DOMParser().parseFromString(res.responseText, 'text/html');
                var found = 0;
                var enEls = d.querySelectorAll('.span2');
                var zhEls = d.querySelectorAll('.span10');
                if (enEls.length && enEls.length === zhEls.length) {
                    for (var i = 0; i < enEls.length; i++) {
                        var en = enEls[i].textContent.trim();
                        var zh = zhEls[i].textContent.trim().replace(/\s+/g, ' ');
                        if (en) { words.push(en + '\t' + zh); found++; }
                    }
                }
                if (found > 0) {
                    S("已收集 " + words.length + " 词...");
                    var nx = d.querySelector('a.next, .next a, .pagination .next a, [rel="next"]');
                    if (nx) {
                        var nu = nx.getAttribute('href');
                        if (nu) {
                            setTimeout(function() {
                                fetchBookWords('https://www.shanbay.com' + (nu.startsWith('/')?'':'/') + nu, cb, words, page+1);
                            }, 300);
                            return;
                        }
                    }
                }
                cb(words);
            },
            onerror: function() { cb(words); }
        });
    }

    // ====== 主入口 ======
    function start() {
        var btn = document.getElementById('sb-v3-btn');
        var st = document.getElementById('sb-v3-st');
        btn.disabled = true;
        btn.textContent = '⏳ 获取中...';
        L("===== 开始 =====");

        // 先尝试从API获取
        fetchViaAPI(function(result) {
            if (result === 'page') {
                // API不行，改用页面提取
                L("改用页面DOM提取...");
                var pageWords = extractFromPage();
                if (pageWords.length > 20) {
                    S("✅ 从页面提取到 " + pageWords.length + " 词");
                    L("页面提取成功!");
                    exportExcel(pageWords, '扇贝词库_页面提取');
                    btn.textContent = '✅ ' + pageWords.length + '词已导出';
                    btn.disabled = false;
                    return;
                }
                
                // 页面提取也不行
                S("❌ 当前页面没找到单词");
                L("尝试手动翻页模式...");
                btn.textContent = '🔄 手动翻页模式';
                btn.disabled = false;
                return;
            }
            
            // API成功
            exportExcel(result.words, result.title);
            btn.textContent = '✅ ' + result.words.length + '词已导出';
            btn.disabled = false;
            S("🎉 导出完成!");
        });
    }

    function exportExcel(words, title) {
        L("生成Excel... " + words.length + "词");
        loadXLSX(function(XLSX) {
            var data = [['单词', '释义']];
            words.forEach(function(w) {
                var p = w.split('\t');
                data.push([p[0], p.slice(1).join(' ')]);
            });
            var ws = XLSX.utils.aoa_to_sheet(data);
            var wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, '单词');
            var fname = (title || '扇贝词库').replace(/[\/\\?*:<>|"]/g, '_') + '_' + words.length + '词.xlsx';
            XLSX.writeFile(wb, fname);
            L("✅ 已保存: " + fname);
        });
    }

    // 手动翻页模式 - 让用户自己翻页，每翻一页点一下收集
    var manualWords = [];
    function manualCollect() {
        var pw = extractFromPage();
        if (pw.length > 0) {
            // 去重
            var seen = new Set(manualWords.map(function(w){return w.split('\t')[0].toLowerCase()}));
            pw.forEach(function(w) {
                var key = w.split('\t')[0].toLowerCase();
                if (!seen.has(key)) { manualWords.push(w); seen.add(key); }
            });
            S("✅ 已收集 " + manualWords.length + " 词 (翻页后再次点击)");
            L("当前 " + manualWords.length + " 词");
            document.getElementById('sb-v3-btn').textContent = '📥 收集本页 (' + manualWords.length + ')';
        } else {
            S("⚠️ 当前页没找到单词");
        }
    }

    function finishManual() {
        if (manualWords.length > 0) {
            exportExcel(manualWords, '扇贝词库_手动收集');
            S("🎉 导出 " + manualWords.length + " 词");
            document.getElementById('sb-v3-btn').textContent = '✅ ' + manualWords.length + '词已导出';
        }
    }

    // ====== 注入面板 ======
    var panel = document.createElement('div');
    panel.id = 'sb-v3-panel';
    panel.innerHTML = `
        <span id="sb-v3-close">✕</span>
        <h3>📚 扇贝词库导出器 v3</h3>
        <button id="sb-v3-btn">🚀 一键导出词库</button>
        <div id="sb-v3-st">适用于新版 web.shanbay.com</div>
        <div id="sb-v3-log"></div>
    `;
    document.body.appendChild(panel);

    document.getElementById('sb-v3-btn').onclick = function() {
        var btn = this;
        if (btn.textContent.includes('一键') || btn.textContent.includes('自动')) {
            start();
        } else if (btn.textContent.includes('收集') || btn.textContent.includes('手动')) {
            manualCollect();
        } else if (btn.textContent.includes('导出')) {
            finishManual();
        }
    };
    document.getElementById('sb-v3-close').onclick = function() { panel.style.display = 'none'; };
})();
