'use strict';
const call=(...args)=>window.__TAURI__.core.invoke(...args);
const imgs=new Map(), queue=[];
let pending=0;
function pump(){
 while(pending<4&&queue.length){
  const img=queue.shift();
  if(!img.isConnected)continue;
  const url=img.dataset.src;
  if(!imgs.has(url)){
   pending++;
   imgs.set(url,call('artwork',{url}).then(buf=>{
    const b=new Uint8Array(buf);
    const type=b[0]===82?'image/webp':b[0]===137?'image/png':'image/jpeg';
    return URL.createObjectURL(new Blob([b],{type}));
   }).catch(()=>{imgs.delete(url);return ''}).finally(()=>{pending--;pump()}));
  }
  imgs.get(url).then(src=>{if(src){img.onerror=()=>{img.onerror=null;img.src='placeholder.svg'};img.src=src}});
 }
}
const watch=new IntersectionObserver(entries=>{
 for(const e of entries)if(e.isIntersecting){
  watch.unobserve(e.target);queue.push(e.target);
 }
 pump();
},{rootMargin:'180px'});
function covers(root){root.querySelectorAll('img[data-src][src="placeholder.svg"]').forEach(img=>watch.observe(img))}
function parseEditor(html){
 const t=document.createElement('template');
 t.innerHTML=html;
 const kinds={synths:'synth',grooveboxes:'groove',generative:'gen',tools:'dev',games:'game',samplers:'sampler',chords:'chords'};
 const rows=[];
 for(const a of t.content.querySelectorAll('article.firmware-entry[id]')){
  const txt=q=>a.querySelector(q)?.textContent.trim().replace(/\s+/g,' ')||'';
  const name=txt('.firmware-title-link')||txt('h2');
  if(!name)continue;
  const repo=[...a.querySelectorAll('a[href]')].map(l=>l.getAttribute('href').match(/^https:\/\/github\.com\/([^/]+\/[^/#?]+)\/?$/i)?.[1]).find(Boolean);
  const photo=a.querySelector('.firmware-photo img')?.getAttribute('src');
  rows.push({id:'editor-'+a.id,name,repo,author:txt('.synthwave-kicker'),kind:(a.dataset.categories||'').split(' ').map(k=>kinds[k]||'other'),date:a.dataset.updated,
   stars:a.hasAttribute('data-stars')?Number(a.dataset.stars):null,version:txt('.firmware-status>span').replace(/^Latest /,''),
   what:txt('.firmware-blurb'),card:photo?.startsWith('/assets/')?'https://fm1-editor.com'+photo:null,
   page:'https://fm1-editor.com/firmware/#'+encodeURIComponent(a.id),editorOnly:true});
 }
 if(!rows.length)throw Error(t('editorParse'));
 return rows;
}
function enrich(rows,hub){
 const repos=new Map();
 for(const h of hub)if(h.repo){
  const key=h.repo.toLowerCase();
  repos.set(key,repos.has(key)?null:h);
 }
 return rows.map(f=>{
  const h=repos.get(f.repo?.toLowerCase());
  if(!h||h.name.toLowerCase()!==f.name.toLowerCase())return f;
  const same=!!h.version&&String(h.version).replace(/^v/,'')===f.version.replace(/^v/,'');
  return {...f,id:h.id,play:h.play,installs:h.installs,card:h.card||'img/w0/'+encodeURIComponent(h.id)+'.webp',
   ...(same?{editorOnly:false,release:h.release,product:h.product,lic:h.lic}:{})};
 });
}
