#!/usr/bin/env python3
"""
扇贝单词词库导出脚本
基于 likeke1997/crawler-shanbay-words
使用方法：
  1. 在下方配置你的扇贝账号密码
  2. python shanbay_export.py
  3. 等待爬取完成，数据保存在 ./shanbay_data/ 目录
"""

import json, os, re, time
import requests
from bs4 import BeautifulSoup

# ====== 配置区 ======
USER_ACCOUNT = ""   # 你的扇贝账号（手机号/邮箱）
USER_PASSWORD = ""  # 你的扇贝密码
# 要爬取的词书分类和数量
SELECT_BOOKS = [
    {'category': '四级', 'count': 3},
    {'category': '六级', 'count': 3},
    {'category': '考研', 'count': 3},
    {'category': '托福', 'count': 3},
    {'category': '雅思', 'count': 3},
    {'category': 'GRE', 'count': 3},
    {'category': '专四', 'count': 3},
    {'category': '专八', 'count': 3},
    {'category': '高考', 'count': 3},
    {'category': '中考', 'count': 3},
    {'category': '高中', 'count': 3},
    {'category': '初中', 'count': 3},
    {'category': '小学', 'count': 3},
    {'category': 'BEC', 'count': 3},
    {'category': 'SAT', 'count': 3},
]

OUTPUT_DIR = "./shanbay_data"

# ====== URL配置 ======
URLS = {
    'base': 'https://www.shanbay.com/',
    'login': 'https://apiv3.shanbay.com/bayuser/login',
    'categories': 'https://www.shanbay.com/wordbook/books/mine/',
    'category': 'https://www.shanbay.com/wordbook/category/'
}

HEADERS = {
    'base': {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    },
    'login1': {
        'Access-Control-Request-Headers': 'content-type,x-csrftoken',
        'Access-Control-Request-Method': 'POST',
        'Origin': 'https://web.shanbay.com',
        'Referer': 'https://web.shanbay.com/web/account/login',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    },
    'login2': {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'Origin': 'https://web.shanbay.com',
        'Referer': 'https://web.shanbay.com/web/account/login',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'X-CSRFToken': '7USNYdUMVO1BVxGOAjSkFd88Liu9jvUY'
    }
}


def save_json(data, filename):
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    path = os.path.join(OUTPUT_DIR, filename)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f'  ✅ 保存: {path} ({len(json.dumps(data, ensure_ascii=False))}字节)')


def load_json(filename):
    path = os.path.join(OUTPUT_DIR, filename)
    if not os.path.exists(path):
        return None
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def login(session):
    """登录扇贝"""
    print('登录中...')
    r = session.options(URLS['login'], headers=HEADERS['login1'])
    print(f'  权限: {r.status_code}')
    
    data = {'account': USER_ACCOUNT, 'password': USER_PASSWORD, 'code_2fa': ''}
    r = session.post(URLS['login'], headers=HEADERS['login2'], json=data)
    print(f'  登录: {r.status_code}')
    
    if r.status_code == 200:
        result = r.json()
        if result.get('msg') == 'success':
            print('  ✅ 登录成功!')
            return True
        else:
            print(f'  ❌ 登录失败: {result}')
            return False
    return False


def get_categories(session):
    """获取词书分类列表"""
    print('获取词书分类...')
    r = session.get(URLS['categories'], headers=HEADERS['base'])
    print(f'  状态: {r.status_code}')
    
    soup = BeautifulSoup(r.text, 'lxml')
    categories = []
    
    # Try multiple selectors for category list
    tag_li = soup.find(id='wordbook-category-list')
    if tag_li:
        items = tag_li.find_all('li')
        for item in items:
            data_id = item.get('data')
            name = item.get_text(strip=True)
            if data_id and name:
                categories.append({'id': data_id, 'name': name})
    
    if not categories:
        # Try alternative selector
        for item in soup.select('[data-category-id]'):
            categories.append({
                'id': item['data-category-id'],
                'name': item.get_text(strip=True)
            })
    
    print(f'  找到 {len(categories)} 个分类')
    save_json(categories, 'categories.json')
    return categories


def get_wordbooks(session, categories):
    """获取每个分类下的词书列表"""
    print('获取词书列表...')
    for cat in categories:
        cat_id = cat['id']
        url = URLS['category'] + str(cat_id)
        r = session.get(url, headers=HEADERS['base'])
        if r.status_code != 200:
            continue
        
        soup = BeautifulSoup(r.text, 'lxml')
        books = []
        
        # Try to find word book items
        for tag in soup.find_all(class_='wordbook-title'):
            a = tag.find('a')
            if a:
                title = a.get_text(strip=True)
                href = a.get('href', '')
                if title and href:
                    books.append({'title': title, 'href': href})
        
        # Try alternative selector
        if not books:
            for item in soup.select('.wordbook-item, [class*="wordbook"]'):
                title_el = item.find(class_='title') or item.find('a')
                if title_el:
                    title = title_el.get_text(strip=True)
                    href = title_el.get('href', '') if title_el.name == 'a' else ''
                    if title and href:
                        books.append({'title': title, 'href': href})
        
        cat['wordbooks'] = books
        print(f'  {cat["name"]}: {len(books)} 本词书')
    
    save_json(categories, 'wordbooks.json')
    return categories


def get_wordlist(session, categories):
    """获取每个词书的单词列表（单元/分页）"""
    print('获取单词列表结构...')
    for cat in categories:
        for book in cat.get('wordbooks', []):
            href = book['href']
            url = URLS['base'].rstrip('/') + href
            r = session.get(url, headers=HEADERS['base'])
            if r.status_code != 200:
                continue
            
            soup = BeautifulSoup(r.text, 'lxml')
            wordlist = []
            
            # Try primary selector
            names = soup.find_all(class_='wordbook-wordlist-name')
            counts = soup.find_all(class_='wordbook-wordlist-count')
            
            if names and len(names) == len(counts):
                for i in range(len(names)):
                    a = names[i].find('a')
                    if a:
                        title = a.get_text(strip=True)
                        href = a.get('href', '')
                        count = counts[i].get_text(strip=True)
                        wordlist.append({'title': title, 'href': href, 'count': count})
            
            # Try alternative: find word list items
            if not wordlist:
                for item in soup.select('[class*="wordlist"] a, .wordlist-item'):
                    wordlist.append({
                        'title': item.get_text(strip=True),
                        'href': item.get('href', ''),
                        'count': ''
                    })
            
            book['wordlist'] = wordlist
            print(f'    {book["title"][:30]}: {len(wordlist)} 个列表')
            time.sleep(0.3)  # 礼貌性延迟
    
    save_json(categories, 'wordlist.json')
    return categories


def get_words(session, categories, select_books):
    """爬取单词"""
    print('爬取单词...')
    all_results = []
    
    for select in select_books:
        target_cat = select['category']
        max_count = int(select['count'])
        count_now = 0
        
        result = {'category': target_cat, 'wordbooks': []}
        
        for cat in categories:
            if cat.get('name') != target_cat:
                continue
            
            for book in cat.get('wordbooks', []):
                if count_now >= max_count:
                    break
                count_now += 1
                
                book_data = {'title': book['title'], 'words': []}
                print(f'\n  爬取: [{target_cat}] {book["title"][:40]}')
                
                for wordlist in book.get('wordlist', []):
                    for page in range(11):  # 最多10页
                        url = URLS['base'].rstrip('/') + wordlist['href']
                        try:
                            r = session.get(url, params={'page': page}, headers=HEADERS['base'], timeout=10)
                            if r.status_code != 200:
                                break
                            
                            soup = BeautifulSoup(r.text, 'lxml')
                            main_body = soup.find(class_='main-body')
                            if not main_body:
                                # Try alternative
                                main_body = soup.find(class_='wordlist-content') or soup.find('table')
                            if not main_body:
                                break
                            
                            words_en = main_body.find_all(class_='span2')
                            words_zh = main_body.find_all(class_='span10')
                            
                            if not words_en:
                                # Try other selectors
                                rows = main_body.find_all('tr')
                                for row in rows:
                                    cols = row.find_all('td')
                                    if len(cols) >= 2:
                                        words_en.append(cols[0])
                                        words_zh.append(cols[1])
                            
                            if not words_en:
                                break  # No more pages
                            
                            for i in range(len(words_en)):
                                en = words_en[i].get_text(strip=True)
                                zh = words_zh[i].get_text(strip=True) if i < len(words_zh) else ''
                                if en:
                                    book_data['words'].append({'en': en, 'zh': zh})
                            
                            print(f'    第{page+1}页: {len(words_en)} 词')
                            time.sleep(0.5)  # 礼貌性延迟
                            
                        except Exception as e:
                            print(f'    第{page+1}页失败: {str(e)[:40]}')
                            break
                
                result['wordbooks'].append(book_data)
                print(f'    ✅ 共{len(book_data["words"])}词')
        
        all_results.append(result)
    
    save_json(all_results, 'words_exported.json')
    
    # 也保存为纯文本格式（每行一个词，方便导入到其他工具）
    all_words_txt = []
    for cat_result in all_results:
        for book in cat_result['wordbooks']:
            for w in book['words']:
                all_words_txt.append(f"{w['en']}\t{w['zh']}")
    
    txt_path = os.path.join(OUTPUT_DIR, 'all_words.txt')
    with open(txt_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(all_words_txt))
    print(f'\n  ✅ 纯文本已保存: {txt_path} ({len(all_words_txt)} 行)')
    
    return all_results


def main():
    if not USER_ACCOUNT or not USER_PASSWORD:
        print("❌ 请先在脚本开头的 USER_ACCOUNT 和 USER_PASSWORD 配置你的扇贝账号密码")
        print("   或者在命令行传入: python shanbay_export.py 手机号 密码")
        return
    
    session = requests.Session()
    print('建立连接...')
    
    if not login(session):
        print('❌ 登录失败，无法继续')
        return
    
    # 优先从缓存读取，避免重复请求
    categories = load_json('categories.json')
    if not categories:
        categories = get_categories(session)
        categories = get_wordbooks(session, categories)
        categories = get_wordlist(session, categories)
    else:
        print('📦 使用缓存的分类数据')
    
    words = get_words(session, categories, SELECT_BOOKS)
    print(f'\n🎉 完成! 共导出 {sum(len(b["words"]) for r in words for b in r["wordbooks"])} 个单词')


if __name__ == '__main__':
    import sys
    if len(sys.argv) >= 3:
        USER_ACCOUNT = sys.argv[1]
        USER_PASSWORD = sys.argv[2]
    main()
