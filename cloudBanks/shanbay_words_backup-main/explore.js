const shanbay = require('./shanbay');
const fs = require('fs');

async function findVocabId(word, dictId) {
    // Try to find the vocab ID for a word in this dictionary
    const url = `/abc/words/vocabulary/search_by_english?q=${encodeURIComponent(word)}&dictionary_id=${dictId}`;
    try {
        const data = await shanbay.request(url);
        console.log(`  Search ${word}: ${data.substring(0, 200)}`);
    } catch(e) {
        console.log(`  Search ${word} error: ${e.message}`);
    }
}

async function addAndFetch() {
    console.log("===== 尝试: 添加单词到学习队列 =====");
    
    // 1. Try the wordscollection POST to add a word
    // But first we need a vocab_id. Let me try to get one from the API
    console.log("\n1. 尝试获取词书的所有单词...");
    
    // The material_books end point gives us dictionary_id
    // Let me try to access the book's vocab list through the learning flow
    const bookId = "ymwin"; // 刘晓艳考研英语
    
    // Try the wordsapp/words/vocab endpoint which needs a word parameter
    // Maybe I can search for specific words
    const tests = [
        `/abc/words/vocabulary/search_by_english?q=abandon`,
        `/abc/words/vocabulary/search_by_english?q=abandon&dictionary_id=kwfmu`,
        `/wordscollection/words?ipp=10&page=1`,
        `/learning/words/learning_items?ipp=10&page=1&book_id=${bookId}`,
        `/learning/words/unlearned_items?ipp=10&page=1&book_id=${bookId}`,
    ];
    
    for (const url of tests) {
        console.log(`\n  GET ${url}`);
        try {
            let data;
            if (url.startsWith('/abc/')) {
                data = await shanbay.request(url, {}, true);
            } else {
                data = await shanbay.request(url);
            }
            console.log(`  Response: ${typeof data === 'string' ? data.substring(0, 300) : JSON.stringify(data).substring(0, 300)}`);
        } catch(e) {
            console.log(`  Error: ${e.message}`);
        }
    }
}

addAndFetch().catch(console.error);
