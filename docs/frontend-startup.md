# RAG Lab 前端启动与局域网联调指南

## 1. 环境准备

适用分支：feature/rag-v1。Vue 3 + Element Plus + Vite 6。
推荐 Node.js 22 LTS（自带 npm），安装 Git。下载：https://nodejs.org/ 与 https://git-scm.com/ 。

检查环境：

```bash
node -v
npm -v
git --version
```

## 2. 下载与安装

首次下载：

```bash
git clone -b feature/rag-v1 https://github.com/dcduanchao/rag-front.git
cd rag-front
npm install
```

已经克隆：先保存本地修改，再执行 git fetch origin、git switch feature/rag-v1、git pull --ff-only、npm install。
若没有本地分支，使用 git switch --track origin/feature/rag-v1。
PR 合并后可按实际主分支调整。当前没有提交 lockfile 时使用 npm install；后续提交 lockfile 后可使用 npm ci。

## 3. Mock 模式（首次运行）

无需启动 Java、MySQL、Qdrant、Ollama。默认 VITE_MOCK=true；未设置时也启用 Mock。

复制 .env.example 为 .env.local（Linux/macOS: cp .env.example .env.local；Windows PowerShell: Copy-Item .env.example .env.local）。

```dotenv
VITE_MOCK=true
VITE_API_TARGET=http://localhost:8080
```

```bash
npm run dev
```

访问 http://localhost:5173 ，以终端实际端口为准。页面顶部显示 Mock 演示。Ctrl+C 停止服务。

验收：创建 Java 知识库 → 文本切块（标题 JVM，正文“JVM 是 Java 虚拟机。G1 GC 使用 Region 管理堆内存。”，大小20，重叠5）→ 预览、编辑、保存 → 文档页构建索引（READY）→ 检索 G1（TopK 5，阈值 0.3）→ AI 问答。Mock 是字符匹配和模拟答案，不是真实模型。数据保存在当前浏览器和站点的 localStorage（键 rag-lab-v1），刷新仍存在；真实后端不会自动导入 Mock 数据。

清空演示数据（不可恢复，确认后在浏览器控制台执行）：
```javascript
localStorage.removeItem('rag-lab-v1')
location.reload()
```

## 4. 局域网部署与真实后端联调

示例地址（请替换为自己的实际 IP）：
- A 前端机器：192.168.1.100，Vite 5173
- B 后端机器：192.168.1.101，Spring Boot 8080
- MySQL/Qdrant/Ollama 可部署在 B 或其他服务器，由后端访问；前端不直接连接这些服务。

调用链：浏览器 -> A 的 /api/v1/... -> Vite Proxy -> B 的 /api/v1/...。
前端代码始终使用相对路径 /api/v1，无需修改 src/api.js。Vite 读取 VITE_API_TARGET；若不设置则回退 localhost:8080。

### 4.1 确认地址与网络

Linux 使用 ip addr，Windows 使用 ipconfig，macOS 使用网络设置查看局域网 IP。尽量采用 DHCP 地址保留或固定 IP。
先按 [后端接口与实现指南](backend-api.md) 和 [数据库脚本](schema.sql) 启动 B 上的后端。

Spring Boot application.yml：
```yaml
server:
  address: 0.0.0.0
  port: 8080
```

也可绑定 B 的具体局域网地址。防火墙仅允许 A 的 IP 访问 TCP 8080；不要开放数据库、向量数据库、Ollama 至公网。V1 无认证，不适合不可信网络。

在 A 上验证：
```bash
curl -i http://192.168.1.101:8080/api/v1/knowledge-bases
```
Windows 使用 curl.exe，或 Test-NetConnection 192.168.1.101 -Port 8080。
预期 HTTP 200，JSON 如 {"code":0,"message":"OK","data":[]}（已有知识库时数组非空）。
若连接失败，检查 B 是否运行、监听地址、端口、防火墙、局域网隔离/VLAN。ping 成功不代表 TCP 8080 可用。

### 4.2 前端配置

在 A 的项目根目录修改 .env.local：

```dotenv
VITE_MOCK=false
VITE_API_TARGET=http://192.168.1.101:8080
```

目标只填写协议、主机、端口，不附加 /api/v1。
保存后停止并重启 Vite：

```bash
npm run dev
```

A 本机打开 http://localhost:5173，顶部显示“真实 API”。
在 A 验证代理：curl -i http://localhost:5173/api/v1/knowledge-bases。
浏览器开发者工具 Network 应看到请求 /api/v1/knowledge-bases 返回 JSON，而不是直接请求 B。通过同源代理通常无需后端 CORS 配置。

### 4.3 其他局域网设备访问前端（可选）

```bash
npm run dev -- --host 0.0.0.0
```

开放 A 的 TCP 5173（限制到可信设备），其他设备访问 http://192.168.1.100:5173。
不要关闭 Vite host 校验或将开发服务器暴露到互联网。
Mock 模式使用 crypto.randomUUID()，普通局域网 HTTP 不一定提供安全上下文，可能导致创建失败；优先在 A 上用 localhost 测试 Mock，或使用受信任 HTTPS。真实 API 模式由后端生成 UUID。

## 5. 构建与生产部署

```bash
npm run build
npm run preview
```

构建输出 dist/；preview 用于本地构建检查，默认端口 4173，以终端输出为准。
VITE_MOCK 是构建时变量：生产构建前必须设为 false（若希望真实联调），变更后重新构建。
Vite 开发 proxy 不是生产静态资源的一部分；生产必须由 Web 服务器代理 /api。即使 Vite preview 可继承开发代理，也不应作为生产服务器。

在 A 安装 Nginx，把 dist/ 内容部署到 /var/www/rag-front。示例 server 配置：

```nginx
server {
    listen 80;
    server_name 192.168.1.100;
    root /var/www/rag-front;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://192.168.1.101:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $proxy_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 300s;
    }
}
```

proxy_pass 不带 URI 后缀，保留 /api/v1 路径。关闭代理缓冲以支持 SSE 流式输出。超时需按模型延迟调整。
检查 nginx -t，再按系统服务方式 reload。访问 http://192.168.1.100。正式部署应启用 HTTPS、身份认证、限流，并限制后端访问范围；本例仅供可信局域网测试。

## 6. 常见问题

- npm 找不到：确认 Node.js 安装和 PATH，重新打开终端。
- 安装依赖失败：检查网络及 npm config get registry；不要盲目删除 lockfile 或关闭证书校验。
- 5173 已占用：以实际端口为准，或 npm run dev -- --port 5174。
- 页面仍显示 Mock：确认 .env.local 位于项目根目录，VITE_MOCK=false，重启 Vite；生产重新 build。
- ECONNREFUSED/ETIMEDOUT/502：检查后端真实 IP、8080 监听及防火墙，先从 A 直接 curl B。
- 404 或 Unexpected token '<'：检查 /api/v1 路径、代理目标、后端响应是否 JSON；生产避免 API 被 SPA fallback 接管。
- CORS：确认浏览器使用相对 /api/v1，避免直接请求 B；必须跨域时再按可信来源配置。
- SSE 无流式输出：检查 Content-Type: text/event-stream、每个事件空行结尾、done 事件、代理缓冲和超时。后端可使用 curl -N 检查流；请求参数见后端指南。
- Mock 创建失败且 crypto.randomUUID 不存在：使用 localhost 或可信 HTTPS。
- 局域网 IP 变化：修改 .env.local 并重启 Vite；生产修改 Nginx upstream 并 reload。

## 7. 验收清单

- [ ] Node/npm/Git 正常，依赖安装成功。
- [ ] Mock 六个页面流程通过，刷新后数据保留。
- [ ] A 可以访问 B 的 8080，API 返回约定 JSON。
- [ ] 切换真实 API 后完成知识库、切块、索引、检索、问答。
- [ ] SSE 支持流式输出、停止及失败提示。
- [ ] npm run build 成功，Nginx 静态页面及代理正常。

本指南按当前前端代码编写。示例 IP 非实际地址；尚未在用户的局域网执行构建或联调测试。
