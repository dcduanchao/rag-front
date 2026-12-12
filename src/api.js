export const mock = import.meta.env.VITE_MOCK !== 'false'
const base='/api/v1'
const key='rag-lab-v2-auto-id'
const read=()=>JSON.parse(localStorage.getItem(key)||'{"knowledgeBases":[],"documents":[],"chunks":[]}')
const write=d=>localStorage.setItem(key,JSON.stringify(d))
// Mock 使用持久化递增序列，业务 ID 与真实接口一致为十进制字符串。
const id=d=>String(d.nextId=(d.nextId||0)+1)
export function split({content,chunkSize,overlap,strategy}){
 if(!content.trim()||!Number.isInteger(chunkSize)||!Number.isInteger(overlap)||chunkSize<1||overlap<0||overlap>=chunkSize)throw Error('文本或切块参数不合法')
 const chunks=[]
 // Mock 仅使用 Unicode 码点近似切块，不是 Spring AI 的 Token 算法。
 const blocks=strategy==='paragraph'?content.split(/\n\s*\n/).filter(s=>s.trim()):[content]
 for(const block of blocks){const a=Array.from(block);for(let i=0;i<a.length;i+=chunkSize-overlap){chunks.push({content:a.slice(i,i+chunkSize).join('')});if(i+chunkSize>=a.length)break}}
 return chunks
}
async function request(path,method='GET',body){
 const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})
 const json=await res.json()
 if(!res.ok||json.code!==0)throw Error(json.message||'请求失败')
 return json.data
}
async function local(fn){const d=read();const result=fn(d);write(d);return result}
export const api={
 knowledgeBases:()=>mock?local(d=>d.knowledgeBases):request('/knowledge-bases'),
 createKnowledgeBase:b=>mock?local(d=>{const k={id:id(d),...b};d.knowledgeBases.push(k);return k}):request('/knowledge-bases','POST',b),
 deleteKnowledgeBase:k=>mock?local(d=>{d.knowledgeBases=d.knowledgeBases.filter(x=>x.id!==k);d.documents=d.documents.filter(x=>x.knowledgeBaseId!==k);d.chunks=d.chunks.filter(x=>x.knowledgeBaseId!==k);return null}):request('/knowledge-bases/'+k,'DELETE'),
 preview:b=>mock?Promise.resolve().then(()=>split(b).map((c,i)=>({...c,chunkIndex:i,dimensions:null,embedding:null,metadata:{document_name:b.name||'',chunk_index:i,chunk_size:b.chunkSize,chunk_overlap:b.overlap,strategy:b.strategy,mock:true,actual_unit:'unicode_code_point',char_count:Array.from(c.content).length,doc_content:c.content}}))):request('/chunks/preview','POST',b),
 documents:k=>mock?local(d=>d.documents.filter(x=>x.knowledgeBaseId===k)):request('/documents?knowledgeBaseId='+encodeURIComponent(k)),
 saveDocument:b=>{
  // 显式列出字段，避免向后端发送预览 chunks、embedding 或 metadata。
  const payload={knowledgeBaseId:b.knowledgeBaseId,knowledgeBaseName:b.knowledgeBaseName,name:b.name,content:b.content,strategy:'token',chunkSize:b.chunkSize,overlap:b.overlap}
  if(!mock)return request('/documents','POST',payload)
  return local(d=>{
   const selected=d.knowledgeBases.find(k=>k.id===payload.knowledgeBaseId)
   if(!selected)throw Error('知识库不存在')
   payload.knowledgeBaseName=selected.name
   const generated=split(payload)
   const doc={id:id(d),...payload,status:'DRAFT'}
   d.documents.push(doc)
   d.chunks.push(...generated.map((x,i)=>({id:id(d),documentId:doc.id,knowledgeBaseId:payload.knowledgeBaseId,chunkIndex:i,content:x.content,indexStatus:'PENDING',metadata:{mock:true,document_name:payload.name,document_id:doc.id,knowledge_base_id:payload.knowledgeBaseId,knowledge_name:payload.knowledgeBaseName,chunk_index:i,total_chunks:generated.length,chunk_size:payload.chunkSize,chunk_overlap:payload.overlap,doc_content:x.content}})))
   return doc
  })
 },
 chunks:k=>mock?local(d=>d.chunks.filter(x=>x.documentId===k)):request('/documents/'+k+'/chunks'),
 updateChunk:(k,b)=>mock?local(d=>{const x=d.chunks.find(x=>x.id===k);Object.assign(x,b,{indexStatus:'PENDING'});if(x.metadata)x.metadata.doc_content=x.content;d.documents.find(y=>y.id===x.documentId).status='DRAFT';return x}):request('/chunks/'+k,'PUT',b),
 deleteChunk:k=>mock?local(d=>{const x=d.chunks.find(x=>x.id===k);d.documents.find(y=>y.id===x.documentId).status='DRAFT';d.chunks=d.chunks.filter(x=>x.id!==k);return null}):request('/chunks/'+k,'DELETE'),
 index:k=>mock?local(d=>{d.chunks.filter(x=>x.documentId===k).forEach(x=>x.indexStatus='READY');const doc=d.documents.find(x=>x.id===k);doc.status='READY';return doc}):request('/documents/'+k+'/index','POST'),
 deleteDocument:k=>mock?local(d=>{d.documents=d.documents.filter(x=>x.id!==k);d.chunks=d.chunks.filter(x=>x.documentId!==k);return null}):request('/documents/'+k,'DELETE'),
 search:b=>mock?local(d=>{const q=[...new Set(Array.from(b.query.toLowerCase()).filter(x=>x.trim()))];return d.chunks.filter(x=>x.knowledgeBaseId===b.knowledgeBaseId&&x.indexStatus==='READY'&&d.documents.some(y=>y.id===x.documentId&&y.status==='READY')).map(x=>({...x,score:q.filter(c=>x.content.toLowerCase().includes(c)).length/Math.max(q.length,1),documentName:d.documents.find(y=>y.id===x.documentId)?.name})).filter(x=>x.score>0&&x.score>=b.threshold).sort((a,b)=>b.score-a.score).slice(0,b.topK)}):request('/retrieval/search','POST',b),
 async chat(b,onEvent,signal){
 if(mock){const refs=await api.search(b);onEvent('citations',refs);onEvent('delta',{text:refs.length?'[Mock，非模型生成] '+refs.map((x,i)=>'['+(i+1)+'] '+x.content).join('\n'):'[Mock] 未找到相关资料'});onEvent('done',{});return}
 const res=await fetch(base+'/chat/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),signal})
 if(!res.ok||!res.body)throw Error('问答请求失败: '+res.status)
 const reader=res.body.getReader(),decoder=new TextDecoder();let buffer='',done=false
 try{while(true){const r=await reader.read();buffer+=decoder.decode(r.value||new Uint8Array(),{stream:!r.done});let match;while((match=/\r?\n\r?\n/.exec(buffer))){const frame=buffer.slice(0,match.index);buffer=buffer.slice(match.index+match[0].length);const lines=frame.split(/\r?\n/);const event=lines.find(x=>x.startsWith('event:'))?.slice(6).trim()||'message';const data=lines.filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');if(data){const value=JSON.parse(data);if(event==='error')throw Error(value.message);onEvent(event,value);if(event==='done')done=true}}if(r.done||done)break}if(!done)throw Error('流提前结束')}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 }
}