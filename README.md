# RAG Lab
Vue 3 + Element Plus，V1 文本知识库实验平台。

Node.js 22；npm install && npm run dev。
默认 Mock（浏览器 localStorage），检索为字符匹配演示，非真实向量检索。
复制 .env.example 为 .env.local，设置 VITE_MOCK=false 和 VITE_API_TARGET（后端实际 IP 与端口），重启 Vite。

- [前端启动与局域网联调指南](docs/frontend-startup.md)
- [后端接口与实现指南](docs/backend-api.md)
- [MySQL 5.7 初始化脚本](docs/schema.sql)

npm run build 构建。真实后端尚未联调。
