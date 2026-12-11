# RAG Lab
Vue 3 + Element Plus，V1 文本知识库实验平台。
Node.js 22；npm install && npm run dev。
默认 Mock（浏览器 localStorage），检索为字符匹配演示，非真实向量检索。
复制 .env.example 为 .env.local，设置 VITE_MOCK=false 后重启，Vite 将 /api 转发至 localhost:8080。
详见 [后端实现指南](docs/backend-api.md)。
npm run build 构建。未接入真实后端。