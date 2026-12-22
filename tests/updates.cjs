const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const f={id:'felucca',repo:'hugelton/Felucca',name:'Felucca',version:'1.8.6',product:'FM-1_918'};
const ctx=vm.createContext({connectedId:f.product,hub:[f],prev:'Felucca',installedVersion:'1.8.5',readLabel:'',factoryReleases:['16','14','09'].map(v=>({id:'stock'+v,product:'FM-1_0'+v,version:'V'+v,stock:true})),canFlash:x=>!x.beta});
vm.runInContext(fs.readFileSync(__dirname+'/../ui/updates.js','utf8'),ctx);
assert(ctx.hasUpdate(f));
assert(ctx.newerVersion('v1.10.0','1.9.9'));
for(const version of ['','1.8.6','1.9.0','1.8.5-beta','unknown']){
 ctx.installedVersion=version;
 assert(!ctx.hasUpdate(f));
}
ctx.installedVersion='1.8.5';
assert(!ctx.hasUpdate({...f,beta:true}));
assert(!ctx.hasUpdate({...f,editorOnly:true}));
ctx.connectedId='FM-1_009';
assert(ctx.hasUpdate(ctx.factoryReleases[0]));
ctx.connectedId='FM-1_016';
assert(!ctx.hasUpdate(ctx.factoryReleases[0]));
ctx.connectedId='FM-1_900';
ctx.installedVersion='';
ctx.hub=[{id:'sloop',product:ctx.connectedId,name:'SLOOP',version:'2.8.5'}];
assert(!ctx.hasUpdate(ctx.hub[0]));
ctx.readLabel='SLOOP v2.8.4';
assert(ctx.hasUpdate(ctx.hub[0]));
ctx.hub.push({...ctx.hub[0],id:'other'});
assert(!ctx.hasUpdate(ctx.hub[0]));
