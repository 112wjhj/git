const https = require('https');
const querystring = require('querystring');
const decode = require('./decode');

// 填入cookie
const cookie = 'auth_token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MjcwOTMxNjUyLCJleHAiOjE3OTI0NjE3MjIsImV4cF92MiI6MTc5MjQ2MTcyMiwiZGV2aWNlIjoiIiwidXNlcm5hbWUiOiJQaG9uZV84ZGNmYzI5MzVmM2UyNWFhIiwiaXNfc3RhZmYiOjAsInNlc3Npb25faWQiOiI1NDdjYzU4ZTg1NzExMWYxYTIyYmUyNjA4NWY2N2NhMyJ9.2dea0cpyQqgSIvNXVMnYYU2cihVzkyh1mcYwMgnGh-I'

const host = 'apiv3.shanbay.com'

const request = function (url, params, noDecode) {
    console.log(url)
    const path = url.startsWith('/') ? url : `/wordscollection/learning/words/${url}?` + querystring.stringify(params)
    const options = {
        host: host,
        path: path,
        method: 'GET',
        headers: {
            'Cookie': cookie
        }
    };
    console.log(options.path)
    console.log(options.path)
    return new Promise((resolve, reject) => {
        const callback = (response) => {
            let str = '';

            response.on('data', (chunk) => {
                str += chunk;
            });

            response.on('end', () => {
                //console.log(str);
                const responseData = JSON.parse(str);
                if (responseData.data && typeof responseData.data === 'string' && responseData.data.length > 10) {
                    try {
                        const decodedData = decode.d(responseData.data);
                        resolve(decodedData);
                        return;
                    } catch(e) {
                        // Decode failed, return raw
                    }
                }
                resolve(str);
            });

            response.on('error', (error) => {
                reject(error);
            });
        };
        https.request(options, callback).end();
    });
};

function learning_items(page = 1, ipp = 15) {
    const params = {
        page: page,
        order_by: 'CREATED_AT', //FAMILIARITY
        order: 'DESC',          //ASC
        ipp: ipp
    };
    return request("learning_items", params);
}

function unlearned_items(page = 1, ipp = 15) {
    const params = {
        page: page,
        order: 'DESC',          //ASC
        ipp: ipp
    };

    return request("unlearned_items", params);
}

module.exports = {
    learning_items,
    unlearned_items,
    request
};