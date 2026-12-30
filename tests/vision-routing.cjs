// Run with the repository Electron binary and ELECTRON_RUN_AS_NODE=1.
// Only synthetic images and mock SDK clients are used.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const {LLMHelper} = require('../dist-electron/electron/LLMHelper');
const {WhatToAnswerLLM} = require('../dist-electron/electron/llm/WhatToAnswerLLM');
const {ImageInputError, ScreenshotError} = require('../dist-electron/electron/llm/vision');
const {ModelVersionManager,ModelFamily,TextModelFamily,classifyModel} =
    require('../dist-electron/electron/services/ModelVersionManager');

const vision = 'qwen/qwen3.8-27b';
const text = 'openai/gpt-oss-120b';
const gemini = 'gemini-3.1-flash-lite';
const retired = 'meta-llama/llama-4-scout-17b-16e-instruct';
const block = (fallback=false) => () => ({
    text:'Approved test evidence',debug:{route:'simple'},
    interview:{instruction:'Live test',fallback,valid:()=>true,firstToken(){}}
});

async function fixture(t) {
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'natively-vision-'));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    const create=()=>sharp({create:{width:32,height:20,channels:3,background:'#257864'}});
    const png=path.join(dir,'one.png'), jpeg=path.join(dir,'actually-jpeg.png');
    fs.writeFileSync(png,await create().png().toBuffer());
    fs.writeFileSync(jpeg,await create().jpeg().toBuffer());
    const manager=Object.create(ModelVersionManager.prototype);
    const old={tier1:gemini+'-preview',latest:gemini+'-preview'};
    manager.state={families:{groq_llama:{tier1:retired,latest:retired},gemini_flash:old,text_gemini_flash:old}};
    const groq=[], google=[];
    const llm=Object.assign(Object.create(LLMHelper.prototype),{
        currentModelId:text,aiResponseLanguage:'English',modelVersionManager:manager,
        groqClient:{chat:{completions:{create:async request=>{
            groq.push(request);
            return request.stream ? [{choices:[{delta:{content:'Groq reply'}}]}] : {choices:[{message:{content:'Groq reply'}}]};
        }}}},
        client:{models:{generateContentStream:async request=>{
            google.push(request);
            return [{text:'Gemini reply'}];
        }}}
    });
    const ask=(paths, fallback=false)=>collect(llm.streamChat('Read it', paths, undefined, undefined, block(fallback)));
    return {llm,manager,groq,google,png,jpeg,ask};
}

async function collect(stream) {
    let reply='';
    for await(const token of stream) reply+=token;
    return reply;
}

test('cached retired models cannot override the new vision routes', async t=>{
    const {manager,llm}=await fixture(t);
    assert.equal(classifyModel(vision),ModelFamily.GROQ_VISION);
    assert.equal(classifyModel(retired),null);
    assert.deepEqual(Object.values(manager.getTieredModels(ModelFamily.GROQ_VISION)),[vision,vision,vision]);
    assert.equal(manager.getTieredModels(ModelFamily.GEMINI_FLASH).tier1,gemini);
    assert.equal(manager.getTextTieredModels(TextModelFamily.GEMINI_FLASH).tier1,gemini);
    llm.setModel(gemini+'-preview');
    assert.equal(llm.currentModelId,gemini);
});

test('interview switches only image turns, preserving data, MIME, evidence and image order',async t=>{
    const {ask,groq,google,png,jpeg}=await fixture(t);
    await ask([]);
    assert.equal(await ask([png,jpeg,png]),'Groq reply');
    await ask(undefined);
    assert.deepEqual(groq.map(r=>r.model),[text,vision,text]);
    const request=groq[1];
    assert.equal(request.stream,true);
    assert.equal(request.reasoning_effort,'none');
    assert.equal(request.max_completion_tokens,900);
    const [system,user]=request.messages;
    assert.match(system.content,/screenshots/);
    assert.doesNotMatch(system.content,/Approved test evidence/);
    assert.equal(JSON.parse(user.content[0].text).evidence,'Approved test evidence');
    const url=(file,format)=>'data:image/'+format+';base64,'+fs.readFileSync(file).toString('base64');
    assert.deepEqual(user.content.slice(1).map(p=>p.image_url.url),[url(png,'png'),url(jpeg,'jpeg'),url(png,'png')]);
    assert.equal(google.length,0);
});

test('standard chat, non-streaming analysis and Analyze shot without speech use Qwen',async t=>{
    const {llm,groq,png}=await fixture(t);
    assert.equal(await collect(llm.streamChat('Read',[png])),'Groq reply');
    assert.equal(await collect(llm.streamChatWithGemini('Read',[png])),'Groq reply');
    assert.equal(await llm.chatWithGemini('Read',[png]),'Groq reply');
    assert.equal((await llm.analyzeImageFiles([png])).text,'Groq reply');
    const answer=new WhatToAnswerLLM(llm);
    const chunks=[];
    for await(const c of answer.generateStream('',undefined,undefined,[png],block())) chunks.push(c);
    assert.deepEqual(chunks,[{token:'Groq reply'}]);
    assert.deepEqual(groq.map(r=>r.stream),[true,true,false,false,true]);
    assert.ok(groq.every(r=>r.model===vision&&r.messages.at(-1).content[1].image_url.url.startsWith('data:image/png;')));
    assert.ok(groq.every(r=>r.max_completion_tokens===900));
    assert.match(groq.at(-1).messages.at(-1).content[0].text,/attached screenshots/);
});

test('a typed screenshot question and its solution survive the switch back to Groq text', async t=>{
    const {buildChatContext} = require('../dist-electron/shared/chatContext');
    const {llm, groq, png} = await fixture(t);
    const prompt = 'Solve this in TypeScript.';
    const solution = 'function twoSum(nums: number[], target: number) { /* ... */ }';
    llm.groqClient.chat.completions.create = async request => {
        groq.push(request);
        return [{choices:[{delta:{content:solution}}]}];
    };
    const reply = await collect(llm.streamChat(prompt, [png]));
    const question = 'Explain this line-by-line to the interviewer';
    const context = buildChatContext([
        {role:'user', text:prompt, hasScreenshot:true, screenshotPreview:'preview-bytes'},
        {role:'system', text:reply}
    ], question);
    await collect(llm.streamChat(question, undefined, context));
    assert.deepEqual(groq.map(r=>r.model), [vision, text]);
    const content = groq[1].messages.at(-1).content;
    assert.equal(typeof content, 'string');
    for (const part of [prompt, solution, question, 'existing code in order']) assert.ok(content.includes(part));
    assert.doesNotMatch(content, /preview-bytes|data:image/);
});

test('Groq screenshot limits keep private diagnostics out of chat and respect fallback settings',async t=>{
    const {llm, ask, google, png} = await fixture(t);
    llm.groqClient.chat.completions.create = async () => {
        throw Object.assign(new Error('private account and request details'), {status:429});
    };
    const safeLimit = error => error instanceof ScreenshotError &&
        /Groq.*rate limit/.test(error.message) && !error.message.includes('private');
    await assert.rejects(ask([png]),safeLimit);
    await assert.rejects(llm.chatWithGemini('Read', [png], undefined, false, undefined, block()),safeLimit);
    const answer = new WhatToAnswerLLM(llm);
    await assert.rejects(collect(answer.generateStream('',undefined,undefined,[png],block())),safeLimit);
    assert.equal(google.length,0);
    assert.equal(await ask([png],true),'Gemini reply');
    assert.equal(google.length,1);
});

test('provider failures require opt-in before Gemini sees the same screenshot, never retry after output',async t=>{
    const {llm,ask,google,png}=await fixture(t);
    llm.groqClient.chat.completions.create=async()=>{throw Error('rate limit')};
    await assert.rejects(ask([png]),/No permitted/);
    assert.equal(google.length,0);
    assert.equal(await ask([png],true),'Gemini reply');
    assert.equal(google[0].model,gemini);
    assert.deepEqual(google[0].contents[1].inlineData,{mimeType:'image/png',data:fs.readFileSync(png).toString('base64')});
    assert.match(google[0].contents[0].text,/Approved test evidence/);
    llm.groqClient.chat.completions.create=async function*(){
        yield {choices:[{delta:{content:'first'}}]};
        throw Error('lost connection');
    };
    await assert.rejects(ask([png],true),/interrupted/);
    assert.equal(google.length,1);
});

test('missing, invalid and excess attachments never become a text-only request',async t=>{
    const {ask,groq,google,png,jpeg}=await fixture(t);
    fs.writeFileSync(jpeg,'not an image');
    for (const files of [[png,png,png,png],[png,png+'.missing'],[jpeg]]) {
        await assert.rejects(ask(files,true),ImageInputError);
    }
    assert.equal(groq.length+google.length,0);
});

test('large PNGs are recompressed to valid JPEG and the real SDK serializes a vision stream',async t=>{
    const {llm,ask,png}=await fixture(t);
    const Groq=require('groq-sdk');
    const large=await sharp({create:{width:3000,height:700,channels:3,background:'#407188'}})
        .png({compressionLevel:0}).toBuffer();
    assert.ok(large.length>4_500_000);
    fs.writeFileSync(png,large);
    let body;
    llm.groqClient=new Groq({
        apiKey:'local-fixture',maxRetries:0,baseURL:'https://example.invalid',
        fetch:async (_url,options)=>{
            body=JSON.parse(options.body);
            const chunk=JSON.stringify({choices:[{index:0,delta:{content:'image received'}}]});
            return new Response('data: '+chunk+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
        }
    });
    assert.equal(await ask([png]),'image received');
    assert.equal(body.model,vision);
    const url=body.messages.at(-1).content[1].image_url.url;
    assert.ok(url.startsWith('data:image/jpeg;base64,'));
    const meta=await sharp(Buffer.from(url.split(',')[1],'base64')).metadata();
    assert.equal(meta.format,'jpeg');
    assert.equal(meta.width,2560);
});
