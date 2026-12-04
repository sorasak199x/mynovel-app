const vm = require('node:vm'), fs = require('node:fs'), assert = require('node:assert/strict');
const source = fs.readFileSync(require('node:path').join(__dirname,'../scripts/app.js'),'utf8').replace(/\r\n/g,'\n');
function fn(name){return source.match(new RegExp('    (?:async )?function '+name+'\\([^]*?\\n    }'))[0]}
const writes=[], reads=[], records={}, uid='test', doc=()=>({textContent:''});
const sandbox={
  crypto: require('node:crypto').webcrypto, console, window:{indexedDB:false}, document:{querySelector:()=>null},
  firebaseDatabase:{},authenticatedUser:{uid},firebaseSafeKey:id=>'safe_'+id,workspace:{projects:[],assistantChats:{},activeProjectId:null},
  $:doc,showPage(){},data:null,checkinProjectCache:new Map(),PROJECT_SECTIONS:{overview:['checklist'],maps:['maps','cartographer'],chapters:['chapters'],checkins:['checkins'],characters:['characters']},
  projectChecklistStatus:()=> 'working',firebaseDatabaseApi:{
    ref:(db,key)=>key,child:(r,key)=>r+'/'+key,get:async path=>{reads.push(path);const value=records[path];return {val:()=>value,exists:()=>value!=null}},
    update:async(path,patch)=>{writes.push([path,Object.keys(patch)]);for(const [k,v] of Object.entries(patch)){if(v===null){delete records[path+'/'+k];continue}const i=k.lastIndexOf('/');const parent=i<0?path:path+'/'+k.slice(0,i);const idx=i<0?k:k.slice(i+1);(records[parent]??=[])[+idx]=v}},
    runTransaction:async(path,fn)=>{const row=path.match(/^(.*catalog)\/projects\/(\d+)$/);const old=row?records[row[1]].projects[+row[2]]:records[path];const updated=JSON.parse(JSON.stringify(fn(old)));if(row)records[row[1]].projects[+row[2]]=updated;else records[path]=updated;return {committed:true,snapshot:{val:()=>updated,exists:()=>true}}}
  }
};
vm.createContext(sandbox);
vm.runInContext([fn('normalizeProjectRecords'),fn('emptyCloudNode'),fn('sameWorkspaceValue'),'const unresolvedEdit=Symbol();',fn('mergeWorkspaceField'),fn('cloneWorkspaceSnapshot'),fn('projectSectionPayload'),fs.readFileSync(require('node:path').join(__dirname,'../scripts/data/library-store.js'),'utf8'), 'globalThis.store=libraryStore=new LibraryStore(authenticatedUser);'].join('\n'),sandbox);
const store=sandbox.store,from=(x)=>JSON.parse(JSON.stringify(x));
const novels=Array.from({length:100},(_,i)=>({id:'n'+i,title:'novel '+i,genre:'fantasy',checklist:{items:[]},checkins:{},characters:[],maps:{},cartographer:{version:1,active:'w1',worlds:[{id:'w1',title:'first',strokes:['world A'.repeat(800)]},{id:'w2',title:'second',strokes:['world B'.repeat(800)]}]},chapters:[{id:'c1',title:'chapter',content:'abc'.repeat(10000)}],custom:'extra'}));
(async()=>{
 sandbox.workspace.projects=novels;
 const initial=from(store.pack());
 assert(!JSON.stringify(initial).includes('world A'));assert(!JSON.stringify(initial).includes('abcabc'));
 await store.uploadAll(store.pending);
 records[store.index]=initial;store.base=initial;store.values.clear();store.pending.clear();sandbox.workspace.projects=[];
 store.apply(initial);assert.equal(reads.length,0);const a=sandbox.workspace.projects[0], b=sandbox.workspace.projects[1];
 await store.hydrate(a,['overview']);assert.equal(reads.length,1);assert.equal(a.custom,'extra');assert.equal(b.custom,undefined);
 await store.hydrate(a,['maps']);assert.equal(reads.length,2);
 const ref=a.cartographer.worlds[0].fableWorldRef;
 const map=await store.read(ref);assert.equal(reads.length,3);assert(!reads.includes(store.root+'/records/'+initial.projects[0].worlds[1].ref));
 map.strokes.push('change');a.cartographer.worlds[0]=map;
 writes.length=0;await store.commit();
 assert.equal(records[store.index].projects[0].worlds[1].ref,initial.projects[0].worlds[1].ref);
 assert.deepEqual(records[store.index].projects[1],initial.projects[1]);
 assert.notEqual(records[store.index].projects[0].worlds[0].ref,ref);
 const full=from(await store.full(a));assert.deepEqual(full.chapters,novels[0].chapters);assert.equal(full.cartographer.worlds[0].strokes.at(-1),'change');
 assert.equal(full.custom,'extra');const untouched=from(await store.full(b));assert.deepEqual(untouched,novels[1]);
 const base=from(store.base),local=from(base),remote=from(base);local.projects[0].title='edit1';remote.projects[1].title='edit2';
 assert.equal(store.merge(base,local,remote).projects[1].title,'edit2');remote.projects[0].title='conflict';assert.throws(()=>store.merge(base,local,remote));

 // A dropped payload upload must never publish a pointer to missing content.
 const held=from(records[store.index]),update=sandbox.firebaseDatabaseApi.update;
 a.custom='next draft';sandbox.firebaseDatabaseApi.update=async()=>{throw Error('offline')};
 await assert.rejects(store.commit(),/offline/);assert.deepEqual(records[store.index],held);
 sandbox.firebaseDatabaseApi.update=update;await store.commit();
 assert.equal((await store.full(a)).custom,'next draft');
 const sourceRoot='legacy',api=sandbox.firebaseDatabaseApi,asSnap=v=>({
   val:()=>v??null,exists:()=>v!=null,child:k=>asSnap(v?.[k])
 });
 const one=novels[0],sourceWorkspace={projects:[one],activeProjectId:one.id,assistantChats:{}};
 records[sourceRoot]=sourceWorkspace;delete records[store.index];
 api.get=async k=>{reads.push(k);return asSnap(records[k])};
 const tx=api.runTransaction;api.runTransaction=async(k,fn,opts)=>{
   if(!records[k]){const v=fn(null);records[k]=from(v);return {committed:true,snapshot:asSnap(records[k])}}
   return tx(k,fn,opts);
 };
 api.onValue=()=>()=>{};
 Object.assign(sandbox,{authGeneration:1,workspaceRootReference:()=>sourceRoot,normalizeMonolithicWorkspace:v=>v,sessionStorage:{getItem:()=> 'tab',setItem(){}},navigator:{},setLibraryLoading(){},localStorage:{getItem:()=>true},LEGACY_CACHE_OWNER_KEY:'owner',stopWorkspaceListener:null,updateChapterWordDriveButton(){},reportCloudError:console.error,cloudProjectMetadataRecovered:false});
 sandbox.document.body={classList:{remove(){}}};
 vm.runInContext(fn('loadSignedInWorkspace'),sandbox);
 await sandbox.loadSignedInWorkspace({uid},1);
 assert.deepEqual(records[sourceRoot],sourceWorkspace);assert.equal(records[store.index].version,3);
 reads.length=0;
 await sandbox.loadSignedInWorkspace({uid},1);
 assert.deepEqual(reads,[store.index]);
 const current=vm.runInContext('libraryStore',sandbox);
 const edit=sandbox.workspace.projects[0];await current.hydrate(edit,['overview']);edit.custom='offline draft';
 sandbox.window.indexedDB=true;let journal;
 sandbox.writeLocalProjectSection=async(kind,key,value)=>{if(kind==='v3-draft')journal=from(value)};
 sandbox.readLocalProjectSection=async(kind)=>kind==='v3-draft'&&journal?{value:journal}:null;
 await current.draft();assert(journal.records && Object.keys(journal.records).length);
 sandbox.save=()=>{};await sandbox.loadSignedInWorkspace({uid},1);
 const recovered=vm.runInContext('libraryStore',sandbox), restored=sandbox.workspace.projects[0];
 await recovered.hydrate(restored,['overview']);assert.equal(restored.custom,'offline draft');
 await recovered.commit();assert.equal(journal,null);
 console.log('Local draft recovery and post-sync clearing passed.');
 console.log('Failed upload and retry, first migration and subsequent catalog-only login passed.');
 console.log('100 novels: catalog-only landing; scoped overview/map reads and writes; full backup round trip; independent edits and overlapping conflicts passed.');
})().catch(e=>{console.error(e);process.exit(1)});
