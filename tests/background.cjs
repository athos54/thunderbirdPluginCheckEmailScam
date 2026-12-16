const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
let connect, query, start, stream, reads;
const runtime = {
  onConnect:{addListener:fn=>connect=fn},
  onMessage:{addListener:fn=>query=fn}
};
const browser = {
  runtime, storage:{local:{get:async defaults=>({...defaults,apiKey:'sk-test',translateModel:'gpt-5-pro'})}},
  messages:{
    getRaw:async()=>{reads++;return 'x'.repeat(180001)},
    get:async()=>({subject:'Hello'}),
    getFull:async()=>{reads++;return {contentType:'text/plain',body:'Hello'}}
  },
  compose:{getComposeDetails:async()=>{reads++;return {plainTextBody:'Hi'}}}
};
const sandbox = {browser,TextEncoder,TextDecoder,AbortController,fetch:(...args)=>stream(...args)};
vm.runInNewContext(['defaults.js','background.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n'),sandbox);
test('catálogo y errores',async()=>{
  for(const status of [401,403,429]){
    stream=async()=>new Response('',{status});
    assert.equal((await query({action:'getModels'})).success,false);
  }
  stream=async()=>Response.json({data:['gpt-4o','gpt-6.3-astra','gpt-image-2','gpt-7-mini','gpt-4o-audio-preview'].map((id,created)=>({id,created}))});
  assert.deepEqual(Array.from((await query({action:'getModels'})).models),['gpt-7-mini','gpt-6.3-astra','gpt-4o']);
});
for(const analysisType of ['translate','analyze']) for(const compose of [true,false]){
  test(analysisType + (compose?' borrador':' recibido'),async()=>{
    const messages=[];
    connect({name:'streaming',onMessage:{addListener:fn=>start=fn},onDisconnect:{addListener(){}},postMessage:m=>messages.push(m)});
    const request={action:'startAnalysis',analysisType,...(compose?{composeTabId:1}:{messageId:1})};
    const responses=analysisType==='translate';
    const chunk=responses?{type:'response.output_text.delta',delta:'OK'}:{choices:[{delta:{content:'OK'}}]};
    for(const complete of [true,false]){
      reads=messages.length=0;
      stream=async(url,params)=>{
        assert(url.endsWith(responses?'responses':'chat/completions'));
        assert.equal(JSON.parse(params.body).store,false);
        const end=responses?'{"type":"response.completed"}':'[DONE]';
        return new Response('data: '+JSON.stringify(chunk)+'\n\n'+(complete?'data: '+end:''));
      };
      await start(request);
      assert.equal(reads,1);
      assert.equal(messages[0].truncated,!responses&&!compose);
      assert.equal(messages[1].content,'OK');
      assert.equal(messages.at(-1).type,complete?'done':'error');
      assert(!JSON.stringify(messages).includes('sk-test'));
    }
  });
}
