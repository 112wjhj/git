FROM node:18-alpine

WORKDIR /app

# 先拷贝依赖清单再安装（利用构建缓存）
COPY package.json ./
RUN npm install --registry=https://registry.npmmirror.com

# 再拷贝业务代码
COPY index.js ./

ENV PORT=80
EXPOSE 80

CMD ["node", "index.js"]
