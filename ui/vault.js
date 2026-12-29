'use strict';
Object.assign(messages,{
 vault:['Проекты и пресеты','Projects & presets'],
 vaultCompare:['Сравнить и перенести','Compare & copy'],
 vaultFrom:['Откуда взять','Copy from'],vaultTo:['Основа нового файла','Use as the base'],
 vaultIntro:['Отметьте нужное слева и выберите слоты справа. Настройки, сэмплы и остальные слоты останутся из правой копии.','Select items on the left and choose their destinations on the right. Settings, samples and other slots stay as in the right backup.'],
 vaultNote:['Новый JSON для редактора Felucca. Копии и синт останутся без изменений.','A new JSON for the Felucca editor. Neither backup nor the synth will change.'],
 vaultSingle:['Можно сохранить отдельные элементы или собрать архив с другим расположением слотов.','Save individual items or rearrange slots in a new archive.'],
 vaultBasic:['Для этих копий доступно сравнение файлов. Перенос проектов и пресетов поддерживает Felucca 1.8.5 и 1.8.6 с читаемыми банками и сохранённым проектом.','File comparison is available here. Project and preset transfer requires Felucca 1.8.5 or 1.8.6, readable banks and a saved project.'],
 vaultDiff:['Различаются','Different'],vaultSame:['Совпадают','Identical'],
 vaultChanges:['Только отличия · {n}','Differences only · {n}'],
 vaultEqual:['В проектах и пресетах нет отличий.','Projects and presets match.'],
 vaultOther:['Образы различаются в других областях.','The images differ in other areas.'],
 vaultPart:['Экспорт','Export'],vaultPattern:['Паттерн · JSON','Pattern · JSON'],
 vaultParts:['Отдельные файлы в формате Deck','Individual files in Deck format'],
 vaultCreate:['Создать архив','Create archive'],
 vaultReplace:['Заменятся в новом файле · {names}','Replaced in the new file · {names}'],
 vaultDuplicate:['Укажите разные слоты назначения.','Choose a different destination for each item.'],
 vaultSaved:['Сохранено в папке копий','Saved in the backups folder'],
 vaultProjects:['Проекты','Projects'],vaultTarget:['Куда перенести {slot}','Destination for {slot}'],
 vaultChanged:['Изменён','Changed'],vaultOnlyLeft:['Только слева','Left only'],vaultOnlyRight:['Только справа','Right only'],
 vaultBack:['← К списку копий','← Back to backups'],vaultSwap:['Поменять копии местами','Swap backups'],
 vaultSelect:['Взять {slot}','Copy {slot}'],vaultWait:['Создаём файл…','Creating file…']
});
function editableCopy(row){
 const c=row?.content;
 return /^FELUCCA v1\.8\.[56]$/.test(row?.firmware)&&!!c&&!c.partial&&
  [c.autosave,...c.projects].some(p=>p?.bpm)&&![c.autosave,...c.projects].some(p=>p?.unknown);
}
function slotsOf(c,kind){
 if(kind==='project')return [c.autosave,...c.projects];
 const list=Array(32).fill(null);
 for(const p of c.presets)if(p.slot>=1&&p.slot<=32)list[p.slot-1]=p;
 return list;
}
function compareSlots(a,b,kind){
 const src=slotsOf(a,kind),dst=slotsOf(b,kind);
 return src.map((left,from)=>{
  const right=dst[from];
  const changed=left?.unknown||right?.unknown?'unreadable':!left&&!right?'':!right?'vaultOnlyLeft':!left?'vaultOnlyRight':
   (kind==='project'?left.crc!=null&&left.crc===right.crc:left.digest&&left.digest===right.digest)?'':'vaultChanged';
  return {left,right,kind,from,changed};
 }).filter(x=>x.left||x.right);
}
function slotName(kind,i){
 return kind==='preset'?'U'+String(i+1).padStart(2,'0'):i?slotLetter(i-1):t('autosave');
}
function itemName(item){
 if(!item||item.unknown)return t(item?'unreadable':'slotEmpty');
 return [item.name,item.bpm&&item.bpm+' BPM'].filter(Boolean).join(' · ')||'—';
}
function planSelection(ops,c){
 const seen=new Set(),replaced=[];
 for(const {kind,to} of ops){
  const key=kind+to;
  if(seen.has(key))return {error:true};
  seen.add(key);
  if(slotsOf(c,kind)[to])replaced.push(slotName(kind,to));
 }
 return {replaced};
}
function openVault(rows){
 modal(t(rows.length>1?'vaultCompare':'vault'),`<div id="vault"><div class="vaultPair">
  <label>${t('vaultFrom')}<select id="vaultLeft"></select></label>
  <button id="swapCopies" title="${t('vaultSwap')}" aria-label="${t('vaultSwap')}">⇄</button>
  <label>${t('vaultTo')}<select id="vaultRight"></select></label>
  </div><div id="vaultBody"></div><div class="vaultBar">
  <button id="vaultBack">${t('vaultBack')}</button><div id="vaultPlan"></div>
  <button id="makeMix" class="on" disabled>${t('vaultCreate')}</button>
  <div id="vaultResult" role="status"></div></div></div>`);
 const box=el('vaultBody'),a=el('vaultLeft'),b=el('vaultRight'),make=el('makeMix'),result=el('vaultResult'),plan=el('vaultPlan');
 const swap=el('swapCopies');
 el('vaultBack').onclick=showBackups;
 for(const select of [a,b]){
  rows.forEach((r,i)=>select.add(new Option(r.firmware+' · '+savedAt(r)+(rows.some(x=>x!==r&&x.firmware===r.firmware&&x.saved===r.saved)?' · '+r.sha.slice(0,6):''),String(i))));
  select.onchange=renderVault;
 }
 const preferred=rows.flatMap((r,i)=>editableCopy(r)?[i]:[]);
 a.selectedIndex=preferred[0]??0;b.selectedIndex=preferred[1]??(a.selectedIndex===0&&rows.length>1?1:0);
 swap.onclick=()=>{[a.value,b.value]=[b.value,a.value];renderVault()};
 function renderVault(){
  const left=rows[a.value],right=rows[b.value],single=left===right;
  const valid=editableCopy(left)&&editableCopy(right);
  swap.disabled=single;
  make.hidden=!valid;make.disabled=true;result.textContent=plan.textContent='';
  box.replaceChildren();
  if(!valid){
   const info=document.createElement('p');info.textContent=t('vaultBasic');
   const table=document.createElement('div');table.className='vaultMeta';
   for(const name of ['firmware','chip','sha']){
    const same=left[name]===right[name];
    const row=document.createElement('div');row.className=same?'':'different';
    row.innerHTML='<span>'+esc(left[name])+'</span><b>'+t(same?'vaultSame':'vaultDiff')+'</b><span>'+esc(right[name])+'</span>';
    table.append(row);
   }
   box.append(info,table);return;
  }
  const ops=new Map(),lines=[];
  const src={file:left.file,sha:left.sha},dst={file:right.file,sha:right.sha};
  const intro=document.createElement('p');intro.textContent=t(single?'vaultSingle':'vaultIntro');box.append(intro);
  const filters=document.createElement('div');filters.className='line vaultFilters';
  box.append(filters);
  let busy=false;
  async function save(items,target){
   if(busy)return;
   busy=true;result.textContent=t('vaultWait');make.disabled=true;
   const locked=[...el('vault').querySelectorAll('button:enabled,input:enabled,select:enabled')];
   locked.forEach(n=>n.disabled=true);
   try{
    const path=await call('save_selection',{source:src,target,items});
    result.textContent=t('vaultSaved')+' · '+path;
   }catch(e){result.textContent=translateMessage(e)}
   finally{locked.forEach(n=>n.disabled=false);busy=false;make.disabled=!ops.size||!!planSelection([...ops.values()],right.content).error}
  }
  function update(){
   const {error,replaced}=planSelection([...ops.values()],right.content);
   make.disabled=busy||!ops.size||!!error;
   make.textContent=t('vaultCreate')+(ops.size?' · '+ops.size:'');
   plan.textContent=error?t('vaultDuplicate'):replaced.length?t('vaultReplace',{names:replaced.join(', ')}):t('vaultNote');
   result.textContent='';
  }
  make.onclick=()=>save([...ops.values()],dst);
  const groups=[];
  for(const kind of ['project','preset']){
   const records=compareSlots(left.content,right.content,kind);
   if(!records.length)continue;
   const heading=document.createElement('h3');heading.textContent=t(kind==='project'?'vaultProjects':'userPresets');
   box.append(heading);const group=[];groups.push({heading,group});
   const slots=slotsOf(right.content,kind);
   for(const {left:item,right:other,from,changed} of records){
    const row=document.createElement('div'),id=slotName(kind,from);
    row.className='vaultRow'+(changed?' different':'');
    const label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.disabled=!item;check.setAttribute('aria-label',t('vaultSelect',{slot:id}));
    label.append(check);label.insertAdjacentHTML('beforeend','<b>'+esc(id)+'</b><span>'+esc(itemName(item))+'</span>');
    const status=document.createElement('small');status.textContent=changed?t(changed):'＝';
    const target=document.createElement('div'),to=document.createElement('select');
    target.textContent=id+' · '+itemName(other);
    row.append(label,status,target);
    to.setAttribute('aria-label',t('vaultTarget',{slot:id}));
    slots.forEach((p,i)=>to.add(new Option(slotName(kind,i)+' · '+itemName(p),String(i))));
    to.value=String(from);
    check.onchange=to.onchange=()=>{
     row.classList.toggle('picked',check.checked);
     if(check.checked){ops.set(row,{kind,from,to:Number(to.value)});if(!to.isConnected)target.replaceChildren(to);status.textContent='→'}
     else{ops.delete(row);target.textContent=id+' · '+itemName(other);status.textContent=changed?t(changed):'＝'}
     update();
    };
    if(item){
     const parts=document.createElement('details');parts.innerHTML='<summary>'+t('vaultPart')+'</summary>';
     instrumentButton(parts,t(kind==='project'?'projectSlot':'userPresets')+' · '+id,()=>save([{kind,from}],null));
     if(kind==='preset')instrumentButton(parts,t('vaultPattern'),()=>save([{kind:'pattern',from}],null));
     const hint=document.createElement('small');hint.textContent=t('vaultParts');parts.append(hint);
     row.append(parts);
    }
    group.push(row);lines.push({row,changed});box.append(row);
   }
  }
  const n=lines.filter(x=>x.changed).length;
  if(!n&&!single){
   const p=document.createElement('p');p.textContent=t('vaultEqual')+(left.sha===right.sha?'':' '+t('vaultOther'));filters.append(p);
  }
  if(n&&n<lines.length){
   const toggle=instrumentButton(filters,t('vaultChanges',{n}),()=>{
    const active=toggle.getAttribute('aria-pressed')!=='true';
    toggle.setAttribute('aria-pressed',String(active));toggle.classList.toggle('on',active);
    for(const {row,changed} of lines)row.hidden=active&&!changed&&!ops.has(row);
    for(const {heading,group} of groups)heading.hidden=group.every(r=>r.hidden);
   });
   toggle.setAttribute('aria-pressed','false');
  }
  update();
 }
 renderVault();
}
