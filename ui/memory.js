'use strict';
// Sparse .fm1save v1 codec adapted from fm1-emu web/persistence.js at
// 80943d68, © 2026 Joakim Eriksson (MIT, see THIRD_PARTY.md).
const saveCodec=(()=>{
// Firmware identity, sparse flash saves and browser storage. No audio-thread work here.
const FLASH_SIZE = 1 << 20;
const SECTOR_SIZE = 4096;
const MAX_PACKAGE = 8 << 20;
const FORMAT = 'fm1-emulator-save';

async function packageHash(bytes) {
  if (!globalThis.crypto?.subtle) return call("digest_bytes", bytes);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(b => b.toString(16).padStart(2, '0')).join('');
}

function changedSectors(base, flash, FLASH_SIZE=1<<20, SECTOR_SIZE=4096) {
  if (base.length !== FLASH_SIZE || flash.length !== FLASH_SIZE) throw new Error('invalid flash size');
  const sectors = [];
  // Compare four bytes per iteration; copied snapshots are naturally aligned.
  const aligned = base.byteOffset % 4 === 0 && flash.byteOffset % 4 === 0;
  const a = aligned ? new Uint32Array(base.buffer, base.byteOffset, FLASH_SIZE / 4) : base;
  const b = aligned ? new Uint32Array(flash.buffer, flash.byteOffset, FLASH_SIZE / 4) : flash;
  const step = aligned ? 4 : 1;
  for (let at = 0; at < FLASH_SIZE; at += SECTOR_SIZE) {
    for (let i = at / step; i < (at + SECTOR_SIZE) / step; i++) {
      if (a[i] !== b[i]) {
        sectors.push({ at, data: flash.slice(at, at + SECTOR_SIZE) });
        break;
      }
    }
  }
  return sectors;
}

function validateSectors(sectors) {
  if (!Array.isArray(sectors) || sectors.length > 256) throw new Error('invalid flash sectors');
  const seen = new Set();
  for (const s of sectors) {
    if (!Number.isInteger(s.at) || s.at < 0 || s.at >= FLASH_SIZE || s.at % SECTOR_SIZE ||
        !(s.data instanceof Uint8Array) || s.data.length !== SECTOR_SIZE || seen.has(s.at)) {
      throw new Error('invalid or duplicate flash sector');
    }
    seen.add(s.at);
  }
  return sectors;
}

function packSectors(sectors) {
  validateSectors(sectors);
  const bytes = new Uint8Array(sectors.length * (4 + SECTOR_SIZE));
  const view = new DataView(bytes.buffer);
  sectors.forEach((s, i) => {
    const o = i * (4 + SECTOR_SIZE);
    view.setUint32(o, s.at, true);
    bytes.set(s.data, o + 4);
  });
  return bytes;
}

const encode = bytes => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
const decode = (text, max) => {
  if (typeof text !== 'string' || text.length > 4 * Math.ceil(max / 3) ||
      (text.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(text))) throw new Error('invalid backup data');
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  if (bytes.length > max) throw new Error('backup data too large');
  return bytes;
};

function exportSave(record) {
  validateSectors(record.sectors);
  return JSON.stringify({ format: FORMAT, version: 1, hash: record.hash, name: record.name,
    package: record.byo ? null : encode(record.package), sectors: record.sectors.map(s => ({ at: s.at, data: encode(s.data) })) });
}

async function importSave(text, resolvePackage = async () => null) {
  if (text.length > 16 << 20) throw new Error('backup too large');
  const r = JSON.parse(text);
  if (r.format !== FORMAT || r.version !== 1 || typeof r.name !== 'string' || r.name.length > 256 ||
      !Array.isArray(r.sectors) || r.sectors.length > 256) throw new Error('unsupported emulator save');
  if (typeof r.hash !== 'string' || !/^[a-f0-9]{64}$/.test(r.hash)) throw new Error('invalid firmware hash');
  const byo = r.package == null;
  const pkg = byo ? await resolvePackage(r.hash) : decode(r.package, MAX_PACKAGE);
  if (!pkg) throw new Error('open the matching .fwsc firmware first, then import this save again');
  if (!(pkg instanceof Uint8Array) || pkg.length < 20 * 0x30 || pkg.length > MAX_PACKAGE || await packageHash(pkg) !== r.hash) throw new Error('firmware hash mismatch');
  const sectors = r.sectors.map(s => ({ at: s.at, data: decode(s.data, SECTOR_SIZE) }));
  validateSectors(sectors);
  return { version: 1, hash: r.hash, name: r.name, package: pkg, byo, sectors, revision: 0, url: null };
}

return {changedSectors,packSectors,validateSectors,exportSave,importSave,packageHash,MAX_PACKAGE};
})();
Object.assign(messages,{
 memoryTitle:['Память и DAW','Memory & DAW'],
 memoryHint:['Сохраняйте патчи и проекты кнопкой самой прошивки. Deck запоминает записанные в память данные отдельно для каждой версии.','Save patches and projects inside the firmware. Deck remembers changes written to virtual flash separately for each build.'],
 memoryFile:['Экспорт .fm1save','Export .fm1save'],memoryLoad:['Открыть .fm1save','Open .fm1save'],
 memoryLoaded:['Загружена виртуальная память','Virtual memory loaded'],
 memoryStored:['Память сохранена','Memory saved'],memoryWait:['Идёт запись в память…','Writing to memory…'],
 memoryFail:['Память не сохранена. Экспортируйте .fm1save перед выходом.','Could not save memory. Export a .fm1save before leaving.'],
 memoryPrivate:['Файл содержит прошивку и сохранённые патчи. Откройте его в плагине fm1-emu или в Deck. Импорт откроет отдельную копию.','The file includes firmware and saved patches. Open it in the fm1-emu plugin or Deck. Import starts a separate copy.'],
 memoryInvalid:['Не удалось открыть сохранение. Проверьте файл и версию формата. Для файла без прошивки сначала откройте нужную .fwsc.','Cannot open this save. Check the format and version. If firmware is missing, open the matching .fwsc first.'],
 memoryBusy:['Запись ещё идёт. Дождитесь сохранения и повторите.','Still writing. Wait for the save to finish and try again.'],
 memoryCorrupt:['Локальная память повреждена. Открыта временная копия.','Local memory is damaged. Running a temporary copy.'],
 memoryTooBig:['Пакет превышает лимит .fm1save в 8 МиБ.','Package exceeds the 8 MiB .fm1save limit.'],
 memoryCopy:['Импортированная копия','Imported copy'],
 memoryReset:['Сбросить память','Reset memory'],memoryConfirm:['Стереть данные этого виртуального инструмента?','Erase this virtual instrument’s data?'],
 memoryStale:['Смена инструмента до завершения записи. Использована последняя сохранённая копия.','Switched before the write finished. Kept the last stable save.']
});
let studioDB;
function studioStore(key,value){
 const write=arguments.length>1;
 if(!studioDB)studioDB=new Promise((resolve,reject)=>{
  const req=indexedDB.open('deck.studio',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('session');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=req.onblocked=()=>reject(Error('storage'));
 });
 return studioDB.then(db=>new Promise((resolve,reject)=>{
  const tx=db.transaction('session',write?'readwrite':'readonly'),store=tx.objectStore('session');
  const op=!write?store.get(key):value===null?store.delete(key):store.put(value,key);
  tx.oncomplete=()=>resolve(op.result);tx.onabort=tx.onerror=()=>reject(Error('storage'));
 }));
}
async function loadMemory(s,f,bytes){
 const hash=await saveCodec.packageHash(bytes);
 const key=f.importKey||'flash:'+hash;
 s.flash={hash,key,bytes,sectors:[],msg:f.importKey?'memoryCopy':''};
 try{
  const saved=await studioStore(key);
  s.flash.sectors=saveCodec.validateSectors(saved??f.sectors??[]);
  if(s.flash.sectors.length&&!f.importKey)s.flash.msg='memoryLoaded';
 }catch{
  s.flash.readOnly=true;s.flash.msg='memoryCorrupt';
  if(f.sectors)s.flash.sectors=f.sectors;
 }
 return saveCodec.packSectors(s.flash.sectors);
}
function memoryStatus(s,key){
 s.flash.msg=key;
 if(session===s&&el('flashInfo'))el('flashInfo').textContent=key?t(key):'';
 if(session===s&&el('memoryState'))el('memoryState').dataset.warn=String(['memoryCorrupt','memoryFail','memoryWait'].includes(key));
}
function memoryUpdate(s,data){
 const m=s.flash;
 if(data.dirty&&!m.dirty){
  m.dirty=true;m.settle=beginAudio();memoryStatus(s,'memoryWait');
 }
 if(!data.sectors)return;
 m.sectors=data.sectors;m.dirty=false;
 const finish=m.settle;m.settle=null;
 if(m.readOnly){finish?.(true);memoryStatus(s,'memoryCorrupt');return}
 const sectors=m.sectors;
 studioStore(m.key,sectors).then(()=>{
  finish?.(false);
  if(!m.dirty&&m.sectors===sectors)memoryStatus(s,'memoryStored');
 },()=>{finish?.(true);memoryStatus(s,'memoryFail')});
}
async function importVirtual(item,bytes){
 if(item.size>16*1024*1024)throw Error('size');
 const raw=await item.text();
 const saved=await saveCodec.importSave(raw,()=>bytes);
 const key=await saveCodec.packageHash(new TextEncoder().encode(raw));
 return {name:saved.name||item.name,bytes:saved.package,sectors:saved.sectors,importKey:'copy:'+key};
}
function bindMemory(s,f,box){
 const host=box.querySelector('#bank-memory');
 const btn=instrumentButton(host,t('memoryFile'),async()=>{
  if(s.flash.dirty){status.textContent=t('memoryBusy');return}
  if(s.flash.bytes.length>saveCodec.MAX_PACKAGE){status.textContent=t('memoryTooBig');return}
  const finish=beginAudio();btn.disabled=true;
  try{
   const json=saveCodec.exportSave({hash:s.flash.hash,name:f.name.slice(0,256),package:s.flash.bytes,sectors:s.flash.sectors});
   const path=await call('export_session',new TextEncoder().encode(json));
   status.textContent=t('wavSaved')+' · '+path.split(/[\\/]/).pop();finish(false);
  }catch{status.textContent=t('wavError');finish(true)}
  finally{btn.disabled=false}
 },true);
 const file=document.createElement('input');file.type='file';file.hidden=true;file.accept='.fm1save';host.append(file);
 instrumentButton(host,t('memoryLoad'),()=>file.click());
 file.onchange=async()=>{
  const item=file.files?.[0];file.value='';if(!item)return;
  try{const copy=await importVirtual(item,s.flash.bytes);if(session===s)openStudio(copy)}
  catch{status.textContent=t('memoryInvalid')}
 };
 instrumentButton(host,t('wavFolder'),()=>call('recordings_folder').catch(()=>status.textContent=t('wavOpenError')));
 const reset=instrumentButton(host,t('memoryReset'),()=>{
  if(s.flash.dirty){status.textContent=t('memoryBusy');return}
  if(!reset.dataset.confirm){reset.dataset.confirm='1';reset.textContent=t('memoryConfirm');return}
  reset.disabled=true;
  studioStore(s.flash.key,[]).then(()=>{if(session===s)openStudio(f,s.queue)},()=>{reset.disabled=false;status.textContent=t('memoryFail')});
 });
 reset.onblur=()=>{delete reset.dataset.confirm;reset.textContent=t('memoryReset')};
 const status=document.createElement('p');status.setAttribute('role','status');host.append(status);
 const note=document.createElement('p');note.textContent=t('memoryHint')+' '+t('memoryPrivate');host.append(note);
 memoryStatus(s,s.flash.msg);
}
