const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const state={style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}}};
const article={querySelector:q=>q==='.listenState'?state:null,append(note){this.note=note}};
const button={dataset:{},closest:()=>article,'aria-label':'Listen · Test',
 getAttribute(k){return this[k]},setAttribute(k,v){this[k]=v}};
const ctx=vm.createContext({
 window:{addEventListener(){}},document:{addEventListener(){},createElement(){return {setAttribute(){}}}},
 el:()=>({}),t:k=>k,staleRelease:err=>err==='@deck:packageGone',
 instrumentButton:(box,text)=>box.action=text
});
vm.runInContext(fs.readFileSync(__dirname+'/../ui/studio.js','utf8'),ctx);
const card=ctx.cardPreview(button,{name:'Test'});
assert.equal(button['aria-pressed'],'true');
card.status('fetch','Loading firmware','listenFetch');
card.progress(42);
assert.equal(state.textContent,'listenFetch 42%');
assert.equal(state.style['--progress'],'42%');
card.status('boot','Starting the synth','listenBoot');
assert.equal(state.style['--progress'],undefined);
assert.equal(button.dataset.stage,'boot');
card.status('note','One note','listenNote');
assert.equal(button.title,'stopSound');
card.reset();
assert.equal(state.textContent,'');
assert.equal(button['aria-label'],'Listen · Test');
assert.equal(button['aria-pressed'],'false');
assert.equal(button.dataset.stage,undefined);
card.problem('Removed','@deck:packageGone');
assert.equal(article.note.textContent,'Removed');
assert.equal(article.note.action,'refreshCard');
