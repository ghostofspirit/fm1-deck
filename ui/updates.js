'use strict';
// Only stable, numeric versions are comparable. A model or product code alone
// is not evidence that the catalog version is installed.
function newerVersion(candidate,current){
 const parse=v=>/^v?\d{1,8}(?:\.\d{1,8}){0,3}$/i.test(v)?v.replace(/^v/i,'').split('.').map(Number):null;
 const a=parse(String(candidate)),b=parse(String(current));
 if(!a||!b)return false;
 for(let i=0;i<4;i++){
  const diff=(a[i]||0)-(b[i]||0);
  if(diff)return diff>0;
 }
 return false;
}
function currentRelease(){
 if(!connectedId)return null;
 if(factoryReleases.some(f=>f.product===connectedId))return factoryReleases[0];
 if(installedVersion&&/felucca/i.test((prev||'').split('|')[0])){
  const f=hub.find(f=>f.id==='felucca'&&f.repo?.toLowerCase()==='hugelton/felucca');
  if(f)return f;
 }
 const matches=hub.filter(f=>f.product===connectedId);
 return matches.length===1?matches[0]:null;
}
function currentVersion(f){
 if(f.stock)return factoryReleases.find(row=>row.product===connectedId)?.version;
 if(f.id==='felucca'&&installedVersion)return installedVersion;
 const parts=/^(.+?)\s+v?(\d+(?:\.\d+){1,3})$/i.exec(readLabel);
 return parts&&parts[1].toLowerCase()===f.name.toLowerCase()?parts[2]:'';
}
function matchesCurrent(f){
 return !f.editorOnly&&f.id===currentRelease()?.id;
}
function hasUpdate(f){
 return matchesCurrent(f)&&canFlash(f)&&newerVersion(f.version,currentVersion(f));
}
function versionBadge(f,detail=false){
 if(!matchesCurrent(f))return '';
 const v=currentVersion(f);
 if(!v)return detail?'<p>'+t('versionUnknown')+'</p>':'';
 const newer=hasUpdate(f);
 return '<small class="versionTag">'+(newer?'↑ '+t('newer'):t('installedVersion'))+' · '+esc(v)+(newer?' → '+esc(f.version):'')+'</small>';
}
