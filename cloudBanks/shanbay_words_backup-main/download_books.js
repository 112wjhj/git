const shanbay = require('./shanbay');
const fs = require('fs');

async function fetchBookWords(bookId, bookName) {
    console.log(`\n===== 下载: ${bookName} (${bookId}) =====`);
    
    // Try different endpoints
    const endpoints = [
        `/wordscollection/words?book_id=${bookId}&ipp=100&page=1`,
        `/wordscollection/words?material_book_id=${bookId}&ipp=100&page=1`,
        `/wordscollection/learning/words/learning_items?ipp=100&page=1&material_book_id=${bookId}`,
    ];
    
    for (const ep of endpoints) {
        const url = ep;
        console.log(`Trying: ${url}`);
        try {
            const data = await shanbay.request(url);
            const responseData = JSON.parse(data);
            console.log(`  Response keys: ${Object.keys(responseData).join(', ')}`);
            
            if (responseData.objects && responseData.objects.length > 0) {
                console.log(`  Found ${responseData.total} words!`);
                const items = dataToItems(responseData);
                saveBookWords(bookName, items);
                return items;
            } else if (responseData.data) {
                // This is encrypted - shanbay.request already decrypted
                console.log(`  Decrypted data: ${JSON.stringify(responseData).substring(0, 200)}`);
            } else {
                console.log(`  Response: ${JSON.stringify(responseData).substring(0, 200)}`);
            }
        } catch (e) {
            console.log(`  Error: ${e.message}`);
        }
    }
    return [];
}

function dataToItems(responseData) {
    const items = [];
    for (const obj of (responseData.objects || [])) {
        const vocabulary = obj.vocabulary || obj;
        const sound = vocabulary.sound || {};
        let item = { word: vocabulary.word || '' };
        item.definition = '';
        if (vocabulary.senses) {
            for (let i = 0; i < vocabulary.senses.length; i++) {
                let s = vocabulary.senses[i];
                item.definition += (s.pos || '') + ' ' + (s.definition_cn || '');
                if (i < vocabulary.senses.length - 1) item.definition += '; ';
            }
        } else if (vocabulary.definition_cn) {
            item.definition = vocabulary.definition_cn;
        }
        item.pronunciation = sound.ipa_us || sound.ipa_uk || '';
        items.push(item);
    }
    return items;
}

function saveBookWords(name, words) {
    const folderPath = './output';
    if (!fs.existsSync(folderPath)) fs.mkdirSync(folderPath);
    
    const safeName = name.replace(/[\/\\?*:<>|"]/g, '_').slice(0, 30);
    const filename = `${folderPath}/${safeName}_${words.length}词.txt`;
    
    let data = '';
    for (const item of words) {
        data += `${item.word}\t${item.definition}\t${item.pronunciation}\n`;
    }
    
    fs.writeFile(filename, data, 'utf-8', (err) => {
        if (err) throw err;
        console.log(`✅ 已保存: ${filename} (${words.length}词)`);
    });
}

// Also try to get material book list
async function listBooks() {
    console.log("\n===== 尝试获取词书列表 =====");
    try {
        const data = await shanbay.request("/wordsapp/material_books?ipp=10&page=1");
        const d = JSON.parse(data);
        console.log(`Response: ${JSON.stringify(d).substring(0, 300)}`);
    } catch(e) {
        console.log(`Error: ${e.message}`);
    }
}

async function main() {
    await listBooks();
    
    // Try downloading specific books
    const targetBooks = [
        { id: 'ymwin', name: '刘晓艳考研英语26版' },
        { id: 'wwwlc', name: '考研红宝书27版' },
    ];
    
    for (const book of targetBooks) {
        await fetchBookWords(book.id, book.name);
    }
    
    console.log("\n===== 完成 =====");
}

main().catch(console.error);
