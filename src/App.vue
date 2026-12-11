<script setup>
import {ref,reactive,computed,onMounted,watch} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {api,mock} from './api'
const pages=['工作台','知识库','文本切块','文档与切片','检索测试','AI 问答']
const page=ref('工作台'),kbs=ref([]),kb=ref(''),docs=ref([]),doc=ref(''),chunks=ref([]),preview=ref([]),results=ref([]),citations=ref([]),answer=ref(''),busy=ref(false)
const form=reactive({name:'',description:''}),text=reactive({name:'',content:'',strategy:'token',chunkSize:500,overlap:50}),query=reactive({query:'',topK:5,threshold:.5})
let controller
const run=async fn=>{if(busy.value)return;busy.value=true;try{await fn()}catch(e){if(e.name!=='AbortError')ElMessage.error(e.message||String(e))}finally{busy.value=false}}
const refresh=async()=>{kbs.value=await api.knowledgeBases();if(!kbs.value.some(x=>x.id===kb.value))kb.value=kbs.value[0]?.id||'';await refreshDocs()}
const refreshDocs=async()=>{docs.value=kb.value?await api.documents(kb.value):[];if(!docs.value.some(x=>x.id===doc.value))doc.value=docs.value[0]?.id||'';await refreshChunks()}
const refreshChunks=async()=>{const data=doc.value?await api.chunks(doc.value):[];chunks.value=data.map(c=>({...c,metadata:normalizeMetadata(c.metadata),savedContent:c.content}))}
const scope=()=>{if(!kb.value)throw Error('请先创建并选择知识库');return kb.value}
const create=()=>run(async()=>{if(!form.name.trim())throw Error('请输入名称');await api.createKnowledgeBase({...form});form.name='';form.description='';await refresh();ElMessage.success('已创建')})
const remove=async(fn)=>{try{await ElMessageBox.confirm('删除后无法恢复，是否继续？','确认删除',{type:'warning'})}catch{return}await run(fn)}
watch(()=>[text.name,text.content,text.strategy,text.chunkSize,text.overlap],()=>{preview.value=[]},{flush:'sync'})
const validateText=()=>{
 if(!text.content.trim()||!Number.isInteger(text.chunkSize)||!Number.isInteger(text.overlap)||text.chunkSize<1||text.chunkSize>10000||text.overlap<0||text.overlap>=text.chunkSize)throw Error('文本或 Token 切块参数不合法')
}
const makePreview=()=>run(async()=>{
 validateText()
 const request={...text}
 preview.value=[]
 const data=await api.preview(request)
 if(Object.keys(request).some(k=>request[k]!==text[k]))return
 if(!Array.isArray(data)||data.some(c=>typeof c.content!=='string'))throw Error('切块接口返回格式错误')
 preview.value=data
})
const hasVector=c=>Array.isArray(c.embedding)&&c.embedding.length>0
const vectorCount=computed(()=>preview.value.filter(hasVector).length)
const dimensions=computed(()=>[...new Set(preview.value.filter(hasVector).map(c=>c.embedding.length))].join(' / ')||'—')
const formatJson=value=>JSON.stringify(value,null,2)
const normalizeMetadata=value=>{
 if(typeof value==='string'){
  if(!value.trim())return null
  try{return JSON.parse(value)}catch{return value}
 }
 return value??null
}
const metadataText=value=>typeof value==='string'?value:formatJson(value)
const copyJson=async value=>{try{const str=formatJson(value);if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(str)}else{const el=document.createElement('textarea');el.value=str;el.style.position='fixed';el.style.opacity='0';document.body.appendChild(el);try{el.select();if(!document.execCommand('copy'))throw Error('复制失败')}finally{el.remove()}}ElMessage.success('已复制')}catch{ElMessage.warning('复制失败，请手动选择文本复制')}}
const save=()=>run(async()=>{
 if(!text.name.trim())throw Error('请填写文档标题')
 validateText()
 const knowledgeBaseId=scope()
 const selected=kbs.value.find(k=>k.id===knowledgeBaseId)
 if(!selected)throw Error('请选择有效的知识库')
 const d=await api.saveDocument({knowledgeBaseId,knowledgeBaseName:selected.name,name:text.name,content:text.content,strategy:'token',chunkSize:text.chunkSize,overlap:text.overlap})
 doc.value=d.id
 await refreshDocs()
 page.value='文档与切片'
 ElMessage.success('已保存，后端已重新切块，请执行索引')
})
const searchBody=()=>{if(!query.query.trim())throw Error('请输入问题');return {knowledgeBaseId:scope(),...query}}
const search=()=>run(async()=>{results.value=await api.search(searchBody())})
const chat=()=>run(async()=>{const b=searchBody();answer.value='';citations.value=[];controller=new AbortController();await api.chat(b,(event,data)=>{if(event==='delta')answer.value+=data.text;if(event==='citations')citations.value=data},controller.signal)})
const current=computed(()=>docs.value.find(x=>x.id===doc.value))
onMounted(()=>run(refresh))
</script>
<template>
<div class="shell">
<aside><div class="brand"><span>R</span><div>RAG Lab<small>知识检索实验平台</small></div></div><el-menu :default-active="page" @select="v=>page=v"><el-menu-item v-for="p in pages" :key="p" :index="p">{{p}}</el-menu-item></el-menu><div class="sidefoot">V1.0 · Text RAG</div></aside>
<main><header><div><small>RAG PLATFORM / {{page}}</small><h1>{{page}}</h1></div><div class="tools"><el-tag :type="mock?'warning':'success'">{{mock?'Mock 演示':'真实 API'}}</el-tag><el-select v-model="kb" placeholder="选择知识库" style="width:210px" :disabled="busy" @change="run(async()=>{results=[];answer='';citations=[];await refreshDocs()})"><el-option v-for="k in kbs" :key="k.id" :label="k.name" :value="k.id"/></el-select></div></header>
<el-alert v-if="mock" title="本地 Mock：数据保存在浏览器，检索为字符匹配，问答不是大模型生成。" type="info" :closable="false" show-icon class="notice"/>
<section v-if="page==='工作台'"><div class="hero"><small>KNOWLEDGE ENGINEERING</small><h2>从文本到知识</h2><p>创建知识库、探索切块策略、构建索引，再测试检索和问答。</p><el-button type="primary" @click="page='文本切块'">开始文本实验</el-button></div><div class="metrics"><el-card v-for="m in [['知识库',kbs.length],['当前库文档',docs.length],['已索引文档',docs.filter(x=>x.status==='READY').length]]" :key="m[0]"><small>{{m[0]}}</small><h2>{{m[1]}}</h2></el-card></div></section>
<section v-if="page==='知识库'"><el-card><h3>创建知识库</h3><el-form label-position="top"><el-form-item label="名称"><el-input v-model="form.name" maxlength="128"/></el-form-item><el-form-item label="描述"><el-input v-model="form.description" type="textarea" maxlength="512"/></el-form-item><el-button type="primary" :loading="busy" @click="create">创建</el-button></el-form></el-card><el-card><h3>知识库列表</h3><el-table :data="kbs"><el-table-column prop="name" label="名称"/><el-table-column prop="description" label="描述"/><el-table-column label="操作" width="180"><template #default="{row}"><el-button link type="primary" :disabled="busy" @click="run(async()=>{kb=row.id;await refreshDocs();page='文档与切片'})">打开</el-button><el-button link type="danger" :disabled="busy" @click="remove(async()=>{await api.deleteKnowledgeBase(row.id);await refresh()})">删除</el-button></template></el-table-column></el-table></el-card></section>
<section v-if="page==='文本切块'" class="columns">
 <el-card><h3>原文与切块参数</h3>
 <el-form label-position="top" :disabled="busy">
  <el-form-item label="目标知识库" required><el-select v-model="kb" placeholder="请选择文档所属知识库" style="width:100%" @change="run(refreshDocs)"><el-option v-for="k in kbs" :key="k.id" :label="k.name" :value="k.id"/></el-select></el-form-item>
  <el-form-item label="文档标题"><el-input v-model="text.name"/></el-form-item>
  <el-form-item label="原文"><el-input type="textarea" :rows="12" v-model="text.content"/></el-form-item>
  <el-form-item label="切块策略"><el-tag>Spring AI TokenTextSplitter · CL100K_BASE</el-tag></el-form-item>
  <el-form-item label="切块大小（Token 数）"><el-input-number v-model="text.chunkSize" :min="1" :max="10000"/></el-form-item>
  <el-form-item label="重叠大小（Token 数）"><el-input-number v-model="text.overlap" :min="0" :max="Math.max(0,(text.chunkSize||1)-1)"/></el-form-item>
  <el-button type="primary" :loading="busy" @click="makePreview">切块与向量化预览</el-button>
  <el-button :disabled="busy||!kb||!text.name.trim()||!text.content.trim()" @click="save">保存文档</el-button>
 </el-form>
 <p class="preview-hint">预览为只读实验，不写入 MySQL 或 Qdrant。保存无需预览，仅提交原文及 Token 参数，由后端重新切块；正式索引时再向量化。</p>
 </el-card>
 <el-card><h3>切块与向量化结果</h3>
 <div class="preview-metrics"><div><small>切片数量</small><strong>{{preview.length}}</strong></div><div><small>有效向量</small><strong>{{vectorCount}}</strong></div><div><small>向量维度</small><strong>{{dimensions}}</strong></div></div>
 <el-alert v-if="mock" title="Mock 使用 Unicode 码点近似切块，不是真正的 TokenTextSplitter，也不生成或伪造向量。" type="info" :closable="false" class="notice"/>
 <el-empty v-if="!preview.length" description="输入文本并预览"/>
 <div class="chunk" v-for="(c,i) in preview" :key="i">
  <div class="chunkhead"><b>Chunk {{i+1}}</b><small>{{Array.from(c.content).length}} 字符 · 只读预览</small></div>
  <el-tag v-if="hasVector(c)" type="success">{{c.embedding.length}} 维 · 真实向量</el-tag>
  <el-tag v-else type="info">暂无向量</el-tag>
  <el-tabs>
   <el-tab-pane label="原始文本"><el-input :model-value="c.content" readonly type="textarea" :autosize="{minRows:2,maxRows:8}"/></el-tab-pane>
   <el-tab-pane label="Embedding" lazy>
    <template v-if="hasVector(c)">
     <div class="chunkhead"><small>{{c.embedding.length}} 个浮点数</small><el-button link type="primary" @click="copyJson(c.embedding)">复制完整向量</el-button></div>
     <pre class="preview-json">{{formatJson(c.embedding)}}</pre>
    </template>
    <el-empty v-else :image-size="48" :description="mock?'Mock 不生成向量':'后端未返回向量'"/>
   </el-tab-pane>
   <el-tab-pane label="Metadata" lazy>
    <template v-if="c.metadata!=null">
     <div class="chunkhead"><small>预览时的原始元数据</small><el-button link type="primary" @click="copyJson(c.metadata)">复制 JSON</el-button></div>
     <pre class="preview-json">{{formatJson(c.metadata)}}</pre>
    </template>
    <el-empty v-else :image-size="48" description="后端未返回 Metadata"/>
   </el-tab-pane>
  </el-tabs>
 </div>
 </el-card>
</section>
<section v-if="page==='文档与切片'"><el-card><h3>当前知识库文档</h3><el-table :data="docs"><el-table-column prop="name" label="文档"/><el-table-column prop="status" label="索引状态"/><el-table-column label="操作" width="250"><template #default="{row}"><el-button link type="primary" :disabled="busy" @click="run(async()=>{doc=row.id;await refreshChunks()})">切片</el-button><el-button link type="primary" :disabled="busy" @click="run(async()=>{await api.index(row.id);await refreshDocs()})">构建索引</el-button><el-button link type="danger" :disabled="busy" @click="remove(async()=>{await api.deleteDocument(row.id);await refreshDocs()})">删除</el-button></template></el-table-column></el-table><el-button text :disabled="busy" @click="run(refreshDocs)">刷新状态</el-button></el-card><el-card v-if="current"><h3>{{current.name}} · 切片管理</h3>
 <el-empty v-if="!chunks.length" description="暂无切片"/>
 <div v-for="c in chunks" :key="c.id" class="chunk">
  <div class="chunkhead"><b>Chunk {{c.chunkIndex+1}}</b><el-tag>{{c.indexStatus}}</el-tag></div>
  <div class="chunk-detail-grid">
   <div class="chunk-detail-pane">
    <h4>切片正文</h4>
    <el-input v-model="c.content" type="textarea" :autosize="{minRows:6,maxRows:12}" :disabled="busy"/>
    <el-button text type="primary" :disabled="busy" @click="run(async()=>{if(!c.content.trim())throw Error('切片不能为空');await api.updateChunk(c.id,{content:c.content});await refreshDocs();ElMessage.success('已保存')})">保存修改</el-button>
    <el-button text type="danger" :disabled="busy" @click="remove(async()=>{await api.deleteChunk(c.id);await refreshDocs()})">删除</el-button>
   </div>
   <div class="chunk-detail-pane">
    <div class="chunkhead"><h4>Metadata</h4><el-button v-if="c.metadata!=null" link type="primary" @click="copyJson(c.metadata)">复制 JSON</el-button></div>
    <el-alert v-if="c.content!==c.savedContent" title="正文尚未保存，右侧为已保存的 Metadata" type="warning" :closable="false" class="chunk-meta-alert"/>
    <pre v-if="c.metadata!=null" class="preview-json chunk-meta-json">{{metadataText(c.metadata)}}</pre>
    <el-empty v-else :image-size="48" description="后端未返回 Metadata"/>
   </div>
  </div>
 </div>
 </el-card></section>
<section v-if="page==='检索测试'||page==='AI 问答'" class="columns"><el-card><h3>检索参数</h3><el-form label-position="top"><el-form-item label="问题"><el-input v-model="query.query" type="textarea" :rows="5"/></el-form-item><el-form-item label="Top K"><el-input-number v-model="query.topK" :min="1" :max="50"/></el-form-item><el-form-item label="相似度阈值"><el-slider v-model="query.threshold" :min="0" :max="1" :step=".05" show-input/></el-form-item><el-button type="primary" :loading="busy" @click="page==='检索测试'?search():chat()">{{page==='检索测试'?'执行检索':'发送问题'}}</el-button><el-button v-if="page==='AI 问答'&&busy" @click="controller?.abort()">停止</el-button></el-form></el-card><el-card><h3>{{page==='检索测试'?'召回结果':'回答与引用'}}</h3><div v-if="page==='AI 问答'" class="answer">{{answer||'等待提问…'}}</div><el-empty v-if="!(page==='检索测试'?results:citations).length" description="暂无召回结果"/><div v-for="(r,i) in (page==='检索测试'?results:citations)" :key="r.id" class="chunk"><div class="chunkhead"><b>[{{i+1}}] {{r.documentName}}</b><el-tag type="success">{{Number(r.score).toFixed(3)}}</el-tag></div><p>{{r.content}}</p></div></el-card></section>
</main></div>
</template>