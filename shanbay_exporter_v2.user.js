// ==UserScript==
// @name         扇贝单词词库导出器 v2
// @namespace    http://tampermonkey.net/
// @version      2.0
// @description  自动遍历扇贝单词书所有页面，一键导出Excel（支持新版SPA）
// @author       You
// @match        https://*.shanbay.com/*
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

    GM_addStyle(`
        #sb-export-panel {
            position: fixed; bottom: 20px; right: 20px; z-index: 999999;
            background: #fff; border: 2px solid #4A90D9; border-radius: 12px;
            padding: 14px 18px; width: 300px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.2);
            font-family: 'Microsoft YaHei', sans-serif; font-size: 13px;
        }
        #sb-export-panel h3 { margin: 0 0 8px 0; color: #4A90D9; font-size: 15px; }
        #sb-export-panel .row { margin: 4px 0; display: flex; gap: 6px; align-items: center; }
        #sb-export-panel label { min-width: 50px; color: #666; }
        #sb-export-panel input, #sb-export-panel select {
            flex: 1; padding: 4px 8px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px;
        }
        #sb-export-btn {
            width: 100%; padding: 8px; margin: 8px 0 4px;
            background: #4A90D9; color: #fff; border: none; border-radius: 6px;
            font-size: 14px; cursor: pointer; font-weight: bold;
        }
        #sb-export-btn:hover { background: #357ABD; }
        #sb-export-btn:disabled { background: #aaa; cursor: not-allowed; }
        #sb-export-status {
            color: #999; font-size: 12px; min-height: 16px; word-break: break-all;
            margin-top: 4px;
        }
        #sb-export-log {
            max-height: 100px; overflow-y: auto; font-size: 11px; color: #888;
            background: #f5f5f5; border-radius: 4px; padding: 4px 6px; margin-top: 4px;
        }
        #sb-export-close {
            position: absolute; top: 6px; right: 10px; cursor: pointer; color: #999; font-size: 16px;
        }
        #sb-export-close:hover { color: #333; }
    `);

    // ====== 工具 ======
    function log(msg) {
        var el = document.getElementById('sb-export-log');
        if (el) el.innerHTML += '<div>' + msg + '</div>';
        console.log('[扇贝导出]', msg);
    }

    function status(msg) {
        var el = document.getElementById('sb-export-status');
        if (el) el.textContent = msg;
    }

    function loadXLSX(cb) {
        if (typeof XLSX !== 'undefined') { cb(XLSX); return; }
        var s = document.createElement('script');
        s.src = 'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js';
        s.onload = function() { cb(XLSX); };
        document.head.appendChild(s);
    }

    // ====== 从API获取书单 ======
    function fetchAPI(url, cb) {
        GM_xmlhttpRequest({
            method: 'GET',
            url: url,
            onload: function(res) {
                try { cb(null, JSON.parse(res.responseText)); }
                catch(e) { cb(e, null); }
            },
            onerror: function(err) { cb(err, null); }
        });
    }

    // ====== 获取所有词书分类 ======
    var allCategories = [];

    function fetchCategories(cb) {
        log('获取词书分类...');
        GM_xmlhttpRequest({
            method: 'GET',
            url: 'https://www.shanbay.com/wordbook/books/mine/',
            onload: function(res) {
                var html = res.responseText;
                var parser = new DOMParser();
                var doc = parser.parseFromString(html, 'text/html');
                var list = doc.getElementById('wordbook-category-list');
                if (list) {
                    var items = list.querySelectorAll('li');
                    items.forEach(function(li) {
                        var id = li.getAttribute('data');
                        var name = li.textContent.trim();
                        if (id && name) allCategories.push({id: id, name: name});
                    });
                }
                log('找到 ' + allCategories.length + ' 个分类');
                cb();
            }
        });
    }

    // ====== 获取某个分类下的词书 ======
    var allBooks = [];

    function fetchBooks(categoryId, categoryName, page, cb) {
        var url = 'https://www.shanbay.com/wordbook/category/' + categoryId + '/?page=' + (page || 1);
        GM_xmlhttpRequest({
            method: 'GET',
            url: url,
            onload: function(res) {
                var html = res.responseText;
                var parser = new DOMParser();
                var doc = parser.parseFromString(html, 'text/html');
                var items = doc.querySelectorAll('.wordbook-item, [class*="wordbook-"]');
                var found = 0;
                items.forEach(function(item) {
                    var a = item.querySelector('a[href*="wordlist"]');
                    var title = item.querySelector('.title, .wordbook-title');
                    if (a && title) {
                        var href = a.getAttribute('href');
                        var name = title.textContent.trim();
                        if (href && name && !href.includes('javascript')) {
                            allBooks.push({
                                category: categoryName,
                                title: name,
                                href: href,
                                fullUrl: 'https://www.shanbay.com' + (href.startsWith('/') ? '' : '/') + href
                            });
                            found++;
                        }
                    }
                });
                if (found > 0) {
                    log(categoryName + ': 第' + page + '页 ' + found + '本');
                    fetchBooks(categoryId, categoryName, (page || 1) + 1, cb);
                } else {
                    cb();
                }
            }
        });
    }

    // ====== 获取某个词书的单词列表 ======
    function fetchWordList(bookUrl, cb, words) {
        words = words || [];
        // 从URL中提取页码参数，如果没有则从第1页开始
        var page = 1;
        var baseUrl = bookUrl;
        if (bookUrl.includes('?page=')) {
            var parts = bookUrl.split('?');
            baseUrl = parts[0];
            page = parseInt(new URLSearchParams('?' + parts[1]).get('page')) || 1;
        }

        var url = baseUrl + (baseUrl.includes('?') ? '&' : '?') + 'page=' + page;
        log('获取: ' + baseUrl.split('/').pop() + ' 第' + page + '页');

        GM_xmlhttpRequest({
            method: 'GET',
            url: url,
            onload: function(res) {
                var html = res.responseText;
                var parser = new DOMParser();
                var doc = parser.parseFromString(html, 'text/html');

                // 提取单词 - 多种策略
                var found = false;
                var spans = doc.querySelectorAll('.span2');
                var defs = doc.querySelectorAll('.span10');
                if (spans.length && spans.length === defs.length) {
                    for (var i = 0; i < spans.length; i++) {
                        var en = spans[i].textContent.trim();
                        var zh = defs[i].textContent.trim().replace(/\s+/g, ' ');
                        if (en) { words.push(en + '\t' + zh); found = true; }
                    }
                }

                // 备选策略：table
                if (!found) {
                    var rows = doc.querySelectorAll('table tr');
                    rows.forEach(function(tr) {
                        var td = tr.querySelectorAll('td');
                        if (td.length >= 2) {
                            var en = td[0].textContent.trim();
                            var zh = td[1].textContent.trim().replace(/\s+/g, ' ');
                            if (en) { words.push(en + '\t' + zh); found = true; }
                        }
                    });
                }

                if (found) {
                    log('  本页 ' + (spans.length || rows.length) + ' 词, 累计 ' + words.length + ' 词');
                    // 尝试翻页
                    var nextLink = doc.querySelector('a.next, .next a, .pagination .next a, [rel="next"]');
                    if (nextLink) {
                        var nextUrl = nextLink.getAttribute('href');
                        if (nextUrl) {
                            var fullUrl = 'https://www.shanbay.com' + (nextUrl.startsWith('/') ? '' : '/') + nextUrl;
                            setTimeout(function() {
                                fetchWordList(fullUrl, cb, words);
                            }, 500);
                            return;
                        }
                    }
                }
                cb(words);
            }
        });
    }

    // ====== 导出 ======
    var isRunning = false;

    function startExport() {
        if (isRunning) return;
        isRunning = true;

        var btn = document.getElementById('sb-export-btn');
        var catSelect = document.getElementById('sb-category');
        btn.disabled = true;
        btn.textContent = '⏳ 获取词书列表...';
        status('正在获取词书分类...');
        log('===== 开始导出 =====');

        allCategories = [];
        allBooks = [];

        fetchCategories(function() {
            // 显示分类列表
            catSelect.innerHTML = '<option value="">-- 选择分类 --</option>';
            allCategories.forEach(function(c) {
                catSelect.innerHTML += '<option value="' + c.id + '">' + c.name + '</option>';
            });
            btn.textContent = '📚 选择分类并刷新词书';
            btn.disabled = false;
            isRunning = false;
            status('✅ 已加载 ' + allCategories.length + ' 个分类，请选择');
            log('选择分类后点「获取词书」');
        });
    }

    function loadBooks() {
        var catId = document.getElementById('sb-category').value;
        var catName = document.getElementById('sb-category').selectedOptions[0].text;
        if (!catId) { status('请先选择分类'); return; }

        var btn = document.getElementById('sb-export-btn');
        btn.disabled = true;
        btn.textContent = '⏳ 获取词书...';
        status('正在获取 ' + catName + ' 词书...');
        allBooks = [];

        fetchBooks(catId, catName, 1, function() {
            var bookSelect = document.getElementById('sb-book');
            bookSelect.innerHTML = '<option value="">-- 选择词书 --</option>';
            allBooks.forEach(function(b) {
                bookSelect.innerHTML += '<option value="' + b.fullUrl + '">' + b.title + '</option>';
            });
            btn.textContent = '🚀 开始导出选中词书';
            btn.disabled = false;
            status('✅ 找到 ' + allBooks.length + ' 本词书，选择后点导出');
            log(allBooks.length + ' 本词书');
        });
    }

    function exportWords() {
        var bookUrl = document.getElementById('sb-book').value;
        if (!bookUrl) { status('请先选择词书'); return; }

        var btn = document.getElementById('sb-export-btn');
        btn.disabled = true;
        btn.textContent = '⏳ 导出中...';
        status('正在爬取单词...');
        log('开始爬取: ' + document.getElementById('sb-book').selectedOptions[0].text);

        fetchWordList(bookUrl, function(words) {
            if (words && words.length > 0) {
                status('✅ 共 ' + words.length + ' 词，正在生成Excel...');
                log('生成Excel...');

                loadXLSX(function(XLSX) {
                    var data = [['单词', '释义']];
                    words.forEach(function(w) {
                        var parts = w.split('\t');
                        data.push([parts[0], parts.slice(1).join(' ')]);
                    });
                    var ws = XLSX.utils.aoa_to_sheet(data);
                    var wb = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb, ws, '单词');
                    var title = (document.getElementById('sb-book').selectedOptions[0].text || '词库').replace(/[\/\\?*]/g, '_');
                    XLSX.writeFile(wb, title + '_' + words.length + '词.xlsx');

                    btn.textContent = '✅ ' + words.length + '词已导出';
                    btn.disabled = false;
                    status('🎉 导出完成!');
                    log('✅ 完成!');
                });
            } else {
                btn.textContent = '❌ 未找到单词';
                btn.disabled = false;
                status('⚠️ 该词书没有解析到单词，可能页面结构有变化');
                log('❌ 没有提取到单词');
            }
            isRunning = false;
        });
    }

    // ====== 注入面板 ======
    var panel = document.createElement('div');
    panel.id = 'sb-export-panel';
    panel.innerHTML = `
        <span id="sb-export-close">✕</span>
        <h3>📚 扇贝词库导出器 v2</h3>
        <div class="row">
            <label>分类</label>
            <select id="sb-category"><option value="">-- 加载中 --</option></select>
        </div>
        <div class="row">
            <label>词书</label>
            <select id="sb-book"><option value="">-- 先选分类 --</option></select>
        </div>
        <button id="sb-export-btn">📖 加载词书分类</button>
        <div id="sb-export-status"></div>
        <div id="sb-export-log"></div>
    `;
    document.body.appendChild(panel);

    // 绑定事件
    document.getElementById('sb-export-btn').addEventListener('click', function() {
        var btn = this;
        if (btn.textContent.includes('加载词书分类')) {
            startExport();
        } else if (btn.textContent.includes('获取词书') || btn.textContent.includes('选择分类')) {
            loadBooks();
        } else if (btn.textContent.includes('导出')) {
            exportWords();
        }
    });
    document.getElementById('sb-category').addEventListener('change', function() {
        if (this.value) {
            document.getElementById('sb-export-btn').textContent = '📚 获取词书列表';
        }
    });
    document.getElementById('sb-export-close').onclick = function() { panel.style.display = 'none'; };

    // 自动启动
    setTimeout(startExport, 1000);
})();
