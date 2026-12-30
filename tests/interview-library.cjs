// Run with ELECTRON_RUN_AS_NODE=1 and the repository's electron binary.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtempSync, rmSync, copyFileSync, writeFileSync, readFileSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {tmpdir} = require('node:os');
const root = resolve(__dirname, '../dist-electron/electron');
const {InterviewStore} = require(join(root, 'personalContext/InterviewStore'));
const {PersonalContextManager} = require(join(root, 'personalContext/PersonalContextManager'));
const {ProfileStore, defaultSettings} = require(join(root, 'personalContext/ProfileStore'));
const {InterviewRetriever} = require(join(root, 'personalContext/InterviewRetriever'));
const {LLMHelper} = require(join(root, 'LLMHelper'));
function fixture(t, local) {
    const dir = mkdtempSync(join(tmpdir(), 'interview-test-'));
    const store = new InterviewStore(join(dir, 'test.sqlite'));
    t.after(() => { store.close(); rmSync(dir, {recursive:true, force:true}); });
    const manager = new PersonalContextManager(new ProfileStore(join(dir,'configuration.json')), undefined, store, local);
    const settings = {...defaultSettings(), personalId: 'one', companyId: 'alpha',
        profiles: ['one','two'].map(id => ({id,name:id,fields:{summary:'unreviewed legacy claim'}})),
        companies: ['alpha','beta'].map(id => ({id,name:id,fields:{company:id, position:'Frontend engineer', description:'React and chat'}}))};
    manager.save(settings,0);
    const load = () => manager.interviewChange('one', 0, {type:'create'});
    return {load, manager};
}

function helper() {
    const llm = Object.create(LLMHelper.prototype);
    const modelVersionManager = {getTextTieredModels: family=>({tier1:family+'-configured'})};
    return Object.assign(llm,{client:{},groqClient:{},currentModelId:'gemini-selected',aiResponseLanguage:'English',modelVersionManager});
}
async function collect(stream) {
    let output = '';
    for await (const token of stream) output += token;
    return output;
}

test('typed walkthroughs keep the screenshot problem and exact solution on the general route', async t => {
    const {buildChatContext, isChatFollowUp} = require(join(root, '../shared/chatContext'));
    const {manager, load} = fixture(t);
    load();
    const llm = helper();
    const calls = [];
    llm.streamWithGeminiModel = async function*(payload, model, images, system) {
        calls.push({system, images, ...JSON.parse(payload)});
        yield 'Test reply';
    };
    const solution = 'function twoSum(nums: number[], target: number): number[] {\n' +
        '  const map = new Map<number, number>();\n' +
        '  for (let i = 0; i < nums.length; i++) {\n' +
        '    const complement = target - nums[i];\n' +
        '    if (map.has(complement)) return [map.get(complement)!, i];\n' +
        '    map.set(nums[i], i);\n  }\n  return [];\n}';
    const messages = [
        {role:'system', text:'Unrelated earlier answer'},
        {role:'user', hasScreenshot:true, screenshotPreview:'private-preview', text:'What should I say about this?'},
        {role:'system', understoodQuestion:'Return indices of two numbers that add up to a target.',
            text:solution + '\npassword=SECRET\n' + 'Extra explanation. '.repeat(260)}
    ];
    const ask = async question => {
        const context = buildChatContext(messages, question);
        const block = await manager.request(question, '', context)();
        assert.equal(block.debug.route, 'general');
        await collect(llm.streamChat(question, undefined, context, undefined, () => block));
        return calls.at(-1);
    };
    const question = 'how do I explain line by line';
    assert.ok(isChatFollowUp(question, buildChatContext(messages, question)));
    const call = await ask(question);
    assert.equal(call.question, question);
    assert.equal(call.images, undefined);
    assert.match(call.conversation, /Return indices of two numbers/);
    assert.ok(call.conversation.includes(solution));
    assert.doesNotMatch(call.conversation, /private-preview|SECRET|Unrelated/);
    assert.doesNotMatch(call.system, /twoSum/);
    assert.match(call.system, /existing code in order/);
    messages.push({role:'user', text:question}, {role:'system', text:'I check for the complement before inserting.'});
    assert.ok((await ask('Explain the solution step-by-step')).conversation.includes(solution));
    assert.equal((await ask('What is a React hook?')).conversation, undefined);
    assert.equal(isChatFollowUp('What did we decide about that code?', call.conversation), false);
    assert.equal(isChatFollowUp(question, buildChatContext([], question)), false);
});

test('a new library starts empty and requires review of added facts', t => {
    const {manager,load}=fixture(t);
    const initial=load();
    assert.deepEqual(initial.records, []);
    const updated=manager.interviewChange('one',initial.revision,{type:'add',text:'I work on a sample project.'});
    assert.equal(updated.records[0].status,'pending');
    assert.equal(manager.interviewChange('one',updated.revision,{type:'approve',id:updated.records[0].id}).records[0].status,'approved');
});
