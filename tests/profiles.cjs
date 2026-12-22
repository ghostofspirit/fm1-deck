// Run with node tests/profiles.cjs. No USB or MIDI access.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../ui/profiles.js','utf8');
const storage=new Map();
function openDeck(){
 const ctx=vm.createContext({
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  el:()=>({}),flashChip:'',connectedId:'',showDevice(){},data:[]
 });
 vm.runInContext(source+'\nchipPanel=()=>{};',ctx);
 return script=>vm.runInContext(script,ctx);
}
let run=openDeck();
run(`
 identify('ota-FM-1_900|0xB36014|one|port1|');
 profiles.push({unit:unitKey,name:'Studio',chip:directChip});
 selectProfile(profiles[0],true);
`);
run=openDeck();
assert.equal(run("identify('FM-1_918|||port1|');flashChip"),'0xB36014');
assert.equal(run('directChip'),'');
assert.equal(run("identify('FM-1_918|||port2|');flashChip"),'');
assert.equal(run("identify('FM-1_333|||port1|serial1');selectProfile(profiles[0],false);flashChip"),'0xB36014');
assert.equal(run("identify('FM-1_334|||port2|serial1');flashChip"),'0xB36014');
assert.equal(run("identify('FM-1_334|||port1|serial2');flashChip"),'');
assert.equal(run("identify('ota-FM-1_900|0x856014|two|port1|');flashChip"),'0x856014');
assert.equal(run('!!activeProfile'),false);
assert.equal(run("identify('ota-FM-1_900|0xB36014|one|port2|');activeProfile.name"),'Studio');
