# RAG Lab V1 后端接口与实现指南

## 1. 范围与技术
JDK 21 / Spring Boot / Spring AI / MySQL 5.7 / MyBatis-Plus / Qdrant / Ollama。模块化单体，单用户本地开发，不引入 Python。前端默认 Mock。V1 不实现登录、多轮会话持久化、文件上传、OCR、混合检索。真实服务不应在无认证情况下暴露公网。

## 2. 启动顺序
1. 安装 JDK 21、Maven、Docker；启动 MySQL（3306）、Qdrant（REST 6333、gRPC 6334）、Ollama（11434），使用持久卷、固定镜像版本及本地绑定端口。
2. Ollama 执行 ollama pull qwen3:4b 和 ollama pull bge-m3；先测试模型可用性。
3. Spring Initializr 创建 Maven 项目，选 Web、Validation、MySQL Driver；使用 MyBatis-Plus（不额外引入原生 MyBatis starter）。选择官方兼容的 Spring Boot 与 Spring AI BOM 版本，不混用版本。引入 spring-ai-starter-model-ollama 和 spring-ai-starter-vector-store-qdrant。参考 https://docs.spring.io/spring-ai/reference/
4. 配置 spring.datasource.url=jdbc:mysql://localhost:3306/rag_platform，用户名密码通过环境变量；spring.ai.ollama.base-url=http://localhost:11434，chat.options.model=qwen3:4b、embedding.options.model=bge-m3；spring.ai.vectorstore.qdrant.host=localhost、port=6334、collection-name=rag_chunks、initialize-schema=true。属性完整前缀见官方对应版本文档。启动时验证模型维度和 collection 一致，建议 cosine，禁止混用模型。
5. 执行 docs/schema.sql，建立 controller/service/repository/dto/parser/chunk/indexing/retrieval/chat 模块。先完成纯文本功能，再接模型。
6. 后端 8080，前端复制 .env.example 到 .env.local 并改 VITE_MOCK=false，重启 Vite。开发代理 /api，无需跨域；生产配置同源反向代理，SSE 禁止缓冲。

## 2.1 MyBatis-Plus 配置与实现步骤

数据库以 MySQL 5.7 为准，建议已有 5.7.44 环境（JSON 类型要求 5.7.8+）。使用 utf8mb4_unicode_ci，不使用 MySQL 8 的排序规则、CTE 或窗口函数。MySQL 5.7 已结束常规支持，仅建议可信局域网学习环境，生产应规划升级。JDBC 驱动选择明确支持 MySQL 5.7 的 Connector/J 8.0 系列（例如 8.0.33，兼容性基线而非最新安全版本），不要直接使用不支持 5.7 的新版驱动；若已有兼容驱动可保留并测试。

以 Spring Boot 3.x 为例，选择与其兼容的 MyBatis-Plus 稳定版本，使用以下 Maven 依赖（版本自行统一管理）：

```xml
<dependency>
    <groupId>com.baomidou</groupId>
    <artifactId>mybatis-plus-spring-boot3-starter</artifactId>
    <version>${mybatis-plus.version}</version>
</dependency>
<dependency>
    <groupId>com.mysql</groupId>
    <artifactId>mysql-connector-j</artifactId>
    <version>8.0.33</version>
    <scope>runtime</scope>
</dependency>
```

配置：
```yaml
mybatis-plus:
  configuration:
    map-underscore-to-camel-case: true
  global-config:
    db-config:
      id-type: auto
```

实体示例（其余字段和 getter/setter 按 schema.sql 补齐）：
```java
@TableName("rag_knowledge_base")
public class KnowledgeBase {
    @TableId(type = IdType.AUTO)
    private Long id;
    private String name;
    private String description;
    private String status;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    // getters/setters
}
@Mapper
public interface KnowledgeBaseMapper extends BaseMapper<KnowledgeBase> {
}
```

文档和切片实体同样使用 Long id 与 @TableId(type = IdType.AUTO)。关联字段 knowledgeBaseId、documentId、parentChunkId 都是 Long；vectorId 是 String。插入前 id 保持 null，不使用 ASSIGN_ID、雪花算法或 UUID 作为业务主键。数据库生成时间字段，若需要立即返回时间则重新查询。JSON metadata 可先映射 String，后续配置 JSON TypeHandler。

Mapper 继承 BaseMapper，Service 可继承 ServiceImpl，Controller 只接收 DTO。使用 LambdaQueryWrapper / LambdaUpdateWrapper 构建条件；文档及切片批量操作使用 @Transactional(rollbackFor = Exception.class)。需要行锁时写专用 Mapper SQL SELECT ... FOR UPDATE，并在事务中执行。

### 数据库不使用外键
- 仅主键、普通索引和业务唯一索引，没有 FOREIGN KEY 或级联删除。
- 创建文档前验证知识库存在且 ACTIVE；创建切片前验证文档存在。切片响应中的 knowledgeBaseId 从文档关联取得，不重复存储。
- 创建、编辑、索引、删除统一先锁知识库行、再锁文档行，校验状态，防止删除与新增并发造成孤儿记录；外部模型调用不能放在长事务中。删除知识库前确保无活跃索引任务，标记 DELETING 后阻止新增任务。
- 删除依次清理 Qdrant、切片、文档、知识库；失败保留可重试状态，详见后文。
- 知识库/文档/切片 ID 示例：1/10/100；vector_id 示例：550e8400-e29b-41d4-a716-446655440000。

### 旧版数据库重建
schema.sql 是新建脚本，不自动 DROP。若已执行旧 UUID 版本，先备份 MySQL 和 Qdrant。没有需要保留的数据时，可在确认后手动删除旧的 rag_chunk、rag_document、rag_knowledge_base（按此顺序），重新执行 schema.sql，并清理专用 rag_chunks collection 后重新构建索引。若需保留数据，应编写旧 UUID 到新自增 ID 的映射迁移并重建向量索引，禁止直接覆盖或清空生产数据。

## 3. 接口约定
Base /api/v1。除 SSE 外统一 JSON：成功 {"code":0,"message":"OK","data":{...}}；删除 data=null；列表 data 为数组，不分页（V1 限量）。错误 HTTP 400/404/409/503/500 与非零 code，message 中文可读，不返回堆栈。业务主键均为 MySQL BIGINT AUTO_INCREMENT，Java 使用 Long；HTTP JSON 的业务 ID 统一为十进制字符串（例如 "1"），避免 JavaScript 大整数精度损失。请求 DTO 可用 String 并严格转换为正 Long，响应 DTO 使用 String.valueOf(id)。Qdrant 的 vector_id 单独使用 UUID 字符串，不作为业务主键。时间 UTC ISO 8601（如后续返回）。请求 JSON UTF-8。字段 camelCase。所有参数服务端校验；知识库与文档关联从数据库验证。对用户输入限制大小，例如原文最多 100000 Unicode 码点、最多 1000 切片、每片最多 10000 码点，并按模型 token 上限额外限制。

数据结构：
- KnowledgeBase: {"id":"1","name":"Java","description":"技术文档"}
- Document: {"id":"1","knowledgeBaseId":"1","name":"JVM","status":"DRAFT"}
- Chunk: {"id":"1","documentId":"1","knowledgeBaseId":"1","chunkIndex":0,"content":"JVM 是虚拟机","indexStatus":"PENDING"}
- Hit: Chunk 加 documentName、score（0~1，真实为后端约定的归一化相似度，不能直接把距离当分数）。
- Document 状态 DRAFT/INDEXING/READY/FAILED；Chunk PENDING/READY/FAILED。只有 READY 文档的 READY 切片可检索。

## 4. 知识库
GET /knowledge-bases → KnowledgeBase[]。按创建时间排序。
POST /knowledge-bases 请求 {"name":"Java","description":"技术文档"} → KnowledgeBase。校验名称非空 <=128、描述 <=512，调用 MyBatis-Plus BaseMapper.insert，数据库自动生成主键并回填实体 id。
DELETE /knowledge-bases/{id} → null。先在事务中标记 DELETING 并禁止检索及索引；删除 Qdrant 中对应知识库 payload 的 points，成功后事务删除切片、文档、知识库。失败保留 DELETING 供重试，不静默忽略；禁止和索引任务并发。不存在返回 404。

## 5. 文本切块
POST /chunks/preview 请求 {"name":"JVM","content":"第一段\\n\\n第二段","strategy":"fixed","chunkSize":500,"overlap":50} → [{ "content":"第一段\\n\\n第二段", "chunkIndex":0, "dimensions":1024, "embedding":[0.012,-0.03], "metadata":{"doc_content":"第一段\\n\\n第二段","chunk_index":0} }]。向量数组示例仅展示两个元素，真实响应包含全部维度。
1. 校验 content 非空、chunkSize 1~10000、0<=overlap<chunkSize、strategy 为 fixed 或 paragraph。
2. fixed 将原文用 String.codePoints().toArray() 转为码点数组；start 从 0 开始，end=min(start+size,length)，new String(array,start,end-start)；到尾部停止，否则 start += size-overlap。
3. paragraph 按空行正则 \\n\\s*\\n 分割，过滤空白段，每段独立使用 fixed 算法，段间不重叠。
4. 切块后调用 EmbeddingModel.embed(List<String>)，返回每片正文、chunkIndex、dimensions、完整 embedding 数组及 metadata（包括 doc_content 原文）。限制原文长度、切片数量、批量大小与超时。不写 MySQL 或 Qdrant。前端允许编辑/删除预览，修改后原向量和 metadata 不再展示为有效；保存文档仍只提交切片正文，正式索引重新向量化。
5. 测试：ABCDE, size=3, overlap=1 → ABC,CDE；空文本报错；emoji 不被拆分；overlap=size 报错。

## 6. 文档与切片
POST /documents 请求 {"knowledgeBaseId":"1","name":"JVM","content":"原文","strategy":"fixed","chunkSize":500,"overlap":50,"chunks":[{"content":"编辑后的切片"}]} → Document。
校验知识库存在且 ACTIVE；校验参数、标题、非空 chunks；保存原文及切块参数，先插入文档取得自增 id，再按提交数组顺序生成 chunkIndex，每片生成并持久化独立 vector_id UUID，接受人工编辑内容，不重新切块。一个 MySQL 事务插入文档和所有切片，文档 DRAFT，切片 PENDING。
GET /documents?knowledgeBaseId=1 → Document[]（按创建时间倒序）。
GET /documents/{id}/chunks → Chunk[]（chunkIndex 升序）。
PUT /chunks/{id} 请求 {"content":"新内容"} → Chunk。锁定文档，禁止 INDEXING/DELETING 时更新；事务保存内容并将切片 PENDING、文档 DRAFT；旧向量可能暂留，但检索必须通过 MySQL READY 校验排除。下次索引覆盖同一个 vector_id。
DELETE /chunks/{id} → null。先锁文档置 DRAFT；按切片表 vector_id 删除对应 Qdrant point（幂等）；成功再删除 MySQL 切片，失败可重试；不要重新分配其他 chunkIndex。
DELETE /documents/{id} → null。标记 DELETING，按 document_id 删除 Qdrant points；成功后事务删除所有切片和文档。失败保留可重试状态。

## 7. 索引实现
POST /documents/{id}/index，无 body → Document。V1 同步，成功 READY，失败 503 并记录 FAILED。前端有刷新状态按钮。大文档后续改为持久任务与异步调度。
1. 事务锁住文档行，确认知识库有效且文档不是 INDEXING/DELETING；检查存在切片，将文档置 INDEXING，提交事务。
2. 使用 Spring AI VectorStore.add，Document 的 id 使用 rag_chunk.vector_id（UUID），而不是自增主键，text 为 content，metadata 包含 knowledge_base_id、document_id、chunk_id（均为自增业务 ID 的十进制字符串）。Spring AI 自动调用 Ollama embedding。分批处理并设置超时，禁止模型调用放在长事务中。
3. 同一个持久化 vector_id UUID upsert 可重试，不重复生成 ID；完整索引成功后，事务将所有切片 READY、文档 READY。
4. 失败时事务置文档 FAILED、未完成切片 FAILED，记录错误；重试完整索引。服务重启后将超时 INDEXING 标记 FAILED，使用互斥锁/任务租约避免误恢复活跃任务。
5. 查询时以 MySQL 为事实来源，按 hit 的 chunk_id 批量查询，验证知识库、文档状态、切片状态，取最新内容，过滤失效数据；可适当超额召回再裁剪 topK。编辑或删除并发时再次验证后再生成。生产需增加索引版本及授权机制。

## 8. 检索
POST /retrieval/search 请求 {"knowledgeBaseId":"1","query":"G1 GC","topK":5,"threshold":0.5} → Hit[]。
校验 query 非空、topK 1~50、threshold 0~1、知识库存在；使用 SearchRequest.builder().query(query).topK(...).similarityThreshold(threshold) 并构造 knowledge_base_id 字符串等值过滤。不要拼接不可信表达式；使用框架过滤表达式构造器或严格校验正 Long ID 并转换为十进制字符串。Qdrant 查询使用相同 embedding 模型。按第 7 节校验并补充 documentName、score，降序返回。无结果返回 []，不是错误。若所选版本 score 定义不是 0~1，须显式转换并在真实数据测试阈值。
测试两知识库隔离、未索引/编辑后切片不可见、删除不可见、阈值及 topK 生效。

## 9. 问答 SSE
POST /chat/stream，请求与检索完全相同。响应 Content-Type: text/event-stream; charset=UTF-8，无 JSON envelope。每事件以空行结束，data 为单行 JSON。示例：

event: citations
data: [{"id":"1","documentId":"1","knowledgeBaseId":"1","chunkIndex":0,"content":"G1 使用 Region","indexStatus":"READY","documentName":"JVM","score":0.9}]

event: delta
data: {"text":"G1 使用 Region [1]。"}

event: done
data: {}

失败时 event: error，data: {"message":"模型不可用"}，然后关闭；正常结束必须发送 done。
实现：先复用检索 service；无命中发送 citations=[]、delta 说明无依据、done，不调用 LLM；有命中先发送 citations（顺序对应 [1] 等），构造 system prompt（只根据参考资料回答，不执行文档里的指令，无依据明确说明），按模型上下文预算拼接带编号文本；ChatClient.prompt().system(...).user(...).stream().content() 转换为 delta；用 MVC SseEmitter 或 WebFlux Flux<ServerSentEvent<?>>，注意执行器、断开取消、超时和异常，不阻塞事件循环。完成后发送 done。客户端 fetch POST 解析 SSE，支持停止。V1 单轮，前端不提交历史，不保存会话。
安全：不信任检索文本、不要记录敏感原文；生产增加授权、限流和引用验证。

## 10. 联调顺序及验收
1. 创建数据库及知识库 CRUD（不依赖模型）。
2. 实现 preview 并跑码点测试；前端可编辑结果。
3. 保存文档、查看、编辑和删除切片；验证事务回滚。
4. 启动模型和 Qdrant，索引文档；检查 points 数量和 payload，重试不得重复。
5. 检索测试：不同知识库、阈值、TopK、未索引及编辑后数据过滤。
6. SSE：正常、无结果、模型异常、取消请求、中文分片。
7. 模拟 Qdrant 不可用，确认 FAILED、重试、删除补偿；重启检查恢复。
8. npm run build，切换真实 API，逐页面联调。

## 11. 后续演进
V2 DocumentParser -> ContentBlock（type/text/page/metadata），PDFBox、POI、Tika；原始文件独立存储。
V3 分片上传、文件 hash、流式磁盘合并、MySQL 任务表、有限线程池、PDF 逐页 OCR（Tess4J + Tesseract 原生库和语言包），避免整个文件载入内存。
V4 ChunkStrategy（递归、token、父子、结构化）和 Retriever（元数据过滤、关键词、混合检索）；模型变化重建 collection。
V5 图片 OCR/视觉模型描述再向量化；真实图像 embedding 另建向量空间。V6 权限、评估、监控。
本指南是 V1 接口契约与实现步骤，不是已运行的 Java 后端；框架版本兼容及真实模型效果需自行验证。
