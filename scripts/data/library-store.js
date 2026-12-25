import { isCoverPhoto, isPresetCover } from "./covers.js";
import {
  authenticatedUser, data, firebaseDatabase, firebaseDatabaseApi, libraryStore, setActiveProject,
  workspace
} from "../app/session.js";
import {
  openProjectDataDatabase, projectSectionKey, readLocalProjectSection, writeLocalProjectSection
} from "./indexed-db.js";
import { firebaseSafeKey } from "./keys.js";
import { normalizeAssistantChatState } from "./chat-models.js";
import { cloneWorkspaceSnapshot, mergeWorkspaceField, sameWorkspaceValue, unresolvedEdit } from "./merge.js";
import { normalizeProjectRecords, projectChecklistStatus, projectSectionPayload, splitStoredPhraseTags } from "./models.js";
import { PROJECT_DATA_STORE, PROJECT_SECTIONS } from "./schema.js";

const separateFields = new Set([
  ...Object.values(PROJECT_SECTIONS).flat(),
  "id", "title", "genre", "cover", "storageSchema", "sectionVersions", "checklistStatus", "chapterIndex", "characterCount"
]);
separateFields.delete("checklist");

// The catalog contains a preset ID or a reference into this account's
// immutable records. Older catalog rows without a cover stay valid.
function coverRecord(row) {
  const key = row?.cover;
  return typeof key === "string" && /^image:[a-f0-9-]{36}$/.test(key) ? key.slice(6) : null;
}

function overviewFields(project) {
  return Object.fromEntries(Object.entries(project).filter(([key]) => !separateFields.has(key)));
}

// Compare only roots. In-place edits are explicitly marked by the feature.
// A replaced overview field or world also invalidates its previous snapshot.
function sameRoots(before, after) {
  const keys = Object.keys(after);
  return before && keys.length === Object.keys(before).length &&
    keys.every(key => Object.hasOwn(before,key) && Object.is(before[key],after[key]));
}

export function catalogData(raw) {
  if(raw?.version!==3)throw new Error("ดัชนีคลังนิยายไม่ถูกต้อง");
  const projects=normalizeProjectRecords(raw.projects);
  const ids=new Set();
  for(const p of projects){
    if(ids.has(p.id)||typeof p.title!=="string"||!p.parts ||
      Object.keys(PROJECT_SECTIONS).some(k=>k!=="chapters" && typeof p.parts[k]!=="string")){
      throw new Error("ข้อมูลในดัชนีนิยายไม่ครบ กรุณาตรวจข้อมูลก่อนบันทึก");
    }
    ids.add(p.id);
  }
  return {version:3,projects,activeProjectId:raw.activeProjectId||null,assistantChats:raw.assistantChats||{}};
}

// A save first writes immutable payloads, then atomically switches the small catalog.
export class LibraryStore {
  constructor(user,view){
    this.view=view;
    this.uid=user.uid;
    this.root=firebaseDatabaseApi.ref(firebaseDatabase,`users/${user.uid}/workspaceV3`);
    this.index=firebaseDatabaseApi.child(this.root,"catalog");
    this.rows=new WeakMap();
    this.values=new Map();
    this.pending=new Map();
    this.chatRefs={};
    this.dirtyChats=new Set();
    this.chatVersions=new WeakMap();
    this.worldVersions=new WeakMap();
    this.reading=new Map();
    this.base=catalogData({version:3});
    this.queue=Promise.resolve();
    // Only remote operations share the network queue. A blocked upload must
    // never hold newer edits in memory while waiting for the server.
    this.draftQueue=Promise.resolve();
    this.draftRevision=0;
    this.editRevision=0;
  }
  current(){return libraryStore===this && authenticatedUser?.uid===this.uid}
  enqueue(work){
    const result=this.queue.then(()=>this.current()?work():undefined);
    this.queue=result.catch(()=>{});
    return result;
  }
  token(value,prior){
    const text=JSON.stringify(value);
    if(prior && this.values.get(prior)===text)return prior;
    const key=crypto.randomUUID();
    this.values.set(key,text);
    this.pending.set(key,text);
    return key;
  }
  async read(key){
    let text=this.values.get(key);
    if(text===undefined){
      if(!this.reading.has(key)){
        const fetchValue=async()=>{
          const cached=window.indexedDB?await readLocalProjectSection("v3-record",key,this.uid).catch(()=>null):null;
          let text=cached?.value;
          if(typeof text!=="string"){
            const result=await firebaseDatabaseApi.get(firebaseDatabaseApi.child(this.root,"records/"+key));
            if(!result.exists())throw new Error("โหลดข้อมูลนิยายส่วนนี้ไม่ได้ กรุณาลองใหม่");
            text=result.val().join("");
            if(window.indexedDB)void writeLocalProjectSection("v3-record",key,text,this.uid).catch(()=>{});
          }
          this.values.set(key,text);
          return text;
        };
        this.reading.set(key,fetchValue().finally(()=>this.reading.delete(key)));
      }
      text=await this.reading.get(key);
    }
    return JSON.parse(text);
  }
  markSectionChanged(project,section){
    const state=this.rows.get(project);
    if(!state)return; // A newly created or imported project is packed in full.
    if(section)state.dirty.add(section);
    else {
      state.dirty=new Set(state.loaded);
      state.forceWorlds=true;
    }
  }
  async readWorld(ref){
    const world=await this.read(ref);
    this.worldVersions.set(world,ref);
    return world;
  }
  worldEntry(world,prior,force){
    const unchanged=prior && (world.fableWorldRef===prior || (!force && this.worldVersions.get(world)===prior));
    const ref=unchanged ? prior : this.token(world,prior);
    this.worldVersions.set(world,ref);
    return {id:world.id,title:world.title,ref};
  }
  packProject(p){
    let state=this.rows.get(p);
    if(!state){
      const loaded=new Set(Object.keys(PROJECT_SECTIONS));
      state={entry:{id:p.id},loaded,dirty:new Set(loaded)};
      this.rows.set(p,state);
    }
    const old=state.entry;
    const overview=state.loaded.has("overview") && overviewFields(p);
    if(overview && !sameRoots(state.overview,overview))state.dirty.add("overview");
    if(state.loaded.has("maps")){
      const worlds=p.cartographer?.worlds || [];
      if(state.atlas!==p.cartographer || (old.activeWorld || null)!==(p.cartographer?.active || null) ||
        worlds.length!==(old.worlds?.length || 0) || worlds.some((w,i)=>this.worldVersions.get(w)!==old.worlds[i].ref))
        state.dirty.add("maps");
    }
    const coverChanged=state.cover!==p.cover;
    if(!coverChanged && !state.dirty.size && old.title===p.title && (old.genre||"")===(p.genre||""))return old;
    const row={...old,id:p.id,title:p.title,genre:p.genre||"",parts:{...old.parts}};
    if(coverChanged){
      if(isPresetCover(p.cover))row.cover=p.cover;
      else if(isCoverPhoto(p.cover))row.cover="image:"+this.token(p.cover);
      else delete row.cover;
    }
    for(const section of state.dirty){
      if(!state.loaded.has(section))continue;
      if(section==="chapters"){
        const earlier=new Map((old.chapters||[]).map(c=>[c.id,c.ref]));
        row.chapters=p.chapters.map(c=>({id:c.id,title:c.title||"",ref:this.token(c,earlier.get(c.id))}));
      }else{
        let value=projectSectionPayload(p,section);
        if(section==="overview"){
          value=overview;
          row.checklistStatus=projectChecklistStatus({...p,checklistStatus:undefined});
        }
        if(section==="characters")row.characterCount=p.characters?.length||0;
        if(section==="maps" && value.cartographer){
          const before=new Map((old.worlds||[]).map(w=>[w.id,w.ref]));
          row.worlds=value.cartographer.worlds.map(w=>this.worldEntry(w,before.get(w.id),state.forceWorlds));
          row.activeWorld=value.cartographer.active||null;
          const {worlds:unusedWorlds,active:unusedActive,...metadata}=value.cartographer;
          value={...value,cartographer:metadata};
        }
        if(section==="maps"&&!value.cartographer){delete row.worlds;delete row.activeWorld;}
        row.parts[section]=this.token(value,old.parts?.[section]);
      }
    }
    state.cover=p.cover;
    state.overview=overview;
    state.atlas=p.cartographer;
    state.forceWorlds=false;
    state.dirty.clear();
    state.entry=row;
    return row;
  }
  markChatChanged(id){
    this.dirtyChats.add(id);
  }
  dropChat(id){
    this.dirtyChats.delete(id);
    const key=firebaseSafeKey(id);
    this.chatRefs={...this.chatRefs};
    delete this.chatRefs[key];
    delete workspace.assistantChats[id];
  }
  packChats(values,prior,projectIds){
    const refs={...prior};
    for(const [id,state] of Object.entries(values||{})){
      // Never enqueue a stray reply for a project outside the active library.
      // Keep untouched remote references and legacy migration data intact.
      if(projectIds && !projectIds.has(id))continue;
      const key=firebaseSafeKey(id);
      if(projectIds && !refs[key] && !state?.chats?.length && !this.dirtyChats.has(id))continue;
      if(refs[key] && !this.dirtyChats.has(id) && this.chatVersions.get(state)===refs[key])continue;
      refs[key]=this.token(state,refs[key]);
      if(state && typeof state==="object")this.chatVersions.set(state,refs[key]);
      this.dirtyChats.delete(id);
    }
    this.chatRefs=refs;
    return refs;
  }
  async loadChat(id){
    const project=data;
    const key=firebaseSafeKey(id);
    const ref=this.chatRefs[key];
    if(!this.current() || project?.id!==id || !ref || Object.hasOwn(workspace.assistantChats,id))return;
    const raw=await this.read(ref);
    if(!this.current() || data!==project || ref!==this.chatRefs[key]){
      if(!this.pending.has(ref) && data?.id!==id)this.values.delete(ref);
      return;
    }
    if(!Object.hasOwn(workspace.assistantChats,id)){
      const state=normalizeAssistantChatState(raw);
      this.chatVersions.set(state,ref);
      workspace.assistantChats[id]=state;
    }
  }
  pack(){
    const projects=workspace.projects.map(p=>this.packProject(p));
    const ids=new Set(projects.map(p=>String(p.id)));
    const assistantChats=this.packChats(workspace.assistantChats,this.chatRefs,ids);
    return {version:3,projects,activeProjectId:workspace.activeProjectId,assistantChats};
  }
  project(row){
    const p={id:row.id,title:row.title,genre:row.genre||"",checklistStatus:row.checklistStatus,characterCount:row.characterCount||0,
      chapterIndex:(row.chapters||[]).map(({id,title})=>({id,title}))};
    if(isPresetCover(row.cover))p.cover=row.cover;
    this.rows.set(p,{entry:row,cover:p.cover,loaded:new Set(),dirty:new Set()});
    return p;
  }
  coverRef(p){
    return p.cover ? null : coverRecord(this.rows.get(p)?.entry);
  }
  async readPhraseSection(p) {
    const state = this.rows.get(p);
    const ref = state.entry.parts.phrases;
    const value = await this.read(ref);
    const changed = splitStoredPhraseTags(value.phraseLibrary);
    // The reader also serves exports and concurrent page opens. Only stage a
    // replacement for a live, unchanged record in this account's catalog.
    if (changed && this.current() && workspace.projects.includes(p) &&
        !state.loaded.has("phrases") && state.entry.parts.phrases === ref) {
      const parts = { ...state.entry.parts, phrases: this.token(value, ref) };
      state.entry = { ...state.entry, parts };
      this.onPhraseRepair?.();
    }
    return value;
  }
  async hydrate(p,sections){
    const state=this.rows.get(p);
    if(!state)return;
    await Promise.all(sections.map(async section=>{
      if(state.loaded.has(section))return;
      let value;
      if(section==="chapters"){
        value={chapters:await Promise.all((state.entry.chapters||[]).map(c=>this.read(c.ref)))};
      }else if(section==="phrases"){
        value=await this.readPhraseSection(p);
      }else{
        value=await this.read(state.entry.parts[section]);
        if(section==="maps" && value.cartographer){
          value.cartographer.active=state.entry.activeWorld;
          value.cartographer.worlds=(state.entry.worlds||[]).map(w=>{
            const stub={id:w.id,title:w.title,fableWorldRef:w.ref};
            this.worldVersions.set(stub,w.ref);
            return stub;
          });
        }
      }
      if(!this.current()||state.loaded.has(section))return;
      Object.assign(p,value);
      if(section==="overview"){
        delete p.checklistStatus;
        state.overview=overviewFields(p);
      }
      if(section==="maps")state.atlas=p.cartographer;
      if(section==="characters")delete p.characterCount;
      state.loaded.add(section);
    }));
  }
  release(p){
    const i=workspace.projects.indexOf(p);
    if(i<0)return;
    workspace.projects[i]=this.project(this.packProject(p));
    // Keep the immutable payload in pending until acknowledged. Restoring a
    // not-yet-synced conversation uses this payload without a network read.
    if(Object.hasOwn(workspace.assistantChats,p.id)){
      this.packChats({[p.id]:workspace.assistantChats[p.id]},this.chatRefs);
      delete workspace.assistantChats[p.id];
    }
    // Unpublished revisions are durable drafts; previously read values can be fetched again.
    const keep=new Set(this.pending.keys());
    for(const project of workspace.projects){
      const state=this.rows.get(project);
      if(state?.loaded.size)for(const key of this.references({projects:[state.entry]}))keep.add(key);
    }
    for(const id of Object.keys(workspace.assistantChats))keep.add(this.chatRefs[firebaseSafeKey(id)]);
    for(const key of this.values.keys())if(!keep.has(key))this.values.delete(key);
  }
  async full(p){
    const row=this.packProject(p);
    const copy=this.project(row);
    await this.hydrate(copy,Object.keys(PROJECT_SECTIONS));
    const photo=coverRecord(row);
    if(photo)copy.cover=await this.read(photo);
    if(copy.cartographer)copy.cartographer.worlds=await Promise.all(copy.cartographer.worlds.map(w=>this.read(w.fableWorldRef)));
    for(const field of ["characterCount","chapterIndex","checklistStatus"])delete copy[field];
    return copy;
  }
  apply(value){
    const prior=new Map(workspace.projects.map(p=>[p.id,p]));
    workspace.projects=value.projects.map(row=>{
      const p=prior.get(row.id);
      return p && sameWorkspaceValue(this.rows.get(p)?.entry,row)?p:this.project(row);
    });
    workspace.activeProjectId=value.activeProjectId;
    for(const id of Object.keys(workspace.assistantChats)){
      const key=firebaseSafeKey(id);
      if(value.assistantChats?.[key]!==this.chatRefs[key]){
        this.dirtyChats.delete(id);
        delete workspace.assistantChats[id];
      }
    }
    this.chatRefs={...value.assistantChats};
    setActiveProject(workspace.projects.find(p=>p.id===data?.id)||null);
    this.view.onApply();
  }
  merge(base,local,remote){
    const old=new Map(base.projects.map(p=>[p.id,p]));
    const result=new Map(remote.projects.map(p=>[p.id,p]));
    const ids=new Set(local.projects.map(p=>p.id));
    for(const [id,before] of old)if(!ids.has(id)){
      if(result.has(id)&&!sameWorkspaceValue(result.get(id),before))throw new Error("นิยายที่กำลังลบถูกแก้ไขจากอุปกรณ์อื่น");
      result.delete(id);
    }
    for(const row of local.projects){
      if(sameWorkspaceValue(row,old.get(row.id)))continue;
      const merged=mergeWorkspaceField(old.get(row.id),row,result.get(row.id));
      if(merged===unresolvedEdit)throw new Error("มีการแก้ข้อมูลส่วนเดียวกันจากสองอุปกรณ์ กรุณาเก็บไฟล์สำรองก่อนโหลดใหม่");
      result.set(row.id,merged);
    }
    const chats=mergeWorkspaceField(base.assistantChats||{},local.assistantChats||{},remote.assistantChats||{});
    if(chats===unresolvedEdit)throw new Error("แชทถูกแก้ไขพร้อมกันจากสองอุปกรณ์");
    return {version:3,projects:[...result.values()],assistantChats:chats,activeProjectId:base.activeProjectId===local.activeProjectId?remote.activeProjectId:local.activeProjectId};
  }
  async claimSlot(key){
    if(!navigator.locks)return true;
    return new Promise((resolve,reject)=>{
      navigator.locks.request("fable-draft:"+this.uid+":"+key,{ifAvailable:true},lock=>{
        if(!lock){resolve(false);return;}
        return new Promise(release=>{this.releaseSlot=release;resolve(true);});
      }).catch(reject);
    });
  }
  async resumeSlot(){
    let key=sessionStorage.getItem("fable-library-tab")||crypto.randomUUID();
    if(!await this.claimSlot(key)){
      key=crypto.randomUUID();await this.claimSlot(key);
    }
    this.tabKey=key;
    sessionStorage.setItem("fable-library-tab",key);
    if(!window.indexedDB)return null;
    const own=await readLocalProjectSection("v3-draft",key,this.uid);
    if(own?.value||!navigator.locks)return own?.value;
    const db=await openProjectDataDatabase(),prefix=projectSectionKey("v3-draft","",this.uid);
    const keys=await new Promise((resolve,reject)=>{
      const req=db.transaction(PROJECT_DATA_STORE).objectStore(PROJECT_DATA_STORE)
        .getAllKeys(IDBKeyRange.bound(prefix,prefix+"\uffff"));
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    for(const id of keys){
      const other=id.slice(prefix.length);
      if(other===key)continue;
      const recovered=await navigator.locks.request("fable-draft:"+this.uid+":"+other,{ifAvailable:true},async lock=>{
        if(!lock||!this.current())return null;
        const draft=(await readLocalProjectSection("v3-draft",other,this.uid))?.value;
        if(!draft)return null;
        const tx=db.transaction(PROJECT_DATA_STORE,"readwrite"),table=tx.objectStore(PROJECT_DATA_STORE);
        table.put({key:prefix+key,projectId:"v3-draft",section:key,value:draft});
        table.delete(id);
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
        return draft;
      });
      if(recovered)return recovered;
    }
    return null;
  }
  async draft(next){
    if(!this.current() || !window.indexedDB)return false;
    next ??= this.pack();
    const needed=this.references(next);
    for(const key of this.pending.keys())if(!needed.has(key)){this.pending.delete(key);this.values.delete(key);}
    // Capture the owner, catalog and immutable JSON payloads together. An
    // earlier write may still be pending when this snapshot is requested.
    const {tabKey,uid}=this;
    const revision=++this.draftRevision;
    const journal=sameWorkspaceValue(next,this.base)?null:{
      base:cloneWorkspaceSnapshot(this.base),
      next:cloneWorkspaceSnapshot(next),
      records:Object.fromEntries(this.pending)
    };
    const write=this.draftQueue.then(()=>
      writeLocalProjectSection("v3-draft",tabKey,journal,uid,revision)
    );
    this.draftQueue=write.catch(()=>{});
    await write;
    return true;
  }
  references(manifest){
    const keys=new Set(Object.values(manifest.assistantChats||{}));
    for(const p of manifest.projects){
      const photo=coverRecord(p);
      if(photo)keys.add(photo);
      for(const ref of Object.values(p.parts||{}))keys.add(ref);
      for(const item of p.chapters||[])keys.add(item.ref);
      for(const item of p.worlds||[])keys.add(item.ref);
    }
    return keys;
  }
  error(error){
    if(!this.current())return;
    console.error("Library sync failed:",error);
    this.view.setStatus("ยังไม่ซิงก์: "+error.message);
  }
  async uploadAll(entries){
    let patch={},size=0;
    const flush=async()=>{
      if(!this.current())throw new Error("บัญชีเปลี่ยนระหว่างบันทึก");
      if(size)await firebaseDatabaseApi.update(this.root,patch);
      patch={};size=0;
    };
    for(const [key,text] of entries){
      const blocks=this.blocks(text);
      for(let i=0;i<blocks.length;i++){
        patch["records/"+key+"/"+i]=blocks[i];
        size+=blocks[i].length+64;
        if(size>=512*1024)await flush();
      }
    }
    await flush();
  }
  async publish(base,next){
    const sameOrder=base.projects.length===next.projects.length &&
      base.projects.every((p,i)=>p.id===next.projects[i].id);
    if(sameOrder && base.activeProjectId===next.activeProjectId &&
      sameWorkspaceValue(base.assistantChats,next.assistantChats)){
      const changed=next.projects.map((row,i)=>sameWorkspaceValue(row,base.projects[i])?-1:i).filter(i=>i>=0);
      if(changed.length===1){
        const i=changed[0],before=base.projects[i],edited=next.projects[i];
        const ref=firebaseDatabaseApi.child(this.index,"projects/"+i);
        const result=await firebaseDatabaseApi.runTransaction(ref,current=>{
          if(!this.current())return;
          if(current===null)return null; // Let RTDB resolve its initially empty local cache.
          if(current.id!==edited.id)return;
          const row=mergeWorkspaceField(before,edited,current);
          if(row===unresolvedEdit)throw new Error("ส่วนนี้ถูกแก้พร้อมกัน กรุณาเก็บสำเนาก่อนซิงก์อีกครั้ง");
          return row;
        },{applyLocally:false});
        if(result.committed && result.snapshot.exists()){
          const accepted={...next,projects:next.projects.slice()};
          accepted.projects[i]=result.snapshot.val();
          return accepted;
        }
        // A concurrent removal or reorder can move this ID. Retry by ID in the catalog.
      }
    }
    const reply=await firebaseDatabaseApi.runTransaction(this.index,raw=>{
      if(!this.current())return;
      if(raw===null)return null;
      return this.merge(base,next,catalogData(raw));
    },{applyLocally:false});
    if(!reply.committed||!reply.snapshot.exists())throw new Error("ยังบันทึกคลังนิยายไม่สำเร็จ กรุณาลองอีกครั้ง");
    return catalogData(reply.snapshot.val());
  }
  async commit(){
    if(!this.current())return;
    const next=cloneWorkspaceSnapshot(this.pack()),base=this.base;
    if(sameWorkspaceValue(next,base)){
      const revision=this.editRevision;
      await this.draft(next);
      if(this.current() && revision===this.editRevision)this.view.setStatus("บันทึกบนคลาวด์แล้ว");
      return;
    }
    const needed=this.references(next);
    const uploaded=[...this.pending].filter(([key])=>needed.has(key));
    await this.draft(next);
    await this.uploadAll(uploaded);
    if(!this.current())return;
    const accepted=await this.publish(base,next);
    if(!this.current())return;
    const current=this.pack(),merged=this.merge(next,current,accepted);
    this.base=accepted;
    for(const [key] of uploaded)this.pending.delete(key);
    if(!sameWorkspaceValue(merged,current))this.apply(merged);
    const openChat=data && this.chatRefs[firebaseSafeKey(data.id)];
    for(const ref of Object.values(this.chatRefs)){
      if(ref!==openChat && !this.pending.has(ref))this.values.delete(ref);
    }
    const revision=this.editRevision;
    const synced=sameWorkspaceValue(merged,accepted);
    await this.draft(merged);
    if(!this.current())return;
    const live=this.references(accepted),remove={};
    for(const key of this.references(base))if(!live.has(key)){remove["records/"+key]=null;this.values.delete(key);}
    if(Object.keys(remove).length)await firebaseDatabaseApi.update(this.root,remove);
    if(this.current() && synced && revision===this.editRevision)this.view.setStatus("บันทึกบนคลาวด์แล้ว");
  }
  blocks(text){return text.match(/[\s\S]{1,65536}/gu)||[""]}
}
