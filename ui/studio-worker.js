function fmWorker(changedSectors){
const FLASH_SIZE=1<<20,SECTOR_SIZE=4096;
"use strict";
// The host side of the WebAssembly JIT (crates/fm1-core/src/jit_wasm.rs): a hot block arrives
// as a small module, which is compiled here synchronously and whose `run` goes into the
// emulator's exported function table; Rust then calls it by that index, with no JavaScript in
// between. Returns the index, or 0 when it cannot (the block stays interpreted).
// (worklet.js carries its own copy: an AudioWorklet does not import modules everywhere)
function jitImports(exports, stats) {
  let next;
  return {
    fm1_jit_compile(ptr, len, hRead, hWrite, hOp) {
      const start = performance.now();
      try {
        const x = exports();
        const bytes = new Uint8Array(x.memory.buffer, ptr, len).slice();
        const table = x.__indirect_function_table;
        // the helpers as function imports, from the table (a module importing the table itself
        // gets a copy of it, grown and updated with every region: 40% of a two-core firmware's
        // time); the table grows by a chunk, the emulator's own instance being its only user
        const env = { memory: x.memory, h_read: table.get(hRead), h_write: table.get(hWrite), h_op: table.get(hOp) };
        const run = new WebAssembly.Instance(new WebAssembly.Module(bytes), { env }).exports.run;
        if (next === undefined || next >= table.length) { next = table.length; table.grow(256); }
        const slot = next++;
        table.set(slot, run);
        if (stats) { stats.regions++; stats.bytes += len; }
        return slot;
      } catch (e) {
        if (stats) stats.failed++;
        return 0;
      } finally {
        if (stats) {
          const elapsed = performance.now() - start;
          stats.compileMs += elapsed;
          stats.compileMaxMs = Math.max(stats.compileMaxMs, elapsed);
        }
      }
    },
  };
}

// One disposable instance per listening session. No access to Tauri or physical MIDI.
let chip,rev=-1,tick=0,base,seen,stable,changed;
function snapshot(msg){
 if(!base)return;
 const revision=chip.fm1_flash_revision();
 if(revision!==seen){seen=revision;changed=msg.ms;msg.dirty=true}
 // Wait through bursts of sector erases. Never checkpoint a half-written page.
 if(seen!==stable&&msg.ms-changed>=250&&!chip.fm1_flash_busy()){
  const copy=new Uint8Array(chip.memory.buffer,chip.fm1_flash(),FLASH_SIZE).slice();
  msg.sectors=changedSectors(base,copy);
  stable=seen;
 }
}
// Render dry takes against the emulated clock. Buttons, MIDI and audio stay in
// this disposable worker. Comparisons never read or write personal flash.
function bounce({events,duration}){
 const count=Math.ceil(44100*(duration+500)/1000);
 const left=new Float32Array(count),right=new Float32Array(count);
 let pos=0,base=null,index=0,progress=-1;
 for(let block=0;pos<count&&block<1200;block++){
  const ms=chip.fm1_ms();
  if(ms>=2700&&base===null)base=ms;
  if(base!==null)while(index<events.length&&events[index][0]<=ms-base){
   const event=events[index++][1];
   if(event.midi){for(const b of event.midi)chip.fm1_midi(b)}
   else chip.fm1_key(event.key,Number(event.on));
  }
  chip.fm1_render(1024,2400000);
  if(chip.fm1_halted())throw Error('halt');
  if(base!==null){
   const n=Math.min(1024,count-pos);
   left.set(new Float32Array(chip.memory.buffer,chip.fm1_out_l(),n),pos);
   right.set(new Float32Array(chip.memory.buffer,chip.fm1_out_r(),n),pos);
   pos+=n;
  }
  const pct=Math.min(99,Math.floor((Math.min(ms,2700)+pos/44.1)/(2700+count/44.1)*100));
  if(pct>=progress+5){progress=pct;postMessage({pct})}
 }
 if(pos!==count)throw Error('render');
 postMessage({left,right},[left.buffer,right.buffer]);
}
function render(){
 const n=1024;
 chip.fm1_render(n,2400000);
 if(chip.fm1_halted())throw Error('halt');
 const mem=chip.memory.buffer;
 const left=new Float32Array(mem,chip.fm1_out_l(),n).slice();
 const right=new Float32Array(mem,chip.fm1_out_r(),n).slice();
 const msg={left,right,ms:chip.fm1_ms()};
 snapshot(msg);
 if(tick++%2===0){
  if(chip.fm1_lcd_revision()!==rev){
   rev=chip.fm1_lcd_revision();
   msg.lcd=new Uint16Array(mem,chip.fm1_lcd(),240*240).slice();
  }
  msg.leds=new Float32Array(mem,chip.fm1_leds(),41).slice();
 }
 postMessage(msg,[left.buffer,right.buffer]);
}
onmessage=async({data:m})=>{
 try{
  if(m.boot){
   const {instance}=await WebAssembly.instantiate(m.engine,{env:jitImports(()=>chip)});
   chip=instance.exports;
   chip.fm1_jit(1,40);chip.fm1_ahead(1024);
   const p=chip.fm1_alloc(m.boot.length);
   new Uint8Array(chip.memory.buffer,p,m.boot.length).set(m.boot);
   if(chip.fm1_boot_fwsc(p,m.boot.length,0,0,100)!==0)throw Error('file');
   if(m.sectors){
    if(m.sectors.length){
     const ptr=chip.fm1_alloc(m.sectors.length);
     new Uint8Array(chip.memory.buffer,ptr,m.sectors.length).set(m.sectors);
     if(chip.fm1_flash_restore(ptr,m.sectors.length))throw Error('memory');
    }
    base=new Uint8Array(chip.memory.buffer,chip.fm1_flash_base(),FLASH_SIZE).slice();
    stable=seen=chip.fm1_flash_revision();
   }
   if(m.bounce)return bounce(m.bounce);
   postMessage({ready:true});
  }else if(chip){
   if(m.key!=null)chip.fm1_key(m.key,Number(m.on));
   if(m.knob!=null)chip.fm1_enc(m.knob,m.delta);
   if(m.midi)for(const b of m.midi)chip.fm1_midi(b);
   if(m.render)render();
  }
 }catch(e){postMessage({error:String(e)})}
};
}
