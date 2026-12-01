    const STORAGE_KEY = "fable-novel-projects-v2";
    const LEGACY_STORAGE_KEY = "fable-novel-workspace-v1";
    const PROJECT_INDEX_KEY=`${STORAGE_KEY}:index-v2`;
    const PROJECT_DATA_DB_NAME="fable-project-content-v1";
    const PROJECT_DATA_DB_VERSION=1;
    const PROJECT_DATA_STORE="sections";
    const PROJECT_SECTIONS={
      overview:["checklist"],
      characters:["characters","characterFieldDefinitions","characterMaps"],
      worldbuilding:["worldbuilding"],
      maps:["maps"],
      treatment:["treatment"],
      chapters:["chapters"],
      vocabulary:["spellingDictionary"],
      phrases:["phraseLibrary"],
      checkins:["checkins"]
    };
    function hasLegacyProjectContent(project) {
      return Object.values(PROJECT_SECTIONS).some(fields=>
        fields.some(field=>Object.prototype.hasOwnProperty.call(project||{},field))
      );
    }
    function rememberLegacyProjectPayloads(projects,owner="local") {
      if(projects===undefined)return;
      normalizeProjectRecords(projects).forEach(project=>{
        if(project&&typeof project.id==="string"&&hasLegacyProjectContent(project)){
          pendingLegacyProjectPayloads.set(legacyProjectKey(project.id,owner),project);
        }
      });
    }
    const PAGE_PROJECT_SECTIONS={
      overview:["overview"],
      characters:["characters"],
      "character-info":["characters"],
      worldbuilding:["worldbuilding"],
      maps:["maps"],
      treatment:["treatment"],
      timeline:["treatment"],
      chapters:["chapters","vocabulary"],
      vocabulary:["vocabulary"],
      phrases:["phrases"],
      assistant:Object.keys(PROJECT_SECTIONS)
    };
    let projectDataDatabasePromise=null;
    let projectSectionCache=new Map();
    const pendingLegacyProjectPayloads=new Map();
    const legacyProjectKey=(projectId,owner="local")=>`${owner}:${projectId}`;
    function openProjectDataDatabase() {
      if(projectDataDatabasePromise)return projectDataDatabasePromise;
      if(!window.indexedDB)return Promise.reject(new Error("เบราว์เซอร์นี้ไม่รองรับ IndexedDB สำหรับเก็บข้อมูลนิยายขนาดใหญ่"));
      projectDataDatabasePromise=new Promise((resolve,reject)=>{
        const request=indexedDB.open(PROJECT_DATA_DB_NAME,PROJECT_DATA_DB_VERSION);
        request.onupgradeneeded=()=>{
          const database=request.result;
          if(!database.objectStoreNames.contains(PROJECT_DATA_STORE)){
            database.createObjectStore(PROJECT_DATA_STORE,{keyPath:"key"});
          }
        };
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error||new Error("เปิดฐานข้อมูลในเครื่องไม่สำเร็จ"));
        request.onblocked=()=>reject(new Error("ฐานข้อมูลในเครื่องกำลังถูกใช้งานในแท็บอื่น"));
      });
      return projectDataDatabasePromise;
    }
    function projectSectionKey(projectId,section,uid=authenticatedUser?.uid||"local") {
      return `${uid}:${projectId}:${section}`;
    }
    async function readLocalProjectSection(projectId,section,uid=authenticatedUser?.uid||"local") {
      const key=projectSectionKey(projectId,section,uid);
      if(projectSectionCache.has(key))return projectSectionCache.get(key);
      const database=await openProjectDataDatabase();
      const record=await new Promise((resolve,reject)=>{
        const transaction=database.transaction(PROJECT_DATA_STORE,"readonly");
        const request=transaction.objectStore(PROJECT_DATA_STORE).get(key);
        request.onsuccess=()=>resolve(request.result||null);
        request.onerror=()=>reject(request.error||new Error("อ่านข้อมูลนิยายจากเครื่องไม่สำเร็จ"));
      });
      if(record)projectSectionCache.set(key,record);
      return record;
    }
    async function writeLocalProjectSection(projectId,section,value,uid=authenticatedUser?.uid||"local",revision=0) {
      const key=projectSectionKey(projectId,section,uid);
      const database=await openProjectDataDatabase();
      const record={key,projectId,section,value,revision,updatedAt:Date.now()};
      await new Promise((resolve,reject)=>{
        const transaction=database.transaction(PROJECT_DATA_STORE,"readwrite");
        transaction.objectStore(PROJECT_DATA_STORE).put(record);
        transaction.oncomplete=resolve;
        transaction.onerror=()=>reject(transaction.error||new Error("บันทึกข้อมูลนิยายลงเครื่องไม่สำเร็จ"));
        transaction.onabort=()=>reject(transaction.error||new Error("บันทึกข้อมูลนิยายลงเครื่องถูกยกเลิก"));
      });
      projectSectionCache.set(key,record);
    }
    async function deleteLocalProjectSections(projectId,uid=authenticatedUser?.uid||"local") {
      const database=await openProjectDataDatabase();
      await new Promise((resolve,reject)=>{
        const transaction=database.transaction(PROJECT_DATA_STORE,"readwrite");
        const store=transaction.objectStore(PROJECT_DATA_STORE);
        const request=store.openCursor();
        request.onsuccess=()=>{
          const cursor=request.result;
          if(!cursor)return;
          if(cursor.value.projectId===projectId&&cursor.key.startsWith(`${uid}:`))cursor.delete();
          cursor.continue();
        };
        request.onerror=()=>reject(request.error||new Error("ลบข้อมูลนิยายจากเครื่องไม่สำเร็จ"));
        transaction.oncomplete=resolve;
        transaction.onerror=()=>reject(transaction.error||new Error("ลบข้อมูลนิยายจากเครื่องไม่สำเร็จ"));
      });
      for(const key of [...projectSectionCache.keys()]){
        if(key.startsWith(`${uid}:${projectId}:`))projectSectionCache.delete(key);
      }
      projectSectionCache.delete(`loaded:${uid}:${projectId}`);
    }
    const ACCOUNT_CACHE_PREFIX = `${STORAGE_KEY}:user:`;
    const LEGACY_CACHE_OWNER_KEY = "fable-novel-cache-owner-v1";
    const palette = ["#f09a91", "#f0ad72", "#e7c96f", "#b8d779", "#83c995", "#71c9c5", "#78bfe3", "#9aa7f0", "#c19ae8", "#e99bc4"];
    const genreCategories = [
      "แฟนตาซี","โรแมนซ์","วิทยาศาสตร์","สืบสวน","ระทึกขวัญ","สยองขวัญ",
      "ผจญภัย","แอ็กชัน","ดราม่า","คอมเมดี้","ชีวิตประจำวัน","ประวัติศาสตร์",
      "เหนือธรรมชาติ","วรรณกรรม","เยาวชน","นิทาน","ไซไฟ","เกมออนไลน์"
    ];
    const emptyChecklist = () => ({ items:[], currentId:null });
    const emptyTreatment = () => ({ premise:"", theme:"", stakes:"", ending:"", opening:"", middle:"", climax:"", subplots:"", episodes:[], timeline:[], timelines:[], activeTimelineId:null });
    const emptyWorldbuilding = () => ({customSections:[],linkedPages:[]});
    const emptyPhraseLibrary = () => ({categories:[]});
    const makeWorldMap = (name="แผนที่หลัก") => ({
      id:`world-map-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
      name,description:"",baseTerrainId:"ocean",objects:[]
    });
    const emptyMaps = () => {
      const map=makeWorldMap();
      return {items:[map],activeMapId:map.id};
    };
    function normalizeMaps(savedMaps) {
      const raw=Array.isArray(savedMaps?.items)?savedMaps.items:[];
      const baseTerrainIds=["ocean","land","plains","forest","mountain","desert","snow","swamp"];
      const items=raw.filter(map=>map&&typeof map==="object").map((map,index)=>{
        const oldPlaces=Array.isArray(map.places)?map.places:[];
        const rawObjects=Array.isArray(map.objects)?map.objects:oldPlaces.map(place=>({
          ...place,
          kind:place.type==="สถานที่สำคัญ"?"place":"city",
          x:(Number.isFinite(place.x)?place.x:50)*10,
          y:(Number.isFinite(place.y)?place.y:50)*6.2,
          color:place.type==="สถานที่สำคัญ"?"#d19e73":"#d4c591"
        }));
        const objects=rawObjects.filter(item=>item&&typeof item==="object").map((item,itemIndex)=>{
          const points=Array.isArray(item.points)?item.points.filter(point=>point&&Number.isFinite(point.x)&&Number.isFinite(point.y)).map(point=>({x:Math.min(1000,Math.max(0,point.x)),y:Math.min(620,Math.max(0,point.y))})):[];
          return {
            id:typeof item.id==="string"&&item.id?item.id:`map-object-${Date.now()}-${index}-${itemIndex}`,
            kind:["land","terrain","river","road","city","place","label","symbol"].includes(item.kind)?item.kind:"city",
            terrainId:item.kind==="land"
              ?(["ocean","land"].includes(item.terrainId)?item.terrainId:"land")
              :item.kind==="terrain"&&item.terrainId==="sea"
                ?"custom"
                :(["plains","forest","mountain","desert","snow","swamp","custom"].includes(item.terrainId)?item.terrainId:"plains"),
            strokeWidth:Number.isFinite(item.strokeWidth)?Math.min(24,Math.max(1,item.strokeWidth)):(item.kind==="road"?5:item.kind==="river"?6:6),
            symbolId:["city","mountain","forest","volcano","castle","tower","bridge","harbor","ruins","cave","waterfall","camp","dungeon","temple","portal","mine","shrine","guild","treasure","graveyard","outpost","dragonLair","shipwreck","magicTower"].includes(item.symbolId)?item.symbolId:"mountain",
            type:typeof item.type==="string"?item.type:"เมือง",
            name:typeof item.name==="string"?item.name:"",
            x:Number.isFinite(item.x)?Math.min(1000,Math.max(0,item.x)):500,
            y:Number.isFinite(item.y)?Math.min(620,Math.max(0,item.y)):310,
            points,
            erasures:Array.isArray(item.erasures)?item.erasures.filter(erase=>erase&&Array.isArray(erase.points)&&erase.points.length&&Number.isFinite(erase.size)).map(erase=>({
              points:erase.points.filter(point=>point&&Number.isFinite(point.x)&&Number.isFinite(point.y)).map(point=>({x:Math.min(1000,Math.max(0,point.x)),y:Math.min(620,Math.max(0,point.y))})),
              size:Math.min(160,Math.max(8,erase.size))
            })).filter(erase=>erase.points.length):[],
            replacements:Array.isArray(item.replacements)?item.replacements.filter(points=>Array.isArray(points)&&points.length>=3).map(points=>
              points.filter(point=>point&&Number.isFinite(point.x)&&Number.isFinite(point.y)).map(point=>({x:Math.min(1000,Math.max(0,point.x)),y:Math.min(620,Math.max(0,point.y))}))
            ).filter(points=>points.length>=3):[],
            color:item.kind==="terrain"&&item.terrainId==="sea"?"#315e68":typeof item.color==="string"&&/^#[0-9a-f]{6}$/i.test(item.color)?item.color:(item.kind==="river"?"#78b9c3":item.kind==="land"?"#718366":"#d4c591"),
            visible:item.visible!==false,
            region:typeof item.region==="string"?item.region:"",
            population:typeof item.population==="string"?item.population:"",
            climate:typeof item.climate==="string"?item.climate:"",
            governance:typeof item.governance==="string"?item.governance:"",
            levels:typeof item.levels==="string"?item.levels:"",
            quest:typeof item.quest==="string"?item.quest:"",
            encounter:typeof item.encounter==="string"?item.encounter:"",
            description:typeof item.description==="string"?item.description:"",
            history:typeof item.history==="string"?item.history:"",
            significance:typeof item.significance==="string"?item.significance:"",
            routes:typeof item.routes==="string"?item.routes:"",
            secrets:typeof item.secrets==="string"?item.secrets:"",
            subtitle:typeof item.subtitle==="string"?item.subtitle:""
          };
        });
        return {
          id:typeof map.id==="string"&&map.id?map.id:`world-map-${Date.now()}-${index}`,
          name:typeof map.name==="string"&&map.name?map.name:`แผนที่ ${index+1}`,
          description:typeof map.description==="string"?map.description:"",
          illustrated:map.illustrated===true,
          baseTerrainId:baseTerrainIds.includes(map.baseTerrainId)?map.baseTerrainId:"ocean",
          objects
        };
      });
      if(!items.length)items.push(makeWorldMap());
      const activeMapId=items.some(map=>map.id===savedMaps?.activeMapId)?savedMaps.activeMapId:items[0].id;
      return {items,activeMapId};
    }
    function normalizeWorldbuilding(novel) {
      const saved=novel.worldbuilding&&typeof novel.worldbuilding==="object"?novel.worldbuilding:{};
      const savedFields=saved.fields&&typeof saved.fields==="object"?saved.fields:{};
      const savedSections=Array.isArray(saved.customSections)?saved.customSections.filter(section=>section&&typeof section==="object").map((section,index)=>({
        id:typeof section.id==="string"&&section.id?section.id:`worldbuilding-section-${Date.now()}-${index}`,
        title:typeof section.title==="string"?section.title:"",
        content:typeof section.content==="string"?section.content:"",
        details:Array.isArray(section.details)?section.details.filter(detail=>detail&&typeof detail==="object").map((detail,detailIndex)=>({
          id:typeof detail.id==="string"&&detail.id?detail.id:`worldbuilding-detail-${Date.now()}-${index}-${detailIndex}`,
          title:typeof detail.title==="string"?detail.title:"",
          content:typeof detail.content==="string"?detail.content:"",
          aliases:Array.isArray(detail.aliases)?[...new Set(detail.aliases.filter(alias=>typeof alias==="string"&&alias.trim()).map(alias=>alias.trim()))]:[]
        })):[]
      })):[];
      const savedLinkedPages=Array.isArray(saved.linkedPages)?saved.linkedPages.filter(page=>page&&typeof page==="object").map((page,index)=>({
        id:typeof page.id==="string"&&page.id?page.id:`worldbuilding-page-${Date.now()}-${index}`,
        title:typeof page.title==="string"?page.title:"",
        content:typeof page.content==="string"?page.content:"",
        aliases:Array.isArray(page.aliases)?[...new Set(page.aliases.filter(alias=>typeof alias==="string"&&alias.trim()).map(alias=>alias.trim()))]:[],
        parentSectionId:typeof page.parentSectionId==="string"?page.parentSectionId:""
      })):[]; 
      const legacyFields=[
        ["worldConcept","แนวคิดหลักของโลก"],["origins","กำเนิดโลกและตำนานสร้างโลก"],["cosmology","จักรวาลและสิ่งเหนือธรรมชาติ"],
        ["worldRules","กฎสำคัญของโลก"],["geography","ภูมิประเทศและแผนที่"],["regions","ภูมิภาคและดินแดน"],
        ["climate","ภูมิอากาศและฤดูกาล"],["nature","พืช สัตว์ และทรัพยากรธรรมชาติ"],["peoples","เผ่าพันธุ์และกลุ่มผู้คน"],
        ["cultures","วัฒนธรรมและวิถีชีวิต"],["languages","ภาษาและการสื่อสาร"],["socialStructure","ชนชั้นและโครงสร้างสังคม"],
        ["dailyLife","ชีวิตประจำวันและการศึกษา"],["government","การปกครองและการเมือง"],["factions","องค์กรและกลุ่มอิทธิพล"],
        ["laws","กฎหมายและระบบยุติธรรม"],["conflicts","ความขัดแย้งและประเด็นสังคม"],["magic","ระบบเวทมนตร์และพลังพิเศษ"],
        ["magicLimits","ข้อจำกัดและราคาที่ต้องจ่าย"],["religion","ศาสนาและความเชื่อ"],["technology","เทคโนโลยีและสิ่งประดิษฐ์"],
        ["history","ยุคสมัยและเหตุการณ์สำคัญ"],["calendar","ปฏิทินและการนับเวลา"],["economy","เศรษฐกิจ การค้า และเงินตรา"],
        ["mysteries","ความลับและสิ่งที่ยังไม่มีคำตอบ"]
      ];
      legacyFields.forEach(([key,title])=>{
        const content=savedFields[key];
        if(typeof content==="string"&&content.trim())savedSections.push({
          id:`worldbuilding-section-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,title,content,details:[]
        });
      });
      [["world","โลกและแนวคิดหลัก"],["era","ยุคสมัย"],["place","สถานที่และภูมิศาสตร์"]].forEach(([key,title])=>{
        const content=novel[key];
        if(typeof content==="string"&&content.trim())savedSections.push({
          id:`worldbuilding-section-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,title,content,details:[]
        });
      });
      return {
        ...emptyWorldbuilding(),
        customSections:savedSections,
        linkedPages:savedLinkedPages
      };
    }
    function normalizeMonolithicWorkspace(value) {
      if(!value||typeof value!=="object"||Array.isArray(value)){
        throw new Error("ข้อมูลบนคลาวด์มีรูปแบบไม่ถูกต้อง");
      }
      const projects=normalizeProjectRecords(value.projects).map(project=>normalizeNovel(project));
      return {
        projects,
        activeProjectId:projects.some(project=>project.id===value.activeProjectId)?value.activeProjectId:null,
        assistantChats:sanitizeAssistantChats(value.assistantChats)
      };
    }
    function normalizePhraseLibrary(savedLibrary) {
      const categories=Array.isArray(savedLibrary?.categories)?savedLibrary.categories.filter(category=>category&&typeof category==="object").map((category,index)=>({
        id:typeof category.id==="string"&&category.id?category.id:`phrase-category-${Date.now()}-${index}`,
        name:typeof category.name==="string"?category.name:"",
        entries:Array.isArray(category.entries)?category.entries.filter(entry=>entry&&typeof entry==="object").map((entry,entryIndex)=>({
          id:typeof entry.id==="string"&&entry.id?entry.id:`phrase-entry-${Date.now()}-${index}-${entryIndex}`,
          text:typeof entry.text==="string"?entry.text:"",
          tags:Array.isArray(entry.tags)?parsePhraseTags(entry.tags.filter(tag=>typeof tag==="string").join(",")):typeof entry.tags==="string"?parsePhraseTags(entry.tags):[]
        })): []
      })): [];
      return {categories};
    }
    const emptySpellingDictionary=()=>({entries:[]});
    function normalizeSpellingDictionary(savedDictionary) {
      const seen=new Set();
      const entries=Array.isArray(savedDictionary?.entries)?savedDictionary.entries.filter(entry=>entry&&typeof entry==="object").map((entry,index)=>{
        const correct=typeof entry.correct==="string"?entry.correct.trim().normalize("NFC").slice(0,80):"";
        return {
          id:typeof entry.id==="string"&&entry.id?entry.id:`spelling-${Date.now()}-${index}`,
          correct
        };
      }).filter(entry=>{
        const key=entry.correct.normalize("NFC").toLocaleLowerCase("th");
        if(!entry.correct||seen.has(key))return false;
        seen.add(key);
        return true;
      }):[];
      return {entries};
    }
    const makeCharacterMap = (name = "แผนผังหลัก", description = "", edges = []) => ({
      id:`map-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
      name, description, positions:{}, edges
    });
    const makeNovel = (title, genre = "") => {
      const id=`novel-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
      const timeline={id:`timeline-${id}-main`,name:"ไทม์ไลน์หลัก",events:[]};
      return {
        id,
        title, genre, status:"กำลังวางโครงเรื่อง", tagline:"", synopsis:"", world:"", era:"", place:"",
        characters:[],
        characterFieldDefinitions:[],
        characterMaps:[makeCharacterMap("แผนผังหลัก","แผนผังความสัมพันธ์ของตัวละคร")],
        worldbuilding:emptyWorldbuilding(),
        phraseLibrary:emptyPhraseLibrary(),
        spellingDictionary:emptySpellingDictionary(),
        maps:emptyMaps(),
        treatment:{...emptyTreatment(),timelines:[timeline],activeTimelineId:timeline.id},
        checklist:emptyChecklist(), chapters:[], checkins:{}
      };
    };
    function projectChecklistStatus(project) {
      const overviewLoaded=project.storageSchema===2&&project.id&&loadedSectionsFor(project.id).has("overview");
      if(typeof project.checklistStatus==="string"&&!overviewLoaded)return project.checklistStatus;
      if(project.status==="เขียนจบแล้ว")return "เขียนจบแล้ว";
      const items=project.checklist?.items||[];
      const current=items.find(item=>item.id===project.checklist?.currentId&&!item.done)||items.find(item=>!item.done)||null;
      return current?.title?.trim()||(items.length?"เช็กลิสต์เสร็จแล้ว":"ยังไม่ได้กำหนดความคืบหน้า");
    }
    function summarizeProject(project) {
      const chapters=Array.isArray(project.chapters)?project.chapters:[];
      const loaded=project.id?loadedSectionsFor(project.id):new Set();
      const legacyFullProject=project.storageSchema===2&&!project.sectionVersions&&hasLegacyProjectContent(project);
      const hasLoadedCharacters=project.storageSchema!==2||legacyFullProject||loaded.has("characters");
      const hasLoadedChapters=project.storageSchema!==2||legacyFullProject||loaded.has("chapters");
      return {
        storageSchema:2,
        id:project.id,
        title:project.title||"นิยายไม่มีชื่อ",
        genre:project.genre||"",
        status:project.status||"กำลังวางโครงเรื่อง",
        tagline:project.tagline||"",
        synopsis:project.synopsis||"",
        world:project.world||"",
        era:project.era||"",
        place:project.place||"",
        characterCount:hasLoadedCharacters&&Array.isArray(project.characters)?project.characters.length:Number(project.characterCount)||0,
        checklistStatus:projectChecklistStatus(project),
        chapterIndex:hasLoadedChapters?chapters.map(chapter=>({id:chapter.id,title:chapter.title||""})):(project.chapterIndex||[]),
        sectionVersions:project.sectionVersions&&typeof project.sectionVersions==="object"?project.sectionVersions:{}
      };
    }
    function projectChapterOptions(project=data) {
      if(Array.isArray(project?.chapterIndex))return project.chapterIndex;
      return Array.isArray(project?.chapters)
        ?project.chapters.map(chapter=>({id:chapter.id,title:chapter.title||""}))
        :[];
    }
    const $ = selector => document.querySelector(selector);
    const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
    // Keep every interface arrow on the same SVG shape and motion standard.
    function arrowIcon(direction="down") {
      const directionClass={
        down:"",
        up:" ui-arrow-icon--up",
        left:" ui-arrow-icon--left",
        right:" ui-arrow-icon--right",
        "up-right":" ui-arrow-icon--up-right",
        "up-left":" ui-arrow-icon--up-left",
        "down-right":" ui-arrow-icon--down-right",
        "down-left":" ui-arrow-icon--down-left"
      }[direction];
      if(directionClass===undefined)throw new RangeError(`Unknown arrow direction: ${direction}`);
      return `<svg class="ui-arrow-icon${directionClass}" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 6 4.5 4 4.5-4"></path></svg>`;
    }
    function parsePhraseTags(value) {
      const tags=String(value??"").split(/[,，]/).map(tag=>tag.trim()).filter(Boolean);
      const seen=new Set();
      return tags.filter(tag=>{
        const key=tag.toLocaleLowerCase();
        if(seen.has(key))return false;
        seen.add(key);
        return true;
      });
    }
    const colorFor = index => palette[index % palette.length];
    const safeColor = (value,fallback) => /^#[0-9a-f]{6}$/i.test(value || "") ? value : fallback;
    function normalizeNovel(novel) {
      const characterFieldDefinitions=[];
      const fieldDefinitionByLabel=new Map();
      const addFieldDefinition=(label,id)=>{
        const cleanLabel=typeof label==="string"?label.trim():"";
        if(!cleanLabel)return null;
        const key=cleanLabel.toLocaleLowerCase();
        if(fieldDefinitionByLabel.has(key))return fieldDefinitionByLabel.get(key);
        const fieldId=typeof id==="string"&&id?id:`character-field-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
        const definition={id:fieldId,label:cleanLabel};
        characterFieldDefinitions.push(definition);
        fieldDefinitionByLabel.set(key,definition);
        return definition;
      };
      if(Array.isArray(novel.characterFieldDefinitions)){
        novel.characterFieldDefinitions.forEach(field=>addFieldDefinition(field?.label,field?.id));
      }
      if(Array.isArray(novel.characters)){
        novel.characters.forEach(person=>{
          if(Array.isArray(person.customFields)){
            person.customFields.forEach(field=>{
              if(typeof field?.fieldId==="string"&&characterFieldDefinitions.some(definition=>definition.id===field.fieldId))return;
              addFieldDefinition(field?.label);
            });
          }
          if(typeof person.notes==="string"&&person.notes.trim())addFieldDefinition("หมายเหตุ");
        });
      }
      const characters = Array.isArray(novel.characters) ? novel.characters.map((person,index) => ({
        ...person,
        sex:typeof person.sex==="string"?person.sex:"",
        firstAppearance:typeof person.firstAppearance==="string"?person.firstAppearance:"",
        firstAppearanceChapterId:typeof person.firstAppearanceChapterId==="string"?person.firstAppearanceChapterId:"",
        notes:"",
        customFields:[
          ...(Array.isArray(person.customFields)?person.customFields.map(field=>{
            const existingDefinition=characterFieldDefinitions.find(definition=>definition.id===field?.fieldId);
            const definition=existingDefinition||addFieldDefinition(field?.label,field?.fieldId);
            return definition?{fieldId:definition.id,value:typeof field?.value==="string"?field.value:""}:null;
          }).filter(Boolean):[]),
          ...(typeof person.notes==="string"&&person.notes.trim()
            ? [{fieldId:addFieldDefinition("หมายเหตุ").id,value:person.notes}]
            : [])
        ],
        group:person.group || "",
        color:safeColor(person.color,colorFor(index)),
        position:person.position && Number.isFinite(person.position.x) && Number.isFinite(person.position.y) ? person.position : null
      })) : [];
      const rawMaps = Array.isArray(novel.characterMaps) ? novel.characterMaps : null;
      const characterMaps = rawMaps?.length ? rawMaps.map((map,index) => ({
        id:map.id || `map-${Date.now()}-${index}`,
        name:map.name || `แผนผัง ${index+1}`,
        description:map.description || "",
        positions:map.positions && typeof map.positions === "object" ? map.positions : {},
        edges:Array.isArray(map.edges) ? map.edges.filter(edge => edge && edge.from && edge.to && edge.from !== edge.to).map(edge => ({
          id:edge.id || `edge-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
          from:edge.from, to:edge.to, label:edge.label || "", details:edge.details || "",
          curve:edge.curve && Number.isFinite(edge.curve.x) && Number.isFinite(edge.curve.y)
            ? {x:edge.curve.x,y:edge.curve.y}
            : null
        })) : []
      })) : [makeCharacterMap("แผนผังหลัก","แผนผังความสัมพันธ์ของตัวละคร",characters.filter(person=>person.parent).map(person=>({
        id:`edge-${person.id}`, from:person.parent, to:person.id, label:person.relation || "", details:""
      })))];
      if (!rawMaps?.length) characters.forEach(person => {
        if (person.position) characterMaps[0].positions[person.id] = { ...person.position };
      });
      return {
        ...makeNovel(novel.title || "นิยายไม่มีชื่อ"),
        ...novel,
        id:novel.id || `novel-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
        tagline:typeof novel.tagline==="string"?novel.tagline:"",
        world:"",
        era:"",
        place:"",
        worldbuilding:normalizeWorldbuilding(novel),
        phraseLibrary:normalizePhraseLibrary(novel.phraseLibrary),
        spellingDictionary:normalizeSpellingDictionary(novel.spellingDictionary),
        characters,
        characterFieldDefinitions,
        characterMaps,
        treatment:{
          ...emptyTreatment(),
          ...(novel.treatment || {}),
          episodes:Array.isArray(novel.treatment?.episodes) ? novel.treatment.episodes.map((episode,index)=>({
            id:episode.id||`treatment-${Date.now()}-${index}`,
            title:episode.title||"",
            timeSpan:episode.timeSpan||"",
            details:episode.details||"",
            notes:episode.notes||""
          })) : [],
          timelines:Array.isArray(novel.treatment?.timelines)&&novel.treatment.timelines.length
            ? novel.treatment.timelines.map((timeline,index)=>({
              id:timeline.id||`timeline-${Date.now()}-${index}`,
              name:timeline.name||`ไทม์ไลน์ ${index+1}`,
              events:Array.isArray(timeline.events)?timeline.events.map((item,eventIndex)=>({
                ...item,
                id:item.id||`event-${timeline.id||index}-${eventIndex}`,
                date:item.date||"",
                era:typeof item.era==="string"&&item.era?item.era:(typeof timeline.era?.name==="string"?timeline.era.name:""),
                when:item.when||"",
                title:item.title||"",
                cast:item.cast||"",
                details:item.details||"",
                notes:item.notes||"",
                treatmentEpisodeIds:Array.isArray(item.treatmentEpisodeIds)
                  ? [...new Set(item.treatmentEpisodeIds.filter(id=>typeof id==="string"))]
                  : item.treatmentEpisodeId?[item.treatmentEpisodeId]:[]
              })):[] 
            }))
            : [{
              id:`timeline-${novel.id||Date.now()}-main`,
              name:"ไทม์ไลน์หลัก",
              events:Array.isArray(novel.treatment?.timeline)?novel.treatment.timeline.map((item,eventIndex)=>({
                ...item,
                id:item.id||`event-${novel.id||"main"}-${eventIndex}`,
                date:item.date||"",
                era:typeof item.era==="string"?item.era:"",
                when:item.when||"",
                title:item.title||"",
                cast:item.cast||"",
                details:item.details||"",
                notes:item.notes||"",
                treatmentEpisodeIds:Array.isArray(item.treatmentEpisodeIds)
                  ? [...new Set(item.treatmentEpisodeIds.filter(id=>typeof id==="string"))]
                  : item.treatmentEpisodeId?[item.treatmentEpisodeId]:[]
              })):[]
            }],
          activeTimelineId:novel.treatment?.timelines?.some(timeline=>timeline.id===novel.treatment?.activeTimelineId)
            ? novel.treatment.activeTimelineId
            : (novel.treatment?.timelines?.[0]?.id||`timeline-${novel.id||Date.now()}-main`)
        },
        maps:normalizeMaps(novel.maps),
        checklist:novel.checklist && Array.isArray(novel.checklist.items) ? novel.checklist : emptyChecklist(),
        chapters:Array.isArray(novel.chapters) ? novel.chapters : [],
        checkins:novel.checkins && typeof novel.checkins === "object" ? novel.checkins : {}
      };
    }
    function projectSectionPayload(project,section) {
      return Object.fromEntries((PROJECT_SECTIONS[section]||[]).map(key=>[key,project[key]]));
    }
    function normalizeProjectSection(project,section,value) {
      const base=makeNovel(project.title||"นิยายไม่มีชื่อ",project.genre||"");
      Object.assign(base,project,value&&typeof value==="object"?value:{});
      const normalized=normalizeNovel(base);
      return projectSectionPayload(normalized,section);
    }
    function loadedSectionsFor(projectId,owner=authenticatedUser?.uid||"local") {
      const key=`loaded:${owner}:${projectId}`;
      if(!projectSectionCache.has(key))projectSectionCache.set(key,new Set());
      return projectSectionCache.get(key);
    }
    function loadWorkspace() {
      try {
        const savedIndex=localStorage.getItem(PROJECT_INDEX_KEY);
        if(savedIndex){
          const parsedIndex=JSON.parse(savedIndex);
          if(!Array.isArray(parsedIndex.projects)||parsedIndex.schemaVersion!==2)throw new Error("Saved novel index has an invalid format.");
          const oldSaved=localStorage.getItem(STORAGE_KEY);
          if(oldSaved){
            const oldWorkspace=JSON.parse(oldSaved);
            rememberLegacyProjectPayloads(oldWorkspace.projects);
          }
          const result={projects:parsedIndex.projects.map(summarizeProject),activeProjectId:parsedIndex.activeProjectId||null};
          return result;
        }
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if(Array.isArray(parsed.projects)){
            const result={
              projects:parsed.projects.filter(project=>project&&typeof project.id==="string").map(normalizeNovel),
              activeProjectId:parsed.activeProjectId||null
            };
            return result;
          }
          throw new Error("Saved novel library has an invalid format.");
        }
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy) {
          const project=normalizeNovel({...JSON.parse(legacy),id:"novel-migrated"});
          const result={ projects:[project], activeProjectId:null };
          return result;
        }
      } catch (error) {
        console.error("Could not read saved novel workspace:", error);
      }
      return { projects:[], activeProjectId:null };
    }
    const workspace = {projects:[],activeProjectId:null,assistantChats:{}};
    let data = null;
    let activePhraseCategoryId = null;
    let phraseSearchCacheQuery = null;
    let phraseSearchMatches = [];
    let phraseSearchVisibleCount = 40;
    let phraseRenderedEntryIds = new Set();
    let phraseRenderGeneration = 0;
    let phraseRenderTask = 0;
    let phraseRenderTaskIsIdle = false;
    let phraseSearchTimer = 0;
    let spellingDictionaryIndex = null;
    let spellingDictionaryIndexNovelId = null;
    let spellingScanTask = 0;
    let spellingScanTaskIsIdle = false;
    let spellingScanGeneration = 0;
    let chapterSpellingResults = [];
    let chapterSpellingText = "";
    let spellingWordSegmenter = null;
    let spellingGraphemeSegmenter = null;
    let activeWorldbuildingEntry = null;
    const collapsedWorldbuildingSections = new Set();
    let worldbuildingSectionDrag = null;
    let worldbuildingReadMode = false;
    let worldbuildingSearchIndex = [];
    let worldbuildingIndexTimer = null;
    let worldbuildingSearchTimer = null;
    let activeMapId = null;
    let graphZoom = 0.72;
    let graphPan = { x:0, y:0 };
    const legacyChapterWriterEnabled = false;
    let activeChapterId = null;
    let chapterPageRanges = [];
    let chapterWordArchiveDatabasePromise = null;
    let chapterWordPreviewFileId = null;
    let chapterWordPreviewState = null;
    let chapterWordRenameFileId = null;
    let chapterWordRenameNovelId = null;
    let chapterWordRenameExtension = "";
    let chapterPageMeasureTextarea = null;
    let chapterContentFormatting = [];
    let chapterFormattingSelection = null;
    let chapterPendingTextEdit = null;
    let chapterPendingFormattingEdit = null;
    let chapterPendingFormattingReplacements = null;
    let chapterPendingPastedFormatting = null;
    let chapterSelectAllActive = false;
    let chapterWholeDocumentMode = false;
    let chapterPageReflowTimer = 0;
    let chapterPendingReflowFromPage = 0;
    const chapterUndoHistory = new Map();
    const chapterFontFamilyOptions = new Set(["Sarabun","Noto Sans Thai","Leelawadee UI","Arial","Aptos","Calibri","Times New Roman","Tahoma","Verdana","Georgia","Cordia New","TH Sarabun New","TH SarabunPSK","Angsana New","Browallia New"]);
    const chapterFontSizeOptions = new Set([8,9,10,10.5,11,12,14,16,18,20,22,24,26,28,36,48,72]);
    const chapterFontSizeToPixels = pointSize => Number(pointSize) * 4 / 3;
    function chapterFontSizeToPoints(pixelSize) {
      const points=Number(pixelSize)*3/4;
      return [...chapterFontSizeOptions].find(size=>Math.abs(size-points)<0.01)??null;
    }
    function isValidChapterFontSizePixels(size) {
      return Number.isFinite(Number(size))&&Number(size)>0&&Number(size)<=200;
    }
    let pendingTimelineFocusId = null;
    let pendingCharacterFocusId = null;
    let pendingCharacterRecordFocusId = null;
    let graphPositions = {};
    let graphDrag = null;
    let graphEdgeDrag = null;
    let graphEdgeDrawFrame = 0;
    let graphPanDrag = null;
    const graphTouchPointers = new Map();
    let graphPinch = null;
    let ignoreNextGraphClick = false;
    let activeMapPlaceId = null;
    let activeMapObjectIds = new Set();
    let mapPlaceDrag = null;
    let mapCanvasRenderFrame = 0;
    let activeMapTool = "move";
    let mapDrawing = null;
    let mapPan = null;
    let mapZoom = 1;
    let mapUndoStack = [];
    let mapUndoSnapshot = null;
    let mapSuppressClickUntil = 0;
    let activeMapSymbol = "mountain";
    let activeMapArea = "land";
    let activeMapTerrain = "plains";
    let activeMapEraserSize = 36;
    let mapErasing = null;
    const mapAreaSurfaces = [
      {id:"land",name:"พื้นดิน",color:"#718366",pattern:"url(#map-dot-pattern)"},
      {id:"ocean",name:"มหาสมุทร",color:"#315e68",pattern:"url(#map-sea-pattern)"}
    ];
    const mapTerrains = [
      {id:"plains",name:"ที่ราบ",color:"#718366",pattern:"url(#map-plains-pattern)"},
      {id:"forest",name:"ป่า",color:"#496c50",pattern:"url(#map-forest-pattern)"},
      {id:"mountain",name:"ภูเขา",color:"#777b70",pattern:"url(#map-mountain-pattern)"},
      {id:"desert",name:"ทะเลทราย",color:"#b69a62",pattern:"url(#map-desert-pattern)"},
      {id:"snow",name:"หิมะ",color:"#aebdb6",pattern:"url(#map-snow-pattern)"},
      {id:"swamp",name:"หนองน้ำ",color:"#66715a",pattern:"url(#map-swamp-pattern)"},
      {id:"custom",name:"กำหนดเอง",color:"#8a8066",pattern:""}
    ];
    const mapBaseTerrains = [
      {id:"ocean",name:"มหาสมุทร",color:"#263e42",pattern:"url(#map-sea-pattern)"},
      {id:"land",name:"พื้นดิน",color:"#718366",pattern:"url(#map-dot-pattern)"},
      ...mapTerrains.filter(terrain=>terrain.id!=="custom")
    ];
    const mapSymbols = [
      {id:"city",name:"เมือง",icon:"⌂"},
      {id:"mountain",name:"ภูเขา",icon:"▲"},
      {id:"forest",name:"ป่าไม้",icon:"♣"},
      {id:"volcano",name:"ภูเขาไฟ",icon:"♨"},
      {id:"castle",name:"ปราสาท",icon:"♜"},
      {id:"tower",name:"หอคอย",icon:"♖"},
      {id:"bridge",name:"สะพาน",icon:"⌒"},
      {id:"harbor",name:"ท่าเรือ",icon:"⚓"},
      {id:"ruins",name:"ซากโบราณ",icon:"▥"},
      {id:"cave",name:"ถ้ำ",icon:"◠"},
      {id:"waterfall",name:"น้ำตก",icon:"≋"},
      {id:"camp",name:"ค่ายพัก",icon:"⌂"},
      {id:"dungeon",name:"ดันเจี้ยน",icon:"▣"},
      {id:"temple",name:"วิหาร",icon:"♙"},
      {id:"portal",name:"ประตูมิติ",icon:"◉"},
      {id:"mine",name:"เหมือง",icon:"⚒"},
      {id:"shrine",name:"ศาลศักดิ์สิทธิ์",icon:"⛩"},
      {id:"guild",name:"กิลด์ / สมาคม",icon:"⚑"},
      {id:"treasure",name:"ขุมทรัพย์",icon:"♢"},
      {id:"graveyard",name:"สุสาน",icon:"†"},
      {id:"outpost",name:"ป้อมชายแดน",icon:"⌑"},
      {id:"dragonLair",name:"รังมังกร",icon:"♨"},
      {id:"shipwreck",name:"ซากเรือ",icon:"⚓"},
      {id:"magicTower",name:"หอคอยเวทมนตร์",icon:"✧"}
    ];
    let connectFromId = null;
    let editingEdgeId = null;
    let checkinProjectId = workspace.projects[0]?.id || null;
    const checkinProjectCache=new Map();
    const checkinProjectLoads=new Map();
    let selectedCheckinDate = localDateKey(new Date());
    let calendarMonth = new Date();
    calendarMonth.setDate(1);
    let saveTimer;
    let cloudSaveTimer;
    let firebaseAuth = null;
    let firebaseAuthApi = null;
    let firebaseDatabase = null;
    let firebaseDatabaseApi = null;
    let driveAccessToken = null;
    let driveTokenUserUid = null;
    let driveFolderId = null;
    let driveFolderUserUid = null;
    let authenticatedUser = null;
    let stopWorkspaceListener = null;
    let cloudWriteQueue = Promise.resolve();
    let authGeneration = 0;
    let cloudWorkspaceLoaded = false;
    let lastCloudWorkspace = null;
    let cloudProjectMetadataRecovered=false;
    let pendingDeleteAction = null;
    let pendingChapterWordDiscardAction = null;
    let timelineNameBeforeEdit = "";
    let timelineSummaryTimer = null;
    let pendingTimelineSummary = null;
    function currentCheckinProject() {
      const summary=workspace.projects.find(project => project.id === checkinProjectId) || workspace.projects[0] || null;
      if(!summary)return null;
      const cached=checkinProjectCache.get(summary.id);
      return {
        ...summary,
        ...(cached||{}),
        checkins:cached?.checkins||summary.checkins||{},
        chapters:summary.chapterIndex||cached?.chapters||[]
      };
    }
    function localDateKey(date) {
      return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
    }
    const ASSISTANT_CHAT_KEY_PREFIX="fable-assistant-chat-v1:";
    function sanitizeAssistantMessages(messages) {
      return Array.isArray(messages)
        ? messages.filter(message=>message&&["user","assistant"].includes(message.role)&&typeof message.content==="string").slice(-40)
        : [];
    }
    function makeAssistantChat(title="แชทใหม่") {
      return {
        id:`assistant-chat-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
        title,
        updatedAt:Date.now(),
        messages:[]
      };
    }
    function normalizeAssistantChatState(value) {
      if(Array.isArray(value)){
        const messages=sanitizeAssistantMessages(value);
        if(!messages.length)return {activeChatId:null,chats:[]};
        const firstQuestion=messages.find(message=>message.role==="user")?.content?.trim()||"";
        return {
          activeChatId:"assistant-chat-legacy",
          chats:[{
            id:"assistant-chat-legacy",
            title:firstQuestion?`${firstQuestion.slice(0,36)}${firstQuestion.length>36?"…":""}`:"แชทเดิม",
            updatedAt:0,
            messages
          }]
        };
      }
      if(!value||typeof value!=="object"||Array.isArray(value))return {activeChatId:null,chats:[]};
      const chats=Array.isArray(value.chats)?value.chats.filter(chat=>chat&&typeof chat==="object"&&!Array.isArray(chat)&&typeof chat.id==="string"&&chat.id).map(chat=>({
        id:chat.id,
        title:typeof chat.title==="string"&&chat.title.trim()?chat.title.trim().slice(0,80):"แชทใหม่",
        updatedAt:Number.isFinite(chat.updatedAt)?chat.updatedAt:0,
        messages:sanitizeAssistantMessages(chat.messages)
      })):[];
      const activeChatId=chats.some(chat=>chat.id===value.activeChatId)
        ?value.activeChatId
        :chats.reduce((latest,chat)=>!latest||chat.updatedAt>latest.updatedAt?chat:latest,null)?.id||null;
      return {activeChatId,chats};
    }
    function sanitizeAssistantChats(chats) {
      if(!chats||typeof chats!=="object"||Array.isArray(chats))return {};
      return Object.fromEntries(Object.entries(chats).filter(([id])=>typeof id==="string").map(([id,state])=>[id,normalizeAssistantChatState(state)]));
    }
    function loadLocalAssistantChats() {
      const chats={};
      try{
        for(let index=0;index<localStorage.length;index++){
          const key=localStorage.key(index);
          if(!key?.startsWith(ASSISTANT_CHAT_KEY_PREFIX))continue;
          const projectId=key.slice(ASSISTANT_CHAT_KEY_PREFIX.length);
          try{
            const saved=JSON.parse(localStorage.getItem(key)||"[]");
            chats[projectId]=Array.isArray(saved)?sanitizeAssistantMessages(saved):normalizeAssistantChatState(saved);
          }catch(error){
            console.error(`Could not read saved assistant chat for ${projectId}:`,error);
          }
        }
      }catch(error){
        console.error("Could not read saved assistant chats:",error);
      }
      return chats;
    }
    function loadWorkspaceForAccount(uid) {
      const cached=localStorage.getItem(ACCOUNT_CACHE_PREFIX+uid);
      if(cached){
        const parsed=JSON.parse(cached);
        if(parsed.projects!==undefined&&parsed.schemaVersion===2&&
          normalizeProjectRecords(parsed.projects).some(project=>project.storageSchema===2&&!hasLegacyProjectContent(project))){
          rememberLegacyProjectPayloads(parsed.projects,uid);
          return normalizeCloudWorkspace(parsed);
        }
        if(parsed.projects!==undefined)return normalizeMonolithicWorkspace(parsed);
        throw new Error("ข้อมูลบัญชีในเครื่องมีรูปแบบไม่ถูกต้อง");
      }
      const owner=localStorage.getItem(LEGACY_CACHE_OWNER_KEY);
      if(owner&&owner!==uid)return {projects:[],activeProjectId:null,assistantChats:{}};
      const legacy=loadWorkspace();
      legacy.assistantChats=loadLocalAssistantChats();
      if(legacy.projects.some(project=>project.storageSchema===2&&!hasLegacyProjectContent(project))){
        return {
          schemaVersion:2,
          projects:legacy.projects.map(summarizeProject),
          activeProjectId:legacy.activeProjectId,
          assistantChats:sanitizeAssistantChats(legacy.assistantChats)
        };
      }
      return normalizeCloudWorkspace(legacy);
    }
    function loadCachedWorkspaceForRecovery(uid) {
      const localOwner=localStorage.getItem(LEGACY_CACHE_OWNER_KEY);
      const sources=[
        {key:ACCOUNT_CACHE_PREFIX+uid,owner:uid},
        {key:PROJECT_INDEX_KEY,owner:"local"},
        {key:STORAGE_KEY,owner:"local"}
      ];
      for(const source of sources){
        if(source.owner==="local"&&localOwner&&localOwner!==uid)continue;
        const saved=localStorage.getItem(source.key);
        if(!saved)continue;
        try{
          const parsed=JSON.parse(saved);
          if(!parsed||typeof parsed!=="object"||parsed.projects===undefined)continue;
          const projects=normalizeProjectRecords(parsed.projects);
          if(!projects.length)continue;
          rememberLegacyProjectPayloads(projects,source.owner);
          const cached=normalizeCloudWorkspace({...parsed,projects});
          if(cached.projects.length)return cached;
        }catch(error){
          console.error(`Could not use cached workspace recovery data from ${source.key}:`,error);
        }
      }
      if(localOwner&&localOwner!==uid)return null;
      const legacy=localStorage.getItem(LEGACY_STORAGE_KEY);
      if(!legacy)return null;
      try{
        const project={...JSON.parse(legacy),id:"novel-migrated"};
        if(!hasLegacyProjectContent(project))return null;
        rememberLegacyProjectPayloads([project],"local");
        return normalizeCloudWorkspace({projects:[project],activeProjectId:project.id});
      }catch(error){
        console.error("Could not recover the legacy local novel:",error);
        return null;
      }
    }
    workspace.assistantChats=loadLocalAssistantChats();
    let assistantChatProjectId=null;
    function firebaseSafeKey(value) {
      const bytes=new TextEncoder().encode(String(value));
      let binary="";
      bytes.forEach(byte=>{binary+=String.fromCharCode(byte);});
      return `id_${btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}`;
    }
    function originalFirebaseSafeKey(value) {
      if(typeof value!=="string"||!value.startsWith("id_"))return null;
      try{
        const encoded=value.slice(3).replace(/-/g,"+").replace(/_/g,"/");
        const binary=atob(encoded+"=".repeat((4-encoded.length%4)%4));
        const bytes=Uint8Array.from(binary,char=>char.charCodeAt(0));
        return new TextDecoder().decode(bytes);
      }catch(error){
        console.error("Could not decode a project ID from the cloud content key:",error);
        return null;
      }
    }
    function workspaceIndexReference(user) {
      return firebaseDatabaseApi.ref(firebaseDatabase,`users/${user.uid}/workspace/index`);
    }
    function projectSectionReference(user,projectId,section) {
      return firebaseDatabaseApi.ref(
        firebaseDatabase,
        `users/${user.uid}/workspace/content/${firebaseSafeKey(projectId)}/${section}`
      );
    }
    async function copyCloudProjectSections(user,sourceId,targetId,sectionVersions={}) {
      for(const section of Object.keys(PROJECT_SECTIONS)){
        const snapshot=await firebaseDatabaseApi.get(projectSectionReference(user,sourceId,section));
        if(!snapshot.exists())throw new Error(`ไม่พบข้อมูลส่วน ${section} ของสำเนานิยาย`);
        const value=normalizeProjectSection({id:targetId},section,snapshot.val());
        const revision=Number(sectionVersions[section]||0);
        await firebaseDatabaseApi.set(projectSectionReference(user,targetId,section),value);
        await writeLocalProjectSection(targetId,section,value,user.uid,revision);
      }
    }
    function projectContentReference(user,projectId) {
      return firebaseDatabaseApi.ref(
        firebaseDatabase,
        `users/${user.uid}/workspace/content/${firebaseSafeKey(projectId)}`
      );
    }
    async function normalizeCloudWorkspaceIndex(user,value) {
      const currentWorkspace=()=>workspace.projects.length?workspaceSnapshot():null;
      const recoverFromCachedProjects=async cachedWorkspace=>{
        if(!cachedWorkspace?.projects.length)return null;
        const verified=[];
        for(const project of cachedWorkspace.projects){
          const snapshot=await firebaseDatabaseApi.get(projectContentReference(user,project.id));
          if(snapshot.exists())verified.push(project);
        }
        if(!verified.length)return null;
        const activeProjectId=verified.some(project=>project.id===cachedWorkspace.activeProjectId)
          ?cachedWorkspace.activeProjectId
          :verified[0].id;
        const recovered=normalizeWorkspaceIndex({
          schemaVersion:2,
          projects:verified,
          activeProjectId,
          assistantChats:value?.assistantChats
            ?sanitizeAssistantChats(value.assistantChats)
            :cachedWorkspace.assistantChats
        });
        console.warn("Restoring a malformed cloud project index from the available workspace cache.");
        await firebaseDatabaseApi.set(workspaceIndexReference(user),recovered);
        return recovered;
      };
      const recoverFromCloudContent=async()=>{
        const snapshot=await firebaseDatabaseApi.get(
          firebaseDatabaseApi.ref(firebaseDatabase,`users/${user.uid}/workspace/content`)
        );
        if(!snapshot.exists())return null;
        const content=snapshot.val();
        if(!content||typeof content!=="object"||Array.isArray(content)){
          throw new Error("ข้อมูลเนื้อหานิยายบนคลาวด์มีรูปแบบไม่ถูกต้อง จึงยังไม่เขียนทับข้อมูลเดิม");
        }
        const recoveredProjects=[];
        for(const [encodedId,sections] of Object.entries(content)){
          const id=originalFirebaseSafeKey(encodedId);
          if(!id||!sections||typeof sections!=="object"||Array.isArray(sections)){
            throw new Error("ไม่สามารถอ่านรหัสนิยายจากข้อมูลบนคลาวด์ได้ จึงยังไม่เขียนทับข้อมูลเดิม");
          }
          const project=makeNovel(`นิยายที่กู้คืน ${recoveredProjects.length+1}`);
          project.id=id;
          project.storageSchema=2;
          project.sectionVersions={};
          for(const section of Object.keys(PROJECT_SECTIONS)){
            const value=sections[section];
            if(!value||typeof value!=="object"||Array.isArray(value))continue;
            Object.assign(project,normalizeProjectSection(project,section,value));
            project.sectionVersions[section]=1;
            loadedSectionsFor(id,user.uid).add(section);
          }
          recoveredProjects.push(summarizeProject(project));
        }
        if(!recoveredProjects.length){
          throw new Error("ไม่พบรายการนิยายที่กู้คืนได้จากเนื้อหาบนคลาวด์ จึงยังไม่เขียนทับข้อมูลเดิม");
        }
        const recovered=normalizeWorkspaceIndex({
          schemaVersion:2,
          projects:recoveredProjects,
          activeProjectId:recoveredProjects[0].id,
          assistantChats:value?.assistantChats
        });
        await firebaseDatabaseApi.set(workspaceIndexReference(user),recovered);
        cloudProjectMetadataRecovered=true;
        console.warn("Recovered novel content without its original titles; rename the recovered projects after opening the workspace.");
        return recovered;
      };
      let projects=null;
      try{
        projects=normalizeProjectRecords(value?.projects);
      }catch(error){
        const cachedWorkspace=currentWorkspace()||loadCachedWorkspaceForRecovery(user.uid);
        const recovered=await recoverFromCachedProjects(cachedWorkspace);
        if(recovered)return recovered;
        throw error;
      }
      if(!projects.length){
        const cachedWorkspace=currentWorkspace()||loadCachedWorkspaceForRecovery(user.uid);
        const recovered=await recoverFromCachedProjects(cachedWorkspace);
        if(recovered)return recovered;
        const recoveredFromContent=await recoverFromCloudContent();
        if(recoveredFromContent)return recoveredFromContent;
      }
      const containsLegacyContent=projects.some(hasLegacyProjectContent);
      if(value?.schemaVersion===2&&!containsLegacyContent){
        return normalizeWorkspaceIndex({...value,projects});
      }
      rememberLegacyProjectPayloads(projects,user.uid);
      return publishWorkspaceToCloud(
        user,
        normalizeCloudWorkspace({...value,projects}),
        user.uid
      );
    }
    async function readProjectSection(project,section) {
      const owner=authenticatedUser?.uid||"local";
      const key=projectSectionKey(project.id,section,owner);
      let record=await readLocalProjectSection(project.id,section,owner);
      const remoteRevision=Number(project.sectionVersions?.[section]||0);
      if(authenticatedUser&&firebaseDatabaseApi&&cloudWorkspaceLoaded&&remoteRevision>(record?.revision||0)){
        const snapshot=await firebaseDatabaseApi.get(projectSectionReference(authenticatedUser,project.id,section));
        const remoteValue=snapshot.exists()?snapshot.val():null;
        if(remoteValue&&typeof remoteValue==="object"){
          const value=normalizeProjectSection(project,section,remoteValue);
          await writeLocalProjectSection(project.id,section,value,owner,remoteRevision);
          record={key,projectId:project.id,section,value,revision:remoteRevision};
        }
      }
      if(record)return record.value;
      const legacy=pendingLegacyProjectPayloads.get(legacyProjectKey(project.id,owner));
      const legacyValue=legacy
        ?Object.fromEntries((PROJECT_SECTIONS[section]||[]).filter(key=>Object.prototype.hasOwnProperty.call(legacy,key)).map(key=>[key,legacy[key]]))
        :{};
      const value=normalizeProjectSection(project,section,legacyValue);
      await writeLocalProjectSection(project.id,section,value,owner,remoteRevision);
      return value;
    }
    async function ensureActiveProjectSections(projectId,sections) {
      if(!data||data.id!==projectId)throw new Error("นิยายที่กำลังโหลดไม่ใช่นิยายที่เปิดอยู่");
      const loaded=loadedSectionsFor(projectId);
      if(data.storageSchema!==2){
        Object.keys(PROJECT_SECTIONS).forEach(section=>loaded.add(section));
        return data;
      }
      const project=workspace.projects.find(item=>item.id===projectId)||data;
      const missing=sections.filter(section=>!loaded.has(section));
      try{
        const values=await Promise.all(missing.map(section=>readProjectSection(project,section)));
        if(data?.id!==projectId)throw new Error("เปลี่ยนนิยายระหว่างกำลังโหลดข้อมูล");
        missing.forEach((section,index)=>{
          const value=values[index];
          Object.assign(data,value);
          if(section==="characters")project.characterCount=data.characters.length;
          if(section==="chapters")project.chapterIndex=data.chapters.map(chapter=>({id:chapter.id,title:chapter.title||""}));
          if(project!==data)Object.assign(project,value);
        });
        missing.forEach(section=>loaded.add(section));
      }catch(error){
        missing.forEach(section=>loaded.delete(section));
        throw error;
      }
      return data;
    }
    function showProjectLoadError(page,error) {
      const container=document.getElementById(page);
      if(!container)return;
      let message=container.querySelector(".project-data-load-error");
      if(!message){
        message=document.createElement("p");
        message.className="project-data-load-error";
        message.setAttribute("role","alert");
        message.style.cssText="margin:16px;padding:12px;border:1px solid #b75b4b;border-radius:10px;color:#ffd2c9;background:#3a201d";
        container.prepend(message);
      }
      message.textContent=`โหลดข้อมูลไม่สำเร็จ: ${error?.message||"กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่"}`;
    }
    async function loadCheckinProject(projectId) {
      const project=workspace.projects.find(item=>item.id===projectId);
      if(!project)return null;
      const state={checkins:project.checkins||{},chapters:project.chapters||[]};
      checkinProjectCache.set(projectId,state);
      return {...project,...state};
    }
    let assistantChatMessages=[];
    let assistantChatBusy=false;
    let assistantRequestController=null;
    let assistantRequestCancelled=false;
    let assistantRenameChatId=null;
    const ASSISTANT_MODEL_STORAGE_KEY="fable-assistant-model-v1";
    const ASSISTANT_MODEL_LABELS={
      "gemini-3.8-flash":"Gemini 3.8 Flash",
      "gemini-3.5-flash-lite":"Gemini 3.5 Flash-Lite",
      "gemini-3.1-flash-lite":"Gemini 3.1 Flash-Lite"
    };
    let assistantSelectedModel="gemini-3.8-flash";
    function activeAssistantChat(projectId=data?.id) {
      const state=workspace.assistantChats?.[projectId];
      return state?.chats?.find(chat=>chat.id===state.activeChatId)||null;
    }
    function persistAssistantChatState(projectId) {
      if(!projectId)return;
      const state=normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
      workspace.assistantChats[projectId]=state;
      if(projectId===assistantChatProjectId){
        assistantChatMessages=state.chats.find(chat=>chat.id===state.activeChatId)?.messages||[];
      }
      if(!authenticatedUser){
        try{
          localStorage.setItem(ASSISTANT_CHAT_KEY_PREFIX+projectId,JSON.stringify(state));
        }catch(error){
          console.error(`Could not save assistant chats for ${projectId}:`,error);
          setAssistantStatus("บันทึกประวัติแชทในเครื่องไม่สำเร็จ");
        }
      }
      save();
    }
    function loadAssistantChat() {
      if(!data)return;
      if(assistantChatProjectId===data.id)return;
      assistantChatProjectId=data.id;
      try{
        const saved=workspace.assistantChats?.[data.id]??(authenticatedUser?[]:JSON.parse(localStorage.getItem(ASSISTANT_CHAT_KEY_PREFIX+data.id)||"[]"));
        const state=normalizeAssistantChatState(saved);
        if(!state.chats.length){
          state.activeChatId=null;
        }else if(!state.chats.some(chat=>chat.id===state.activeChatId)){
          state.activeChatId=state.chats[state.chats.length-1].id;
        }
        workspace.assistantChats[data.id]=state;
        assistantChatMessages=activeAssistantChat(data.id)?.messages||[];
      }catch(error){
        console.error("Could not read saved assistant chat:",error);
        const state={activeChatId:null,chats:[]};
        workspace.assistantChats[data.id]=state;
        assistantChatMessages=state.chats[0].messages;
      }
      renderAssistantChat();
    }
    function saveAssistantChat(projectId=assistantChatProjectId,chat=activeAssistantChat(projectId)) {
      if(!projectId||!chat)return;
      if(!workspace.assistantChats)workspace.assistantChats={};
      const state=normalizeAssistantChatState(workspace.assistantChats[projectId]);
      const existing=state.chats.find(item=>item.id===chat.id);
      if(existing){
        existing.messages=sanitizeAssistantMessages(chat.messages);
        existing.title=chat.title;
        existing.updatedAt=Date.now();
      }else{
        state.chats.push({...chat,messages:sanitizeAssistantMessages(chat.messages),updatedAt:Date.now()});
      }
      state.activeChatId=chat.id;
      workspace.assistantChats[projectId]=state;
      if(projectId===assistantChatProjectId)assistantChatMessages=state.chats.find(item=>item.id===chat.id)?.messages||[];
      persistAssistantChatState(projectId);
    }
    function assistantChatTimeLabel(timestamp) {
      if(!timestamp)return "ยังไม่มีข้อความ";
      const age=Math.max(0,Date.now()-timestamp);
      if(age<60_000)return "เมื่อสักครู่";
      if(age<3_600_000)return `${Math.floor(age/60_000)} นาทีที่แล้ว`;
      if(age<86_400_000)return `${Math.floor(age/3_600_000)} ชั่วโมงที่แล้ว`;
      return new Intl.DateTimeFormat("th-TH",{day:"numeric",month:"short"}).format(new Date(timestamp));
    }
    function renderAssistantHistory(state=normalizeAssistantChatState(workspace.assistantChats?.[data?.id])) {
      const list=$("#assistant-chat-history");
      const search=$("#assistant-chat-search");
      const query=search?.value.trim().toLocaleLowerCase()||"";
      const chats=[...state.chats].sort((a,b)=>b.updatedAt-a.updatedAt);
      if($("#assistant-chat-count"))$("#assistant-chat-count").textContent=`${chats.length} แชท`;
      if($("#assistant-widget-chat-count"))$("#assistant-widget-chat-count").textContent=String(chats.length);
      const renderList=(target,visibleChats,mini=false)=>{
        if(!target)return;
        target.replaceChildren();
        if(!visibleChats.length){
          const empty=document.createElement("p");
          empty.className=mini?"assistant-mini-history-empty":"assistant-history-empty";
          empty.textContent=mini?"ยังไม่มีประวัติแชท เริ่มแชทใหม่เพื่อคุยกันได้เลย":query?"ไม่พบแชทที่ตรงกับคำค้น":"ยังไม่มีประวัติแชท เริ่มบทสนทนาใหม่ได้เลย";
          target.append(empty);
          return;
        }
        visibleChats.forEach(chat=>{
          const latestMessage=chat.messages[chat.messages.length-1]?.content;
          if(mini){
            const item=document.createElement("div");
            item.className=`assistant-mini-history-item${chat.id===state.activeChatId?" active":""}`;
            item.setAttribute("role","listitem");
            const open=document.createElement("button");
            open.type="button";
            open.className="assistant-mini-history-open";
            open.dataset.assistantChatOpen=chat.id;
            open.setAttribute("aria-current",String(chat.id===state.activeChatId));
            const title=document.createElement("strong");
            title.textContent=chat.title||"แชทใหม่";
            const meta=document.createElement("span");
            meta.textContent=latestMessage?`${assistantChatTimeLabel(chat.updatedAt)} · ${latestMessage}`:assistantChatTimeLabel(chat.updatedAt);
            open.append(title,meta);
            const rename=document.createElement("button");
            rename.type="button";
            rename.className="assistant-mini-history-edit";
            rename.dataset.assistantChatRename=chat.id;
            rename.setAttribute("aria-label",`แก้ชื่อแชท ${chat.title||"แชทใหม่"}`);
            rename.title="แก้ชื่อแชท";
            rename.textContent="✎";
            item.append(open,rename);
            target.append(item);
            return;
          }
          const item=document.createElement("div");
          item.className=`assistant-history-item${chat.id===state.activeChatId?" active":""}`;
          item.setAttribute("role","listitem");
          const open=document.createElement("button");
          open.type="button";
          open.className="assistant-history-open";
          open.dataset.assistantChatOpen=chat.id;
          open.setAttribute("aria-current",String(chat.id===state.activeChatId));
          const title=document.createElement("strong");
          title.textContent=chat.title||"แชทใหม่";
          const meta=document.createElement("span");
          meta.textContent=latestMessage?`${assistantChatTimeLabel(chat.updatedAt)} · ${latestMessage}`:assistantChatTimeLabel(chat.updatedAt);
          open.append(title,meta);
          const remove=document.createElement("button");
          remove.type="button";
          remove.className="assistant-history-delete";
          remove.dataset.assistantChatDelete=chat.id;
          remove.setAttribute("aria-label",`ลบแชท ${chat.title||"แชทใหม่"}`);
          remove.title="ลบแชทนี้";
          remove.textContent="×";
          const rename=document.createElement("button");
          rename.type="button";
          rename.className="assistant-history-rename";
          rename.dataset.assistantChatRename=chat.id;
          rename.setAttribute("aria-label",`แก้ชื่อแชท ${chat.title||"แชทใหม่"}`);
          rename.title="แก้ชื่อแชท";
          rename.textContent="✎";
          item.append(open,rename,remove);
          target.append(item);
        });
      };
      if(list){
        const visibleChats=chats.filter(chat=>{
          const latestMessage=chat.messages[chat.messages.length-1]?.content||"";
          return !query||`${chat.title} ${latestMessage}`.toLocaleLowerCase().includes(query);
        });
        renderList(list,visibleChats);
      }
      renderList($("#assistant-widget-history-list"),chats,true);
    }
    function setAssistantWidgetView(view) {
      const showingChat=view==="chat";
      $("#assistant-widget-history").hidden=showingChat;
      $("#assistant-widget-chat").hidden=false;
      $("#assistant-widget-back").hidden=!showingChat;
      $("#assistant-widget-chat").classList.toggle("history-chat",!showingChat);
      const state=normalizeAssistantChatState(workspace.assistantChats?.[data?.id]);
      const activeChat=state.chats.find(chat=>chat.id===state.activeChatId);
      $("#assistant-widget-title").textContent=showingChat?(activeChat?.title||"แชทใหม่"):"ปรึกษานิยาย";
    }
    function openAssistantWidgetChat(chatId) {
      selectAssistantChat(chatId);
      setAssistantWidgetView("chat");
      $("#assistant-widget-input").focus();
    }
    function renderAssistantChat() {
      const state=normalizeAssistantChatState(workspace.assistantChats?.[data?.id]);
      const projectLabel=$("#assistant-chat-project-label");
      if(projectLabel)projectLabel.textContent=data?.title?`อ้างอิงข้อมูลจาก ${data.title}`:"อ้างอิงข้อมูลจากนิยายที่เปิดอยู่";
      const activeChat=state.chats.find(chat=>chat.id===state.activeChatId);
      const activeTitle=$("#assistant-active-chat-title");
      if(activeTitle)activeTitle.textContent=activeChat?.title||"แชทใหม่";
      if($("#assistant-widget-title")&&$("#assistant-widget-history").hidden)$("#assistant-widget-title").textContent=activeChat?.title||"แชทใหม่";
      renderAssistantHistory(state);
      document.querySelectorAll("[data-assistant-chat-action]").forEach(button=>{
        button.disabled=assistantChatBusy;
      });
      document.querySelectorAll("#assistant-page-messages,#assistant-widget-messages").forEach(container=>{
        container.replaceChildren();
        if(!assistantChatMessages.length){
          if(container.id==="assistant-page-messages"){
            const welcome=document.createElement("div");
            welcome.className="assistant-empty-state";
            const mark=document.createElement("div");
            mark.className="assistant-empty-mark";
            mark.textContent="✦";
            const title=document.createElement("h2");
            title.textContent="วันนี้อยากคิดเรื่องอะไรดี?";
            const description=document.createElement("p");
            description.textContent="ฉันช่วยต่อยอดพล็อต ตัวละคร และโลกนิยายของคุณได้";
            const prompts=document.createElement("div");
            prompts.className="assistant-prompt-grid";
            [
              ["✦","ช่วยตรวจความต่อเนื่องของพล็อตในเรื่องนี้"],
              ["◇","ช่วยต่อยอดข้อมูลจากสารานุกรมของฉัน"],
              ["arrow","ช่วยคิดทางเลือกให้ฉากที่ฉันกำลังเขียน"]
            ].forEach(([icon,text])=>{
              const button=document.createElement("button");
              button.type="button";
              button.className="assistant-prompt";
              button.dataset.assistantPrompt=text;
              const promptIcon=document.createElement("span");
              if(icon==="arrow")promptIcon.innerHTML=arrowIcon("up-right");
              else promptIcon.textContent=icon;
              button.append(promptIcon,document.createTextNode(text));
              prompts.append(button);
            });
            welcome.append(mark,title,description,prompts);
            container.append(welcome);
          }else{
            const empty=document.createElement("p");
            empty.className="assistant-empty";
            empty.textContent="สวัสดีค่ะ ฉันช่วยคุณคิดและปรับพล็อต ตัวละคร โลกของเรื่อง หรือช่วยหาทางออกเมื่อติดขัดได้ ลองเล่าให้ฟังได้เลย";
            container.append(empty);
          }
        }else{
          assistantChatMessages.forEach(message=>{
            const bubble=document.createElement("div");
            bubble.className=`assistant-message ${message.role}`;
            if(message.streamId)bubble.dataset.assistantStreamId=message.streamId;
            bubble.textContent=message.content;
            container.append(bubble);
          });
        }
        container.scrollTop=container.scrollHeight;
      });
    }
    function setAssistantStatus(message) {
      ["#assistant-page-status","#assistant-widget-status"].forEach(selector=>{
        const status=$(selector);
        if(status)status.textContent=message;
      });
    }
    function visibleAssistantMessageContainers() {
      const containers=[];
      if($("#assistant").classList.contains("active"))containers.push($("#assistant-page-messages"));
      if(!$("#assistant-panel").hidden)containers.push($("#assistant-widget-messages"));
      return containers.filter(Boolean);
    }
    function isAssistantChatVisible() {
      return visibleAssistantMessageContainers().length>0;
    }
    function appendAssistantStreamText(streamId,text) {
      visibleAssistantMessageContainers().forEach(container=>{
        const bubble=container.querySelector(`[data-assistant-stream-id="${streamId}"]`);
        if(!bubble)return;
        const textNode=bubble.lastChild;
        if(textNode?.nodeType===Node.TEXT_NODE)textNode.appendData(text);
        else bubble.append(document.createTextNode(text));
        container.scrollTop=container.scrollHeight;
      });
    }
    function registerAssistantStreamMessage(projectId,chat,streamId) {
      const message=chat?.messages[chat.messages.length-1];
      if(!message||message.role!=="assistant")return null;
      message.streamId=streamId;
      if(projectId===assistantChatProjectId&&activeAssistantChat(projectId)?.id===chat.id){
        assistantChatMessages=chat.messages;
      }
      return message;
    }
    function cancelAssistantRequest() {
      if(!assistantRequestController||assistantRequestController.signal.aborted)return;
      assistantRequestCancelled=true;
      setAssistantStatus("กำลังหยุดการตอบ…");
      assistantRequestController.abort();
    }
    function selectAssistantChat(chatId) {
      if(!data||assistantChatBusy)return;
      const state=normalizeAssistantChatState(workspace.assistantChats?.[data.id]);
      const chat=state.chats.find(item=>item.id===chatId);
      if(!chat)return;
      state.activeChatId=chat.id;
      workspace.assistantChats[data.id]=state;
      assistantChatProjectId=data.id;
      assistantChatMessages=chat.messages;
      persistAssistantChatState(data.id);
      renderAssistantChat();
      setAssistantStatus("เปิดแชทแล้ว");
    }
    function createAssistantConversation() {
      if(!data||assistantChatBusy)return;
      const projectId=data.id;
      const state=normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
      const chat=makeAssistantChat();
      state.chats.push(chat);
      state.activeChatId=chat.id;
      workspace.assistantChats[projectId]=state;
      assistantChatProjectId=projectId;
      assistantChatMessages=chat.messages;
      persistAssistantChatState(projectId);
      renderAssistantChat();
      setAssistantStatus("เริ่มแชทใหม่แล้ว");
    }
    function openAssistantRename(chatId) {
      if(!data||assistantChatBusy)return;
      const state=normalizeAssistantChatState(workspace.assistantChats?.[data.id]);
      const chat=state.chats.find(item=>item.id===chatId);
      if(!chat)return;
      assistantRenameChatId=chat.id;
      $("#assistant-rename-input").value=chat.title||"";
      $("#assistant-rename-dialog").showModal();
      $("#assistant-rename-input").focus();
      $("#assistant-rename-input").select();
    }
    function closeAssistantRename() {
      assistantRenameChatId=null;
      if($("#assistant-rename-dialog").open)$("#assistant-rename-dialog").close();
    }
    $("#assistant-rename-form").addEventListener("submit",event=>{
      event.preventDefault();
      const title=$("#assistant-rename-input").value.trim();
      if(!title||!assistantRenameChatId||!data)return;
      const state=normalizeAssistantChatState(workspace.assistantChats?.[data.id]);
      const chat=state.chats.find(item=>item.id===assistantRenameChatId);
      if(!chat)return;
      chat.title=title.slice(0,80);
      workspace.assistantChats[data.id]=state;
      persistAssistantChatState(data.id);
      renderAssistantChat();
      if($("#assistant-widget-history").hidden)$("#assistant-widget-title").textContent=chat.title;
      closeAssistantRename();
    });
    $("#close-assistant-rename").addEventListener("click",closeAssistantRename);
    $("#cancel-assistant-rename").addEventListener("click",closeAssistantRename);
    $("#assistant-rename-dialog").addEventListener("close",()=>{assistantRenameChatId=null;});
    function deleteAssistantConversation(chatId=activeAssistantChat()?.id) {
      if(!data||assistantChatBusy)return;
      const projectId=data.id;
      const state=normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
      const target=state.chats.find(chat=>chat.id===chatId);
      if(!target)return;
      requestDeleteConfirmation(`ลบแชท “${target.title}” และประวัติข้อความในแชทนี้หรือไม่?`,()=>{
        const latestState=normalizeAssistantChatState(workspace.assistantChats?.[projectId]);
        latestState.chats=latestState.chats.filter(chat=>chat.id!==target.id);
        if(!latestState.chats.length)latestState.chats.push(makeAssistantChat());
        if(latestState.activeChatId===target.id){
          latestState.activeChatId=latestState.chats.reduce((latest,chat)=>!latest||chat.updatedAt>latest.updatedAt?chat:latest,null).id;
        }
        workspace.assistantChats[projectId]=latestState;
        if(data?.id===projectId){
          assistantChatProjectId=projectId;
          assistantChatMessages=activeAssistantChat(projectId)?.messages||[];
          renderAssistantChat();
          setAssistantStatus("ลบแชทแล้ว");
        }
        persistAssistantChatState(projectId);
      },"ลบแชทนี้?","ลบแชท");
    }
    $("#assistant-chat-search").addEventListener("input",()=>{
      renderAssistantHistory();
    });
    document.addEventListener("click",event=>{
      const renameChat=event.target.closest("[data-assistant-chat-rename]");
      if(renameChat){
        openAssistantRename(renameChat.dataset.assistantChatRename);
        return;
      }
      const deleteChat=event.target.closest("[data-assistant-chat-delete]");
      if(deleteChat){
        deleteAssistantConversation(deleteChat.dataset.assistantChatDelete);
        return;
      }
      const openChat=event.target.closest("[data-assistant-chat-open]");
      if(openChat){
        if(openChat.closest("#assistant-widget-history"))openAssistantWidgetChat(openChat.dataset.assistantChatOpen);
        else selectAssistantChat(openChat.dataset.assistantChatOpen);
        return;
      }
      const prompt=event.target.closest("[data-assistant-prompt]");
      if(prompt){
        const input=$("#assistant-page-input");
        input.value=prompt.dataset.assistantPrompt;
        input.dispatchEvent(new Event("input",{bubbles:true}));
        input.focus();
        return;
      }
      const action=event.target.closest("[data-assistant-chat-action]");
      if(!action)return;
      if(action.dataset.assistantChatAction==="new"){
        createAssistantConversation();
        if(action.closest("#assistant-widget"))setAssistantWidgetView("chat");
      }
      if(action.dataset.assistantChatAction==="delete")deleteAssistantConversation();
    });
    function assistantHistoryForRequest(messages=assistantChatMessages) {
      return messages.slice(-11,-1)
        .filter(message=>message&&["user","assistant"].includes(message.role)&&typeof message.content==="string")
        .map(({role,content})=>({
          role,
          content:content.length>4_000?`${content.slice(0,3_970)}\n[ตัดข้อความส่วนที่เหลือ]`:content
        }));
    }
    function makeAssistantMemories(question,chatMessages=assistantChatMessages) {
      if(!data)return {longTermMemory:"",storyMemory:"",conversationMemory:{history:[],currentTask:question}};
      const clean=value=>typeof value==="string"?value.trim():"";
      const formatSections=sections=>{
        const parts=[];
        const addSection=(label,lines)=>{
        const content=lines.map(clean).filter(Boolean).join("\n");
        if(content)parts.push(`${label}:\n${content}`);
        };
        sections(addSection);
        return parts.join("\n\n");
      };
      const longTermMemory=formatSections(addSection=>{
        addSection("ข้อมูลนิยาย",[
        `ชื่อเรื่อง: ${clean(data.title)||"ยังไม่ได้ตั้งชื่อ"}`,
        `แนวเรื่อง: ${clean(data.genre)||"ยังไม่ได้ระบุ"}`,
        `สถานะ: ${clean(data.status)||"ยังไม่ได้ระบุ"}`,
        `คำโปรย: ${clean(data.tagline)||"ไม่มีข้อมูล"}`,
        `เรื่องย่อ/แก่นเรื่อง: ${clean(data.synopsis)}`,
        `โลก: ${clean(data.world)}`,
        `ยุคสมัย: ${clean(data.era)}`,
        `สถานที่: ${clean(data.place)}`
        ]);
        const worldSections=(data.worldbuilding?.customSections||[]).map((section,index)=>{
          const entries=[
            `หมวดสารานุกรม ${index+1}: ${clean(section.title)||"ยังไม่มีชื่อ"}`,
            clean(section.content)?`ภาพรวมหมวด:\n${clean(section.content)}`:""
          ];
          (section.details||[]).forEach((detail,detailIndex)=>{
            const title=clean(detail.title);
            const content=clean(detail.content);
            if(title||content)entries.push(`บทความสารานุกรม: ${title||`บทความย่อย ${detailIndex+1}`}${content?`\nเนื้อหา:\n${content}`:""}`);
          });
          return entries.filter(Boolean).join("\n");
        }).filter(Boolean);
        addSection("สารานุกรมโลก — ข้อมูลล่าสุดจากทุกหมวดและทุกบทความ",worldSections);
        const characters=(data.characters||[]).map(person=>{
        const fields=(person.customFields||[]).map(field=>{
          const label=data.characterFieldDefinitions?.find(item=>item.id===field.fieldId)?.label||"รายละเอียด";
          return `${label}: ${clean(field.value)}`;
        }).filter(value=>!value.endsWith(": "));
        return [
          `ตัวละคร: ${clean(person.name)||"ไม่มีชื่อ"}`,
          `บทบาท: ${clean(person.role)}`,
          `กลุ่ม: ${clean(person.group)}`,
          `เพศ: ${clean(person.sex)}`,
          `รายละเอียด: ${clean(person.details)}`,
          `ปรากฏตัวครั้งแรก: ${clean(person.firstAppearance)}`,
          `หมายเหตุ: ${clean(person.notes)}`,
          `หมายเหตุและข้อมูลเพิ่มเติม: ${fields.join(" · ")}`
        ].filter(value=>!value.endsWith(": ")).join("\n");
        });
        addSection("ตัวละครทั้งหมด",characters);
        const characterMaps=(data.characterMaps||[]).map(map=>{
        const edges=(map.edges||[]).map(edge=>{
          const from=data.characters.find(person=>person.id===edge.from)?.name||"ไม่ทราบตัวละคร";
          const to=data.characters.find(person=>person.id===edge.to)?.name||"ไม่ทราบตัวละคร";
          return `${from} → ${to}${clean(edge.label)?` (${clean(edge.label)})`:""}${clean(edge.details)?`: ${clean(edge.details)}`:""}`;
        });
        return [`แผนผัง: ${clean(map.name)}`,`รายละเอียด: ${clean(map.description)}`,`ความสัมพันธ์:\n${edges.join("\n")}`].filter(value=>!value.endsWith(":\n")).join("\n");
        });
        addSection("แผนผังและความสัมพันธ์ตัวละคร",characterMaps);
        const maps=(data.maps?.items||[]).map(map=>[
          `แผนที่: ${clean(map.name)}`,
          `รายละเอียดแผนที่: ${clean(map.description)}`,
          ...(map.objects||[]).filter(item=>[item.name,item.subtitle,item.description,item.history,item.significance,item.routes,item.secrets,item.region,item.population,item.climate,item.governance].some(value=>clean(value))).map(item=>[
            `${clean(item.name)||"สถานที่ไม่มีชื่อ"} (${clean(item.type)||clean(item.kind)})`,
            `คำบรรยายสั้น: ${clean(item.subtitle)}`,
            `ภูมิภาค: ${clean(item.region)}`,
            `ประชากร: ${clean(item.population)}`,
            `ภูมิอากาศ: ${clean(item.climate)}`,
            `ผู้ปกครอง: ${clean(item.governance)}`,
            `ประวัติ: ${clean(item.history)}`,
            `ความสำคัญ: ${clean(item.significance)}`,
            `เส้นทาง: ${clean(item.routes)}`,
            `รายละเอียด: ${clean(item.description)}`,
            `ความลับ: ${clean(item.secrets)}`
          ].filter(value=>!value.endsWith(": ")).join("\n"))
        ].join("\n"));
        addSection("สถานที่และข้อมูลแผนที่",maps);
      });
      const storyMemory=formatSections(addSection=>{
      const treatment=data.treatment||{};
      addSection("ทรีตเมนต์และโครงเรื่อง",[
        `Premise: ${clean(treatment.premise)}`,
        `ธีม: ${clean(treatment.theme)}`,
        `เดิมพัน: ${clean(treatment.stakes)}`,
        `ตอนจบ: ${clean(treatment.ending)}`,
        `ฉากเปิด: ${clean(treatment.opening)}`,
        `ช่วงกลาง: ${clean(treatment.middle)}`,
        `จุดไคลแมกซ์: ${clean(treatment.climax)}`,
        `เส้นเรื่องย่อย: ${clean(treatment.subplots)}`,
        ...(treatment.episodes||[]).map((episode,index)=>[
          `ตอนทรีตเมนต์ ${index+1}: ${clean(episode.title)}`,
          `ช่วงเวลา: ${clean(episode.timeSpan)}`,
          `รายละเอียด: ${clean(episode.details)}`,
          `หมายเหตุ: ${clean(episode.notes)}`
        ].join("\n"))
      ]);
      const timelines=(treatment.timelines||[]).map(timeline=>[
        `ไทม์ไลน์: ${clean(timeline.name)}`,
        ...(timeline.events||[]).map((item,index)=>[
          `เหตุการณ์ ${index+1}: วันที่ ${clean(item.date)} · ช่วงเวลา ${clean(item.era)}`,
            `เวลา: ${clean(item.when)}`,
            `ชื่อเหตุการณ์: ${clean(item.title)}`,
            `ตัวละครที่เกี่ยวข้อง: ${clean(item.cast)}`,
            `รายละเอียด: ${clean(item.details)}`,
            `หมายเหตุ: ${clean(item.notes)}`,
            `ตอนทรีตเมนต์ที่เชื่อมโยง: ${(item.treatmentEpisodeIds||[]).map(id=>{
              const episode=(treatment.episodes||[]).find(candidate=>candidate.id===id);
              return episode?.title||id;
            }).join(", ")}`
          ].join("\n"))
      ].join("\n"));
      addSection("ไทม์ไลน์ทุกชุด",timelines);
      const chapters=(data.chapters||[]).map((chapter,index)=>[
        `ตอนที่ ${index+1}: ${clean(chapter.title)||`ตอนที่ ${index+1}`}`,
        clean(chapter.content)
      ].join("\n"));
      addSection("ต้นฉบับทุกบท (ครบทุกบทที่บันทึก)",chapters);
      const checklist=(data.checklist?.items||[]).map((item,index)=>
        `${index+1}. ${clean(item.title)}${item.done?" (เสร็จแล้ว)":""}`
      );
      addSection("เช็กลิสต์ความคืบหน้า",checklist);
      const checkins=Object.entries(data.checkins||{}).map(([date,entry])=>[
        `${date}: ตอน ${data.chapters.find(chapter=>chapter.id===entry.chapterId)?.title||"ไม่ระบุ"}`,
        `จำนวนคำ: ${clean(String(entry.words||""))}`,
        `สถานะ: ${clean(entry.mood)}`,
        `บันทึก: ${clean(entry.notes)}`
      ].join("\n"));
      addSection("บันทึกความคืบหน้ารายวัน",checkins);
      });
      return {
        longTermMemory,
        storyMemory,
        conversationMemory:{
          history:assistantHistoryForRequest(chatMessages),
          currentTask:question
        }
      };
    }
    async function readAssistantApiResponse(response) {
      const contentType=response.headers.get("content-type")||"";
      if(!contentType.toLowerCase().includes("application/json")){
        if(response.status===404||contentType.toLowerCase().includes("text/html")){
          throw new Error("เว็บไซต์นี้ไม่มี API สำหรับแชท กรุณาเผยแพร่ผ่าน Cloudflare Pages โดยให้โฟลเดอร์ functions อยู่ระดับเดียวกับ index.html (GitHub Pages ใช้ API นี้ไม่ได้)");
        }
        throw new Error(`เซิร์ฟเวอร์ API ส่งข้อมูลกลับมาในรูปแบบที่ไม่รองรับ (HTTP ${response.status})`);
      }
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||`คำขอไม่สำเร็จ (HTTP ${response.status})`);
      return result;
    }
    async function readAssistantStream(response,onText) {
      if(!response.body)throw new Error("Gemini ไม่ได้เปิดสตรีมคำตอบ กรุณาลองใหม่");
      const reader=response.body.getReader();
      const decoder=new TextDecoder();
      const dataLines=[];
      let buffer="";
      let reply="";
      const dispatch=()=>{
        if(!dataLines.length)return;
        const data=dataLines.join("\n");
        dataLines.length=0;
        if(data==="[DONE]")return;
        let chunk;
        try{
          chunk=JSON.parse(data);
        }catch(error){
          console.error("Could not parse Gemini stream event:",error);
          throw new Error("อ่านคำตอบสตรีมจาก Gemini ไม่สำเร็จ");
        }
        const text=chunk.candidates?.[0]?.content?.parts
          ?.map(part=>part.text||"")
          .join("")||"";
        if(text){
          reply+=text;
          onText(text);
        }
      };
      const processLine=line=>{
        if(line===""){
          dispatch();
        }else if(line.startsWith("data:")){
          dataLines.push(line.slice(5).replace(/^ /,""));
        }
      };
      while(true){
        const {done,value}=await reader.read();
        buffer+=decoder.decode(value||new Uint8Array(),{stream:!done});
        let newlineIndex;
        while((newlineIndex=buffer.indexOf("\n"))!==-1){
          let line=buffer.slice(0,newlineIndex);
          if(line.endsWith("\r"))line=line.slice(0,-1);
          processLine(line);
          buffer=buffer.slice(newlineIndex+1);
        }
        if(done){
          if(buffer)processLine(buffer.endsWith("\r")?buffer.slice(0,-1):buffer);
          dispatch();
          break;
        }
      }
      return reply;
    }
    function setAssistantModel(model) {
      if(!Object.hasOwn(ASSISTANT_MODEL_LABELS,model))return;
      assistantSelectedModel=model;
      document.querySelectorAll(".assistant-model-select").forEach(select=>{
        select.value=model;
      });
      try{
        localStorage.setItem(ASSISTANT_MODEL_STORAGE_KEY,model);
      }catch(error){
        console.error("Could not save assistant model preference:",error);
        setAssistantStatus("เลือกรุ่นแล้ว แต่บันทึกค่าที่เลือกในเบราว์เซอร์ไม่ได้");
      }
    }
    function initializeAssistantModelControls() {
      try{
        const savedModel=localStorage.getItem(ASSISTANT_MODEL_STORAGE_KEY);
        if(Object.hasOwn(ASSISTANT_MODEL_LABELS,savedModel))assistantSelectedModel=savedModel;
      }catch(error){
        console.error("Could not read assistant model preference:",error);
      }
      document.querySelectorAll(".assistant-model-select").forEach(select=>{
        select.value=assistantSelectedModel;
        select.addEventListener("change",()=>setAssistantModel(select.value));
      });
    }
    initializeAssistantModelControls();
    async function checkAssistantConnection() {
      try{
        const response=await fetch("/api/health",{headers:{Accept:"application/json"}});
        const result=await readAssistantApiResponse(response);
        const status=result.configured
          ?"พร้อมคุย"
          :"ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Cloudflare Pages";
        $("#assistant-connection-label").textContent=status;
        setAssistantStatus(status);
      }catch(error){
        $("#assistant-connection-label").textContent="ยังไม่เชื่อมต่อ";
        console.error("Could not check assistant connection:",error);
        setAssistantStatus(error.message||"เชื่อมต่อผู้ช่วยไม่ได้ กรุณาลองใหม่ภายหลัง");
      }
    }
    async function sendAssistantMessage(input) {
      const question=input.value.trim();
      if(!question||assistantChatBusy||!data)return;
      const requestedProjectId=data.id;
      try{
        await ensureActiveProjectSections(requestedProjectId,Object.keys(PROJECT_SECTIONS));
      }catch(error){
        console.error("Could not load novel context for the assistant:",error);
        setAssistantStatus(`โหลดข้อมูลนิยายไม่สำเร็จ: ${error.message||"กรุณาลองใหม่"}`);
        return;
      }
      if(data?.id!==requestedProjectId)return;
      loadAssistantChat();
      const projectId=requestedProjectId;
      let chat=activeAssistantChat(projectId);
      const startsFromHistory=input.id==="assistant-widget-input"&&!$("#assistant-widget-history").hidden;
      if(startsFromHistory||!chat){
        createAssistantConversation();
        chat=activeAssistantChat(projectId);
        if(input.id==="assistant-widget-input")setAssistantWidgetView("chat");
      }
      if(!chat)return;
      chat.messages.push({role:"user",content:question});
      if(chat.title==="แชทใหม่"){
        chat.title=`${question.slice(0,36)}${question.length>36?"…":""}`;
      }
      saveAssistantChat(projectId,chat);
      let requestChat=activeAssistantChat(projectId);
      const memories=makeAssistantMemories(question,requestChat?.messages||[]);
      renderAssistantChat();
      document.querySelectorAll("#assistant-page-input,#assistant-widget-input").forEach(field=>{
        field.value="";
        field.style.height="";
      });
      assistantChatBusy=true;
      assistantRequestController=new AbortController();
      assistantRequestCancelled=false;
      document.querySelectorAll(".assistant-compose button").forEach(button=>button.disabled=true);
      document.querySelectorAll(".assistant-model-select").forEach(select=>select.disabled=true);
      document.querySelectorAll("[data-assistant-stop]").forEach(button=>button.hidden=false);
      renderAssistantChat();
      setAssistantStatus(`กำลังอ่านข้อมูลนิยายด้วย ${ASSISTANT_MODEL_LABELS[assistantSelectedModel]}…`);
      let assistantReplyMessage=null;
      const assistantStreamId=`assistant-stream-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      let pendingAssistantStreamText="";
      let assistantStreamRenderFrame=0;
      try{
        const response=await fetch("/api/chat",{
          method:"POST",
          headers:{"Content-Type":"application/json","Accept":"application/json"},
          body:JSON.stringify({
            message:question,
            memories,
            model:assistantSelectedModel
          }),
          signal:assistantRequestController.signal
        });
        const contentType=response.headers.get("content-type")||"";
        if(contentType.toLowerCase().includes("text/event-stream")){
          assistantReplyMessage={role:"assistant",content:"",streamId:assistantStreamId};
          requestChat.messages.push(assistantReplyMessage);
          saveAssistantChat(projectId,requestChat);
          requestChat=activeAssistantChat(projectId);
          if(!requestChat)throw new Error("ไม่พบแชทที่กำลังตอบ กรุณาลองส่งข้อความอีกครั้ง");
          assistantReplyMessage=registerAssistantStreamMessage(projectId,requestChat,assistantStreamId);
          if(!assistantReplyMessage){
            throw new Error("บันทึกข้อความคำตอบไม่สำเร็จ กรุณาลองส่งข้อความอีกครั้ง");
          }
          if(isAssistantChatVisible())renderAssistantChat();
          const reply=await readAssistantStream(response,text=>{
            assistantReplyMessage.content+=text;
            if(isAssistantChatVisible()){
              pendingAssistantStreamText+=text;
              if(!assistantStreamRenderFrame){
                assistantStreamRenderFrame=requestAnimationFrame(()=>{
                  assistantStreamRenderFrame=0;
                  const pendingText=pendingAssistantStreamText;
                  pendingAssistantStreamText="";
                  if(pendingText)appendAssistantStreamText(assistantStreamId,pendingText);
                });
              }
            }
          });
          if(!reply.trim())throw new Error("ผู้ช่วย AI ไม่ได้ส่งคำตอบกลับมา กรุณาลองใหม่");
          assistantReplyMessage.content=reply.trim();
          delete assistantReplyMessage.streamId;
        }else{
          const result=await readAssistantApiResponse(response);
          if(typeof result.reply!=="string"||!result.reply.trim())throw new Error("ผู้ช่วย AI ไม่ได้ส่งคำตอบกลับมา กรุณาลองใหม่");
          assistantReplyMessage={role:"assistant",content:result.reply.trim()};
          requestChat.messages.push(assistantReplyMessage);
        }
        saveAssistantChat(projectId,requestChat);
        if(data?.id===projectId&&activeAssistantChat(projectId)?.id===requestChat?.id){
          if(isAssistantChatVisible())renderAssistantChat();
          setAssistantStatus("พร้อมช่วยคิดเรื่องนิยาย");
        }
      }catch(error){
        if(assistantRequestCancelled){
          if(assistantReplyMessage){
            delete assistantReplyMessage.streamId;
            if(!assistantReplyMessage.content.trim()){
              requestChat.messages=requestChat.messages.filter(message=>message!==assistantReplyMessage);
            }
            saveAssistantChat(projectId,requestChat);
            if(isAssistantChatVisible())renderAssistantChat();
          }
          setAssistantStatus("หยุดการตอบแล้ว");
          return;
        }
        console.error("Could not send assistant message:",error);
        if(assistantReplyMessage){
          delete assistantReplyMessage.streamId;
          if(!assistantReplyMessage.content.trim()){
            requestChat.messages=requestChat.messages.filter(message=>message!==assistantReplyMessage);
          }
          saveAssistantChat(projectId,requestChat);
          if(isAssistantChatVisible())renderAssistantChat();
        }
        if(data?.id===projectId&&activeAssistantChat(projectId)?.id===requestChat?.id){
          setAssistantStatus(error.message||"ส่งข้อความไม่สำเร็จ กรุณาลองใหม่");
        }
      }finally{
        if(assistantStreamRenderFrame)cancelAnimationFrame(assistantStreamRenderFrame);
        assistantStreamRenderFrame=0;
        pendingAssistantStreamText="";
        assistantChatBusy=false;
        assistantRequestController=null;
        assistantRequestCancelled=false;
        document.querySelectorAll(".assistant-compose button").forEach(button=>button.disabled=false);
        document.querySelectorAll(".assistant-model-select").forEach(select=>select.disabled=false);
        document.querySelectorAll("[data-assistant-stop]").forEach(button=>button.hidden=true);
        if(isAssistantChatVisible())renderAssistantChat();
      }
    }
    $("#assistant-page-form").addEventListener("submit",event=>{
      event.preventDefault();
      sendAssistantMessage($("#assistant-page-input"));
    });
    $("#assistant-widget-form").addEventListener("submit",event=>{
      event.preventDefault();
      sendAssistantMessage($("#assistant-widget-input"));
    });
    document.querySelectorAll("#assistant-page-input,#assistant-widget-input").forEach(input=>{
      input.addEventListener("input",()=>{
        input.style.height="auto";
        input.style.height=`${Math.min(input.scrollHeight,160)}px`;
      });
      input.addEventListener("keydown",event=>{
        if(event.key!=="Enter"||event.shiftKey||event.isComposing)return;
        event.preventDefault();
        input.form?.requestSubmit();
      });
    });
    document.querySelectorAll("[data-assistant-stop]").forEach(button=>{
      button.addEventListener("click",cancelAssistantRequest);
    });
    checkAssistantConnection();
    $("#assistant-launcher").addEventListener("click",()=>{
      const panel=$("#assistant-panel");
      const opening=panel.hidden;
      panel.hidden=!opening;
      $("#assistant-launcher").setAttribute("aria-expanded",String(opening));
      if(opening){
        loadAssistantChat();
        renderAssistantChat();
        setAssistantWidgetView("history");
      }
    });
    $("#assistant-widget-back").addEventListener("click",()=>{
      renderAssistantChat();
      setAssistantWidgetView("history");
    });
    $("#assistant-close").addEventListener("click",()=>{
      $("#assistant-panel").hidden=true;
      $("#assistant-launcher").setAttribute("aria-expanded","false");
    });
    document.addEventListener("pointerdown",event=>{
      const widget=$("#assistant-widget");
      if(event.target.closest("dialog"))return;
      if(!widget.hidden&&!widget.contains(event.target)){
        $("#assistant-panel").hidden=true;
        $("#assistant-launcher").setAttribute("aria-expanded","false");
      }
    });
    const CUSTOM_SELECT_CLASSES=["map-select","group-filter","timeline-select","checkin-project-select","treatment-link-select","character-custom-select","first-appearance-select"];
    function closeCustomSelect(control) {
      if(!control)return;
      control.classList.remove("open");
      const trigger=control.querySelector(".custom-select-trigger");
      const menu=control.querySelector(".custom-select-menu");
      trigger?.setAttribute("aria-expanded","false");
      menu?.classList.remove("open");
    }
    function syncCustomSelect(select) {
      const control=select.closest(".custom-select-control");
      if(!control)return;
      const trigger=control.querySelector(".custom-select-trigger");
      const menu=control.querySelector(".custom-select-menu");
      const selected=select.options[select.selectedIndex];
      const label=control.querySelector(".custom-select-trigger-label");
      label.textContent=selected?.textContent.trim()||"เลือก…";
      trigger.disabled=select.disabled||select.options.length===0;
      trigger.setAttribute("aria-disabled",String(trigger.disabled));
      trigger.setAttribute("aria-label",select.getAttribute("aria-label")||selected?.textContent.trim()||"เลือกตัวเลือก");
      trigger.title=selected?.textContent.trim()||"";
      control.hidden=select.hidden;
      [...menu.children].forEach((optionButton,index)=>{
        optionButton.setAttribute("aria-selected",String(index===select.selectedIndex));
        optionButton.disabled=Boolean(select.options[index]?.disabled);
      });
    }
    function refreshCustomSelect(select) {
      if(!(select instanceof HTMLSelectElement))return;
      let control=select.closest(".custom-select-control");
      if(!control){
        control=document.createElement("div");
        control.className=`custom-select-control ${CUSTOM_SELECT_CLASSES.filter(className=>select.classList.contains(className)).map(className=>`custom-select-${className}`).join(" ")}`;
        select.before(control);
        control.append(select);
        select.classList.add("custom-select-native");
        const trigger=document.createElement("button");
        trigger.type="button";
        trigger.className="custom-select-trigger";
        trigger.setAttribute("aria-haspopup","listbox");
        trigger.setAttribute("aria-expanded","false");
        trigger.setAttribute("role","combobox");
        const label=document.createElement("span");
        label.className="custom-select-trigger-label";
        const arrow=document.createElement("span");
        arrow.className="custom-select-trigger-arrow";
        arrow.setAttribute("aria-hidden","true");
        arrow.innerHTML=arrowIcon();
        trigger.append(label,arrow);
        const menu=document.createElement("div");
        menu.className="custom-select-menu";
        menu.setAttribute("role","listbox");
        menu.id=`${select.id||"select"}-custom-options`;
        trigger.setAttribute("aria-controls",menu.id);
        control.append(trigger,menu);
        const selectId=select.id;
        if(selectId){
          trigger.id=`${selectId}-custom-trigger`;
          document.querySelectorAll(`label[for="${CSS.escape(selectId)}"]`).forEach(labelElement=>labelElement.htmlFor=trigger.id);
        }
        select.addEventListener("change",()=>syncCustomSelect(select));
        control.addEventListener("click",event=>{
          const optionButton=event.target.closest(".custom-select-option");
          if(optionButton){
            const option=select.options[Number(optionButton.dataset.optionIndex)];
            if(!option||option.disabled)return;
            select.value=option.value;
            closeCustomSelect(control);
            syncCustomSelect(select);
            select.dispatchEvent(new Event("change",{bubbles:true}));
            trigger.focus();
            return;
          }
          if(!event.target.closest(".custom-select-trigger"))return;
          const opening=!control.classList.contains("open");
          document.querySelectorAll(".custom-select-control.open").forEach(closeCustomSelect);
          if(opening){
            control.classList.add("open");
            menu.classList.add("open");
            trigger.setAttribute("aria-expanded","true");
          }
        });
        control.addEventListener("keydown",event=>{
          const optionButton=event.target.closest(".custom-select-option");
          if(optionButton){
            const options=[...menu.querySelectorAll(".custom-select-option:not(:disabled)")];
            const index=options.indexOf(optionButton);
            if(event.key==="ArrowDown"){
              event.preventDefault();
              options[index+1]?.focus();
            }else if(event.key==="ArrowUp"){
              event.preventDefault();
              if(index>0)options[index-1].focus();
              else trigger.focus();
            }else if(event.key==="Home"){
              event.preventDefault();
              options[0]?.focus();
            }else if(event.key==="End"){
              event.preventDefault();
              options[options.length-1]?.focus();
            }else if(event.key==="Escape"){
              event.preventDefault();
              closeCustomSelect(control);
              trigger.focus();
            }else if(event.key==="Enter"||event.key===" "){
              event.preventDefault();
              optionButton.click();
            }
            return;
          }
          if(event.target!==trigger)return;
          if(event.key==="ArrowDown"||event.key==="ArrowUp"||event.key==="Enter"||event.key===" "){
            event.preventDefault();
            if(!control.classList.contains("open"))trigger.click();
          }else if(event.key==="Escape"){
            closeCustomSelect(control);
          }
        });
      }
      const menu=control.querySelector(".custom-select-menu");
      menu.innerHTML="";
      [...select.options].forEach((option,index)=>{
        if(option.hidden)return;
        const button=document.createElement("button");
        button.type="button";
        button.className="custom-select-option";
        button.setAttribute("role","option");
        button.setAttribute("aria-selected",String(index===select.selectedIndex));
        button.dataset.optionIndex=String(index);
        button.textContent=option.textContent.trim();
        button.disabled=option.disabled;
        menu.append(button);
      });
      if(!menu.children.length){
        const empty=document.createElement("div");
        empty.className="custom-select-option-empty";
        empty.textContent="ไม่มีตัวเลือก";
        menu.append(empty);
      }
      syncCustomSelect(select);
    }
    function refreshAllCustomSelects(root=document) {
      root.querySelectorAll("select").forEach(refreshCustomSelect);
    }
    document.addEventListener("click",event=>{
      if(event.target.closest(".custom-select-control"))return;
      document.querySelectorAll(".custom-select-control.open").forEach(closeCustomSelect);
    });
    const customSelectObserver=new MutationObserver(records=>{
      const selects=new Set();
      records.forEach(record=>{
        const target=record.target instanceof HTMLSelectElement?record.target:record.target.closest?.("select");
        if(target)selects.add(target);
        record.addedNodes.forEach(node=>{
          if(!(node instanceof Element))return;
          if(node.matches("select"))selects.add(node);
          node.querySelectorAll("select").forEach(select=>selects.add(select));
        });
      });
      selects.forEach(refreshCustomSelect);
    });
    customSelectObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","disabled"]});
    function workspaceSnapshot() {
      return {
        projects:workspace.projects.map(source=>{
          const project={...source};
          ["storageSchema","sectionVersions","characterCount","checklistStatus","chapterIndex"].forEach(key=>delete project[key]);
          return project;
        }),
        activeProjectId:workspace.activeProjectId,
        assistantChats:sanitizeAssistantChats(workspace.assistantChats)
      };
    }
    function normalizeProjectRecords(projects) {
      if(projects===null||projects===undefined)return [];
      let records;
      if(Array.isArray(projects)){
        records=Array.from(projects);
      }else if(projects&&typeof projects==="object"){
        records=Object.entries(projects).map(([key,project])=>{
          if(!project||typeof project!=="object"||Array.isArray(project))return project;
          if(typeof project.id==="string")return project;
          return /^\d+$/.test(key)?project:{...project,id:key};
        });
      }else{
        throw new Error("รายการนิยายบนคลาวด์มีรูปแบบไม่ถูกต้อง");
      }
      if(records.some(project=>!project||typeof project!=="object"||typeof project.id!=="string")){
        throw new Error("รายการนิยายบนคลาวด์มีรหัสเรื่องไม่ถูกต้อง");
      }
      return records;
    }
    function normalizeCloudWorkspace(value) {
      if(!value||typeof value!=="object"||Array.isArray(value)){
        throw new Error("ข้อมูลบนคลาวด์มีรูปแบบไม่ถูกต้อง");
      }
      const sourceProjects=normalizeProjectRecords(value.projects);
      const projects=value.schemaVersion===2
        ?sourceProjects.map(summarizeProject)
        :sourceProjects.map(normalizeNovel);
      const rawChats=value.assistantChats;
      const chatRecords=Array.isArray(rawChats)?rawChats
        : rawChats&&typeof rawChats==="object"&&!Array.isArray(rawChats)&&Object.values(rawChats).every(entry=>entry&&typeof entry.projectId==="string")
          ? Object.values(rawChats)
          : null;
      const assistantChats=chatRecords
        ? Object.fromEntries(chatRecords.filter(entry=>typeof entry.projectId==="string").map(entry=>[entry.projectId,normalizeAssistantChatState(Array.isArray(entry.chats)?entry:entry.messages)]))
        : sanitizeAssistantChats(value.assistantChats);
      return {
        schemaVersion:2,
        projects,
        activeProjectId:projects.some(project=>project.id===value.activeProjectId)?value.activeProjectId:null,
        assistantChats
      };
    }
    function normalizeWorkspaceIndex(value) {
      if(!value||typeof value!=="object"||Array.isArray(value)||value.schemaVersion!==2){
        throw new Error("ดัชนีข้อมูลบนคลาวด์มีรูปแบบไม่ถูกต้อง");
      }
      const projects=normalizeProjectRecords(value.projects).map(summarizeProject);
      return {
        schemaVersion:2,
        projects,
        activeProjectId:projects.some(project=>project.id===value.activeProjectId)?value.activeProjectId:null,
        assistantChats:sanitizeAssistantChats(value.assistantChats)
      };
    }
    function cloudWorkspacePayload(value) {
      return {
        ...value,
        assistantChats:Object.entries(sanitizeAssistantChats(value.assistantChats)).map(([projectId,state])=>({projectId,...state}))
      };
    }
    function cloneWorkspaceSnapshot(value) {
      return JSON.parse(JSON.stringify(value));
    }
    function mergeConcurrentWorkspaces(base, local, remote) {
      const baseProjects=new Map((base?.projects||[]).map(project=>[project.id,project]));
      const localProjects=new Map(local.projects.map(project=>[project.id,project]));
      const remoteProjects=new Map(remote.projects.map(project=>[project.id,project]));
      const projectIds=new Set([...localProjects.keys(),...remoteProjects.keys(),...baseProjects.keys()]);
      const mergedProjects=[];
      const conflictCopies=[];
      let conflicts=0;
      projectIds.forEach(id=>{
        const baseProject=baseProjects.get(id)||null;
        const localProject=localProjects.get(id)||null;
        const remoteProject=remoteProjects.get(id)||null;
        const localChanged=JSON.stringify(localProject)!==JSON.stringify(baseProject);
        const remoteChanged=JSON.stringify(remoteProject)!==JSON.stringify(baseProject);
        if(!localChanged&&!remoteChanged){
          if(baseProject)mergedProjects.push(baseProject);
          return;
        }
        const baseVersions=baseProject?.sectionVersions||{};
        const localVersions=localProject?.sectionVersions||{};
        const remoteVersions=remoteProject?.sectionVersions||{};
        const localChangedSections=new Set(Object.keys(PROJECT_SECTIONS).filter(section=>
          Number(localVersions[section]||0)!==Number(baseVersions[section]||0)
        ));
        const remoteChangedSections=new Set(Object.keys(PROJECT_SECTIONS).filter(section=>
          Number(remoteVersions[section]||0)!==Number(baseVersions[section]||0)
        ));
        const sameSectionChangedOnBoth=[...localChangedSections].some(section=>remoteChangedSections.has(section));
        const fields=new Set([
          ...Object.keys(baseProject||{}),
          ...Object.keys(localProject||{}),
          ...Object.keys(remoteProject||{})
        ]);
        fields.delete("sectionVersions");
        const conflictingFields=[...fields].some(field=>
          JSON.stringify(localProject?.[field])!==JSON.stringify(baseProject?.[field])&&
          JSON.stringify(remoteProject?.[field])!==JSON.stringify(baseProject?.[field])&&
          JSON.stringify(localProject?.[field])!==JSON.stringify(remoteProject?.[field])
        );
        if(localChanged&&remoteChanged&&JSON.stringify(localProject)!==JSON.stringify(remoteProject)&&
          (sameSectionChangedOnBoth||conflictingFields)){
          if(localProject)mergedProjects.push(localProject);
          if(remoteProject){
            const copyId=`${id}-copy-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
            mergedProjects.push({...remoteProject,id:copyId,title:`${remoteProject.title||"นิยายไม่มีชื่อ"} (สำเนาจากอุปกรณ์อื่น)`});
            if(remote.assistantChats?.[id])remote.assistantChats[copyId]=remote.assistantChats[id];
            conflictCopies.push({sourceId:id,targetId:copyId});
          }
          conflicts++;
          return;
        }
        if(!localChanged&&!remoteChanged)return;
        if(!localProject||!remoteProject){
          const chosen=localChanged?localProject:remoteProject;
          if(chosen)mergedProjects.push(chosen);
          return;
        }
        const mergedProject={};
        fields.forEach(field=>{
          if(field==="sectionVersions")return;
          const baseValue=baseProject?.[field];
          const localValue=localProject[field];
          const remoteValue=remoteProject[field];
          const localFieldChanged=JSON.stringify(localValue)!==JSON.stringify(baseValue);
          const remoteFieldChanged=JSON.stringify(remoteValue)!==JSON.stringify(baseValue);
          const chosenValue=localFieldChanged?localValue:remoteFieldChanged?remoteValue:baseValue;
          if(chosenValue!==undefined)mergedProject[field]=chosenValue;
        });
        mergedProject.sectionVersions={...baseVersions,...remoteVersions,...localVersions};
        remoteChangedSections.forEach(section=>{
          if(!localChangedSections.has(section))mergedProject.sectionVersions[section]=remoteVersions[section];
        });
        mergedProjects.push(mergedProject);
      });
      const baseActiveId=base?.activeProjectId||null;
      const activeProjectId=local.activeProjectId!==baseActiveId?local.activeProjectId:remote.activeProjectId;
      const baseChats=base?.assistantChats||{};
      const localChats=local.assistantChats||{};
      const remoteChats=remote.assistantChats||{};
      const assistantChats={};
      new Set([...Object.keys(baseChats),...Object.keys(localChats),...Object.keys(remoteChats)]).forEach(projectId=>{
        const baseState=normalizeAssistantChatState(baseChats[projectId]);
        const localState=normalizeAssistantChatState(localChats[projectId]);
        const remoteState=normalizeAssistantChatState(remoteChats[projectId]);
        const baseById=new Map(baseState.chats.map(chat=>[chat.id,chat]));
        const localById=new Map(localState.chats.map(chat=>[chat.id,chat]));
        const remoteById=new Map(remoteState.chats.map(chat=>[chat.id,chat]));
        const chats=[];
        new Set([...baseById.keys(),...localById.keys(),...remoteById.keys()]).forEach(chatId=>{
          const baseChat=baseById.get(chatId)||null;
          const localChat=localById.get(chatId)||null;
          const remoteChat=remoteById.get(chatId)||null;
          const localChanged=JSON.stringify(localChat)!==JSON.stringify(baseChat);
          const remoteChanged=JSON.stringify(remoteChat)!==JSON.stringify(baseChat);
          const chosen=localChanged?localChat:remoteChat;
          if(chosen)chats.push(chosen);
        });
        const localActiveChanged=localState.activeChatId!==baseState.activeChatId;
        const activeCandidate=localActiveChanged?localState.activeChatId:remoteState.activeChatId;
        const activeChatId=chats.some(chat=>chat.id===activeCandidate)
          ?activeCandidate
          :chats.reduce((latest,chat)=>!latest||chat.updatedAt>latest.updatedAt?chat:latest,null)?.id||null;
        if(chats.length||baseChats[projectId]||localChats[projectId]||remoteChats[projectId]){
          assistantChats[projectId]={activeChatId,chats};
        }
      });
      return {
        workspace:{projects:mergedProjects,activeProjectId,assistantChats},
        conflicts,
        conflictCopies
      };
    }
    function cacheWorkspaceLocally() {
      try{
        const snapshot=workspaceSnapshot();
        const cacheKey=authenticatedUser?ACCOUNT_CACHE_PREFIX+authenticatedUser.uid:STORAGE_KEY;
        localStorage.setItem(cacheKey,JSON.stringify(snapshot));
        if(!workspace.projects.some(project=>project.storageSchema===2&&!hasLegacyProjectContent(project))){
          localStorage.removeItem(PROJECT_INDEX_KEY);
        }
      }catch(error){
        console.error("Could not cache novel workspace locally:",error);
        $("#save-label").textContent="ซิงก์คลาวด์แล้ว แต่บันทึกในเครื่องไม่สำเร็จ";
      }
    }
    function applyCloudWorkspace(value) {
      const page=document.querySelector(".page.active")?.id||"library";
      const currentProjectId=data?.id||null;
      const cloudWorkspace=normalizeMonolithicWorkspace(value);
      workspace.projects=cloudWorkspace.projects;
      workspace.activeProjectId=cloudWorkspace.activeProjectId;
      workspace.assistantChats=cloudWorkspace.assistantChats;
      const retainedProject=workspace.projects.find(project=>project.id===currentProjectId);
      if(retainedProject&&data){
        Object.keys(data).forEach(key=>delete data[key]);
        Object.assign(data,retainedProject);
        workspace.projects[workspace.projects.indexOf(retainedProject)]=data;
      }else if(page!=="library"&&workspace.activeProjectId){
        const activeSummary=workspace.projects.find(project=>project.id===workspace.activeProjectId);
        data=activeSummary?normalizeNovel(activeSummary):null;
        const activeIndex=data?workspace.projects.findIndex(project=>project.id===data.id):-1;
        if(activeIndex>=0)workspace.projects[activeIndex]=data;
      }else{
        data=null;
      }
      assistantChatProjectId=null;
      cacheWorkspaceLocally();
      showPage(page);
    }
    function invalidateUpdatedProjectSections(previous,next) {
      const previousProjects=new Map((previous?.projects||[]).map(project=>[project.id,project]));
      (next?.projects||[]).forEach(project=>{
        const old=previousProjects.get(project.id);
        if(!old)return;
        Object.keys(PROJECT_SECTIONS).forEach(section=>{
          const previousRevision=Number(old.sectionVersions?.[section]||0);
          const nextRevision=Number(project.sectionVersions?.[section]||0);
          if(nextRevision<=previousRevision)return;
          if(data?.id===project.id)loadedSectionsFor(project.id).delete(section);
          if(section==="checkins")checkinProjectCache.delete(project.id);
          projectSectionCache.delete(projectSectionKey(project.id,section,authenticatedUser?.uid||"local"));
        });
      });
    }
    function updateAuthGate(message,{error=false,allowSignin=false,allowRetry=false,allowSignout=false,showSetup=false}={}) {
      $("#auth-message").textContent=message;
      $("#auth-message").toggleAttribute("role",error);
      if(error)$("#auth-message").setAttribute("role","alert");
      $("#google-signin").hidden=!allowSignin;
      $("#google-signin").disabled=!allowSignin;
      $("#auth-retry").hidden=!allowRetry;
      $("#auth-signout").hidden=!allowSignout;
      $("#auth-setup-hint").hidden=!showSetup;
      $("#auth-gate").hidden=false;
    }
    function reportCloudError(error) {
      console.error("Could not sync Fable workspace:",error);
      const message=error?.code==="PERMISSION_DENIED"
        ? "เข้าใช้ฐานข้อมูลไม่ได้ กรุณาตรวจสอบว่าเปิด Realtime Database และเผยแพร่ database.rules.json แล้ว"
        : `ซิงก์ข้อมูลไม่สำเร็จ: ${error?.message||"กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง"}`;
      if(authenticatedUser){
        $("#save-label").textContent="ซิงก์ไม่สำเร็จ";
        updateAuthGate(message,{error:true,allowRetry:true,allowSignout:true});
      }else{
        updateAuthGate(message,{error:true,allowSignin:true});
      }
    }
    function applyCurrentWorkspaceSnapshot() {
      const snapshot=workspaceSnapshot();
      cacheWorkspaceLocally();
      return snapshot;
    }
    function workspaceRootReference(user) {
      return firebaseDatabaseApi.ref(firebaseDatabase,`users/${user.uid}/workspace`);
    }
    async function readWorkspaceSectionForMigration(project,section,sourceOwner) {
      if(project.storageSchema!==2)return normalizeProjectSection(project,section,project);
      const localRecord=window.indexedDB
        ?await readLocalProjectSection(project.id,section,sourceOwner)
        :null;
      if(localRecord)return localRecord.value;
      const legacy=pendingLegacyProjectPayloads.get(legacyProjectKey(project.id,sourceOwner));
      if(legacy){
        const values=Object.fromEntries((PROJECT_SECTIONS[section]||[])
          .filter(key=>Object.prototype.hasOwnProperty.call(legacy,key))
          .map(key=>[key,legacy[key]]));
        return normalizeProjectSection(project,section,values);
      }
      if(sourceOwner!=="local"){
        const localLegacy=pendingLegacyProjectPayloads.get(legacyProjectKey(project.id));
        if(localLegacy){
          const values=Object.fromEntries((PROJECT_SECTIONS[section]||[])
            .filter(key=>Object.prototype.hasOwnProperty.call(localLegacy,key))
            .map(key=>[key,localLegacy[key]]));
          return normalizeProjectSection(project,section,values);
        }
      }
      if(data?.id===project.id&&loadedSectionsFor(project.id,sourceOwner).has(section)){
        return projectSectionPayload(data,section);
      }
      const localFallback=sourceOwner!=="local"&&window.indexedDB
        ?await readLocalProjectSection(project.id,section,"local")
        :null;
      if(localFallback)return localFallback.value;
      return normalizeProjectSection(project,section,{});
    }
    async function publishWorkspaceToCloud(user,sourceWorkspace,sourceOwner) {
      const normalized=sourceWorkspace.schemaVersion===2
        ?normalizeWorkspaceIndex(sourceWorkspace)
        :normalizeCloudWorkspace(sourceWorkspace);
      const sourceProjects=new Map(sourceWorkspace.projects.map(project=>[project.id,project]));
      const projects=[];
      for(const summary of normalized.projects){
        const source=sourceProjects.get(summary.id)||summary;
        const project=summarizeProject(source);
        const sectionVersions={...project.sectionVersions};
        for(const section of Object.keys(PROJECT_SECTIONS)){
          const value=await readWorkspaceSectionForMigration(source,section,sourceOwner);
          const revision=Math.max(1,Number(sectionVersions[section]||0));
          await firebaseDatabaseApi.set(projectSectionReference(user,project.id,section),value);
          await writeLocalProjectSection(project.id,section,value,user.uid,revision);
          sectionVersions[section]=revision;
        }
        projects.push({...project,sectionVersions});
      }
      const index={
        schemaVersion:2,
        projects,
        activeProjectId:normalized.activeProjectId,
        assistantChats:normalized.assistantChats
      };
      await firebaseDatabaseApi.set(workspaceIndexReference(user),index);
      return normalizeWorkspaceIndex(index);
    }
    async function materializeSplitProject(user,summary) {
      const project=normalizeNovel(summary);
      const sections=await Promise.all(Object.keys(PROJECT_SECTIONS).map(async section=>{
        const remoteRevision=Number(summary.sectionVersions?.[section]||0);
        const localRecord=window.indexedDB
          ?await readLocalProjectSection(project.id,section,user.uid)
          :null;
        if(localRecord&&Number(localRecord.revision||0)>remoteRevision){
          return localRecord.value;
        }
        const snapshot=await firebaseDatabaseApi.get(projectSectionReference(user,project.id,section));
        if(snapshot.exists())return normalizeProjectSection(summary,section,snapshot.val());
        if(localRecord)return localRecord.value;
        const legacy=pendingLegacyProjectPayloads.get(legacyProjectKey(project.id,user.uid))||
          pendingLegacyProjectPayloads.get(legacyProjectKey(project.id,"local"));
        if(legacy){
          const value=Object.fromEntries((PROJECT_SECTIONS[section]||[])
            .filter(key=>Object.prototype.hasOwnProperty.call(legacy,key))
            .map(key=>[key,legacy[key]]));
          return normalizeProjectSection(summary,section,value);
        }
        if(remoteRevision>0){
          throw new Error(`ไม่พบข้อมูลส่วน ${section} ของนิยาย “${summary.title||"นิยายไม่มีชื่อ"}” จึงยังไม่เขียนทับข้อมูลคลาวด์`);
        }
        return {};
      }));
      Object.assign(project,...sections);
      ["storageSchema","sectionVersions","characterCount","checklistStatus","chapterIndex"].forEach(key=>delete project[key]);
      return normalizeNovel(project);
    }
    async function materializeCachedProject(user,source) {
      if(source.storageSchema!==2||hasLegacyProjectContent(source))return normalizeNovel(source);
      const project=normalizeNovel(source);
      for(const section of Object.keys(PROJECT_SECTIONS)){
        Object.assign(project,await readWorkspaceSectionForMigration(source,section,user.uid));
      }
      ["storageSchema","sectionVersions","characterCount","checklistStatus","chapterIndex"].forEach(key=>delete project[key]);
      return normalizeNovel(project);
    }
    async function materializeCachedWorkspace(user,cached) {
      const splitCache=cached.schemaVersion===2&&normalizeProjectRecords(cached.projects)
        .some(project=>project.storageSchema===2&&!hasLegacyProjectContent(project));
      const workspaceValue=splitCache?normalizeWorkspaceIndex(cached):normalizeMonolithicWorkspace(cached);
      const projects=[];
      for(const project of workspaceValue.projects){
        projects.push(await materializeCachedProject(user,project));
      }
      return {
        projects,
        activeProjectId:projects.some(project=>project.id===workspaceValue.activeProjectId)?workspaceValue.activeProjectId:null,
        assistantChats:sanitizeAssistantChats(workspaceValue.assistantChats)
      };
    }
    async function loadSignedInWorkspace(user,generation) {
      cloudProjectMetadataRecovered=false;
      const rootReference=workspaceRootReference(user);
      const indexSnapshot=await firebaseDatabaseApi.get(workspaceIndexReference(user));
      if(generation!==authGeneration||authenticatedUser?.uid!==user.uid)return;
      let remoteWorkspace;
      let migratedSplitWorkspace=false;
      if(indexSnapshot.exists()){
        // Older split workspaces can still need the original local recovery data.
        loadWorkspace();
        const remoteIndex=await normalizeCloudWorkspaceIndex(user,indexSnapshot.val());
        const projects=[];
        for(const summary of remoteIndex.projects){
          projects.push(await materializeSplitProject(user,summary));
        }
        const localCache=loadWorkspaceForAccount(user.uid);
        const remoteIds=new Set(projects.map(project=>project.id));
        for(const localProject of normalizeProjectRecords(localCache.projects)){
          if(!remoteIds.has(localProject.id)){
            projects.push(await materializeCachedProject(user,localProject));
          }
        }
        remoteWorkspace={
          projects,
          activeProjectId:remoteIndex.activeProjectId,
          assistantChats:remoteIndex.assistantChats
        };
        migratedSplitWorkspace=true;
      }else{
        const rootSnapshot=await firebaseDatabaseApi.get(rootReference);
        if(generation!==authGeneration||authenticatedUser?.uid!==user.uid)return;
        const rootValue=rootSnapshot.exists()?rootSnapshot.val():null;
        if(rootValue&&typeof rootValue==="object"&&!Array.isArray(rootValue)&&rootValue.projects!==undefined){
          remoteWorkspace=normalizeMonolithicWorkspace(rootValue);
        }else if(rootValue&&Object.keys(rootValue).length){
          throw new Error("พบข้อมูลคลาวด์ที่ไม่รู้จักรูปแบบ จึงยังไม่เขียนทับข้อมูลเดิม");
        }else{
          const localWorkspace=await materializeCachedWorkspace(user,loadWorkspaceForAccount(user.uid));
          remoteWorkspace=normalizeMonolithicWorkspace(localWorkspace);
          await firebaseDatabaseApi.set(rootReference,{
            projects:remoteWorkspace.projects,
            activeProjectId:remoteWorkspace.activeProjectId,
            assistantChats:remoteWorkspace.assistantChats
          });
        }
      }
      if(generation!==authGeneration||authenticatedUser?.uid!==user.uid)return;
      if(migratedSplitWorkspace){
        await firebaseDatabaseApi.set(rootReference,{
          projects:remoteWorkspace.projects,
          activeProjectId:remoteWorkspace.activeProjectId,
          assistantChats:remoteWorkspace.assistantChats
        });
      }
      if(generation!==authGeneration||authenticatedUser?.uid!==user.uid)return;
      cloudWorkspaceLoaded=true;
      applyCloudWorkspace(remoteWorkspace);
      if(!localStorage.getItem(LEGACY_CACHE_OWNER_KEY))localStorage.setItem(LEGACY_CACHE_OWNER_KEY,user.uid);
      lastCloudWorkspace=cloneWorkspaceSnapshot(remoteWorkspace);
      if(stopWorkspaceListener)stopWorkspaceListener();
      stopWorkspaceListener=firebaseDatabaseApi.onValue(rootReference,async snapshot=>{
        if(generation!==authGeneration||authenticatedUser?.uid!==user.uid||!snapshot.exists())return;
        try{
          const nextWorkspace=normalizeMonolithicWorkspace(snapshot.val());
          const localWorkspace=workspaceSnapshot();
          const remoteJson=JSON.stringify(nextWorkspace);
          if(remoteJson===JSON.stringify(lastCloudWorkspace))return;
          if(JSON.stringify(localWorkspace)!==JSON.stringify(lastCloudWorkspace)){
            await flushLocalWorkspaceChanges();
            const merged=mergeConcurrentWorkspaces(lastCloudWorkspace,localWorkspace,nextWorkspace);
            lastCloudWorkspace=cloneWorkspaceSnapshot(nextWorkspace);
            applyCloudWorkspace(merged.workspace);
            if(merged.conflicts){
              $("#save-label").textContent="พบการแก้ไขพร้อมกัน—เก็บสำเนาไว้แล้ว";
              save(0);
            }else if(JSON.stringify(merged.workspace)!==remoteJson){
              save(0);
            }
          }else{
            lastCloudWorkspace=cloneWorkspaceSnapshot(nextWorkspace);
            applyCloudWorkspace(nextWorkspace);
          }
        }catch(error){
          reportCloudError(error);
        }
      },reportCloudError);
      $("#save-label").textContent=cloudProjectMetadataRecovered
        ?"กู้คืนเนื้อหาแล้ว—กรุณาตรวจชื่อเรื่อง"
        :"ซิงก์ข้อมูลแล้ว";
      updateChapterWordDriveButton();
      document.body.classList.remove("auth-required");
      $("#auth-gate").hidden=true;
      if(document.querySelector(".page.active")?.id==="chapters")void renderChapterWordArchive();
    }
    async function handleAuthStateChange(user) {
      const generation=++authGeneration;
      if(authenticatedUser?.uid!==user?.uid){
        clearTimeout(cloudSaveTimer);
        cloudSaveTimer=null;
        cloudWorkspaceLoaded=false;
        lastCloudWorkspace=null;
        data=null;
        workspace.projects=[];
        workspace.activeProjectId=null;
        workspace.assistantChats={};
        checkinProjectCache.clear();
        driveAccessToken=null;
        driveTokenUserUid=null;
        driveFolderId=null;
        driveFolderUserUid=null;
      }
      if(stopWorkspaceListener){
        stopWorkspaceListener();
        stopWorkspaceListener=null;
      }
      authenticatedUser=user;
      updateChapterWordDriveButton();
      if(!user){
        document.body.classList.add("auth-required");
        cloudWorkspaceLoaded=false;
        lastCloudWorkspace=null;
        $("#account-name").textContent="ยังไม่ได้เข้าสู่ระบบ";
        $("#account-avatar").textContent="?";
        $("#signout-button").hidden=true;
        updateChapterWordDriveButton();
        updateAuthGate("เข้าสู่ระบบด้วย Google เพื่อซิงก์ข้อมูลนิยายข้ามอุปกรณ์",{allowSignin:true});
        return;
      }
      const accountName=user.displayName||user.email||"บัญชี Google";
      $("#account-name").textContent=user.email||accountName;
      $("#account-avatar").textContent=accountName.slice(0,1).toUpperCase();
      $("#signout-button").hidden=false;
      updateChapterWordDriveButton();
      updateAuthGate("กำลังโหลดข้อมูลของบัญชี...");
      try{
        await loadSignedInWorkspace(user,generation);
        if(generation===authGeneration&&authenticatedUser?.uid===user.uid){
          void restoreChapterWordDriveAccess(user,generation);
        }
      }catch(error){
        if(generation===authGeneration)reportCloudError(error);
      }
    }
    async function retryCloudSync() {
      if(!authenticatedUser){
        await initializeCloudSync();
        return;
      }
      if(!cloudWorkspaceLoaded){
        await handleAuthStateChange(authenticatedUser);
        return;
      }
      const user=authenticatedUser;
      try{
        const saved=await firebaseDatabaseApi.get(workspaceRootReference(user));
        if(authenticatedUser?.uid!==user.uid)return;
        if(!saved.exists()){
          await loadSignedInWorkspace(user,authGeneration);
          return;
        }
        const remoteWorkspace=normalizeMonolithicWorkspace(saved.val());
        let localWorkspace=workspaceSnapshot();
        if(JSON.stringify(localWorkspace)!==JSON.stringify(lastCloudWorkspace)){
          await flushLocalWorkspaceChanges();
          localWorkspace=workspaceSnapshot();
        }
        let workspaceToSave=remoteWorkspace;
        if(JSON.stringify(localWorkspace)!==JSON.stringify(lastCloudWorkspace)){
          const merged=mergeConcurrentWorkspaces(lastCloudWorkspace,localWorkspace,remoteWorkspace);
          workspaceToSave=merged.workspace;
          if(merged.conflicts)$("#save-label").textContent="พบการแก้ไขพร้อมกัน—เก็บสำเนาไว้แล้ว";
        }
        applyCloudWorkspace(workspaceToSave);
        if(authenticatedUser?.uid!==user.uid)return;
        lastCloudWorkspace=cloneWorkspaceSnapshot(remoteWorkspace);
        await flushPendingWorkspaceSave();
        $("#save-label").textContent="ซิงก์ข้อมูลแล้ว";
        document.body.classList.remove("auth-required");
        $("#auth-gate").hidden=true;
      }catch(error){
        reportCloudError(error);
      }
    }
    async function initializeCloudSync() {
      const config=window.FABLE_FIREBASE_CONFIG;
      const requiredConfig=["apiKey","authDomain","databaseURL","projectId","appId"];
      if(!config||requiredConfig.some(key=>typeof config[key]!=="string"||!config[key].trim()||config[key].includes("REPLACE_WITH"))){
        updateAuthGate("ตั้งค่า Firebase ก่อนเพื่อเปิด Google login และซิงก์ข้อมูล",{error:true,showSetup:true});
        return;
      }
      try{
        const [appApi,authApi,databaseApi]=await Promise.all([
          import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js"),
          import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js"),
          import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js")
        ]);
        firebaseAuthApi=authApi;
        firebaseDatabaseApi=databaseApi;
        const app=appApi.initializeApp(config);
        firebaseAuth=authApi.getAuth(app);
        firebaseDatabase=databaseApi.getDatabase(app);
        await authApi.setPersistence(firebaseAuth,authApi.browserLocalPersistence);
        const provider=new authApi.GoogleAuthProvider();
        provider.setCustomParameters({prompt:"select_account"});
        if(config.googleOAuthClientId?.trim()){
          void loadGoogleIdentityServices().catch(error=>{
            console.error("Could not load Google Identity Services:",error);
          });
        }
        $("#google-signin").addEventListener("click",async()=>{
          $("#google-signin").disabled=true;
          updateAuthGate("กำลังเปิดหน้าต่างเข้าสู่ระบบ Google...");
          try{
            await authApi.signInWithPopup(firebaseAuth,provider);
          }catch(error){
            console.error("Google sign-in failed:",error);
            updateAuthGate(error?.code==="auth/popup-blocked"
              ? "เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ กรุณาอนุญาต popup แล้วลองอีกครั้ง"
              : `เข้าสู่ระบบไม่สำเร็จ: ${error?.message||"กรุณาลองอีกครั้ง"}`,{error:true,allowSignin:true});
          }
        });
        $("#chapter-word-connect-drive").addEventListener("click",async event=>{
          const button=event.currentTarget;
          if(!authenticatedUser)return;
          button.disabled=true;
          button.textContent="กำลังเชื่อมต่อ Google Drive…";
          const user=authenticatedUser;
          try{
            const codePromise=requestChapterWordDriveAuthorizationCode();
            const authorizationCode=await codePromise;
            if(authenticatedUser?.uid!==user.uid)throw new Error("บัญชีที่เข้าสู่ระบบเปลี่ยนไป กรุณาลองใหม่");
            const tokens=await exchangeChapterWordDriveAuthorizationCode(user,authorizationCode);
            driveAccessToken=tokens.accessToken;
            driveTokenUserUid=user.uid;
            driveFolderId=null;
            driveFolderUserUid=null;
            await ensureChapterWordDriveFolder();
            $("#chapter-word-archive-status").textContent="อนุญาต Google Drive แล้ว ระบบจะต่ออายุสิทธิ์ให้อัตโนมัติเมื่อเข้าเว็บครั้งถัดไป";
            updateChapterWordDriveButton();
            await renderChapterWordArchive();
          }catch(error){
            driveAccessToken=null;
            driveTokenUserUid=null;
            driveFolderId=null;
            driveFolderUserUid=null;
            console.error("Google Drive connection failed:",error);
            $("#chapter-word-archive-status").textContent=`เชื่อมต่อ Google Drive ไม่สำเร็จ: ${error.message||"กรุณาลองอีกครั้ง"}`;
            updateChapterWordDriveButton();
          }finally{
            button.disabled=false;
          }
        });
        const signOutAccount=async()=>{
          $("#signout-button").disabled=true;
          $("#auth-signout").disabled=true;
          document.body.classList.add("auth-required");
          updateAuthGate("กำลังบันทึกข้อมูลก่อนออกจากระบบ...");
          try{
              await flushPendingWorkspaceSave();
            await cloudWriteQueue;
            await authApi.signOut(firebaseAuth);
          }catch(error){
            reportCloudError(error);
          }finally{
            $("#signout-button").disabled=false;
            $("#auth-signout").disabled=false;
          }
        };
        $("#signout-button").addEventListener("click",signOutAccount);
        $("#auth-signout").addEventListener("click",signOutAccount);
        window.addEventListener("offline",()=>{
          if(authenticatedUser)$("#save-label").textContent="ออฟไลน์—เก็บข้อมูลในเครื่อง";
        });
        window.addEventListener("online",()=>{
          if(authenticatedUser)save(0);
        });
        authApi.onAuthStateChanged(firebaseAuth,user=>{
          void handleAuthStateChange(user);
        });
      }catch(error){
        console.error("Firebase initialization failed:",error);
        updateAuthGate(`โหลดระบบ Firebase ไม่สำเร็จ: ${error?.message||"กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง"}`,{error:true,allowRetry:true,showSetup:true});
      }
    }
    async function flushLocalWorkspaceChanges() {
      cacheWorkspaceLocally();
      if(authenticatedUser)$("#save-label").textContent="บันทึกในเครื่องแล้ว—รอซิงก์คลาวด์";
      else if(data)$("#save-label").textContent="บันทึกในเครื่องแล้ว";
    }
    async function flushPendingWorkspaceSave() {
      const localSavePending=Boolean(saveTimer);
      clearTimeout(saveTimer);
      saveTimer=null;
      clearTimeout(cloudSaveTimer);
      cloudSaveTimer=null;
      if(localSavePending)await flushLocalWorkspaceChanges();
      if(authenticatedUser){
        await cloudWriteQueue;
        await queueCloudWorkspaceSave();
      }
    }
    function queueCloudWorkspaceSave() {
      const user=authenticatedUser;
      if(!user||!firebaseDatabaseApi)return Promise.resolve();
      cloudWriteQueue=cloudWriteQueue.then(async()=>{
        if(authenticatedUser?.uid!==user.uid)return;
        const snapshot=workspaceSnapshot();
        await firebaseDatabaseApi.set(workspaceRootReference(user),snapshot);
        if(authenticatedUser?.uid===user.uid){
          lastCloudWorkspace=cloneWorkspaceSnapshot(snapshot);
          $("#save-label").textContent="บันทึกบนคลาวด์แล้ว";
        }
      }).catch(error=>{
        reportCloudError(error);
      });
      return cloudWriteQueue;
    }
    function scheduleWorkspaceSave(delay=250) {
      clearTimeout(saveTimer);
      saveTimer=window.setTimeout(()=>{
        saveTimer=null;
        void flushLocalWorkspaceChanges().catch(error=>{
          console.error("Could not save split novel data locally:",error);
          $("#save-label").textContent=`บันทึกไม่สำเร็จ: ${error.message||"กรุณาตรวจสอบพื้นที่จัดเก็บ"}`;
        });
      },delay);
      if(authenticatedUser){
        clearTimeout(cloudSaveTimer);
        cloudSaveTimer=window.setTimeout(async()=>{
          cloudSaveTimer=null;
          if(saveTimer){
            clearTimeout(saveTimer);
            saveTimer=null;
            await flushLocalWorkspaceChanges();
          }
          if(!authenticatedUser)return;
          $("#save-label").textContent="กำลังซิงก์...";
          await queueCloudWorkspaceSave();
        },1000);
      }
    }
    function persistProjectSectionChange(projectId,section,value,delay=250) {
      if(!PROJECT_SECTIONS[section])throw new RangeError(`Unknown project section: ${section}`);
      const project=workspace.projects.find(item=>item.id===projectId);
      if(!project)return;
      const normalized=normalizeProjectSection(project,section,value);
      Object.assign(project,normalized);
      if(data?.id===projectId)Object.assign(data,normalized);
      scheduleWorkspaceSave(delay);
    }
    function save(delay=250) {
      if(data){
        const index=workspace.projects.findIndex(project=>project.id===data.id);
        if(index>=0)workspace.projects[index]=data;
      }
      scheduleWorkspaceSave(delay);
      $("#save-label").textContent=authenticatedUser?"กำลังบันทึกในเครื่อง...":"กำลังบันทึก…";
    }
    const deleteConfirmDialog=$("#delete-confirm-dialog");
    function requestDeleteConfirmation(message,action,title="ยืนยันการลบ",confirmLabel="ยืนยันการลบ") {
      pendingDeleteAction=action;
      $("#delete-confirm-title").textContent=title;
      $("#delete-confirm-message").textContent=message;
      $("#accept-delete-confirm").textContent=confirmLabel;
      deleteConfirmDialog.showModal();
    }
    const chapterWordDiscardDialog=$("#chapter-word-discard-dialog");
    function requestChapterWordDiscardConfirmation(action) {
      pendingChapterWordDiscardAction=action;
      chapterWordDiscardDialog.showModal();
    }
    function closeChapterWordDiscardConfirmation() {
      pendingChapterWordDiscardAction=null;
      if(chapterWordDiscardDialog.open)chapterWordDiscardDialog.close();
    }
    $("#close-chapter-word-discard").addEventListener("click",closeChapterWordDiscardConfirmation);
    $("#keep-chapter-word-edits").addEventListener("click",closeChapterWordDiscardConfirmation);
    chapterWordDiscardDialog.addEventListener("close",()=>{pendingChapterWordDiscardAction=null;});
    $("#confirm-chapter-word-discard").addEventListener("click",()=>{
      const action=pendingChapterWordDiscardAction;
      pendingChapterWordDiscardAction=null;
      chapterWordDiscardDialog.close();
      action?.();
    });
    function closeDeleteConfirmation() {
      pendingDeleteAction=null;
      if(deleteConfirmDialog.open)deleteConfirmDialog.close();
    }
    $("#close-delete-confirm").addEventListener("click",closeDeleteConfirmation);
    $("#cancel-delete-confirm").addEventListener("click",closeDeleteConfirmation);
    deleteConfirmDialog.addEventListener("close",()=>{pendingDeleteAction=null;});
    $("#accept-delete-confirm").addEventListener("click",()=>{
      const action=pendingDeleteAction;
      pendingDeleteAction=null;
      deleteConfirmDialog.close();
      action?.();
    });
    function checklistStatus(project) {
      return projectChecklistStatus(project);
    }
    function updateProgress() {
      if (!data) return;
      const items = data.checklist.items;
      const count = items.filter(item => item.done).length;
      const percent = items.length ? Math.round(count / items.length * 100) : 0;
      const current = items.find(item => item.id === data.checklist.currentId && !item.done) || items.find(item => !item.done) || null;
      if(current)data.checklist.currentId=current.id;
      if(data.status!=="เขียนจบแล้ว")data.status=checklistStatus(data);
      $("#progress-count").textContent = `${count} จาก ${items.length} รายการ`;
      $("#progress-percent").textContent = `${percent}%`;
      $("#progress-fill").style.width = `${percent}%`;
      $("#current-progress").textContent = current ? `กำลังทำ: ${current.title || "รายการที่ยังไม่มีชื่อ"}` : "เช็คลิสต์เสร็จแล้ว";
      const status=$("#status");
      if(status){
        status.innerHTML=`<option value="__checklist__">${current?`กำลังทำ: ${escapeHTML(current.title||"รายการที่ยังไม่มีชื่อ")}`:"เช็คลิสต์เสร็จแล้ว"}</option><option value="เขียนจบแล้ว">เขียนจบแล้ว</option>`;
        status.value=data.status==="เขียนจบแล้ว"?"เขียนจบแล้ว":"__checklist__";
      }
    }
    function renderGenreCategories() {
      const selected=new Set($("#genre").value.split("·").map(genre=>genre.trim()).filter(Boolean));
      const menu=$("#genre-category-menu");
      if(!menu.hasChildNodes()){
        menu.innerHTML=genreCategories.map(genre=>
          `<button type="button" class="genre-category" role="option" data-genre-category="${escapeHTML(genre)}" aria-selected="false">${escapeHTML(genre)}<span class="genre-category-check" aria-hidden="true"></span></button>`
        ).join("");
      }
      menu.querySelectorAll("[data-genre-category]").forEach(button=>{
        const isSelected=selected.has(button.dataset.genreCategory);
        button.classList.toggle("selected",isSelected);
        button.setAttribute("aria-selected",String(isSelected));
        button.querySelector(".genre-category-check").textContent=isSelected?"✓":"";
      });
    }
    function renderChecklist() {
      if (!data) return;
      $("#checklist").innerHTML = data.checklist.items.length ? data.checklist.items.map((item,index) => `
        <div class="checklist-row ${item.done ? "is-done" : ""} ${item.id === data.checklist.currentId ? "is-current" : ""}" data-checklist-row="${escapeHTML(item.id)}">
          <input type="checkbox" aria-label="ทำ ${escapeHTML(item.title)} เสร็จแล้ว" data-checklist-done="${escapeHTML(item.id)}" ${item.done ? "checked" : ""}>
          <input class="checklist-title" aria-label="ชื่อรายการที่ ${index+1}" data-checklist-title="${escapeHTML(item.id)}" value="${escapeHTML(item.title)}" placeholder="ตั้งชื่อความคืบหน้าหรือตอน">
          <button type="button" class="current-pill ${item.id === data.checklist.currentId ? "selected" : ""}" data-checklist-current="${escapeHTML(item.id)}">${item.id === data.checklist.currentId ? "กำลังทำ" : "ตั้งเป็นปัจจุบัน"}</button>
          <button type="button" class="checklist-remove" data-checklist-delete="${escapeHTML(item.id)}" aria-label="ลบรายการ">×</button>
        </div>`).join("") : `<div class="empty-note">ยังไม่มีรายการ เพิ่มเช็กลิสต์ตามเป้าหมายของนิยายได้เลย</div>`;
      updateProgress();
    }
    function syncFields() {
      if (!data) return;
      document.querySelectorAll("[data-key]").forEach(input => { input.value = data[input.dataset.key] || ""; });
      renderGenreCategories();
      $("#status").value=data.status==="เขียนจบแล้ว"?"เขียนจบแล้ว":"__checklist__";
      $("#novel-heading").textContent = data.title || "หน้าหลักของนิยาย";
      renderChecklist();
    }
    function renderWorldbuildingIndex() {
      if(!data)return;
      const sections=data.worldbuilding.customSections;
      const articleCount=sections.reduce((count,section)=>count+section.details.length,0);
      worldbuildingSearchIndex=[...sections.flatMap(section=>[
        {type:"section",id:section.id,sectionId:section.id,title:section.title||"หมวดที่ยังไม่มีชื่อ",sectionTitle:section.title||"หมวดที่ยังไม่มีชื่อ",content:section.content||""},
        ...section.details.map(detail=>({type:"detail",id:detail.id,sectionId:section.id,title:detail.title||"บทความที่ยังไม่มีชื่อ",sectionTitle:section.title||"หมวดที่ยังไม่มีชื่อ",content:detail.content||""}))
      ]),...(data.worldbuilding.linkedPages||[]).map(page=>({
        type:"linked",id:page.id,title:page.title||"บทความเชื่อมโยงที่ยังไม่มีชื่อ",sectionTitle:"บทความเชื่อมโยง",content:page.content||""
      }))].map(entry=>({...entry,searchable:`${entry.title} ${entry.sectionTitle} ${entry.content}`.toLocaleLowerCase()}));
      $("#worldbuilding-entry-count").textContent=`${sections.length} หมวด · ${articleCount} บทความ`;
      $("#worldbuilding-toc").innerHTML=sections.length
        ?sections.map(section=>{
          const collapsed=collapsedWorldbuildingSections.has(section.id);
          return `<div class="worldbuilding-toc-section" data-worldbuilding-section-item="${escapeHTML(section.id)}">
            <div class="worldbuilding-toc-section-row">
              <button type="button" class="worldbuilding-toc-link${activeWorldbuildingEntry?.type==="section"&&activeWorldbuildingEntry.id===section.id?" active":""}" data-worldbuilding-select-section="${escapeHTML(section.id)}" data-worldbuilding-drag-section="${escapeHTML(section.id)}" aria-label="กดค้างแล้วลากเพื่อจัดลำดับหมวด: ${escapeHTML(section.title||"หมวดที่ยังไม่มีชื่อ")}" title="กดค้างแล้วลากเพื่อจัดลำดับหมวด">${escapeHTML(section.title||"หมวดที่ยังไม่มีชื่อ")}</button>
              <button type="button" class="worldbuilding-toc-collapse" data-worldbuilding-collapse-section="${escapeHTML(section.id)}" aria-label="${collapsed?"ขยาย":"ย่อ"}บทความในหมวด ${escapeHTML(section.title||"หมวดที่ยังไม่มีชื่อ")}" aria-expanded="${!collapsed}" title="${collapsed?"ขยายบทความ":"ย่อบทความ"}">${arrowIcon()}</button>
            </div>
            <div class="worldbuilding-toc-details"${collapsed?" hidden":""}>
              ${section.details.map(detail=>`<button type="button" class="worldbuilding-toc-link detail${activeWorldbuildingEntry?.type==="detail"&&activeWorldbuildingEntry.id===detail.id?" active":""}" data-worldbuilding-select-detail="${escapeHTML(section.id)}" data-detail-id="${escapeHTML(detail.id)}">${escapeHTML(detail.title||"บทความที่ยังไม่มีชื่อ")}</button>`).join("")}
            </div>
          </div>`;
        }).join("")
        :`<div class="worldbuilding-index-empty">หมวดที่คุณสร้างจะแสดงที่นี่ พร้อมลิงก์ไปยังบทความแต่ละเรื่อง</div>`;
    }
    function findWorldbuildingEntryByTitle(title) {
      const normalized=title.trim().toLocaleLowerCase();
      if(!normalized)return null;
      for(const section of data?.worldbuilding.customSections||[]){
        if(section.title.trim().toLocaleLowerCase()===normalized)return {type:"section",id:section.id,sectionId:section.id,title:section.title};
        const detail=section.details.find(item=>item.title.trim().toLocaleLowerCase()===normalized);
        if(detail)return {type:"detail",id:detail.id,sectionId:section.id,title:detail.title};
      }
      for(const section of data?.worldbuilding.customSections||[]){
        const detail=section.details.find(item=>item.aliases.some(alias=>alias.toLocaleLowerCase()===normalized));
        if(detail)return {type:"detail",id:detail.id,sectionId:section.id,title:detail.title};
      }
      const linkedPage=data?.worldbuilding.linkedPages?.find(page=>
        page.title.trim().toLocaleLowerCase()===normalized
        ||page.aliases.some(alias=>alias.toLocaleLowerCase()===normalized)
      );
      if(linkedPage)return {type:"linked",id:linkedPage.id,title:linkedPage.title};
      return null;
    }
    function renderWorldbuildingReadPreview(content) {
      const paragraphs=(content||"").split(/\r?\n\r?\n/).filter(paragraph=>paragraph.trim());
      if(!paragraphs.length)return `<p class="worldbuilding-preview-empty">ยังไม่มีเนื้อหาในบทความนี้</p>`;
      return paragraphs.map(paragraph=>{
        const pattern=/\[\[([^\]]+)\]\]/g;
        let output="",lastIndex=0,match;
        while((match=pattern.exec(paragraph))){
          output+=escapeHTML(paragraph.slice(lastIndex,match.index)).replace(/\r?\n/g,"<br>");
          const title=match[1].trim();
          if(!title)output+=escapeHTML(match[0]);
          else{
            const entry=findWorldbuildingEntryByTitle(title);
            if(entry){
              const route={projectId:data.id,type:entry.type,id:entry.id,readMode:true};
              output+=`<a class="worldbuilding-wiki-link" href="${escapeHTML(worldbuildingHistoryUrl(route))}" data-worldbuilding-link-type="${entry.type}" data-worldbuilding-link-id="${escapeHTML(entry.id)}">${escapeHTML(title)}</a>`;
            }
            else output+=`<button type="button" class="worldbuilding-wiki-link unresolved" data-worldbuilding-create-link="${escapeHTML(title)}" title="คลิกเพื่อสร้างบทความนี้">${escapeHTML(title)} ＋</button>`;
          }
          lastIndex=pattern.lastIndex;
        }
        output+=escapeHTML(paragraph.slice(lastIndex)).replace(/\r?\n/g,"<br>");
        return `<p>${output}</p>`;
      }).join("");
    }
    function queueWorldbuildingIndexRefresh(delay=350) {
      clearTimeout(worldbuildingIndexTimer);
      worldbuildingIndexTimer=setTimeout(()=>{
        worldbuildingIndexTimer=null;
        if(!data)return;
        renderWorldbuildingIndex();
        applyWorldbuildingSearch();
      },delay);
    }
    function worldbuildingSearchSnippet(entry,query) {
      const content=entry.content||"";
      if(!content)return entry.type==="detail"?`อยู่ในหมวด ${entry.sectionTitle}`:"หมวดสารานุกรม";
      const position=content.toLocaleLowerCase().indexOf(query);
      if(position<0)return content.slice(0,120);
      const start=Math.max(0,position-45);
      const end=Math.min(content.length,position+query.length+75);
      return `${start?"…":""}${content.slice(start,end)}${end<content.length?"…":""}`;
    }
    function renderWorldbuilding() {
      if(!data)return;
      const sections=data.worldbuilding.customSections;
      const linkedPages=data.worldbuilding.linkedPages||[];
      const linkedPage=activeWorldbuildingEntry?.type==="linked"?linkedPages.find(page=>page.id===activeWorldbuildingEntry.id):null;
      const selectedSection=sections.find(section=>section.id===activeWorldbuildingEntry?.id&&activeWorldbuildingEntry.type==="section")
        ||sections.find(section=>section.details.some(detail=>detail.id===activeWorldbuildingEntry?.id)&&activeWorldbuildingEntry.type==="detail")
        ||sections[0];
      const activeEntryExists=sections.some(section=>
        activeWorldbuildingEntry?.type==="section"&&section.id===activeWorldbuildingEntry.id
        ||activeWorldbuildingEntry?.type==="detail"&&section.details.some(detail=>detail.id===activeWorldbuildingEntry.id))
        ||Boolean(linkedPage);
      if(!activeEntryExists)activeWorldbuildingEntry=selectedSection?{type:"section",id:selectedSection.id}:null;
      if(activeWorldbuildingEntry?.type==="detail"&&!selectedSection?.details.some(detail=>detail.id===activeWorldbuildingEntry.id))activeWorldbuildingEntry=selectedSection?{type:"section",id:selectedSection.id}:null;
      if(linkedPage){
        const parentSection=sections.find(section=>section.id===linkedPage.parentSectionId);
        const articleTitle=linkedPage.title||"บทความเชื่อมโยงที่ยังไม่มีชื่อ";
        const breadcrumb=parentSection
          ?`<div class="worldbuilding-article-breadcrumb"><button type="button" data-worldbuilding-select-section="${escapeHTML(parentSection.id)}">สารานุกรม</button>${arrowIcon("right")}<button type="button" data-worldbuilding-select-section="${escapeHTML(parentSection.id)}">${escapeHTML(parentSection.title||"หมวดที่ยังไม่มีชื่อ")}</button>${arrowIcon("right")}<span>${escapeHTML(articleTitle)}</span></div>`
          :`<div class="worldbuilding-article-breadcrumb"><span>สารานุกรม</span>${arrowIcon("right")}<span>${escapeHTML(articleTitle)}</span></div>`;
        const titleField=worldbuildingReadMode
          ?`<h1 class="worldbuilding-article-title">${escapeHTML(articleTitle)}</h1>`
          :`<input class="worldbuilding-article-title" type="text" data-worldbuilding-linked-title="${escapeHTML(linkedPage.id)}" data-original-title="${escapeHTML(linkedPage.title)}" maxlength="80" aria-label="ชื่อบทความ" value="${escapeHTML(linkedPage.title)}" placeholder="ตั้งชื่อบทความ">`;
        const bodyField=worldbuildingReadMode
          ?`<div class="worldbuilding-read-preview">${renderWorldbuildingReadPreview(linkedPage.content)}</div>`
          :`<textarea class="worldbuilding-article-content" data-worldbuilding-linked-content="${escapeHTML(linkedPage.id)}" placeholder="เขียนเนื้อหาของบทความนี้…">${escapeHTML(linkedPage.content)}</textarea><p class="worldbuilding-link-help">เชื่อมไปยังหมวดหรือบทความอื่นด้วยรูปแบบ [[ชื่อบทความ]]</p>`;
        const modeButton=`<button type="button" class="button worldbuilding-mode-button" data-worldbuilding-toggle-mode>${worldbuildingReadMode?"✎ แก้ไข":"◉ ดูหน้าอ่าน"}</button>`;
        const tools=`${modeButton}${worldbuildingReadMode?"":`<button type="button" class="icon-button delete-button" data-delete-worldbuilding-linked-page="${escapeHTML(linkedPage.id)}" aria-label="ลบบทความนี้" title="ลบบทความนี้">ลบบทความ</button>`}`;
        $("#worldbuilding-custom-list").innerHTML=`
          ${breadcrumb}
          <header class="worldbuilding-article-heading">${titleField}<div class="worldbuilding-article-tools">${tools}</div></header>
          <p class="worldbuilding-article-kicker">บทความเชื่อมโยง · ${worldbuildingReadMode?"โหมดอ่าน":"บันทึกอัตโนมัติ"}</p>
          ${bodyField}`;
        renderWorldbuildingIndex();
        resizeWorldbuildingEditor();
        applyWorldbuildingSearch();
        return;
      }
      const currentSection=sections.find(section=>section.id===activeWorldbuildingEntry?.id&&activeWorldbuildingEntry.type==="section")
        ||sections.find(section=>section.details.some(detail=>detail.id===activeWorldbuildingEntry?.id)&&activeWorldbuildingEntry.type==="detail")
        ||selectedSection;
      const currentDetail=currentSection?.details.find(detail=>detail.id===activeWorldbuildingEntry?.id&&activeWorldbuildingEntry.type==="detail");
      renderWorldbuildingIndex();
      if(!currentSection){
        $("#worldbuilding-custom-list").innerHTML=`
          <div class="worldbuilding-article-empty">
            <div class="worldbuilding-mark" aria-hidden="true">W</div>
            <strong>เริ่มต้นสร้างสารานุกรมโลกของคุณ</strong>
            <p>สร้างหมวดแรกสำหรับรวบรวมความรู้ เช่น ภูมิศาสตร์ วัฒนธรรม เวทมนตร์ หรือประวัติศาสตร์ แล้วเพิ่มบทความภายในหมวดนั้น</p>
            <button type="button" class="button primary" id="worldbuilding-empty-add">＋ สร้างหมวดแรก</button>
          </div>`;
        applyWorldbuildingSearch();
        return;
      }
      const articleTitle=currentDetail?.title||(currentDetail?"บทความที่ยังไม่มีชื่อ":currentSection.title||"หมวดที่ยังไม่มีชื่อ");
      const breadcrumb=currentDetail
        ?`<div class="worldbuilding-article-breadcrumb"><button type="button" data-worldbuilding-select-section="${escapeHTML(currentSection.id)}">สารานุกรม</button>${arrowIcon("right")}<button type="button" data-worldbuilding-select-section="${escapeHTML(currentSection.id)}">${escapeHTML(currentSection.title||"หมวดที่ยังไม่มีชื่อ")}</button>${arrowIcon("right")}<span>${escapeHTML(articleTitle)}</span></div>`
        :`<div class="worldbuilding-article-breadcrumb"><span>สารานุกรม</span>${arrowIcon("right")}<span>${escapeHTML(currentSection.title||"หมวดที่ยังไม่มีชื่อ")}</span></div>`;
      const titleField=currentDetail
        ?worldbuildingReadMode
          ?`<h1 class="worldbuilding-article-title">${escapeHTML(currentDetail.title||"บทความที่ยังไม่มีชื่อ")}</h1>`
          :`<input class="worldbuilding-article-title" type="text" data-worldbuilding-detail-title="${escapeHTML(currentDetail.id)}" maxlength="80" aria-label="ชื่อบทความ" value="${escapeHTML(currentDetail.title)}" placeholder="ตั้งชื่อบทความ">`
        :worldbuildingReadMode
          ?`<h1 class="worldbuilding-article-title">${escapeHTML(currentSection.title||"หมวดที่ยังไม่มีชื่อ")}</h1>`
          :`<input class="worldbuilding-article-title" type="text" data-worldbuilding-section-title="${escapeHTML(currentSection.id)}" maxlength="80" aria-label="ชื่อหมวด" value="${escapeHTML(currentSection.title)}" placeholder="ตั้งชื่อหมวด">`;
      const bodyContent=currentDetail?.content||currentSection.content||"";
      const bodyField=worldbuildingReadMode
        ?`<div class="worldbuilding-read-preview">${renderWorldbuildingReadPreview(bodyContent)}</div><p class="worldbuilding-link-help">ลิงก์ภายในสารานุกรมใช้รูปแบบ [[ชื่อหมวดหรือบทความ]]</p>`
        :currentDetail
          ?`<label class="worldbuilding-aliases">ชื่อเรียกอื่นสำหรับเชื่อมลิงก์ (คั่นด้วยจุลภาคหรือขึ้นบรรทัดใหม่)<textarea data-worldbuilding-detail-aliases="${escapeHTML(currentDetail.id)}" aria-label="ชื่อเรียกอื่นของบทความ" placeholder="เพิ่มชื่อเรียกหรือคำอื่นที่ใช้กล่าวถึง">${escapeHTML((currentDetail.aliases||[]).join("\n"))}</textarea></label><textarea class="worldbuilding-article-content" data-worldbuilding-detail-content="${escapeHTML(currentDetail.id)}" placeholder="เขียนเนื้อหาของบทความนี้…">${escapeHTML(currentDetail.content)}</textarea><p class="worldbuilding-link-help">เชื่อมไปยังหมวดหรือบทความอื่นด้วยรูปแบบ [[ชื่อบทความ]]</p>`
          :`<textarea class="worldbuilding-article-content" data-worldbuilding-section-content="${escapeHTML(currentSection.id)}" placeholder="เขียนบทนำหรือภาพรวมของหมวดนี้…">${escapeHTML(currentSection.content)}</textarea><p class="worldbuilding-link-help">เชื่อมไปยังหมวดหรือบทความอื่นด้วยรูปแบบ [[ชื่อบทความ]]</p>`;
      const modeButton=`<button type="button" class="button worldbuilding-mode-button" data-worldbuilding-toggle-mode>${worldbuildingReadMode?"✎ แก้ไข":"◉ ดูหน้าอ่าน"}</button>`;
      const articleTools=currentDetail
        ?`${modeButton}${worldbuildingReadMode?"":`<button type="button" class="icon-button delete-button" data-delete-worldbuilding-detail="${escapeHTML(currentSection.id)}" data-detail-id="${escapeHTML(currentDetail.id)}" aria-label="ลบบทความนี้" title="ลบบทความนี้">ลบบทความ</button>`}`
        :`${modeButton}${worldbuildingReadMode?"":`<button type="button" class="icon-button delete-button" data-delete-worldbuilding-section="${escapeHTML(currentSection.id)}" aria-label="ลบหมวดนี้" title="ลบหมวดนี้">ลบหมวด</button>`}`;
      const relatedArticles=currentSection.details.filter(detail=>detail.id!==currentDetail?.id);
      const sectionContents=currentDetail?"":`
        <hr class="worldbuilding-article-rule">
        <div class="worldbuilding-subarticle-heading">
          <h2>บทความในหมวดนี้</h2><span class="worldbuilding-entry-count">${currentSection.details.length} บทความ</span>
        </div>
        ${currentSection.details.length
          ?`<div class="worldbuilding-subpage-list">${currentSection.details.map(detail=>`
            <button type="button" class="worldbuilding-subpage-link" data-worldbuilding-select-detail="${escapeHTML(currentSection.id)}" data-detail-id="${escapeHTML(detail.id)}">
              <span><strong>${escapeHTML(detail.title||"บทความที่ยังไม่มีชื่อ")}</strong><small>${escapeHTML(detail.content||"ยังไม่มีคำอธิบายของบทความนี้")}</small></span><span class="worldbuilding-subpage-arrow" aria-hidden="true">${arrowIcon("right")}</span>
            </button>`).join("")}</div>`
          :`<div class="worldbuilding-article-notice">หมวดนี้ยังไม่มีบทความย่อย กด “เพิ่มบทความ” เพื่อเริ่มบันทึกข้อมูลอย่างละเอียด</div>`}
        <div class="worldbuilding-article-actions"><button type="button" class="button" data-add-worldbuilding-detail="${escapeHTML(currentSection.id)}">＋ เพิ่มบทความในหมวดนี้</button></div>`;
      const relatedNav=currentDetail&&relatedArticles.length
        ?`<div class="worldbuilding-related"><span>บทความอื่นในหมวด:</span>${relatedArticles.map(detail=>`<button type="button" data-worldbuilding-select-detail="${escapeHTML(currentSection.id)}" data-detail-id="${escapeHTML(detail.id)}">${escapeHTML(detail.title||"บทความที่ยังไม่มีชื่อ")}</button>`).join("")}</div>`
        :"";
      $("#worldbuilding-custom-list").innerHTML=`
        ${breadcrumb}
        <header class="worldbuilding-article-heading">
          ${titleField}<div class="worldbuilding-article-tools">${articleTools}</div>
        </header>
        <p class="worldbuilding-article-kicker">${currentDetail?"บทความในหมวด":"บทนำหมวดหมู่"} · ${worldbuildingReadMode?"โหมดอ่าน":"บันทึกอัตโนมัติ"}</p>
        ${bodyField}
        ${sectionContents}${relatedNav}`;
      resizeWorldbuildingEditor();
      applyWorldbuildingSearch();
    }
    function resizeWorldbuildingEditor(editor=$("#worldbuilding-custom-list .worldbuilding-article-content")) {
      if(!editor)return;
      editor.style.height="auto";
      editor.style.height=`${Math.max(editor.scrollHeight,320)}px`;
    }
    function worldbuildingHistoryUrl(entry) {
      return `#worldbuilding/${encodeURIComponent(entry.projectId)}/${entry.type}/${encodeURIComponent(entry.id)}`;
    }
    function navigateWorldbuildingEntry(type,id,readMode=worldbuildingReadMode) {
      if(!data||!id)return;
      const currentEntry=activeWorldbuildingEntry;
      const targetEntry={projectId:data.id,type,id,readMode};
      const route=history.state?.fableWorldbuilding;
      const currentRouteIsCurrent=route?.projectId===data.id&&route.type===currentEntry?.type&&route.id===currentEntry?.id;
      if(currentEntry&&!currentRouteIsCurrent){
        const currentState={projectId:data.id,type:currentEntry.type,id:currentEntry.id,readMode:worldbuildingReadMode};
        history.replaceState({...history.state,fableWorldbuilding:currentState},"",worldbuildingHistoryUrl(currentState));
      }
      if(currentEntry?.type!==type||currentEntry.id!==id){
        history.pushState({...history.state,fableWorldbuilding:targetEntry},"",worldbuildingHistoryUrl(targetEntry));
      }
      activeWorldbuildingEntry={type,id};
      worldbuildingReadMode=readMode;
      renderWorldbuilding();
      window.scrollTo({top:0,behavior:"smooth"});
    }
    window.addEventListener("popstate",event=>{
      const route=event.state?.fableWorldbuilding;
      if(!route||route.projectId!==data?.id)return;
      const entryExists=route.type==="section"
        ?data.worldbuilding.customSections.some(section=>section.id===route.id)
        :route.type==="detail"
          ?data.worldbuilding.customSections.some(section=>section.details.some(detail=>detail.id===route.id))
          :route.type==="linked"&&(data.worldbuilding.linkedPages||[]).some(page=>page.id===route.id);
      if(!entryExists)return;
      activeWorldbuildingEntry={type:route.type,id:route.id};
      worldbuildingReadMode=Boolean(route.readMode);
      if(!$("#worldbuilding").classList.contains("active"))showPage("worldbuilding");
      else renderWorldbuilding();
    });
    function applyWorldbuildingSearch() {
      const query=$("#worldbuilding-search").value.trim().toLocaleLowerCase();
      const status=$("#worldbuilding-search-status");
      const results=$("#worldbuilding-search-results");
      status.hidden=!query;
      results.hidden=!query;
      if(!query){
        status.textContent="";
        results.replaceChildren();
        return;
      }
      const matches=worldbuildingSearchIndex.filter(entry=>entry.searchable.includes(query));
      status.textContent=matches.length?`ผลการค้นหา ${matches.length} รายการ`:`ไม่พบข้อมูลที่ตรงกับ “${$("#worldbuilding-search").value.trim()}”`;
      results.innerHTML=matches.length
        ?matches.slice(0,40).map(entry=>`
          <button type="button" class="worldbuilding-search-result" role="option" data-worldbuilding-search-type="${entry.type}" data-worldbuilding-search-id="${escapeHTML(entry.id)}">
          <strong>${escapeHTML(entry.title)}</strong><small>${escapeHTML(entry.type==="linked"?"บทความเชื่อมโยง":entry.type==="detail"?`บทความ · ${entry.sectionTitle}`:"หมวดสารานุกรม")} · ${escapeHTML(worldbuildingSearchSnippet(entry,query))}</small>
          </button>`).join("")
        :`<div class="worldbuilding-search-empty">ลองค้นด้วยชื่อหมวด ชื่อบทความ หรือคำที่อยู่ในเนื้อหา</div>`;
    }
    function currentWorldMap() {
      return data?.maps.items.find(map=>map.id===data.maps.activeMapId)||data?.maps.items[0]||null;
    }
    function currentWorldMapPlace() {
      const map=currentWorldMap();
      return map?.objects.find(item=>item.id===activeMapPlaceId)||null;
    }
    function mapObjectLabel(item) {
      return item.name||(item.kind==="symbol"?mapSymbols.find(symbol=>symbol.id===item.symbolId)?.name||"สัญลักษณ์":item.kind==="terrain"?mapTerrains.find(terrain=>terrain.id===item.terrainId)?.name||"ภูมิประเทศ":({land:"พื้นที่ใหม่",river:"แม่น้ำใหม่",road:"ถนนใหม่",city:"เมืองใหม่",place:"สถานที่ใหม่",label:"ป้ายข้อความ"}[item.kind]||"วัตถุใหม่"));
    }
    function mapObjectKindLabel(kind) {
      return ({land:"พื้นที่",terrain:"ภูมิประเทศ",river:"แม่น้ำ",road:"ถนน / เส้นทาง",city:"เมือง",place:"สถานที่สำคัญ",label:"ข้อความ",symbol:"สัญลักษณ์"}[kind]||"วัตถุ");
    }
    function mapObjectColor(kind) {
      return kind==="river"?"#78b9c3":kind==="road"?"#c5ad83":kind==="land"?"#718366":kind==="place"?"#d19e73":kind==="label"?"#eadcad":"#d4c591";
    }
    function renderMapBase(map) {
      const terrain=mapBaseTerrains.find(item=>item.id===map.baseTerrainId)||mapBaseTerrains[0];
      const art=$("#atlas-art");
      if(map.illustrated)art.setAttribute("href","assets/atlas-continent.svg");
      else art.removeAttribute("href");
      $("#atlas-illustrated").checked=Boolean(map.illustrated);
      $("#map-base-fill").setAttribute("fill",terrain.color);
      $("#map-base-pattern").setAttribute("fill",terrain.pattern||"none");
    }
    function mapSvgElement(name,attributes={}) {
      const element=document.createElementNS("http://www.w3.org/2000/svg",name);
      Object.entries(attributes).forEach(([key,value])=>element.setAttribute(key,String(value)));
      return element;
    }
    function mapPathData(points,close=false) {
      if(!points.length)return "";
      return `M ${points.map(point=>`${point.x} ${point.y}`).join(" L ")}${close?" Z":""}`;
    }
    function mapFeaturePath(item) {
      if((item.kind==="land"||item.kind==="terrain")&&item.points.length>=3){
        const terrain=mapTerrains.find(option=>option.id===item.terrainId);
        const area=mapAreaSurfaces.find(option=>option.id===item.terrainId);
        const fill=item.kind==="terrain"?(item.terrainId==="custom"?item.color:terrain?.color||"#718366"):(area?.color||item.color);
        const paths=[mapSvgElement("path",{d:mapPathData(item.points,true),class:"map-feature-shape",fill,stroke:"#d5ddb7","stroke-width":"2","vector-effect":"non-scaling-stroke"})];
        const pattern=item.kind==="terrain"?terrain?.pattern:area?.pattern;
        if(pattern)paths.push(mapSvgElement("path",{d:mapPathData(item.points,true),fill:pattern,stroke:"none","pointer-events":"none"}));
        return paths;
      }
      if((item.kind==="river"||item.kind==="road")&&item.points.length>=2){
        const width=Number(item.strokeWidth)||6;
        const road=item.kind==="road";
        const paths=[mapSvgElement("path",{d:mapPathData(item.points),class:"map-feature-shape map-route-shape",fill:"none",stroke:road?"#604e3c":item.color,"stroke-width":road?width+3:width,"stroke-linecap":"round"})];
        if(road)paths.push(mapSvgElement("path",{d:mapPathData(item.points),class:"map-feature-shape map-route-shape",fill:"none",stroke:item.color,"stroke-width":width,"stroke-dasharray":"none","stroke-linecap":"round"}));
        return paths;
      }
      return [];
    }
    function renderMapEraserMask(group,item) {
      const liveErase=mapErasing&&item.visible&&["land","terrain"].includes(item.kind);
      if(!["land","terrain"].includes(item.kind)||(!item.erasures?.length&&!item.replacements?.length&&!liveErase))return null;
      const maskId=`map-erase-${item.id.replace(/[^a-zA-Z0-9_-]/g,"-")}`;
      const defs=mapSvgElement("defs");
      const mask=mapSvgElement("mask",{
        id:maskId,maskUnits:"userSpaceOnUse",x:"-100",y:"-100",width:"1200",height:"820",
        style:"mask-type:luminance"
      });
      mask.append(mapSvgElement("rect",{x:"-100",y:"-100",width:"1200",height:"820",fill:"white"}));
      (item.erasures||[]).forEach(erase=>{
        const path=mapSvgElement("path",{
          d:mapPathData(erase.points),fill:"none",stroke:"black","stroke-width":erase.size,
          "stroke-linecap":"round","stroke-linejoin":"round"
        });
        mask.append(path);
        if(erase.points.length===1){
          const point=erase.points[0];
          mask.append(mapSvgElement("circle",{cx:point.x,cy:point.y,r:erase.size/2,fill:"black"}));
        }
      });
      if(liveErase){
        mask.append(mapSvgElement("path",{
          d:mapPathData(mapErasing.points),fill:"none",stroke:"black","stroke-width":mapErasing.size,
          "stroke-linecap":"round","stroke-linejoin":"round","data-map-live-eraser":"true"
        }));
      }
      (item.replacements||[]).forEach(points=>{
        mask.append(mapSvgElement("path",{
          d:mapPathData(points,true),fill:"white",stroke:"white","stroke-width":"4",
          "stroke-linejoin":"round"
        }));
      });
      defs.append(mask);
      group.append(defs);
      return `url(#${maskId})`;
    }
    function updateMapLiveEraserMasks() {
      if(!mapErasing)return;
      const pathData=mapPathData(mapErasing.points);
      document.querySelectorAll("#map-object-layer [data-map-live-eraser]").forEach(path=>path.setAttribute("d",pathData));
    }
    function renderMapErasureBoundaries(group,item) {
      if(!["land","terrain"].includes(item.kind)||!item.erasures?.length)return;
      const suffix=item.id.replace(/[^a-zA-Z0-9_-]/g,"-");
      const clipId=`map-erase-edge-clip-${suffix}`;
      const maskId=`map-erase-edge-mask-${suffix}`;
      const defs=mapSvgElement("defs");
      const clip=mapSvgElement("clipPath",{id:clipId,clipPathUnits:"userSpaceOnUse"});
      clip.append(mapSvgElement("path",{d:mapPathData(item.points,true)}));
      const mask=mapSvgElement("mask",{
        id:maskId,maskUnits:"userSpaceOnUse",x:"-100",y:"-100",width:"1200",height:"820",
        style:"mask-type:luminance"
      });
      mask.append(mapSvgElement("rect",{x:"-100",y:"-100",width:"1200",height:"820",fill:"white"}));
      item.erasures.forEach(erase=>{
        mask.append(mapSvgElement("path",{
          d:mapPathData(erase.points),fill:"none",stroke:"black","stroke-width":erase.size,
          "stroke-linecap":"round","stroke-linejoin":"round"
        }));
        if(erase.points.length===1){
          const point=erase.points[0];
          mask.append(mapSvgElement("circle",{cx:point.x,cy:point.y,r:erase.size/2,fill:"black"}));
        }
      });
      (item.replacements||[]).forEach(points=>{
        mask.append(mapSvgElement("path",{
          d:mapPathData(points,true),fill:"white",stroke:"white","stroke-width":"4",
          "stroke-linejoin":"round"
        }));
      });
      defs.append(clip,mask);
      group.append(defs);
      item.erasures.forEach(erase=>{
        if(erase.points.length===1){
          const point=erase.points[0];
          group.append(mapSvgElement("circle",{
            cx:point.x,cy:point.y,r:erase.size/2+1,fill:"none",stroke:"#d5ddb7","stroke-width":"2",
            "clip-path":`url(#${clipId})`,mask:`url(#${maskId})`,"pointer-events":"none"
          }));
          return;
        }
        group.append(mapSvgElement("path",{
          d:mapPathData(erase.points),fill:"none",stroke:"#d5ddb7","stroke-width":erase.size+2,
          "stroke-linecap":"round","stroke-linejoin":"round","clip-path":`url(#${clipId})`,
          mask:`url(#${maskId})`,"pointer-events":"none"
        }));
      });
    }
    function renderMapSymbol(group,item) {
      const color=item.color;
      const shape=(tag,attributes)=>group.append(mapSvgElement(tag,{class:"map-symbol-shape",...attributes,style:"fill:"+(attributes.fill||color)}));
      const detail=attributes=>group.append(mapSvgElement("path",{class:"map-symbol-detail",...attributes}));
      switch(item.symbolId){
        case "city":
          shape("path",{d:"M-22 14V-2l9-7 9 7v16Zm18 0V-8L8-16l12 8v22Z"});
          shape("path",{d:"M-17 2h7v7h-7Zm19-8h7v7H2Zm0 13h7v7H2Z",fill:"#e8d49a"});
          detail({d:"M-22 14h42M-13-9v-5m21-2v-5"});
          break;
        case "mountain":
          shape("path",{d:"M-19 13 0-17 19 13Z"});
          detail({d:"m-8 1 8-18 6 10-4-3-4 5"});
          shape("path",{d:"m-5-8 5-9 5 9-5-3Z",fill:"#e6e3cf"});
          break;
        case "forest":
          [-10,0,10].forEach((x,index)=>{
            shape("path",{d:`M${x} 12 ${x-7} -1 ${x-3} -1 ${x-8} -10 ${x-3} -10 ${x} -18 ${x+3} -10 ${x+8} -10 ${x+3} -1 ${x+7} -1Z`});
            shape("rect",{x:x-1.4,y:11,width:2.8,height:7,fill:"#967451"});
          });
          break;
        case "volcano":
          shape("path",{d:"M-20 14-7-8l7 6 6-7 14 23Z"});
          detail({d:"M-8-8q8-6 16 0M-5-18q-5-5 0-9m9 9q5-5 0-9"});
          shape("path",{d:"M-4-9q4-3 8 0l-2 4H-2Z",fill:"#efb66e"});
          break;
        case "castle":
          shape("path",{d:"M-18 14V-7h5v-6h5v6h6v-8h5v8h6v-6h5v6h4v21Z"});
          detail({d:"M-13 0h26M-8 14V6h6v8m5 0V6h6v8"});
          break;
        case "tower":
          shape("path",{d:"M-14 15v-22h4v-8h20v8h4v22Z"});
          detail({d:"M-14-7h28m-8 22V2h-8v13m-4-18h4m6 0h4"});
          break;
        case "bridge":
          shape("path",{d:"M-20-4h40v6H-20Z"});
          detail({d:"M-16 2q16 24 32 0m-23-6v8m9-8v13m9-13v8"});
          break;
        case "harbor":
          detail({d:"M0-18v27m-9-18 9 5 9-5M-15 4q15 24 30 0M-14 9q14 10 28 0"});
          shape("path",{d:"M-4 7h8l-4 5Z"});
          break;
        case "ruins":
          shape("path",{d:"M-18 15v-24h6v24m7 0v-24h6v24m7 0v-24h6v24M-21-9h42v5h-42Zm-1 24h44v4h-44Z"});
          detail({d:"m-16-3 3-3 3 3M-5-3l3-3 3 3m7 0 3-3 3 3"});
          break;
        case "cave":
          shape("path",{d:"M-22 15q2-9 8-13 1-15 14-17 13 2 14 17 6 4 8 13Z"});
          shape("path",{d:"M-9 15q1-12 9-12t9 12Z",fill:"#1d2928"});
          break;
        case "waterfall":
          detail({d:"M-15-17v13m10-13v17m10-17v13m10-13v17"});
          shape("path",{d:"M-20 8q6-5 12 0t12 0 12 0v8h-36Z"});
          detail({d:"M-14 12q5-3 10 0t10 0 10 0"});
          break;
        case "camp":
          shape("path",{d:"m-19 13 16-25 16 25Z"});
          shape("path",{d:"m-3 13 12-19 12 19Z",fill:"#c9855e"});
          detail({d:"M-5 13V4m0 0 4 6"});
          break;
        case "dungeon":
          shape("path",{d:"M-20 15V-2a20 20 0 0 1 40 0v17Z"});
          shape("path",{d:"M-10 15V1a10 10 0 0 1 20 0v14Z",fill:"#26302c"});
          detail({d:"M-16-5h5m22 0h5M-15 9h4m22 0h4"});
          break;
        case "temple":
          shape("path",{d:"m-22-8 22-12 22 12v4h-44Zm4 7h6v17h-6Zm12 0h6v17h-6Zm12 0h6v17h-6Zm-30 20h44v4h-44Z"});
          detail({d:"M-20 4h4m8 0h4m8 0h4m8 0h4"});
          break;
        case "portal":
          shape("circle",{cx:"0",cy:"0",r:"18",fill:"none",stroke:color,"stroke-width":"5"});
          shape("circle",{cx:"0",cy:"0",r:"11",fill:"none",stroke:"#bfe7df","stroke-width":"2"});
          detail({d:"M-4 9 2 1l-4-1 6-10-2 8 5 1Z"});
          break;
        case "mine":
          shape("path",{d:"M-22 15q2-9 9-13 2-17 13-18 12 1 14 18 7 4 9 13Z"});
          shape("path",{d:"M-10 15V2a10 10 0 0 1 20 0v13Z",fill:"#26302c"});
          detail({d:"m-15-13 7 7m-7 0 7-7m8 4 7-7m-7 0 7 7"});
          break;
        case "shrine":
          shape("path",{d:"M-21-5 0-19 21-5v4h-42Zm4 7h7v11h-7Zm13 0h8v11h-8Zm14 0h7v11h-7Zm-32 13h44v4h-44Z"});
          detail({d:"M0-12v8m-4-4h8"});
          break;
        case "guild":
          shape("path",{d:"M0-21 19-14 16 5 0 19-16 5-19-14Z"});
          shape("path",{d:"m0-12 3.2 7 7.8 1.1-5.7 5.5 1.4 7.8L0 5.7-6.7 9.4l1.3-7.8L-11-3.9-3.2-5Z",fill:"#f1dda0"});
          break;
        case "treasure":
          shape("path",{d:"M-19-4h38v18h-38Zm-3-7h44v9h-44Z"});
          detail({d:"M-19 1h38M-4-11v8h8v-8m-4 0v8m-12 8v7m24-7v7"});
          break;
        case "graveyard":
          shape("path",{d:"M-17 14V-3a7 7 0 0 1 14 0v17Zm20 0V-8a7 7 0 0 1 14 0v22Z"});
          detail({d:"M-10-11v16m-5-11h10M10-16v16m-5-11h10M-22 16h44"});
          break;
        case "outpost":
          shape("path",{d:"M-22 15V-8l7 6 7-6 8 6 8-6 7 6 7-6v23Z"});
          detail({d:"M-16 2h5v6h-5Zm11 0h5v6h-5Zm11 0h5v6h-5ZM-4 15V8h8v7"});
          break;
        case "dragonLair":
          shape("path",{d:"M-21 14q2-11 11-13l-2-9 7 5q5-7 11-2l8-5-2 11q8 5 9 13l-9-3-4 7-5-6h-9l-5 6-4-7Z"});
          detail({d:"m-8 3 3 2m10-2L2 5m-4 7 2-3 2 3"});
          break;
        case "shipwreck":
          shape("path",{d:"M-21 5h42l-7 11H-14Z"});
          detail({d:"M-13 4v-17m0 2 12 8h-12m12 6v-21m0 3 12 8H-1M-19 19q8-5 16 0t16 0"});
          break;
        case "magicTower":
          shape("path",{d:"M-13 15V-6h-5L0-21 18-6h-5v21Zm-5 0h36v4h-36Z"});
          detail({d:"M-7 15V4h14v11m-7-10 2 4-4 2 4 2m-11-14h4m8 0h4"});
          break;
      }
    }
    function renderMapFeature(item) {
      const group=mapSvgElement("g",{
        class:`map-feature${item.id===activeMapPlaceId||activeMapObjectIds.has(item.id)?" selected":""}`,
        "data-map-object":item.id,
        "data-map-kind":item.kind,
        transform:["land","terrain","river","road"].includes(item.kind)?"":`translate(${item.x} ${item.y})`,
        opacity:item.visible?"1":".32",
        display:item.visible?"":"none"
      });
      const eraserMask=renderMapEraserMask(group,item);
      mapFeaturePath(item).forEach(path=>{
        if(eraserMask)path.setAttribute("mask",eraserMask);
        group.append(path);
      });
      renderMapErasureBoundaries(group,item);
      if(item.kind==="city"){
        renderMapSymbol(group,{...item,symbolId:"city"});
        if(item.name){
          const cityLabel=mapSvgElement("text",{class:"map-feature-subtitle",x:"0",y:"28","text-anchor":"middle"});
          cityLabel.textContent=item.name;
          group.append(cityLabel);
        }
      }else if(item.kind==="place"){
        const circle=mapSvgElement("circle",{class:"map-feature-shape",cx:"0",cy:"0",r:item.kind==="city"?"8":"10",fill:item.color,stroke:"#25302b","stroke-width":"3"});
        group.append(circle);
        const symbol=mapSvgElement("text",{x:"0",y:"4","text-anchor":"middle",fill:"#26302c","font-size":item.kind==="city"?"10":"12","font-weight":"700"});
        symbol.textContent=item.kind==="city"?"•":"✦";
        group.append(symbol);
      }else if(item.kind==="label"){
        const label=mapSvgElement("text",{class:"map-feature-label",x:"0",y:"0"});
        label.style.fill=item.color;
        label.textContent=mapObjectLabel(item);
        group.append(label);
        if(item.subtitle){
          const subtitle=mapSvgElement("text",{class:"map-feature-subtitle",x:"0",y:"21"});
          subtitle.style.fill=item.color;
          subtitle.textContent=item.subtitle;
          group.append(subtitle);
        }
      }else if(item.kind==="symbol"){
        renderMapSymbol(group,item);
        if(item.name){
          const caption=mapSvgElement("text",{class:"atlas-caption",y:32,"text-anchor":"middle"});
          caption.textContent=item.name;
          group.append(caption);
        }
      }
      return group;
    }
    function scheduleWorldMapCanvasRender() {
      if(mapCanvasRenderFrame)return;
      mapCanvasRenderFrame=requestAnimationFrame(()=>{
        mapCanvasRenderFrame=0;
        renderWorldMapCanvas(currentWorldMap());
      });
    }
    function renderWorldMapCanvas(map) {
      if(mapCanvasRenderFrame){
        cancelAnimationFrame(mapCanvasRenderFrame);
        mapCanvasRenderFrame=0;
      }
      const layer=$("#map-object-layer");
      layer.replaceChildren();
      const objects=map?.objects||[];
      activeMapObjectIds=new Set([...activeMapObjectIds].filter(id=>objects.some(item=>item.id===id)));
      if(activeMapPlaceId&&!objects.some(item=>item.id===activeMapPlaceId))activeMapPlaceId=null;
      objects.forEach(item=>layer.append(renderMapFeature(item)));
      $("#map-empty-state").hidden=objects.length>0||Boolean(map?.illustrated);
      $("#map-object-count").textContent=`${objects.length} วัตถุ`;
      $("#map-place-count").textContent=`${objects.length} ชิ้น`;
      $("#map-undo").disabled=mapUndoStack.length===0;
      const selectedCount=activeMapObjectIds.size;
      const selectAll=$("#map-select-all");
      selectAll.disabled=objects.length===0;
      selectAll.checked=objects.length>0&&selectedCount===objects.length;
      selectAll.indeterminate=selectedCount>0&&selectedCount<objects.length;
      $("#map-layer-selected-count").textContent=String(selectedCount);
      $("#map-layer-delete-selected").disabled=selectedCount===0;
      $("#map-places-list").innerHTML=objects.length?objects.slice().reverse().map(item=>`
        <div class="map-object-row">
          <input type="checkbox" class="map-object-select" data-select-map-object="${escapeHTML(item.id)}" aria-label="เลือก${escapeHTML(mapObjectLabel(item))}"${activeMapObjectIds.has(item.id)?" checked":""}>
          <button type="button" class="map-object-visibility" data-toggle-map-visibility="${escapeHTML(item.id)}" aria-label="${item.visible?"ซ่อน":"แสดง"}${escapeHTML(mapObjectLabel(item))}" title="${item.visible?"ซ่อน":"แสดง"}">${item.visible?"◉":"○"}</button>
          <button type="button" class="map-place-row${item.id===activeMapPlaceId?" selected":""}" data-select-map-place="${escapeHTML(item.id)}" style="--marker-color:${escapeHTML(item.color)}">
            <i class="map-place-dot" aria-hidden="true"></i><span>${escapeHTML(mapObjectLabel(item))}</span>
          </button>
          <button type="button" class="map-object-remove" data-remove-map-object="${escapeHTML(item.id)}" aria-label="ลบ ${escapeHTML(mapObjectLabel(item))}" title="ลบ">×</button>
        </div>`).join(""):`<div class="map-place-empty">เลเยอร์ยังว่างอยู่</div>`;
    }
    function renderMapSymbolPalette() {
      $("#map-symbol-palette").innerHTML=mapSymbols.map(symbol=>`
        <button type="button" class="map-symbol-choice${activeMapSymbol===symbol.id?" active":""}" data-map-symbol="${symbol.id}" aria-pressed="${activeMapSymbol===symbol.id}" title="เลือกสัญลักษณ์${symbol.name}">
          <span class="map-symbol-choice-icon" aria-hidden="true"></span>${symbol.name}
        </button>`).join("");
      $("#map-symbol-palette").querySelectorAll("[data-map-symbol]").forEach(button=>{
        const preview=mapSvgElement("svg",{viewBox:"-26 -27 52 54",width:36,height:36});
        renderMapSymbol(preview,{symbolId:button.dataset.mapSymbol,color:"#d1af74"});
        button.firstElementChild.append(preview);
      });
    }
    function renderMapTerrainPalette() {
        $("#map-terrain-palette").innerHTML=mapTerrains.map(terrain=>`
          <button type="button" class="map-terrain-choice${activeMapTerrain===terrain.id?" active":""}" data-map-terrain="${terrain.id}" aria-pressed="${activeMapTerrain===terrain.id}">${terrain.name}</button>`).join("");
    }
    function renderMapAreaPalette() {
      const baseTerrainId=currentWorldMap()?.baseTerrainId;
      $("#map-area-palette").innerHTML=mapAreaSurfaces.map(surface=>{
        const selected=baseTerrainId===surface.id;
        return `<button type="button" class="map-terrain-choice${selected?" active":""}" data-map-area="${surface.id}" aria-pressed="${selected}">${surface.name}</button>`;
      }).join("");
    }
    function renderWorldMapDetails(place) {
      const panel=$("#map-detail-fields");
      $("#delete-map-place").hidden=!place;
      if(!place){
        $("#map-detail-title").textContent="วัตถุที่เลือก";
        panel.innerHTML=`<div class="map-detail-hint">เลือกวัตถุบนแผนที่หรือจากเลเยอร์เพื่อแก้ไข</div>`;
        return;
      }
      $("#map-detail-title").textContent=mapObjectKindLabel(place.kind);
      const input=(key,label,value,placeholder="",max=180)=>`
        <div class="field"><label for="map-place-${key}">${label}</label><input id="map-place-${key}" data-map-place-key="${key}" maxlength="${max}" value="${escapeHTML(value)}" placeholder="${placeholder}"></div>`;
      const textarea=(key,label,value,placeholder="",rows=3)=>`
        <div class="field"><label for="map-place-${key}">${label}</label><textarea id="map-place-${key}" data-map-place-key="${key}" rows="${rows}" maxlength="1600" placeholder="${placeholder}">${escapeHTML(value)}</textarea></div>`;
      panel.innerHTML=`
        <div class="field"><label for="map-place-name">ชื่อ</label><input id="map-place-name" data-map-place-key="name" maxlength="80" value="${escapeHTML(place.name)}" placeholder="ตั้งชื่อ${mapObjectKindLabel(place.kind)}"></div>
        ${["city","place","symbol"].includes(place.kind)?`
          ${input("region","แคว้น / ภูมิภาค",place.region,"เช่น ดินแดนตอนเหนือ")}
          <div class="two-fields">${input("population","ประชากร",place.population,"จำนวนหรือประมาณการ",80)}${input("climate","ภูมิอากาศ",place.climate,"เช่น หนาวชื้น",100)}</div>
          ${input("governance","ผู้ปกครอง / ผู้มีอิทธิพล",place.governance,"เช่น สภานคร, ตระกูล…")}
          ${textarea("description","รายละเอียด",place.description,"ภูมิประเทศ ทางเข้าออก ทรัพยากร และสภาพแวดล้อม")}
          ${textarea("significance","ความสำคัญต่อเรื่อง",place.significance,"เหตุใดตัวละครหรือผู้อ่านจึงควรรู้จักสถานที่นี้",2)}
          ${textarea("history","ประวัติและเหตุการณ์สำคัญ",place.history,"ที่มา การเปลี่ยนแปลง หรือเหตุการณ์ที่เคยเกิดขึ้น")}
          ${textarea("routes","เส้นทางและสถานที่เชื่อมโยง",place.routes,"การเดินทาง ระยะเวลา จุดผ่านแดน หรือสถานที่ใกล้เคียง",2)}
          ${textarea("secrets","ความลับ / รายละเอียดสำหรับผู้เขียน",place.secrets,"ข้อมูลที่อาจเปิดเผยภายหลังในเรื่อง",2)}`:
          textarea("description","บันทึก / รายละเอียด",place.description,"รายละเอียด ภูมิประเทศ หรือข้อมูลสำหรับผู้เขียน")}
        ${place.kind==="symbol"?`
          <fieldset class="atlas-encounter"><legend>ข้อมูลโซนผจญภัย</legend>
            ${input("levels","ช่วงเลเวล",place.levels||"","เช่น 20–35",40)}
            ${textarea("quest","เควสต์ / เงื่อนไขปลดล็อก",place.quest||"","ผู้มอบเควสต์ เป้าหมาย และรางวัล",2)}
            ${textarea("encounter","มอนสเตอร์ / บอส",place.encounter||"","ศัตรูประจำโซนและกติกาการต่อสู้",2)}
          </fieldset>
          <div class="field"><label for="map-place-symbol">ชนิดสัญลักษณ์</label><select id="map-place-symbol" data-map-place-key="symbolId">
            ${mapSymbols.map(symbol=>`<option value="${symbol.id}"${symbol.id===place.symbolId?" selected":""}>${symbol.icon} ${symbol.name}</option>`).join("")}
          </select></div>`:""}
        ${place.kind==="terrain"?`
          <div class="field"><label for="map-place-terrain">พื้นผิว</label><select id="map-place-terrain" data-map-place-key="terrainId">
            ${mapTerrains.map(terrain=>`<option value="${terrain.id}"${terrain.id===place.terrainId?" selected":""}>${terrain.name}</option>`).join("")}
          </select></div>
          ${place.terrainId==="custom"?`<div class="field"><label for="map-place-color">สีที่กำหนดเอง</label><input id="map-place-color" class="map-color-input" type="color" data-map-place-key="color" value="${escapeHTML(place.color)}"></div>`:""}`:""}
        ${place.kind==="land"?`
          <div class="field"><label for="map-place-area">ชนิดพื้นที่</label><select id="map-place-area" data-map-place-key="terrainId">
            ${mapAreaSurfaces.map(surface=>`<option value="${surface.id}"${surface.id===place.terrainId?" selected":""}>${surface.name}</option>`).join("")}
          </select></div>`:""}
        ${place.kind==="river"||place.kind==="road"?`
          <div class="field"><label for="map-place-width">${place.kind==="river"?"ความกว้างแม่น้ำ":"ความกว้างถนน"} · <span id="map-place-width-value">${Number(place.strokeWidth)||6}</span></label>
            <input id="map-place-width" type="range" min="1" max="24" step="1" data-map-place-key="strokeWidth" value="${Number(place.strokeWidth)||6}">
          </div>`:""}
        ${place.kind==="label"?input("subtitle","คำอธิบายย่อย",place.subtitle,"ข้อความเพิ่มเติม"): ""}
        ${place.kind!=="terrain"?`<div class="field"><label for="map-place-color">สีบนแผนที่</label><input id="map-place-color" class="map-color-input" type="color" data-map-place-key="color" value="${escapeHTML(place.color)}"></div>`:""}
        ${place.kind==="label"?textarea("description","บันทึกของป้าย",place.description,"หมายเหตุสำหรับผู้เขียน",2):""}`;
    }
    function renderWorldMap() {
      if(!data)return;
      data.maps=normalizeMaps(data.maps);
      const map=currentWorldMap();
      if(!map)return;
      const erasedObjectCount=map.objects.length;
      map.objects=map.objects.filter(item=>!["land","terrain"].includes(item.kind)||!item.erasures?.length||hasVisibleMapTerrain(item));
      if(map.objects.length!==erasedObjectCount)save();
      if(!map.objects.some(item=>item.id===activeMapPlaceId))activeMapPlaceId=map.objects[0]?.id||null;
      activeMapObjectIds=new Set([...activeMapObjectIds].filter(id=>map.objects.some(item=>item.id===id)));
      $("#world-map-select").innerHTML=data.maps.items.map((item,index)=>
        `<option value="${escapeHTML(item.id)}"${item.id===map.id?" selected":""}>${escapeHTML(item.name||`แผนที่ ${index+1}`)}</option>`
      ).join("");
      $("#world-map-name").value=map.name;
      $("#world-map-description").value=map.description;
      $("#world-map-base").innerHTML=mapBaseTerrains.map(terrain=>
        `<option value="${terrain.id}"${terrain.id===map.baseTerrainId?" selected":""}>${terrain.name}</option>`
      ).join("");
      renderMapBase(map);
      renderMapAreaPalette();
      renderMapSymbolPalette();
      renderMapTerrainPalette();
      $("#delete-world-map").disabled=data.maps.items.length<=1;
      mapZoom=1;
      $("#map-canvas").setAttribute("viewBox","0 0 1000 620");
      updateMapZoomControls();
      mapUndoStack=[];
      $("#map-undo").disabled=true;
      renderWorldMapCanvas(map);
      renderWorldMapDetails(currentWorldMapPlace());
    }
    function rememberMapState(map=currentWorldMap()) {
      if(!map)return;
      mapUndoStack.push(JSON.parse(JSON.stringify(map.objects)));
      if(mapUndoStack.length>30)mapUndoStack.shift();
      $("#map-undo").disabled=false;
    }
    function undoMapChange() {
      const map=currentWorldMap();
      const snapshot=mapUndoStack.pop();
      if(!map||!snapshot)return;
      map.objects=snapshot;
      if(!map.objects.some(item=>item.id===activeMapPlaceId))activeMapPlaceId=null;
      save();
      renderWorldMapCanvas(map);
      renderWorldMapDetails(currentWorldMapPlace());
    }
    function setMapTool(tool) {
      activeMapTool=tool;
      $("#map-canvas").dataset.tool=tool==="background"?"move":tool;
      document.querySelectorAll("[data-map-tool]").forEach(button=>button.classList.toggle("active",button.dataset.mapTool===tool));
      $("#map-area-palette").hidden=tool!=="background";
      $("#map-area-toggle").setAttribute("aria-expanded",String(tool==="background"));
      $("#map-symbol-palette").hidden=tool!=="symbol";
      $("#map-symbol-toggle").setAttribute("aria-expanded",String(tool==="symbol"));
      $("#map-terrain-palette").hidden=tool!=="terrain";
      $("#map-terrain-toggle").setAttribute("aria-expanded",String(tool==="terrain"));
      $("#map-eraser-palette").hidden=tool!=="eraser";
      $("#map-eraser-toggle").setAttribute("aria-expanded",String(tool==="eraser"));
      $("#map-eraser-preview").setAttribute("visibility",tool==="eraser"?"visible":"hidden");
      const instructions={
        move:"คลิกวัตถุเพื่อเลือกและดูรายละเอียด · ลากวัตถุเพื่อเคลื่อนย้าย · ลากพื้นที่ว่างเพื่อเลื่อนแผนที่",
        background:"เลือกพื้นดินหรือมหาสมุทรเพื่อเปลี่ยนพื้นหลังของแผนที่ทั้งผืน",
        terrain:`เลือกพื้นผิว${mapTerrains.find(item=>item.id===activeMapTerrain)?.name||""} แล้วลากวาดให้ปลายเส้นกลับมาใกล้จุดเริ่ม`,
        eraser:`ลากเพื่อลบพื้นที่ส่วนเกิน · ขนาดแปรง ${activeMapEraserSize}`,
        river:"ลากวาดแนวแม่น้ำ แล้วปล่อยเมาส์เพื่อสร้างเส้น · ปรับความกว้างได้จากรายละเอียด",
        road:"ลากวาดถนนหรือเส้นทาง แล้วปล่อยเมาส์เพื่อสร้างเส้น · ปรับความกว้างได้จากรายละเอียด",
        city:"คลิกบนแผนที่เพื่อปักเมือง แล้วแก้ชื่อและรายละเอียดทางขวา",
        place:"คลิกบนแผนที่เพื่อปักสถานที่สำคัญ",
        label:"คลิกบนแผนที่เพื่อวางป้ายข้อความ",
        symbol:`เลือกสัญลักษณ์${mapSymbols.find(symbol=>symbol.id===activeMapSymbol)?.name||""} แล้วคลิกบนแผนที่เพื่อวาง`
      };
      $("#map-tool-instructions").textContent=instructions[tool]||instructions.move;
    }
    function setMapFullscreen(enabled) {
      const workspace=$("#maps .map-workspace");
      const button=$("#map-fullscreen-toggle");
      workspace.classList.toggle("map-workspace-fullscreen",enabled);
      button.setAttribute("aria-pressed",String(enabled));
      button.title=enabled?"ออกจากเต็มจอ":"ขยายแผนที่เต็มจอ";
      button.innerHTML=enabled?'<span class="map-tool-icon">⛶</span>ย่อกลับ':'<span class="map-tool-icon">⛶</span>เต็มจอ';
    }
    function updateMapEraserPreview(point) {
      const preview=$("#map-eraser-preview");
      preview.setAttribute("cx",point.x);
      preview.setAttribute("cy",point.y);
      preview.setAttribute("r",activeMapEraserSize/2);
      preview.setAttribute("visibility","visible");
    }
    function finishMapErasing() {
      if(!mapErasing)return;
      const erase=mapErasing;
      mapErasing=null;
      $("#map-draft-path").setAttribute("visibility","hidden");
      $("#map-eraser-preview").setAttribute("visibility","hidden");
      const map=currentWorldMap();
      if(!map)return;
      const polygons=map.objects.filter(item=>["land","terrain"].includes(item.kind)&&item.points.length>=3&&item.visible);
      if(!polygons.length)return;
      mapUndoStack.push(JSON.parse(erase.before));
      if(mapUndoStack.length>30)mapUndoStack.shift();
      $("#map-undo").disabled=false;
      polygons.forEach(item=>{
        if(!Array.isArray(item.erasures))item.erasures=[];
        item.erasures.push({points:erase.points.map(point=>({...point})),size:erase.size});
      });
      map.objects=map.objects.filter(item=>!polygons.includes(item)||hasVisibleMapTerrain(item));
      save();
      renderWorldMapCanvas(map);
      renderWorldMapDetails(currentWorldMapPlace());
    }
    function hasVisibleMapTerrain(item) {
      const canvas=document.createElement("canvas");
      canvas.width=1000;
      canvas.height=620;
      const context=canvas.getContext("2d",{willReadFrequently:true});
      if(!context)throw new Error("Could not create map eraser verification canvas");
      const points=item.points;
      context.beginPath();
      context.moveTo(points[0].x,points[0].y);
      points.slice(1).forEach(point=>context.lineTo(point.x,point.y));
      context.closePath();
      context.fillStyle="#fff";
      context.fill();
      context.strokeStyle="#fff";
      context.lineWidth=2;
      context.lineJoin="round";
      context.stroke();
      context.globalCompositeOperation="destination-out";
      (item.erasures||[]).forEach(erase=>{
        if(!erase.points.length)return;
        context.beginPath();
        context.lineWidth=erase.size;
        context.lineCap="round";
        context.lineJoin="round";
        if(erase.points.length===1){
          const point=erase.points[0];
          context.arc(point.x,point.y,erase.size/2,0,Math.PI*2);
          context.fill();
        }else{
          context.moveTo(erase.points[0].x,erase.points[0].y);
          erase.points.slice(1).forEach(point=>context.lineTo(point.x,point.y));
          context.stroke();
        }
      });
      context.globalCompositeOperation="source-over";
      (item.replacements||[]).forEach(replacement=>{
        if(replacement.length<3)return;
        context.beginPath();
        context.moveTo(replacement[0].x,replacement[0].y);
        replacement.slice(1).forEach(point=>context.lineTo(point.x,point.y));
        context.closePath();
        context.fillStyle="#fff";
        context.fill();
        context.strokeStyle="#fff";
        context.lineWidth=4;
        context.lineJoin="round";
        context.stroke();
      });
      const minX=Math.max(0,Math.floor(Math.min(...points.map(point=>point.x))-2));
      const maxX=Math.min(1000,Math.ceil(Math.max(...points.map(point=>point.x))+2));
      const minY=Math.max(0,Math.floor(Math.min(...points.map(point=>point.y))-2));
      const maxY=Math.min(620,Math.ceil(Math.max(...points.map(point=>point.y))+2));
      const pixels=context.getImageData(minX,minY,Math.max(1,maxX-minX),Math.max(1,maxY-minY)).data;
      for(let index=3;index<pixels.length;index+=4)if(pixels[index]>16)return true;
      return false;
    }
    function mapPointFromEvent(event) {
      const svg=$("#map-canvas");
      const point=svg.createSVGPoint();
      point.x=event.clientX;
      point.y=event.clientY;
      const mapped=point.matrixTransform(svg.getScreenCTM().inverse());
      return {x:Math.round(Math.min(1000,Math.max(0,mapped.x))*10)/10,y:Math.round(Math.min(620,Math.max(0,mapped.y))*10)/10};
    }
    function findNearestTerrainBoundary(point,maxScreenDistance=54) {
      const svg=$("#map-canvas"),matrix=svg.getScreenCTM();
      const screenPoint=svg.createSVGPoint();
      screenPoint.x=point.x;
      screenPoint.y=point.y;
      const target=screenPoint.matrixTransform(matrix);
      let nearest=null;
      for(const object of currentWorldMap()?.objects||[]){
        if(!["land","terrain"].includes(object.kind)||!object.visible||object.points.length<3)continue;
        const ring=object.points.slice();
        if(ring.length>2&&Math.hypot(ring[0].x-ring[ring.length-1].x,ring[0].y-ring[ring.length-1].y)<1)ring.pop();
        for(let edgeIndex=0;edgeIndex<ring.length;edgeIndex++){
          const a=ring[edgeIndex],b=ring[(edgeIndex+1)%ring.length];
          const dx=b.x-a.x,dy=b.y-a.y,lengthSquared=dx*dx+dy*dy;
          if(!lengthSquared)continue;
          const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/lengthSquared));
          const candidatePoint={x:a.x+t*dx,y:a.y+t*dy};
          if(isMapPointErased(object,candidatePoint))continue;
          const svgPoint=svg.createSVGPoint();
          svgPoint.x=candidatePoint.x;
          svgPoint.y=candidatePoint.y;
          const screenCandidate=svgPoint.matrixTransform(matrix);
          const distance=Math.hypot(target.x-screenCandidate.x,target.y-screenCandidate.y);
          if(distance<=maxScreenDistance&&(!nearest||distance<nearest.distance)){
            nearest={objectId:object.id,edgeIndex,t,point:candidatePoint,distance};
          }
        }
        (object.erasures||[]).forEach((erase,eraseIndex)=>{
          const boundary=erasureBoundaryRing(erase);
          for(let edgeIndex=0;edgeIndex<boundary.length;edgeIndex++){
            const a=boundary[edgeIndex],b=boundary[(edgeIndex+1)%boundary.length];
            const dx=b.x-a.x,dy=b.y-a.y,lengthSquared=dx*dx+dy*dy;
            if(!lengthSquared)continue;
            const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/lengthSquared));
            const candidatePoint={x:a.x+t*dx,y:a.y+t*dy};
            const svgPoint=svg.createSVGPoint();
            svgPoint.x=candidatePoint.x;
            svgPoint.y=candidatePoint.y;
            const screenCandidate=svgPoint.matrixTransform(matrix);
            const distance=Math.hypot(target.x-screenCandidate.x,target.y-screenCandidate.y);
            if(distance<=maxScreenDistance&&(!nearest||distance<nearest.distance)){
              nearest={objectId:object.id,edgeIndex,t,point:candidatePoint,distance,isErasure:true,eraseIndex};
            }
          }
        });
      }
      return nearest;
    }
    function erasureBoundaryRing(erase) {
      const points=erase.points||[];
      if(!points.length)return [];
      const radius=erase.size/2;
      if(points.length===1){
        return Array.from({length:32},(_,index)=>{
          const angle=index*Math.PI*2/32;
          return {x:points[0].x+Math.cos(angle)*radius,y:points[0].y+Math.sin(angle)*radius};
        });
      }
      const plus=[],minus=[],tangents=[];
      points.forEach((point,index)=>{
        const previous=points[Math.max(0,index-1)],next=points[Math.min(points.length-1,index+1)];
        const dx=next.x-previous.x,dy=next.y-previous.y,length=Math.hypot(dx,dy)||1;
        const tangent={x:dx/length,y:dy/length};
        tangents.push(tangent);
        plus.push({x:point.x-tangent.y*radius,y:point.y+tangent.x*radius});
        minus.push({x:point.x+tangent.y*radius,y:point.y-tangent.x*radius});
      });
      const arc=(center,from,to,direction)=>{
        const result=[];
        const start=Math.atan2(from.y-center.y,from.x-center.x);
        const finish=Math.atan2(to.y-center.y,to.x-center.x);
        const delta=direction>0?(finish-start+Math.PI*2)%(Math.PI*2):-((start-finish+Math.PI*2)%(Math.PI*2));
        const segments=Math.max(2,Math.ceil(Math.abs(delta)*radius/3));
        for(let index=1;index<segments;index++){
          const angle=start+delta*index/segments;
          result.push({x:center.x+Math.cos(angle)*radius,y:center.y+Math.sin(angle)*radius});
        }
        return result;
      };
      const endArc=arc(points[points.length-1],plus[plus.length-1],minus[minus.length-1],1);
      const startArc=arc(points[0],minus[0],plus[0],1);
      return [...plus,...endArc,...minus.reverse(),...startArc];
    }
    function isMapPointErased(object,point) {
      return (object.erasures||[]).some(erase=>{
        const radius=erase.size/2;
        if(erase.points.length===1)return Math.hypot(point.x-erase.points[0].x,point.y-erase.points[0].y)<=radius;
        for(let index=1;index<erase.points.length;index++){
          const a=erase.points[index-1],b=erase.points[index];
          const dx=b.x-a.x,dy=b.y-a.y,lengthSquared=dx*dx+dy*dy;
          const t=lengthSquared?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/lengthSquared)):0;
          if(Math.hypot(point.x-(a.x+t*dx),point.y-(a.y+t*dy))<=radius)return true;
        }
        return false;
      });
    }
    function ringWithBoundarySnaps(object,snaps,sourcePoints=object.points) {
      const ring=sourcePoints.slice();
      if(ring.length>2&&Math.hypot(ring[0].x-ring[ring.length-1].x,ring[0].y-ring[ring.length-1].y)<1)ring.pop();
      const points=[];
      let startIndex=-1,endIndex=-1;
      for(let edgeIndex=0;edgeIndex<ring.length;edgeIndex++){
        points.push({...ring[edgeIndex]});
        const edgeSnaps=snaps.filter(([,snap])=>snap.edgeIndex===edgeIndex).sort((a,b)=>a[1].t-b[1].t);
        for(const [key,snap] of edgeSnaps){
          const index=points.length;
          points.push({...snap.point});
          if(key==="start")startIndex=index;
          else endIndex=index;
        }
      }
      return {points,startIndex,endIndex};
    }
    function boundaryArc(points,from,to,direction) {
      const arc=[{...points[from]}];
      let index=from;
      while(index!==to&&arc.length<=points.length+1){
        index=(index+direction+points.length)%points.length;
        arc.push({...points[index]});
      }
      return arc;
    }
    function polygonArea(points) {
      let sum=0;
      for(let index=0;index<points.length;index++){
        const current=points[index],next=points[(index+1)%points.length];
        sum+=current.x*next.y-next.x*current.y;
      }
      return Math.abs(sum/2);
    }
    function polygonCentroid(points) {
      let crossSum=0,x=0,y=0;
      for(let index=0;index<points.length;index++){
        const current=points[index],next=points[(index+1)%points.length];
        const cross=current.x*next.y-next.x*current.y;
        crossSum+=cross;
        x+=(current.x+next.x)*cross;
        y+=(current.y+next.y)*cross;
      }
      if(Math.abs(crossSum)<1)return points.reduce((center,point)=>({x:center.x+point.x/points.length,y:center.y+point.y/points.length}),{x:0,y:0});
      return {x:x/(3*crossSum),y:y/(3*crossSum)};
    }
    function pointInPolygon(point,polygon) {
      let inside=false;
      for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
        const a=polygon[i],b=polygon[j];
        if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
      }
      return inside;
    }
    function mapPolygonBounds(points) {
      return {
        left:Math.min(...points.map(point=>point.x)),
        right:Math.max(...points.map(point=>point.x)),
        top:Math.min(...points.map(point=>point.y)),
        bottom:Math.max(...points.map(point=>point.y))
      };
    }
    function mapPolygonBoundsOverlap(first,second) {
      const a=mapPolygonBounds(first),b=mapPolygonBounds(second);
      return a.left<=b.right&&a.right>=b.left&&a.top<=b.bottom&&a.bottom>=b.top;
    }
    function pointToSegmentDistance(point,a,b) {
      const dx=b.x-a.x,dy=b.y-a.y,lengthSquared=dx*dx+dy*dy;
      const t=lengthSquared?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/lengthSquared)):0;
      return Math.hypot(point.x-(a.x+t*dx),point.y-(a.y+t*dy));
    }
    function stitchDrawingToTerrainBoundary(drawing,endSnap) {
      const startSnap=drawing.startSnap;
      if(!startSnap||!endSnap||startSnap.objectId!==endSnap.objectId)return false;
      if(startSnap.isErasure||endSnap.isErasure){
        if(!startSnap.isErasure||!endSnap.isErasure||startSnap.eraseIndex!==endSnap.eraseIndex)return false;
        return stitchDrawingToErasureBoundary(drawing,startSnap,endSnap);
      }
      const object=currentWorldMap()?.objects.find(item=>item.id===startSnap.objectId);
      if(!object)return false;
      const {points:ring,startIndex,endIndex}=ringWithBoundarySnaps(object,[["start",startSnap],["end",endSnap]]);
      if(startIndex<0||endIndex<0||startIndex===endIndex)return false;
      const stroke=drawing.points.map(point=>({...point}));
      stroke[0]={...startSnap.point};
      stroke[stroke.length-1]={...endSnap.point};
      const candidates=[1,-1].map(direction=>{
        const arc=boundaryArc(ring,endIndex,startIndex,direction);
        const polygon=stroke.concat(arc.slice(1,-1));
        return {polygon,area:polygonArea(polygon),center:polygonCentroid(polygon)};
      });
      const valid=candidates.filter(candidate=>
        !pointInPolygon(candidate.center,object.points)&&
        !pointInPolygon(polygonCentroid(object.points),candidate.polygon)
      );
      const selected=(valid.length?valid:candidates).sort((a,b)=>a.area-b.area)[0];
      drawing.points=selected.polygon;
      return true;
    }
    function stitchDrawingToErasureBoundary(drawing,startSnap,endSnap) {
      const object=currentWorldMap()?.objects.find(item=>item.id===startSnap.objectId);
      const erase=object?.erasures?.[startSnap.eraseIndex];
      if(!object||!erase)return false;
      const {points:ring,startIndex,endIndex}=ringWithBoundarySnaps(object,[["start",startSnap],["end",endSnap]],erasureBoundaryRing(erase));
      if(startIndex<0||endIndex<0||startIndex===endIndex)return false;
      const stroke=drawing.points.map(point=>({...point}));
      stroke[0]={...startSnap.point};
      stroke[stroke.length-1]={...endSnap.point};
      const candidates=[1,-1].map(direction=>{
        const arc=boundaryArc(ring,endIndex,startIndex,direction);
        const polygon=stroke.concat(arc.slice(1,-1));
        return {polygon,area:polygonArea(polygon),center:polygonCentroid(polygon)};
      });
      const valid=candidates.filter(candidate=>
        pointInPolygon(candidate.center,object.points)&&
        isPointWithinErasure(candidate.center,erase)
      );
      const selected=(valid.length?valid:candidates).sort((a,b)=>a.area-b.area)[0];
      drawing.points=selected.polygon;
      return true;
    }
    function isPointWithinErasure(point,erase) {
      const radius=erase.size/2;
      if(erase.points.length===1)return Math.hypot(point.x-erase.points[0].x,point.y-erase.points[0].y)<=radius;
      for(let index=1;index<erase.points.length;index++){
        if(pointToSegmentDistance(point,erase.points[index-1],erase.points[index])<=radius)return true;
      }
      return false;
    }
    function zoomMap(amount,center) {
      const svg=$("#map-canvas");
      const old=svg.viewBox.baseVal;
      const point=center||{x:old.x+old.width/2,y:old.y+old.height/2};
      const anchorX=(point.x-old.x)/old.width,anchorY=(point.y-old.y)/old.height;
      const nextZoom=Math.min(5,Math.max(1,mapZoom*amount));
      if(nextZoom===1){
        mapZoom=1;
        svg.setAttribute("viewBox","0 0 1000 620");
        updateMapZoomControls();
        return;
      }
      const width=1000/nextZoom,height=620/nextZoom;
      mapZoom=nextZoom;
      svg.setAttribute("viewBox",`${point.x-anchorX*width} ${point.y-anchorY*height} ${width} ${height}`);
      updateMapZoomControls();
    }
    function updateMapZoomControls() {
      $("#map-zoom-level").textContent=`${Math.round(mapZoom*100)}%`;
      $("#map-zoom-out").disabled=mapZoom<=1;
      $("#map-zoom-in").disabled=mapZoom>=5;
      $("#map-zoom-reset").disabled=false;
    }
    function addMapObject(kind,point) {
      const map=currentWorldMap();
      if(!map)return null;
      rememberMapState(map);
      const object={
        id:`map-object-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
        kind,
        type:mapObjectKindLabel(kind),
        symbolId:kind==="symbol"||kind==="city"?activeMapSymbol:"mountain",
        name:kind==="label"?"ป้ายข้อความ":"",
        x:point.x,y:point.y,points:[],
        color:mapObjectColor(kind),visible:true,
        region:"",population:"",climate:"",governance:"",
        description:"",history:"",significance:"",routes:"",secrets:"",subtitle:""
      };
      map.objects.push(object);
      activeMapPlaceId=object.id;
      save();
      renderWorldMapCanvas(map);
      renderWorldMapDetails(object);
      const name=$("#map-place-name");
      if(name){name.focus();name.select();}
      return object;
    }
    function drawingDistanceOnScreen(first,second) {
      const svg=$("#map-canvas"),matrix=svg.getScreenCTM();
      const toScreen=point=>{
        const svgPoint=svg.createSVGPoint();
        svgPoint.x=point.x;
        svgPoint.y=point.y;
        return svgPoint.matrixTransform(matrix);
      };
      const start=toScreen(first),end=toScreen(second);
      return Math.hypot(start.x-end.x,start.y-end.y);
    }
    function appendMapDrawingPoint(drawing,point) {
      const last=drawing.points[drawing.points.length-1];
      if(!last)return drawing.points.push({...point});
      const distance=Math.hypot(point.x-last.x,point.y-last.y);
      if(distance<.75)return;
      const segments=Math.max(1,Math.ceil(distance/2));
      for(let index=1;index<=segments;index++){
        const ratio=index/segments;
        drawing.points.push({
          x:Math.round((last.x+(point.x-last.x)*ratio)*10)/10,
          y:Math.round((last.y+(point.y-last.y)*ratio)*10)/10
        });
      }
    }
    function finishMapDrawing(finalPoint) {
      if(!mapDrawing)return;
      const drawing=mapDrawing;
      const endSnap=["land","terrain"].includes(drawing.kind)&&finalPoint
        ?findNearestTerrainBoundary(finalPoint)
        :null;
      if(finalPoint){
        appendMapDrawingPoint(drawing,finalPoint);
      }
      mapDrawing=null;
      $("#map-draft-path").setAttribute("visibility","hidden");
      $("#map-finish-drawing").hidden=true;
      if((["land","terrain"].includes(drawing.kind)&&drawing.points.length<3)||(["river","road"].includes(drawing.kind)&&drawing.points.length<2)){
        setMapTool(drawing.kind==="terrain"?"terrain":"move");
        if(drawing.kind==="terrain")$("#map-tool-instructions").textContent="วาดไม่ครบจุด · ลากเส้นให้เป็นพื้นที่ปิด แล้วปล่อยเมาส์เพื่อบันทึก";
        return;
      }
      const joinedBoundary=["land","terrain"].includes(drawing.kind)&&stitchDrawingToTerrainBoundary(drawing,endSnap);
      if(["land","terrain"].includes(drawing.kind)&&!joinedBoundary){
        const first=drawing.points[0],last=drawing.points[drawing.points.length-1];
        if(drawingDistanceOnScreen(first,last)>60){
          setMapTool(drawing.kind==="terrain"?"terrain":"move");
          $("#map-tool-instructions").textContent="พื้นที่ยังปิดไม่สนิท · ลากปลายเส้นกลับใกล้จุดเริ่มแล้วปล่อย หรือกด Escape เพื่อยกเลิก";
          return;
        }
        drawing.points[drawing.points.length-1]={...first};
      }
      const map=currentWorldMap();
      if(!map)return;
      mapSuppressClickUntil=Date.now()+100;
      rememberMapState(map);
      if(["land","terrain"].includes(drawing.kind)){
        map.objects.forEach(item=>{
          if(!["land","terrain"].includes(item.kind)||!mapPolygonBoundsOverlap(item.points,drawing.points))return;
          if(!Array.isArray(item.replacements))item.replacements=[];
          item.replacements.push(drawing.points.map(point=>({...point})));
        });
      }
      const object={
        id:`map-object-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
        kind:drawing.kind,type:mapObjectKindLabel(drawing.kind),
        terrainId:drawing.kind==="terrain"?activeMapTerrain:drawing.kind==="land"?activeMapArea:"plains",
        name:"",x:0,y:0,points:drawing.points,
        strokeWidth:drawing.kind==="road"?5:6,
        color:drawing.kind==="terrain"?(mapTerrains.find(item=>item.id===activeMapTerrain)?.color||mapObjectColor(drawing.kind)):mapObjectColor(drawing.kind),visible:true,
        region:"",population:"",climate:"",governance:"",
        description:"",history:"",significance:"",routes:"",secrets:"",subtitle:""
      };
      map.objects.push(object);
      activeMapPlaceId=object.id;
      save();
      renderWorldMapCanvas(map);
      renderWorldMapDetails(object);
      setMapTool(drawing.kind==="terrain"?"terrain":"move");
    }
    function removeMapObject(id) {
      const map=currentWorldMap();
      const object=map?.objects.find(item=>item.id===id);
      if(!map||!object)return;
      requestDeleteConfirmation(`ลบ “${mapObjectLabel(object)}” ออกจากแผนที่หรือไม่?`,()=>{
        rememberMapState(map);
        map.objects=map.objects.filter(item=>item.id!==id);
        if(activeMapPlaceId===id)activeMapPlaceId=null;
        save();
        renderWorldMapCanvas(map);
        renderWorldMapDetails(currentWorldMapPlace());
      },"ลบวัตถุนี้?","ลบวัตถุ");
    }
    function removeSelectedMapObjects() {
      const map=currentWorldMap();
      const ids=new Set(activeMapObjectIds);
      if(!map||!ids.size)return;
      const count=map.objects.filter(item=>ids.has(item.id)).length;
      if(!count)return;
      requestDeleteConfirmation(`ลบวัตถุที่เลือก ${count} ชิ้นออกจากแผนที่หรือไม่?`,()=>{
        rememberMapState(map);
        map.objects=map.objects.filter(item=>!ids.has(item.id));
        if(ids.has(activeMapPlaceId))activeMapPlaceId=null;
        activeMapObjectIds.clear();
        save();
        renderWorldMapCanvas(map);
        renderWorldMapDetails(currentWorldMapPlace());
      },"ลบวัตถุที่เลือก?","ลบทั้งหมด");
    }
    function renderLibrary() {
      $("#novel-grid").innerHTML = workspace.projects.length ? workspace.projects.map(project => `
        <article class="novel-card">
          <button type="button" class="novel-open-button" data-open-novel="${escapeHTML(project.id)}">
            <span class="novel-card-top"><span><span class="novel-title">${escapeHTML(project.title || "นิยายไม่มีชื่อ")}</span><span class="novel-genre">${escapeHTML(project.genre || "ยังไม่ได้ระบุแนวเรื่อง")}</span></span><span class="novel-cover">${escapeHTML((project.title || "น").slice(0,1))}</span></span>
            <span class="novel-meta"><span>${escapeHTML(checklistStatus(project))}</span><span>${project.characterCount??project.characters?.length??0} ตัวละคร</span></span>
          </button>
          <details class="novel-options">
            <summary aria-label="ตัวเลือกเพิ่มเติมสำหรับ ${escapeHTML(project.title || "นิยายไม่มีชื่อ")}" title="ตัวเลือกเพิ่มเติม">⋯</summary>
            <div class="novel-options-menu"><button type="button" data-delete-novel="${escapeHTML(project.id)}">ลบนิยายถาวร</button></div>
          </details>
        </article>`).join("") : `<div class="library-empty"><strong>ยังไม่มีนิยายในพื้นที่ทำงาน</strong>สร้างนิยายเรื่องแรกเพื่อเริ่มวางโครงเรื่องและเก็บไอเดีย</div>`;
      $("#novel-grid").querySelectorAll("[data-open-novel]").forEach(card => card.addEventListener("click", () => openNovel(card.dataset.openNovel)));
      $("#novel-grid").querySelectorAll("[data-delete-novel]").forEach(button => button.addEventListener("click", () => {
        const project=workspace.projects.find(item=>item.id===button.dataset.deleteNovel);
        if(!project)return;
        const confirmation=$("#delete-novel-confirmation");
        const dialog=$("#delete-novel-dialog");
        dialog.dataset.novelId=project.id;
        $("#delete-novel-message").textContent=`“${project.title||"นิยายไม่มีชื่อ"}” และข้อมูลทั้งหมดของเรื่องนี้จะถูกลบถาวร ไม่สามารถกู้คืนได้`;
        confirmation.value="";
        confirmation.placeholder=project.title||"นิยายไม่มีชื่อ";
        $("#confirm-delete-novel").disabled=true;
        button.closest("details").open=false;
        dialog.showModal();
        confirmation.focus();
      }));
      renderCheckins();
    }
    function showPage(page) {
      if (page !== "library" && !data) page = "library";
      if(page!=="phrases")cancelPhraseRenderQueue();
      if(page!=="chapters")cancelSpellingScan();
      $(".app").classList.toggle("assistant-mode",page==="assistant");
      $("#assistant-widget").hidden=!data;
      if(!data){
        $("#assistant-panel").hidden=true;
        $("#assistant-launcher").setAttribute("aria-expanded","false");
      }
      document.querySelectorAll(".page").forEach(section => section.classList.toggle("active", section.id === page));
      $("#library-link").classList.toggle("active", page === "library");
      document.querySelectorAll("#project-nav [data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === page));
      $("#project-nav").hidden = !data;
      $("#project-nav-label").hidden = !data;
      $("#save-state").hidden = !authenticatedUser;
      $("#crumb-separator").hidden = page === "library";
      const pageLabels = { overview:"หน้าหลัก", characters:"แผนผังตัวละคร", "character-info":"ข้อมูลตัวละคร", worldbuilding:"สารานุกรม", maps:"แผนที่", treatment:"ทรีตเมนต์", timeline:"ไทม์ไลน์", chapters:"เนื้อหารายตอน", vocabulary:"คลังคำศัพท์", phrases:"คลังสำนวน", assistant:"ปรึกษานิยาย" };
      $("#crumb-page").textContent = page === "library" ? "" : `${data.title || "นิยายไม่มีชื่อ"} / ${pageLabels[page] || ""}`;
      const renderPage=()=>{
        const container=document.getElementById(page);
        container?.querySelector(".project-data-load-error")?.remove();
        if (page !== "library") {
        if(page==="overview")syncFields();
        if(page==="assistant"){
          loadAssistantChat();
          checkAssistantConnection();
          $("#assistant-page-input").focus();
        }
        if (page === "characters") {
          if(pendingCharacterFocusId)$("#group-filter").value="";
          renderCharacters();
          fitGraphToBoard();
          if(pendingCharacterFocusId)centerCharacterNode(pendingCharacterFocusId);
        }
        if (page === "character-info") {
          renderCharacterRecords();
          if(pendingCharacterRecordFocusId){
            const target=$(`[data-character-record="${pendingCharacterRecordFocusId}"]`);
            if(target){
              target.classList.add("is-map-target");
              const rect=target.getBoundingClientRect();
              const top=window.scrollY+rect.top-(window.innerHeight-rect.height)/2;
              window.scrollTo({top:Math.max(0,top),behavior:"smooth"});
              window.setTimeout(()=>target.classList.remove("is-map-target"),2200);
            }
            pendingCharacterRecordFocusId=null;
          }
        }
        if (page === "worldbuilding") renderWorldbuilding();
        if (page === "maps") renderWorldMap();
        if (page === "treatment") renderTreatment();
        if (page === "timeline") renderTimeline();
        if (page === "chapters") renderChapters();
        if (page === "vocabulary") renderSpellingDictionary();
        if (page === "phrases") renderPhraseLibrary();
        }
        if(page==="library")renderLibrary();
      };
      const requiredSections=PAGE_PROJECT_SECTIONS[page]||[];
      const projectId=data?.id;
      const loaded=projectId?loadedSectionsFor(projectId):new Set();
      if(projectId&&data.storageSchema===2&&requiredSections.some(section=>!loaded.has(section))){
        const pageContainer=document.getElementById(page);
        pageContainer?.setAttribute("aria-busy","true");
        void ensureActiveProjectSections(projectId,requiredSections).then(()=>{
          if(document.querySelector(".page.active")?.id===page&&data?.id===projectId)renderPage();
        }).catch(error=>{
          console.error(`Could not load ${page} project data:`,error);
          if(document.querySelector(".page.active")?.id===page&&data?.id===projectId)showProjectLoadError(page,error);
        }).finally(()=>{
          pageContainer?.removeAttribute("aria-busy");
        });
        return;
      }
      renderPage();
    }
    const PROJECT_TOOL_ORDER_KEY="fable-project-tool-order-v1";
    function applyProjectToolOrder(order) {
      const nav=$("#project-nav");
      const buttons=[...nav.querySelectorAll("button[data-page]")];
      const byPage=new Map(buttons.map(button=>[button.dataset.page,button]));
      const preferred=Array.isArray(order)?order.filter((page,index)=>byPage.has(page)&&order.indexOf(page)===index):[];
      [...preferred,...byPage.keys()].filter((page,index,pages)=>pages.indexOf(page)===index).forEach(page=>nav.append(byPage.get(page)));
    }
    function saveProjectToolOrder() {
      try{
        localStorage.setItem(PROJECT_TOOL_ORDER_KEY,JSON.stringify([...$("#project-nav").querySelectorAll("button[data-page]")].map(button=>button.dataset.page)));
      }catch(error){
        console.error("Could not save project tool order:",error);
      }
    }
    function setupProjectToolReordering() {
      const nav=$("#project-nav");
      try{
        const saved=JSON.parse(localStorage.getItem(PROJECT_TOOL_ORDER_KEY)||"[]");
        applyProjectToolOrder(saved);
      }catch(error){
        console.error("Could not read project tool order:",error);
      }
      let activeDrag=null;
      let suppressNextClick=false;
      nav.addEventListener("pointerdown",event=>{
        const button=event.target.closest("#project-nav button[data-page]");
        if(!button||!event.isPrimary||event.button!==0||activeDrag)return;
        const sidebar=nav.closest(".sidebar");
        const scrollContainer=sidebar&&sidebar.scrollHeight>sidebar.clientHeight?sidebar:document.scrollingElement;
        const drag={button,pointerId:event.pointerId,pointerType:event.pointerType,startX:event.clientX,startY:event.clientY,startScrollLeft:nav.scrollLeft,startScrollTop:scrollContainer?.scrollTop||0,scrollContainer,offsetX:0,offsetY:0,moved:false,scrolling:null,timer:null};
        drag.timer=window.setTimeout(()=>{
          if(drag.scrolling)return;
          const bounds=button.getBoundingClientRect();
          drag.offsetX=event.clientX-bounds.left;
          drag.offsetY=event.clientY-bounds.top;
          drag.initialOrder=[...nav.querySelectorAll("button[data-page]")].map(item=>item.dataset.page).join(",");
          drag.placeholder=document.createElement("span");
          drag.placeholder.className="project-tool-placeholder";
          drag.placeholder.setAttribute("aria-hidden","true");
          drag.placeholder.style.cssText=`display:block;flex:0 0 ${bounds.width}px;width:${bounds.width}px;height:${bounds.height}px;visibility:hidden;pointer-events:none`;
          nav.insertBefore(drag.placeholder,button);
          drag.started=true;
          button.classList.add("is-reordering");
          button.style.position="fixed";
          button.style.left=`${bounds.left}px`;
          button.style.top=`${bounds.top}px`;
          button.style.width=`${bounds.width}px`;
          button.style.height=`${bounds.height}px`;
          button.style.zIndex="1000";
          button.style.pointerEvents="none";
          button.style.boxShadow="0 8px 24px #0008";
          button.style.cursor="grabbing";
          button.style.opacity=".55";
          document.body.append(button);
        },380);
        activeDrag=drag;
      });
      document.addEventListener("pointermove",event=>{
        const drag=activeDrag;
        if(!drag||event.pointerId!==drag.pointerId)return;
        if(!drag.started){
          const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;
          if(!drag.scrolling&&drag.pointerType==="touch"&&Math.hypot(dx,dy)>8){
            if(Math.abs(dx)>=Math.abs(dy)&&nav.scrollWidth>nav.clientWidth)drag.scrolling="horizontal";
            else if(drag.scrollContainer&&drag.scrollContainer.scrollHeight>drag.scrollContainer.clientHeight)drag.scrolling="vertical";
            if(drag.scrolling)clearTimeout(drag.timer);
          }
          if(drag.scrolling==="horizontal"){
            nav.scrollLeft=drag.startScrollLeft-dx;
            event.preventDefault();
            return;
          }
          if(drag.scrolling==="vertical"){
            drag.scrollContainer.scrollTop=drag.startScrollTop-dy;
            event.preventDefault();
            return;
          }
          if(Math.hypot(dx,dy)>8){
            clearTimeout(drag.timer);
            activeDrag=null;
            suppressNextClick=true;
            window.setTimeout(()=>{suppressNextClick=false;},0);
          }
          return;
        }
        event.preventDefault();
        drag.button.style.left=`${event.clientX-drag.offsetX}px`;
        drag.button.style.top=`${event.clientY-drag.offsetY}px`;
        const target=document.elementFromPoint(event.clientX,event.clientY)?.closest("#project-nav button[data-page]");
        if(!target||target===drag.button)return;
        const bounds=target.getBoundingClientRect();
        const horizontal=getComputedStyle(nav).display==="flex";
        const before=horizontal
          ?event.clientX<bounds.left+bounds.width/2
          :event.clientY<bounds.top+bounds.height/2;
        nav.insertBefore(drag.placeholder,before?target:target.nextSibling);
        drag.moved=drag.initialOrder!==[...nav.querySelectorAll("button[data-page],.project-tool-placeholder")].map(item=>item.dataset.page||drag.button.dataset.page).join(",");
      });
      const finishDrag=event=>{
        const drag=activeDrag;
        if(!drag||event.pointerId!==drag.pointerId)return;
        clearTimeout(drag.timer);
        if(drag.started){
          nav.insertBefore(drag.button,drag.placeholder);
          drag.placeholder.remove();
          drag.button.classList.remove("is-reordering");
          drag.button.style.cssText="";
          if(drag.moved)saveProjectToolOrder();
          suppressNextClick=true;
          window.setTimeout(()=>{suppressNextClick=false;},0);
        }else if(drag.scrolling){
          suppressNextClick=true;
          window.setTimeout(()=>{suppressNextClick=false;},0);
        }
        activeDrag=null;
      };
      document.addEventListener("pointerup",finishDrag);
      document.addEventListener("pointercancel",finishDrag);
      nav.addEventListener("click",event=>{
        if(!suppressNextClick)return;
        suppressNextClick=false;
        event.preventDefault();
        event.stopImmediatePropagation();
      },true);
    }
    let openNovelGeneration=0;
    async function openNovel(id) {
      const selectedProject=workspace.projects.find(project => project.id === id);
      if(!selectedProject)return;
      const generation=++openNovelGeneration;
      if(data&&data.id!==id){
        const previousIndex=workspace.projects.findIndex(project=>project.id===data.id);
        if(previousIndex>=0)workspace.projects[previousIndex]=summarizeProject(data);
        loadedSectionsFor(data.id).clear();
      }
      data=selectedProject.storageSchema===2?normalizeNovel(selectedProject):selectedProject;
      const projectIndex=workspace.projects.findIndex(project=>project.id===id);
      if(projectIndex>=0)workspace.projects[projectIndex]=data;
      if(data.storageSchema!==2)Object.keys(PROJECT_SECTIONS).forEach(section=>loadedSectionsFor(id).add(section));
      activeMapPlaceId=null;
      workspace.activeProjectId = data.id;
      try{
        await ensureActiveProjectSections(id,["overview"]);
        if(generation!==openNovelGeneration)return;
      }catch(error){
        console.error("Could not open novel data:",error);
        showProjectLoadError("overview",error);
        return;
      }
      showPage("overview");
      save(0);
    }
    async function loadFullProjectForBackup(summary) {
      if(summary.storageSchema!==2||hasLegacyProjectContent(summary)){
        return normalizeNovel(summary);
      }
      const project=normalizeNovel(summary);
      for(const section of Object.keys(PROJECT_SECTIONS)){
        Object.assign(project,await readProjectSection(summary,section));
      }
      ["storageSchema","characterCount","checklistStatus","chapterIndex","sectionVersions"].forEach(key=>delete project[key]);
      return project;
    }
    $("#export-workspace").addEventListener("click",async()=>{
      const button=$("#export-workspace");
      button.disabled=true;
      try{
        const projects=await Promise.all(workspace.projects.map(loadFullProjectForBackup));
        const backup={
          format:"fable-workspace-backup",
          version:1,
          exportedAt:new Date().toISOString(),
          workspace:{projects,activeProjectId:workspace.activeProjectId}
        };
        const blob=new Blob([JSON.stringify(backup,null,2)],{type:"application/json"});
        const url=URL.createObjectURL(blob);
        const link=document.createElement("a");
        link.href=url;
        link.download=`fable-backup-${localDateKey(new Date())}.json`;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      }catch(error){
        console.error("Could not export complete Fable workspace:",error);
        window.alert(`ส่งออกข้อมูลสำรองไม่สำเร็จ: ${error.message||"กรุณาลองใหม่"}`);
      }finally{
        button.disabled=false;
      }
    });
    $("#import-workspace").addEventListener("click",()=>$("#import-workspace-file").click());
    $("#import-workspace-file").addEventListener("change",async event=>{
      const file=event.target.files?.[0];
      event.target.value="";
      if(!file)return;
      try{
        const backup=JSON.parse(await file.text());
        const projects=backup?.format==="fable-workspace-backup"&&backup.version===1?backup.workspace?.projects:null;
        if(!Array.isArray(projects)||projects.some(project=>!project||typeof project!=="object"||typeof project.id!=="string")){
          throw new Error("ไฟล์นี้ไม่ใช่ข้อมูลสำรอง Fable ที่รองรับ");
        }
        const imported=projects.map(normalizeNovel);
        const merged=new Map(workspace.projects.map(project=>[project.id,project]));
        imported.forEach(project=>merged.set(project.id,project));
        workspace.projects=[...merged.values()];
        const activeId=backup.workspace.activeProjectId;
        if(imported.some(project=>project.id===activeId))workspace.activeProjectId=activeId;
        if(data&&imported.some(project=>project.id===data.id)){
          data=workspace.projects.find(project=>project.id===data.id)||null;
        }
        cacheWorkspaceLocally();
        if(authenticatedUser)await queueCloudWorkspaceSave();
        renderLibrary();
        alert(`นำเข้าข้อมูลนิยาย ${imported.length} เรื่องเรียบร้อยแล้ว\nข้อมูลที่มี ID เดียวกันจะถูกแทนที่ด้วยข้อมูลจากไฟล์สำรอง`);
      }catch(error){
        console.error("Could not import Fable backup:",error);
        alert(error.message||"นำเข้าข้อมูลไม่สำเร็จ");
      }
    });
    $("#library-link").addEventListener("click", () => { data = null; workspace.activeProjectId = null; showPage("library"); });
    $("#crumb-library").addEventListener("click", () => { data = null; workspace.activeProjectId = null; showPage("library"); });
    document.querySelectorAll("#project-nav [data-page], [data-goto]").forEach(button => button.addEventListener("click", () => showPage(button.dataset.page || button.dataset.goto)));
    setupProjectToolReordering();
    const addCharacter=()=>openCharacter();
    $("#add-character-record").addEventListener("click",addCharacter);
    $("#add-character-bottom").addEventListener("click",addCharacter);
    $("#add-character-record-bottom").addEventListener("click",addCharacter);
    $("#character-record-list").addEventListener("input",event=>{
      const input=event.target.closest("[data-character-record-id][data-character-field]");
      if(!input||!data)return;
      const person=data.characters.find(item=>item.id===input.dataset.characterRecordId);
      if(!person)return;
      if(input.dataset.characterField==="custom-value"){
        const field=person.customFields.find(item=>item.fieldId===input.dataset.customFieldId);
        if(!field)return;
        field.value=input.value;
        renderCharacterFieldSuggestions(input);
      }else if(input.dataset.characterField==="custom-label"){
        const definition=data.characterFieldDefinitions.find(item=>item.id===input.dataset.customFieldDefinitionId);
        if(!definition)return;
        definition.label=input.value;
        document.querySelectorAll(`[data-custom-field-definition-id="${definition.id}"]`).forEach(labelInput=>{
          if(labelInput!==input)labelInput.value=input.value;
        });
        document.querySelectorAll("[data-add-character-field]").forEach(select=>{
          const option=[...select.options].find(item=>item.value===definition.id);
          if(option)option.textContent=input.value;
        });
      }else{
        person[input.dataset.characterField]=input.value;
        if(input.dataset.characterField==="name"){
          const heading=input.closest(".character-record").querySelector(".character-record-name");
          heading.textContent=input.value||"ตัวละครไม่มีชื่อ";
        }
      }
      save();
    });
    $("#character-record-list").addEventListener("focusin",event=>{
      const input=event.target.closest(".character-custom-value");
      if(input)renderCharacterFieldSuggestions(input);
    });
    $("#character-record-list").addEventListener("focusout",event=>{
      const input=event.target.closest(".character-custom-value");
      if(input)window.setTimeout(()=>input.closest(".character-custom-entry")?.querySelector(".character-value-suggestions")?.classList.remove("open"),120);
      const sexControl=event.target.closest(".character-sex-control");
      if(sexControl)window.setTimeout(()=>{
        if(sexControl.contains(document.activeElement))return;
        sexControl.querySelector(".character-sex-options")?.classList.remove("open");
        sexControl.querySelector(".character-sex-toggle")?.setAttribute("aria-expanded","false");
      },120);
    });
    $("#character-record-list").addEventListener("keydown",event=>{
      const sexOption=event.target.closest(".character-sex-option");
      if(sexOption){
        const options=[...sexOption.closest(".character-sex-options").querySelectorAll(".character-sex-option")];
        const index=options.indexOf(sexOption);
        if(event.key==="ArrowDown"){
          event.preventDefault();
          options[index+1]?.focus();
        }else if(event.key==="ArrowUp"){
          event.preventDefault();
          if(index>0)options[index-1].focus();
          else sexOption.closest(".character-sex-control")?.querySelector("[data-character-field='sex']")?.focus();
        }else if(event.key==="Enter"||event.key===" "){
          event.preventDefault();
          sexOption.click();
        }else if(event.key==="Escape"){
          sexOption.closest(".character-sex-options")?.classList.remove("open");
          sexOption.closest(".character-sex-control")?.querySelector(".character-sex-toggle")?.setAttribute("aria-expanded","false");
          sexOption.closest(".character-sex-control")?.querySelector("[data-character-field='sex']")?.focus();
        }
        return;
      }
      const sexInput=event.target.closest("[data-character-field='sex']");
      if(sexInput&&event.key==="ArrowDown"){
        event.preventDefault();
        const control=sexInput.closest(".character-sex-control");
        control?.querySelector(".character-sex-options")?.classList.add("open");
        control?.querySelector(".character-sex-toggle")?.setAttribute("aria-expanded","true");
        control?.querySelector(".character-sex-option")?.focus();
        return;
      }
      const suggestion=event.target.closest(".character-value-suggestion");
      if(suggestion){
        const panel=suggestion.closest(".character-value-suggestions");
        const input=panel?.closest(".character-custom-entry")?.querySelector(".character-custom-value");
        const options=[...(panel?.querySelectorAll(".character-value-suggestion")||[])];
        const index=options.indexOf(suggestion);
        if(event.key==="ArrowDown"){
          event.preventDefault();
          options[index+1]?.focus();
        }else if(event.key==="ArrowUp"){
          event.preventDefault();
          if(index>0)options[index-1].focus();
          else input?.focus();
        }else if(event.key==="Escape"){
          panel?.classList.remove("open");
          input?.focus();
        }
        return;
      }
      const input=event.target.closest(".character-custom-value");
      if(!input)return;
      const panel=input.closest(".character-custom-entry")?.querySelector(".character-value-suggestions");
      if(event.key==="ArrowDown"&&panel?.classList.contains("open")){
        event.preventDefault();
        panel.querySelector(".character-value-suggestion")?.focus();
      }else if(event.key==="Escape"&&panel?.classList.contains("open")){
        panel.classList.remove("open");
      }
    });
    $("#character-record-list").addEventListener("mousedown",event=>{
      if(event.target.closest(".character-value-suggestion"))event.preventDefault();
      if(event.target.closest(".character-sex-option"))event.preventDefault();
    });
    $("#character-record-list").addEventListener("change",event=>{
      const appearanceSelect=event.target.closest('[data-character-field="firstAppearanceChapterId"]');
      if(appearanceSelect&&data){
        const person=data.characters.find(item=>item.id===appearanceSelect.dataset.characterRecordId);
        if(!person)return;
        const chapter=projectChapterOptions().find(item=>item.id===appearanceSelect.value);
        person.firstAppearanceChapterId=chapter?.id||"";
        if(chapter)person.firstAppearance=chapter.title||`ตอนที่ ${projectChapterOptions().indexOf(chapter)+1}`;
        else if(appearanceSelect.value==="")person.firstAppearance="";
        save();
        return;
      }
      const select=event.target.closest("[data-add-character-field]");
      if(!select||!data||!select.value)return;
      if(select.value==="__create__"){
        const characterId=select.dataset.addCharacterField;
        select.value="";
        openCharacterFieldDialog(characterId);
        return;
      }
      const person=data.characters.find(item=>item.id===select.dataset.addCharacterField);
      const definition=data.characterFieldDefinitions.find(item=>item.id===select.value);
      if(!person||!definition)return;
      if(!person.customFields.some(item=>item.fieldId===definition.id)){
        person.customFields.push({fieldId:definition.id,value:""});
        save();
      }
      renderCharacterRecords();
      $(`[data-custom-field-id="${definition.id}"][data-character-record-id="${person.id}"]`)?.focus();
    });
    $("#character-record-list").addEventListener("click",event=>{
      const sexToggle=event.target.closest("[data-toggle-character-sex]");
      if(sexToggle){
        const control=sexToggle.closest(".character-sex-control");
        const options=control?.querySelector(".character-sex-options");
        const isOpen=options?.classList.toggle("open")||false;
        sexToggle.setAttribute("aria-expanded",String(isOpen));
        return;
      }
      const sexOption=event.target.closest("[data-character-sex-option]");
      if(sexOption){
        const control=sexOption.closest(".character-sex-control");
        const input=control?.querySelector("[data-character-field='sex']");
        const person=data?.characters.find(item=>item.id===input?.dataset.characterRecordId);
        if(!input||!person)return;
        if(sexOption.dataset.characterSexOption==="กำหนดเอง"){
          input.value="";
          input.placeholder="กรอกเพศที่ต้องการ";
          person.sex="";
          save();
          control.querySelector(".character-sex-options").classList.remove("open");
          control.querySelector(".character-sex-toggle").setAttribute("aria-expanded","false");
          input.focus();
        }else{
          input.placeholder="เลือกหรือพิมพ์เพศ";
          input.value=sexOption.dataset.characterSexOption;
          input.dispatchEvent(new Event("input",{bubbles:true}));
          control.querySelector(".character-sex-options").classList.remove("open");
          control.querySelector(".character-sex-toggle").setAttribute("aria-expanded","false");
          input.focus();
        }
        return;
      }
      const suggestion=event.target.closest(".character-value-suggestion");
      if(suggestion){
        const entry=suggestion.closest(".character-custom-entry");
        const input=entry?.querySelector(".character-custom-value");
        if(input){
          input.value=suggestion.dataset.suggestionValue;
          input.dispatchEvent(new Event("input",{bubbles:true}));
          input.focus();
          entry.querySelector(".character-value-suggestions")?.classList.remove("open");
        }
        return;
      }
      const focusButton=event.target.closest("[data-focus-character]");
      if(focusButton){
        pendingCharacterFocusId=focusButton.dataset.focusCharacter;
        showPage("characters");
        return;
      }
      const deleteRecord=event.target.closest("[data-delete-character-record]");
      if(deleteRecord&&data){
        const person=data.characters.find(item=>item.id===deleteRecord.dataset.deleteCharacterRecord);
        if(!person)return;
        const dialog=$("#delete-character-record-dialog");
        dialog.dataset.characterId=person.id;
        $("#delete-character-record-message").textContent=`ยืนยันลบ “${person.name||"ตัวละครไม่มีชื่อ"}” หรือไม่? ข้อมูลตัวละครและความสัมพันธ์ในแผนผังจะถูกลบถาวร`;
        dialog.showModal();
        return;
      }
      const removeButton=event.target.closest("[data-remove-character-field]");
      if(removeButton&&data){
        const person=data.characters.find(item=>item.id===removeButton.dataset.characterId);
        const definition=data.characterFieldDefinitions.find(item=>item.id===removeButton.dataset.removeCharacterField);
        const field=person?.customFields.find(item=>item.fieldId===removeButton.dataset.removeCharacterField);
        if(!person||!field)return;
        requestDeleteConfirmation(`นำหัวข้อ “${definition?.label||"ข้อมูลเพิ่มเติม"}” และค่าของหัวข้อนี้ออกจากตัวละคร “${person.name||"ตัวละครไม่มีชื่อ"}” หรือไม่?`,()=>{
          person.customFields=person.customFields.filter(item=>item.fieldId!==removeButton.dataset.removeCharacterField);
          pruneCharacterFieldDefinitions();
          save();
          renderCharacterRecords();
        },"นำหัวข้อออกจากตัวละคร?","นำหัวข้อออก");
      }
    });
    const characterFieldDialog=$("#character-field-dialog");
    const closeCharacterFieldDialog=()=>characterFieldDialog.close();
    $("#close-character-field-dialog").addEventListener("click",closeCharacterFieldDialog);
    $("#cancel-character-field-dialog").addEventListener("click",closeCharacterFieldDialog);
    $("#character-field-form").addEventListener("submit",event=>{
      event.preventDefault();
      if(!data)return;
      const person=data.characters.find(item=>item.id===characterFieldDialog.dataset.characterId);
      const label=$("#new-character-field-name").value.trim();
      if(!person||!label)return;
      let definition=data.characterFieldDefinitions.find(item=>item.label.toLocaleLowerCase()===label.toLocaleLowerCase());
      if(!definition){
        definition={id:`character-field-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,label};
        data.characterFieldDefinitions.push(definition);
      }
      if(!person.customFields.some(item=>item.fieldId===definition.id))person.customFields.push({fieldId:definition.id,value:""});
      save();
      closeCharacterFieldDialog();
      renderCharacterRecords();
      $(`[data-custom-field-id="${definition.id}"][data-character-record-id="${person.id}"]`)?.focus();
    });
    const worldbuildingToc=$("#worldbuilding-toc");
    const clearWorldbuildingSectionDrag=()=>{
      if(!worldbuildingSectionDrag)return;
      clearTimeout(worldbuildingSectionDrag.timer);
      worldbuildingSectionDrag.source?.classList.remove("is-dragging");
      worldbuildingSectionDrag.target?.classList.remove("is-drop-target");
      worldbuildingSectionDrag=null;
    };
    worldbuildingToc.addEventListener("pointerdown",event=>{
      const handle=event.target.closest("[data-worldbuilding-drag-section]");
      if(!handle||event.button!==0||!data)return;
      clearWorldbuildingSectionDrag();
      const sectionId=handle.dataset.worldbuildingDragSection;
      const source=handle.closest("[data-worldbuilding-section-item]");
      const drag={sectionId,source,startX:event.clientX,startY:event.clientY,pointerId:event.pointerId,active:false,timer:null,target:null};
      drag.timer=setTimeout(()=>{
        if(worldbuildingSectionDrag!==drag)return;
        drag.active=true;
        source.classList.add("is-dragging");
      },260);
      worldbuildingSectionDrag=drag;
    });
    document.addEventListener("pointermove",event=>{
      const drag=worldbuildingSectionDrag;
      if(!drag||drag.pointerId!==event.pointerId)return;
      if(!drag.active){
        if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>9){
          clearTimeout(drag.timer);
          drag.timer=null;
        }
        return;
      }
      event.preventDefault();
      const target=document.elementFromPoint(event.clientX,event.clientY)?.closest("[data-worldbuilding-section-item]");
      if(!target||target===drag.source)return;
      drag.target?.classList.remove("is-drop-target");
      drag.target=target;
      target.classList.add("is-drop-target");
      const bounds=target.getBoundingClientRect();
      worldbuildingToc.insertBefore(drag.source,event.clientY<bounds.top+bounds.height/2?target:target.nextSibling);
    },{passive:false});
    document.addEventListener("pointerup",event=>{
      const drag=worldbuildingSectionDrag;
      if(!drag||drag.pointerId!==event.pointerId)return;
      if(drag.active&&data){
        const orderedIds=[...worldbuildingToc.querySelectorAll(":scope > [data-worldbuilding-section-item]")].map(item=>item.dataset.worldbuildingSectionItem);
        const sectionsById=new Map(data.worldbuilding.customSections.map(section=>[section.id,section]));
        data.worldbuilding.customSections=orderedIds.map(id=>sectionsById.get(id)).filter(Boolean);
        renderWorldbuildingIndex();
        save();
      }
      clearWorldbuildingSectionDrag();
    });
    document.addEventListener("pointercancel",event=>{
      if(worldbuildingSectionDrag?.pointerId===event.pointerId)clearWorldbuildingSectionDrag();
    });
    $("#worldbuilding").addEventListener("click",event=>{
      if(!data)return;
      const collapseSection=event.target.closest("[data-worldbuilding-collapse-section]");
      if(collapseSection){
        const sectionId=collapseSection.dataset.worldbuildingCollapseSection;
        if(collapsedWorldbuildingSections.has(sectionId))collapsedWorldbuildingSections.delete(sectionId);
        else collapsedWorldbuildingSections.add(sectionId);
        renderWorldbuildingIndex();
        return;
      }
      const searchResult=event.target.closest("[data-worldbuilding-search-type]");
      if(searchResult){
        $("#worldbuilding-search").value="";
        navigateWorldbuildingEntry(searchResult.dataset.worldbuildingSearchType,searchResult.dataset.worldbuildingSearchId);
        return;
      }
      const modeToggle=event.target.closest("[data-worldbuilding-toggle-mode]");
      if(modeToggle){
        worldbuildingReadMode=!worldbuildingReadMode;
        renderWorldbuilding();
        return;
      }
      const wikiLink=event.target.closest("[data-worldbuilding-link-id]");
      if(wikiLink){
        if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        navigateWorldbuildingEntry(wikiLink.dataset.worldbuildingLinkType,wikiLink.dataset.worldbuildingLinkId);
        return;
      }
      const createLink=event.target.closest("[data-worldbuilding-create-link]");
      if(createLink){
        const sourceId=activeWorldbuildingEntry?.id;
        const parentSection=data.worldbuilding.customSections.find(section=>
          section.id===sourceId||section.details.some(detail=>detail.id===sourceId)
        );
        const sourcePage=data.worldbuilding.linkedPages?.find(page=>page.id===sourceId);
        const page={id:`worldbuilding-page-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,title:createLink.dataset.worldbuildingCreateLink,content:"",aliases:[],parentSectionId:parentSection?.id||sourcePage?.parentSectionId||""};
        if(!Array.isArray(data.worldbuilding.linkedPages))data.worldbuilding.linkedPages=[];
        data.worldbuilding.linkedPages.push(page);
        save(700);
        navigateWorldbuildingEntry("linked",page.id,false);
        $(`[data-worldbuilding-linked-title="${page.id}"]`)?.focus();
        return;
      }
      const sectionLink=event.target.closest("[data-worldbuilding-select-section]");
      if(sectionLink){
        navigateWorldbuildingEntry("section",sectionLink.dataset.worldbuildingSelectSection);
        return;
      }
      const detailLink=event.target.closest("[data-worldbuilding-select-detail]");
      if(detailLink){
        navigateWorldbuildingEntry("detail",detailLink.dataset.detailId);
      }
    });
    $("#worldbuilding").addEventListener("input",event=>{
      if(!data)return;
      const title=event.target.closest("[data-worldbuilding-section-title]");
      const content=event.target.closest("[data-worldbuilding-section-content]");
      const detailTitle=event.target.closest("[data-worldbuilding-detail-title]");
      const detailContent=event.target.closest("[data-worldbuilding-detail-content]");
      const detailAliases=event.target.closest("[data-worldbuilding-detail-aliases]");
      const linkedTitle=event.target.closest("[data-worldbuilding-linked-title]");
      const linkedContent=event.target.closest("[data-worldbuilding-linked-content]");
      if(title||content){
        const sectionId=title?.dataset.worldbuildingSectionTitle||content?.dataset.worldbuildingSectionContent;
        const section=data.worldbuilding.customSections.find(item=>item.id===sectionId);
        if(!section)return;
        if(title)section.title=title.value;
        if(content){
          section.content=content.value;
          resizeWorldbuildingEditor(content);
        }
        queueWorldbuildingIndexRefresh(500);
        save(700);
        return;
      }
      if(detailTitle||detailContent||detailAliases){
        const detailId=detailTitle?.dataset.worldbuildingDetailTitle||detailContent?.dataset.worldbuildingDetailContent||detailAliases?.dataset.worldbuildingDetailAliases;
        const detail=data.worldbuilding.customSections.flatMap(section=>section.details).find(item=>item.id===detailId);
        if(!detail)return;
        if(detailTitle)detail.title=detailTitle.value;
        if(detailAliases){
          const title=detail.title.trim().toLocaleLowerCase();
          detail.aliases=[...new Set(detailAliases.value.split(/[,\n]/).map(alias=>alias.trim()).filter(alias=>alias&&alias.toLocaleLowerCase()!==title))];
        }
        if(detailContent){
          detail.content=detailContent.value;
          resizeWorldbuildingEditor(detailContent);
        }
      }else if(linkedTitle||linkedContent){
        const pageId=linkedTitle?.dataset.worldbuildingLinkedTitle||linkedContent?.dataset.worldbuildingLinkedContent;
        const page=data.worldbuilding.linkedPages?.find(item=>item.id===pageId);
        if(!page)return;
        if(linkedTitle){
          const previousTitle=linkedTitle.dataset.originalTitle.trim();
          if(previousTitle&&previousTitle!==linkedTitle.value.trim()&&!page.aliases.includes(previousTitle))page.aliases.push(previousTitle);
          page.title=linkedTitle.value;
        }
        if(linkedContent){
          page.content=linkedContent.value;
          resizeWorldbuildingEditor(linkedContent);
        }
      }else return;
      queueWorldbuildingIndexRefresh(500);
      save(700);
    });
    $("#worldbuilding-search").addEventListener("input",()=>{
      clearTimeout(worldbuildingSearchTimer);
      worldbuildingSearchTimer=setTimeout(()=>{
        worldbuildingSearchTimer=null;
        if(worldbuildingIndexTimer){
          clearTimeout(worldbuildingIndexTimer);
          worldbuildingIndexTimer=null;
          renderWorldbuildingIndex();
        }
        applyWorldbuildingSearch();
      },100);
    });
    $("#add-worldbuilding-section").addEventListener("click",()=>{
      if(!data)return;
      const section={id:`worldbuilding-section-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,title:"",content:"",details:[]};
      data.worldbuilding.customSections.push(section);
      activeWorldbuildingEntry={type:"section",id:section.id};
      worldbuildingReadMode=false;
      save();
      renderWorldbuilding();
      $(`[data-worldbuilding-section-title="${section.id}"]`)?.focus();
    });
    $("#worldbuilding-custom-list").addEventListener("click",event=>{
      if(!data)return;
      if(event.target.closest("#worldbuilding-empty-add")){
        $("#add-worldbuilding-section").click();
        return;
      }
      const addDetail=event.target.closest("[data-add-worldbuilding-detail]");
      if(addDetail){
        const section=data.worldbuilding.customSections.find(item=>item.id===addDetail.dataset.addWorldbuildingDetail);
        if(!section)return;
        const detail={id:`worldbuilding-detail-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,title:"",content:""};
        section.details.push(detail);
        activeWorldbuildingEntry={type:"detail",id:detail.id};
        worldbuildingReadMode=false;
        save();
        renderWorldbuilding();
        $(`[data-worldbuilding-detail-title="${detail.id}"]`)?.focus();
        return;
      }
      const deleteLinkedPage=event.target.closest("[data-delete-worldbuilding-linked-page]");
      if(deleteLinkedPage){
        const page=data.worldbuilding.linkedPages?.find(item=>item.id===deleteLinkedPage.dataset.deleteWorldbuildingLinkedPage);
        if(!page)return;
        requestDeleteConfirmation(`ลบบทความเชื่อมโยง “${page.title||"บทความที่ยังไม่มีชื่อ"}” หรือไม่? ลิงก์ที่อ้างถึงบทความนี้จะกลายเป็นลิงก์ที่ยังไม่มีปลายทาง`,()=>{
          data.worldbuilding.linkedPages=data.worldbuilding.linkedPages.filter(item=>item.id!==page.id);
          if(activeWorldbuildingEntry?.type==="linked"&&activeWorldbuildingEntry.id===page.id){
            const fallback=data.worldbuilding.customSections.find(section=>section.id===page.parentSectionId)||data.worldbuilding.customSections[0];
            activeWorldbuildingEntry=fallback?{type:"section",id:fallback.id}:null;
          }
          save();
          renderWorldbuilding();
        },"ลบบทความเชื่อมโยง?","ลบบทความ");
        return;
      }
      const deleteDetail=event.target.closest("[data-delete-worldbuilding-detail]");
      if(deleteDetail){
        const section=data.worldbuilding.customSections.find(item=>item.id===deleteDetail.dataset.deleteWorldbuildingDetail);
        const detail=section?.details.find(item=>item.id===deleteDetail.dataset.detailId);
        if(!section||!detail)return;
        requestDeleteConfirmation(`ลบบทความ “${detail.title||"บทความที่ยังไม่มีชื่อ"}” หรือไม่?`,()=>{
          section.details=section.details.filter(item=>item.id!==detail.id);
          if(activeWorldbuildingEntry?.type==="detail"&&activeWorldbuildingEntry.id===detail.id)activeWorldbuildingEntry={type:"section",id:section.id};
          save();
          renderWorldbuilding();
        },"ลบบทความนี้?","ลบบทความ");
        return;
      }
      const deleteSection=event.target.closest("[data-delete-worldbuilding-section]");
      if(deleteSection){
        const section=data.worldbuilding.customSections.find(item=>item.id===deleteSection.dataset.deleteWorldbuildingSection);
        if(!section)return;
        requestDeleteConfirmation(`ลบหมวด “${section.title||"หมวดที่ยังไม่มีชื่อ"}” และบทความทั้งหมดภายในหรือไม่?`,()=>{
          data.worldbuilding.customSections=data.worldbuilding.customSections.filter(item=>item.id!==section.id);
          if(activeWorldbuildingEntry?.id===section.id||section.details.some(detail=>detail.id===activeWorldbuildingEntry?.id)){
            const fallback=data.worldbuilding.customSections[0];
            activeWorldbuildingEntry=fallback?{type:"section",id:fallback.id}:null;
          }
          save();
          renderWorldbuilding();
        },"ลบหมวดนี้?","ลบหมวด");
      }
    });
    $("#world-map-select").addEventListener("change",()=>{
      if(!data)return;
      data.maps.activeMapId=$("#world-map-select").value;
      activeMapPlaceId=null;
      activeMapObjectIds.clear();
      mapUndoStack=[];
      save();
      renderWorldMap();
    });
    $("#world-map-name").addEventListener("input",event=>{
      const map=currentWorldMap();
      if(!map)return;
      map.name=event.target.value;
      const option=[...$("#world-map-select").options].find(item=>item.value===map.id);
      if(option)option.textContent=map.name||"แผนที่ไม่มีชื่อ";
      refreshCustomSelect($("#world-map-select"));
      save();
    });
    $("#world-map-description").addEventListener("input",event=>{
      const map=currentWorldMap();
      if(!map)return;
      map.description=event.target.value;
      save();
    });
    $("#world-map-base").addEventListener("change",event=>{
      const map=currentWorldMap();
      if(!map)return;
      map.baseTerrainId=event.target.value;
      renderMapBase(map);
      renderMapAreaPalette();
      save();
    });
    $("#atlas-illustrated").addEventListener("change",event=>{
      const map=currentWorldMap();
      if(!map)return;
      map.illustrated=event.target.checked;
      renderMapBase(map);
      renderWorldMapCanvas(map);
      save();
    });
    const atlasDialog=$("#atlas-dialog");
    $("#add-world-map").addEventListener("click",()=>atlasDialog.showModal());
    $("#atlas-cancel").addEventListener("click",()=>atlasDialog.close());
    atlasDialog.addEventListener("click",event=>{
      const card=event.target.closest("[data-atlas-template]");
      if(!card)return;
      const template=card.dataset.atlasTemplate;
      atlasDialog.close();
      if(!data)return;
      const map=makeWorldMap(`แผนที่ ${data.maps.items.length+1}`);
      if(template!=="blank"){
        const game=template==="raid";
        map.illustrated=true;
        map.name=game?"เส้นทางสู่รังมังกร":"อาณาจักรแห่งสายหมอก";
        const sites=game?[
          ["guild","เมืองนักเดินทาง",300,370,"1–10","รับตราสมาคมเพื่อเปิดประตูเหมือง"],
          ["mine","เหมืองคริสตัล",490,310,"10–25","ตามหาคาราวานที่หายไป"],
          ["dragonLair","รังมังกรเถ้าถ่าน",660,230,"25–40","รวบรวมกุญแจจากผู้พิทักษ์"]
        ]:[
          ["castle","นครหลวง",330,330,"",""],
          ["shrine","ศาลเจ้าแห่งคำสาบาน",485,235,"",""],
          ["harbor","ท่าเรือแสงสุดท้าย",700,395,"",""]
        ];
        map.objects.push({id:map.id+"-route",kind:"road",name:game?"เส้นทางผจญภัย":"ทางหลวงเก่า",color:"#deb67a",strokeWidth:4,points:sites.map(([, ,x,y])=>({x,y}))});
        for(const [symbolId,name,x,y,levels,quest] of sites){
          map.objects.push({id:map.id+"-"+symbolId,kind:"symbol",symbolId,name,x,y,levels,quest,color:"#e4bb77"});
        }
      }
      data.maps.items.push(map);
      data.maps.activeMapId=map.id;
      activeMapPlaceId=null;
      activeMapObjectIds.clear();
      mapUndoStack=[];
      save();
      renderWorldMap();
      $("#world-map-name").focus();
      $("#world-map-name").select();
    });
    $("#delete-world-map").addEventListener("click",()=>{
      const map=currentWorldMap();
      if(!map||data.maps.items.length<=1)return;
      requestDeleteConfirmation(`ลบแผนที่ “${map.name||"แผนที่ไม่มีชื่อ"}” และวัตถุ ${map.objects.length} ชิ้นภายในหรือไม่?`,()=>{
        data.maps.items=data.maps.items.filter(item=>item.id!==map.id);
        data.maps.activeMapId=data.maps.items[0].id;
        activeMapPlaceId=null;
        activeMapObjectIds.clear();
        mapUndoStack=[];
        save();
        renderWorldMap();
      },"ลบแผนที่นี้?","ลบแผนที่");
    });
    $("#map-tool-instructions").addEventListener("click",()=>$("#map-canvas").focus());
    $("#map-fullscreen-toggle").addEventListener("click",()=>setMapFullscreen(!$("#maps .map-workspace").classList.contains("map-workspace-fullscreen")));
    document.querySelectorAll("[data-map-tool]:not(#map-area-toggle):not(#map-symbol-toggle):not(#map-terrain-toggle):not(#map-eraser-toggle)").forEach(button=>button.addEventListener("click",()=>setMapTool(button.dataset.mapTool)));
    $("#map-area-toggle").addEventListener("click",()=>setMapTool(activeMapTool==="background"?"move":"background"));
    $("#map-area-palette").addEventListener("click",event=>{
      const choice=event.target.closest("[data-map-area]");
      const map=currentWorldMap();
      if(!choice||!map)return;
      activeMapArea=choice.dataset.mapArea;
      map.baseTerrainId=activeMapArea;
      renderMapBase(map);
      $("#world-map-base").value=activeMapArea;
      refreshCustomSelect($("#world-map-base"));
      renderMapAreaPalette();
      save();
      setMapTool("background");
    });
    $("#map-symbol-toggle").addEventListener("click",()=>{
      const palette=$("#map-symbol-palette");
      const open=palette.hidden;
      setMapTool(open?"symbol":"move");
    });
    $("#map-symbol-palette").addEventListener("click",event=>{
      const choice=event.target.closest("[data-map-symbol]");
      if(!choice)return;
      activeMapSymbol=choice.dataset.mapSymbol;
      renderMapSymbolPalette();
      setMapTool("symbol");
    });
    $("#map-eraser-toggle").addEventListener("click",()=>setMapTool(activeMapTool==="eraser"?"move":"eraser"));
    $("#map-eraser-size").addEventListener("input",event=>{
      activeMapEraserSize=Number(event.target.value);
      $("#map-eraser-size-value").textContent=String(activeMapEraserSize);
      $("#map-eraser-preview").setAttribute("r",activeMapEraserSize/2);
      if(activeMapTool==="eraser")$("#map-tool-instructions").textContent=`ลากเพื่อลบพื้นที่ส่วนเกิน · ขนาดแปรง ${activeMapEraserSize}`;
    });
    $("#map-terrain-toggle").addEventListener("click",()=>setMapTool(activeMapTool==="terrain"?"move":"terrain"));
    $("#map-terrain-palette").addEventListener("click",event=>{
      const choice=event.target.closest("[data-map-terrain]");
      if(!choice)return;
      activeMapTerrain=choice.dataset.mapTerrain;
      renderMapTerrainPalette();
      setMapTool("terrain");
    });
    $("#map-undo").addEventListener("click",undoMapChange);
    $("#map-layer-delete-selected").addEventListener("click",removeSelectedMapObjects);
    $("#map-finish-drawing").addEventListener("click",finishMapDrawing);
    $("#map-zoom-in").addEventListener("click",()=>zoomMap(1.2));
    $("#map-zoom-out").addEventListener("click",()=>zoomMap(1/1.2));
    $("#map-zoom-reset").addEventListener("click",()=>{
      mapZoom=1;
      $("#map-canvas").setAttribute("viewBox","0 0 1000 620");
      updateMapZoomControls();
    });
    $("#map-detail-fields").addEventListener("input",event=>{
      const field=event.target.closest("[data-map-place-key]");
      const place=currentWorldMapPlace();
      if(!field||!place)return;
      place[field.dataset.mapPlaceKey]=field.dataset.mapPlaceKey==="strokeWidth"?Number(field.value):field.value;
      if(field.dataset.mapPlaceKey==="strokeWidth"){
        const label=$("#map-place-width-value");
        if(label)label.textContent=field.value;
      }
      save();
      if(["name","subtitle","strokeWidth","color"].includes(field.dataset.mapPlaceKey))renderWorldMapCanvas(currentWorldMap());
    });
    $("#map-detail-fields").addEventListener("change",event=>{
      const field=event.target.closest("[data-map-place-key]");
      const place=currentWorldMapPlace();
      if(!field||!place)return;
      place[field.dataset.mapPlaceKey]=field.dataset.mapPlaceKey==="strokeWidth"?Number(field.value):field.value;
      if(field.dataset.mapPlaceKey==="terrainId")renderWorldMapDetails(place);
      save();
      renderWorldMapCanvas(currentWorldMap());
    });
    $("#map-detail-fields").addEventListener("focusin",event=>{
      if(event.target.closest("[data-map-place-key]")){
        mapUndoSnapshot=JSON.stringify(currentWorldMap()?.objects||[]);
      }
    });
    $("#map-detail-fields").addEventListener("focusout",event=>{
      if(!event.target.closest("[data-map-place-key]"))return;
      if(mapUndoSnapshot&&mapUndoSnapshot!==JSON.stringify(currentWorldMap()?.objects||[])){
        mapUndoStack.push(JSON.parse(mapUndoSnapshot));
        if(mapUndoStack.length>30)mapUndoStack.shift();
        $("#map-undo").disabled=false;
      }
      mapUndoSnapshot=null;
    });
    $("#map-places-list").addEventListener("click",event=>{
      const row=event.target.closest("[data-select-map-place]");
      const visibility=event.target.closest("[data-toggle-map-visibility]");
      const remove=event.target.closest("[data-remove-map-object]");
      const multiSelect=event.target.closest("[data-select-map-object]");
      if(visibility){
        const map=currentWorldMap(),item=map?.objects.find(object=>object.id===visibility.dataset.toggleMapVisibility);
        if(!map||!item)return;
        rememberMapState(map);
        item.visible=!item.visible;
        save();
        scheduleWorldMapCanvasRender();
        return;
      }
      if(remove){removeMapObject(remove.dataset.removeMapObject);return;}
      if(row){
        activeMapObjectIds.clear();
        activeMapPlaceId=row.dataset.selectMapPlace;
        renderWorldMapCanvas(currentWorldMap());
        renderWorldMapDetails(currentWorldMapPlace());
      }
    });
    $("#map-places-list").addEventListener("change",event=>{
      const checkbox=event.target.closest("[data-select-map-object]");
      if(!checkbox)return;
      if(checkbox.checked)activeMapObjectIds.add(checkbox.dataset.selectMapObject);
      else activeMapObjectIds.delete(checkbox.dataset.selectMapObject);
      renderWorldMapCanvas(currentWorldMap());
    });
    $("#map-select-all").addEventListener("change",event=>{
      const objects=currentWorldMap()?.objects||[];
      activeMapObjectIds=event.target.checked?new Set(objects.map(item=>item.id)):new Set();
      renderWorldMapCanvas(currentWorldMap());
    });
    $("#map-canvas").addEventListener("pointerdown",event=>{
      if(!data)return;
      const svg=$("#map-canvas");
      if(event.button===1){
        const view=svg.viewBox.baseVal;
        mapPan={startX:event.clientX,startY:event.clientY,viewBox:{x:view.x,y:view.y,width:view.width,height:view.height},pointerId:event.pointerId};
        svg.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      const feature=event.target.closest("[data-map-object]"),point=mapPointFromEvent(event);
      if(activeMapTool==="eraser"){
        mapErasing={points:[point],size:activeMapEraserSize,before:JSON.stringify(currentWorldMap()?.objects||[])};
        updateMapEraserPreview(point);
        renderWorldMapCanvas(currentWorldMap());
        svg.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      if(["land","terrain","river","road"].includes(activeMapTool)){
        const startSnap=["land","terrain"].includes(activeMapTool)?findNearestTerrainBoundary(point):null;
        mapDrawing={kind:activeMapTool,points:[startSnap?{...startSnap.point}:point],startSnap};
        $("#map-draft-path").setAttribute("d",mapPathData(mapDrawing.points));
        $("#map-draft-path").setAttribute("visibility","visible");
        svg.setPointerCapture(event.pointerId);
        $("#map-finish-drawing").hidden=false;
        event.preventDefault();
        return;
      }
      if(!["move","background"].includes(activeMapTool))return;
      if(feature&&(event.shiftKey||event.ctrlKey||event.metaKey)){
        const id=feature.dataset.mapObject;
        if(activeMapObjectIds.has(id))activeMapObjectIds.delete(id);
        else activeMapObjectIds.add(id);
        activeMapPlaceId=id;
        renderWorldMapCanvas(currentWorldMap());
        renderWorldMapDetails(currentWorldMapPlace());
        mapSuppressClickUntil=Date.now()+150;
        event.preventDefault();
        return;
      }
      if(feature){
        const map=currentWorldMap(),item=map?.objects.find(object=>object.id===feature.dataset.mapObject);
        if(!item)return;
        activeMapPlaceId=item.id;
        activeMapObjectIds.clear();
        if(activeMapTool!=="move"){
          renderWorldMapCanvas(currentWorldMap());
          renderWorldMapDetails(item);
          mapSuppressClickUntil=Date.now()+150;
          event.preventDefault();
          return;
        }
        svg.setPointerCapture(event.pointerId);
        mapPlaceDrag={id:item.id,start:point,originalX:item.x,originalY:item.y,originalPoints:item.points.map(value=>({...value})),before:JSON.stringify(map.objects),moved:false};
        mapSuppressClickUntil=Date.now()+100;
        renderWorldMapCanvas(map);
        renderWorldMapDetails(item);
        event.preventDefault();
      }else{
        activeMapPlaceId=null;
        renderWorldMapCanvas(currentWorldMap());
        renderWorldMapDetails(null);
        if(activeMapTool==="move"){
          svg.setPointerCapture(event.pointerId);
          const view=svg.viewBox.baseVal;
          mapPan={startX:event.clientX,startY:event.clientY,viewBox:{x:view.x,y:view.y,width:view.width,height:view.height}};
        }
      }
    });
    $("#map-canvas").addEventListener("pointermove",event=>{
      const pointerPoint=mapPointFromEvent(event);
      if(activeMapTool==="eraser")updateMapEraserPreview(pointerPoint);
      if(mapPan){
        const svg=$("#map-canvas"),view=mapPan.viewBox,rect=svg.getBoundingClientRect();
        const dx=(event.clientX-mapPan.startX)/rect.width*view.width,dy=(event.clientY-mapPan.startY)/rect.height*view.height;
        svg.setAttribute("viewBox",`${view.x-dx} ${view.y-dy} ${view.width} ${view.height}`);
        return;
      }
      if(mapErasing){
        appendMapDrawingPoint(mapErasing,pointerPoint);
        updateMapLiveEraserMasks();
        return;
      }
      if(mapDrawing){
        const point=pointerPoint,last=mapDrawing.points[mapDrawing.points.length-1];
        if(Math.hypot(point.x-last.x,point.y-last.y)>1.5){
          appendMapDrawingPoint(mapDrawing,point);
          $("#map-draft-path").setAttribute("d",mapPathData(mapDrawing.points));
        }
        return;
      }
      if(mapPlaceDrag){
        const map=currentWorldMap(),item=map?.objects.find(object=>object.id===mapPlaceDrag.id);
        if(!item)return;
        const point=mapPointFromEvent(event),dx=point.x-mapPlaceDrag.start.x,dy=point.y-mapPlaceDrag.start.y;
        if(Math.abs(dx)+Math.abs(dy)>4)mapPlaceDrag.moved=true;
        if(["land","terrain","river","road"].includes(item.kind)){
          item.points=mapPlaceDrag.originalPoints.map(value=>({x:value.x+dx,y:value.y+dy}));
        }else{
          item.x=mapPlaceDrag.originalX+dx;
          item.y=mapPlaceDrag.originalY+dy;
        }
        renderWorldMapCanvas(map);
        return;
      }
    });
    $("#map-canvas").addEventListener("pointerup",event=>{
      if(mapPan&&mapPan.pointerId===event.pointerId){mapPan=null;return;}
      if(mapErasing){appendMapDrawingPoint(mapErasing,mapPointFromEvent(event));finishMapErasing();return;}
      if(mapDrawing){finishMapDrawing(mapPointFromEvent(event));return;}
      if(mapPlaceDrag){
        if(mapPlaceDrag.moved){
          mapUndoStack.push(JSON.parse(mapPlaceDrag.before));
          if(mapUndoStack.length>30)mapUndoStack.shift();
          $("#map-undo").disabled=false;
          save();
          renderWorldMapCanvas(currentWorldMap());
        }
        mapPlaceDrag=null;
      }
      mapPan=null;
    });
    $("#map-canvas").addEventListener("pointercancel",()=>{
      if(mapPan){mapPan=null;return;}
      if(mapErasing){finishMapErasing();return;}
      if(mapDrawing){
        const lastPoint=mapDrawing.points[mapDrawing.points.length-1];
        finishMapDrawing(lastPoint);
      }
      mapPlaceDrag=null;
      mapPan=null;
    });
    $("#map-canvas").addEventListener("click",event=>{
      if(Date.now()<mapSuppressClickUntil)return;
      if(activeMapTool==="label"||activeMapTool==="symbol"){
        const point=mapPointFromEvent(event);
        addMapObject(activeMapTool==="symbol"&&activeMapSymbol==="city"?"city":activeMapTool,point);
      }
    });
    $("#map-canvas").addEventListener("wheel",event=>{
      event.preventDefault();
      zoomMap(event.deltaY<0?1.12:1/1.12,mapPointFromEvent(event));
    },{passive:false});
    document.addEventListener("keydown",event=>{
      const textarea=event.target;
      if(!(textarea instanceof HTMLTextAreaElement)||event.key!=="Tab"||event.altKey||event.ctrlKey||event.metaKey)return;
      event.preventDefault();
      const value=textarea.value;
      const start=textarea.selectionStart;
      const end=textarea.selectionEnd;
      if(start===end){
        if(!event.shiftKey){
          textarea.setRangeText("\t",start,end,"end");
        }else{
          const lineStart=value.lastIndexOf("\n",start-1)+1;
          const beforeCaret=value.slice(lineStart,start);
          const indentation=beforeCaret.match(/(\t| {1,4})$/)?.[0];
          if(!indentation)return;
          textarea.setRangeText("",start-indentation.length,start,"end");
        }
      }else{
        const lineStart=value.lastIndexOf("\n",start-1)+1;
        const selectionEndsAtLineStart=value[end-1]==="\n";
        const selectedEnd=selectionEndsAtLineStart?end-1:end;
        const nextNewline=value.indexOf("\n",selectedEnd);
        const lineEnd=nextNewline<0?value.length:nextNewline;
        const lines=value.slice(lineStart,lineEnd).split("\n");
        const replacement=lines.map(line=>{
          if(!event.shiftKey)return `\t${line}`;
          return line.replace(/^(?:\t| {1,4})/,"");
        }).join("\n");
        textarea.setRangeText(replacement,lineStart,lineEnd,"select");
      }
      textarea.dispatchEvent(new Event("input",{bubbles:true}));
    });
    document.addEventListener("keydown",event=>{
      if(!$("#maps").classList.contains("active"))return;
      if(event.key==="Escape"&&mapErasing){
        mapErasing=null;
        $("#map-draft-path").setAttribute("visibility","hidden");
        renderWorldMapCanvas(currentWorldMap());
        setMapTool("move");
      }else if(event.key==="Escape"&&mapDrawing){
        const drawingKind=mapDrawing.kind;
        mapDrawing=null;
        $("#map-draft-path").setAttribute("visibility","hidden");
        $("#map-finish-drawing").hidden=true;
        setMapTool(drawingKind==="terrain"?"terrain":"move");
      }else if(event.key==="Escape"&&$("#maps .map-workspace").classList.contains("map-workspace-fullscreen")){
        setMapFullscreen(false);
      }else if((event.ctrlKey||event.metaKey)&&event.key.toLocaleLowerCase()==="z"&&!event.target.matches("input,textarea,[contenteditable='true']")){
        event.preventDefault();
        undoMapChange();
      }
    });
    $("#delete-map-place").addEventListener("click",()=>{
      const place=currentWorldMapPlace();
      if(place)removeMapObject(place.id);
    });
    document.querySelectorAll("[data-key]").forEach(input => input.addEventListener("input", () => {
      if (!data) return;
      data[input.dataset.key] = input.value;
      if(input.dataset.key==="genre")renderGenreCategories();
      if (input.dataset.key === "title") { $("#novel-heading").textContent = input.value || "หน้าหลักของนิยาย"; $("#crumb-page").textContent = `${input.value || "นิยายไม่มีชื่อ"} / หน้าหลัก`; }
      save();
    }));
    $("#genre-picker-toggle").addEventListener("click",()=>{
      const picker=$("#genre-picker");
      const menu=$("#genre-category-menu");
      const expanded=$("#genre-picker-toggle").getAttribute("aria-expanded")==="true";
      $("#genre-picker-toggle").setAttribute("aria-expanded",String(!expanded));
      picker.classList.toggle("open",!expanded);
      menu.hidden=expanded;
    });
    $("#genre-category-menu").addEventListener("click",event=>{
      const button=event.target.closest("[data-genre-category]");
      if(!button)return;
      const genres=$("#genre").value.split("·").map(genre=>genre.trim()).filter(Boolean);
      const selected=button.dataset.genreCategory;
      const updated=genres.includes(selected)?genres.filter(genre=>genre!==selected):[...genres,selected];
      $("#genre").value=updated.join(" · ");
      $("#genre").dispatchEvent(new Event("input",{bubbles:true}));
    });
    document.addEventListener("click",event=>{
      if(event.target.closest("#genre-picker"))return;
      $("#genre-picker").classList.remove("open");
      $("#genre-category-menu").hidden=true;
      $("#genre-picker-toggle").setAttribute("aria-expanded","false");
    });
    $("#status").addEventListener("change",()=>{
      if(!data)return;
      data.status=$("#status").value==="เขียนจบแล้ว"?"เขียนจบแล้ว":checklistStatus({...data,status:""});
      updateProgress();
      renderLibrary();
      save();
    });
    $("#checklist").addEventListener("input", event => {
      const input = event.target.closest("[data-checklist-title]");
      if (!input || !data) return;
      const item = data.checklist.items.find(entry => entry.id === input.dataset.checklistTitle);
      if (!item) return;
      item.title = input.value;
      updateProgress();
      save();
    });
    $("#checklist").addEventListener("change", event => {
      const checkbox = event.target.closest("[data-checklist-done]");
      if (!checkbox || !data) return;
      const item = data.checklist.items.find(entry => entry.id === checkbox.dataset.checklistDone);
      if (!item) return;
      item.done = checkbox.checked;
      renderChecklist(); save();
    });
    $("#checklist").addEventListener("click", event => {
      if (!data) return;
      const currentButton = event.target.closest("[data-checklist-current]");
      const deleteButton = event.target.closest("[data-checklist-delete]");
      if (currentButton) data.checklist.currentId = currentButton.dataset.checklistCurrent;
      if (deleteButton) {
        const id = deleteButton.dataset.checklistDelete;
        const item=data.checklist.items.find(entry=>entry.id===id);
        if(!item)return;
        requestDeleteConfirmation(`ลบรายการ “${item.title||"รายการที่ยังไม่มีชื่อ"}” ออกจากเช็กลิสต์หรือไม่?`,()=>{
          data.checklist.items = data.checklist.items.filter(entry => entry.id !== id);
          if (data.checklist.currentId === id) data.checklist.currentId = data.checklist.items[0]?.id || null;
          renderChecklist();
          save();
        },"ลบรายการเช็กลิสต์?","ลบรายการ");
      }
      if (currentButton) { renderChecklist(); save(); }
    });
    $("#add-checklist-item").addEventListener("click", () => {
      if (!data) return;
      const item = { id:`task-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, title:"", done:false };
      data.checklist.items.push(item);
      if (!data.checklist.currentId) data.checklist.currentId = item.id;
      renderChecklist(); save();
      $(`[data-checklist-title="${item.id}"]`)?.focus();
    });
    function openChapterWordArchiveDatabase() {
      if(chapterWordArchiveDatabasePromise)return chapterWordArchiveDatabasePromise;
      chapterWordArchiveDatabasePromise=new Promise((resolve,reject)=>{
        const request=indexedDB.open("fable-test-word-archive-v1",1);
        request.onupgradeneeded=()=>{
          const database=request.result;
          if(!database.objectStoreNames.contains("files")){
            const store=database.createObjectStore("files",{keyPath:"id"});
            store.createIndex("novelId","novelId",{unique:false});
          }
        };
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error||new Error("เปิดคลังไฟล์ Word ไม่สำเร็จ"));
        request.onblocked=()=>reject(new Error("คลังไฟล์กำลังถูกใช้งานในแท็บอื่น กรุณาปิดแท็บอื่นที่กำลังใช้คลังไฟล์แล้วลองอีกครั้ง"));
      }).catch(error=>{
        chapterWordArchiveDatabasePromise=null;
        throw error;
      });
      return chapterWordArchiveDatabasePromise;
    }
    function chapterWordArchiveTransactionDone(transaction) {
      return new Promise((resolve,reject)=>{
        transaction.oncomplete=()=>resolve();
        transaction.onabort=()=>reject(transaction.error||new Error("ไม่สามารถบันทึกคลังไฟล์ Word ได้"));
        transaction.onerror=()=>reject(transaction.error||new Error("ไม่สามารถบันทึกคลังไฟล์ Word ได้"));
      });
    }
    async function listLocalChapterWordArchiveFiles(novelId) {
      const database=await openChapterWordArchiveDatabase();
      const transaction=database.transaction("files","readonly");
      const done=chapterWordArchiveTransactionDone(transaction);
      const request=transaction.objectStore("files").index("novelId").getAll(novelId);
      const files=await new Promise((resolve,reject)=>{
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error||new Error("อ่านคลังไฟล์ Word ไม่สำเร็จ"));
      });
      await done;
      return files.sort((left,right)=>
        right.createdAt-left.createdAt||
        left.name.localeCompare(right.name,"th")
      );
    }
    async function saveLocalChapterWordArchiveFile(record) {
      const database=await openChapterWordArchiveDatabase();
      const transaction=database.transaction("files","readwrite");
      const done=chapterWordArchiveTransactionDone(transaction);
      transaction.objectStore("files").put(record);
      await done;
    }
    async function deleteLocalChapterWordArchiveFile(id) {
      const database=await openChapterWordArchiveDatabase();
      const transaction=database.transaction("files","readwrite");
      const done=chapterWordArchiveTransactionDone(transaction);
      transaction.objectStore("files").delete(id);
      await done;
    }
    function chapterWordCloudDatabaseReady() {
      return Boolean(authenticatedUser&&firebaseDatabaseApi&&firebaseDatabase&&cloudWorkspaceLoaded);
    }
    const GOOGLE_DRIVE_API_ROOT="https://www.googleapis.com/drive/v3";
    const GOOGLE_DRIVE_UPLOAD_ROOT="https://www.googleapis.com/upload/drive/v3";
    const GOOGLE_DRIVE_FILE_SCOPE="https://www.googleapis.com/auth/drive.file";
    let googleIdentityServicesPromise=null;
    const GOOGLE_DRIVE_FOLDER_NAME="Fable Word Archive";
    const GOOGLE_DRIVE_FOLDER_MARKER="fableWordArchive";
    const GOOGLE_DRIVE_NOVEL_FOLDER_MARKER="fableWordNovelFolder";
    const GOOGLE_DRIVE_NOVEL_ID_PROPERTY="fableNovelId";
    function loadGoogleIdentityServices() {
      if(window.google?.accounts?.oauth2)return Promise.resolve();
      if(googleIdentityServicesPromise)return googleIdentityServicesPromise;
      googleIdentityServicesPromise=new Promise((resolve,reject)=>{
        const script=document.createElement("script");
        script.src="https://accounts.google.com/gsi/client";
        script.async=true;
        script.defer=true;
        script.onload=()=>{
          if(window.google?.accounts?.oauth2)resolve();
          else reject(new Error("โหลดระบบอนุญาต Google ไม่สำเร็จ"));
        };
        script.onerror=()=>reject(new Error("โหลดระบบอนุญาต Google ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต"));
        document.head.append(script);
      }).catch(error=>{
        googleIdentityServicesPromise=null;
        throw error;
      });
      return googleIdentityServicesPromise;
    }
    function requestChapterWordDriveAuthorizationCode() {
      const clientId=window.FABLE_FIREBASE_CONFIG?.googleOAuthClientId?.trim();
      if(!clientId)throw new Error("ยังไม่ได้ตั้งค่า Google OAuth Client ID ใน firebase-config.js");
      if(!window.google?.accounts?.oauth2){
        throw new Error("ระบบอนุญาต Google ยังโหลดไม่เสร็จ กรุณารอสักครู่แล้วลองใหม่");
      }
      return new Promise((resolve,reject)=>{
        const client=window.google.accounts.oauth2.initCodeClient({
          client_id:clientId,
          scope:GOOGLE_DRIVE_FILE_SCOPE,
          ux_mode:"popup",
          login_hint:authenticatedUser?.email||undefined,
          callback:response=>{
            if(response.error){
              reject(new Error(response.error_description||response.error));
            }else if(typeof response.code!=="string"||!response.code){
              reject(new Error("Google ไม่ได้ส่งรหัสอนุญาตกลับมา"));
            }else resolve(response.code);
          },
          error_callback:error=>{
            reject(new Error(error.type==="popup_failed_to_open"
              ?"เบราว์เซอร์บล็อกหน้าต่าง Google กรุณาอนุญาต popup แล้วลองอีกครั้ง"
              :"หน้าต่างอนุญาต Google ถูกปิดก่อนดำเนินการเสร็จ"));
          }
        });
        client.requestCode();
      });
    }
    async function chapterWordDriveBackendRequest(endpoint,user,body,{popupAuthorization=false}={}) {
      if(!user||typeof user.getIdToken!=="function")throw new Error("กรุณาเข้าสู่ระบบใหม่ก่อนเชื่อมต่อ Google Drive");
      const idToken=await user.getIdToken();
      const headers={
        "Authorization":`Bearer ${idToken}`,
        "Content-Type":"application/json"
      };
      if(popupAuthorization)headers["X-Requested-With"]="XmlHttpRequest";
      const response=await fetch(endpoint,{
        method:"POST",
        headers,
        body:JSON.stringify(body)
      });
      let result={};
      try{result=await response.json();}
      catch{
        if(response.ok)throw new Error("เซิร์ฟเวอร์ไม่ได้ส่งข้อมูล Google Drive กลับมา");
      }
      if(!response.ok){
        const error=new Error(result.error||`ขอสิทธิ์ Google Drive ไม่สำเร็จ (HTTP ${response.status})`);
        error.status=response.status;
        throw error;
      }
      if(typeof result.accessToken!=="string"||!result.accessToken||
        !Number.isFinite(result.expiresIn)||result.expiresIn<=0){
        throw new Error("เซิร์ฟเวอร์ไม่ได้ส่ง access token Google Drive ที่ถูกต้องกลับมา");
      }
      return result;
    }
    function exchangeChapterWordDriveAuthorizationCode(user,code) {
      return chapterWordDriveBackendRequest(
        "/api/drive/authorize",
        user,
        {code},
        {popupAuthorization:true}
      );
    }
    function refreshChapterWordDriveAccessToken(user) {
      return chapterWordDriveBackendRequest("/api/drive/token",user,{});
    }
    async function restoreChapterWordDriveAccess(user,generation) {
      try{
        const tokens=await refreshChapterWordDriveAccessToken(user);
        if(generation!==authGeneration||authenticatedUser?.uid!==user.uid)return;
        driveAccessToken=tokens.accessToken;
        driveTokenUserUid=user.uid;
        await ensureChapterWordDriveFolder();
        if(generation!==authGeneration||authenticatedUser?.uid!==user.uid)return;
        updateChapterWordDriveButton();
        const status=$("#chapter-word-archive-status");
        if(status&&/เชื่อมต่อ Google Drive|อนุญาต Google Drive|ยังไม่ได้บันทึกสิทธิ์ Drive/.test(status.textContent)){
          status.textContent="";
        }
        if(document.querySelector(".page.active")?.id==="chapters")void renderChapterWordArchive();
      }catch(error){
        if(generation!==authGeneration||authenticatedUser?.uid!==user.uid)return;
        driveAccessToken=null;
        driveTokenUserUid=null;
        driveFolderId=null;
        driveFolderUserUid=null;
        updateChapterWordDriveButton();
        const status=$("#chapter-word-archive-status");
        if(status){
          status.textContent=error.status===404
            ?"เชื่อมต่อ Google Drive หนึ่งครั้ง เพื่อให้ระบบต่ออายุสิทธิ์ให้อัตโนมัติในครั้งถัดไป"
            :`เตรียม Google Drive ไม่สำเร็จ: ${error.message||"กรุณาลองอีกครั้ง"}`;
        }
        if(error.status!==404)console.error("Could not restore persistent Google Drive access:",error);
      }
    }
    function chapterWordDriveTokenReady() {
      return Boolean(authenticatedUser&&driveAccessToken&&driveTokenUserUid===authenticatedUser.uid);
    }
    function chapterWordDriveReady() {
      return Boolean(
        chapterWordCloudDatabaseReady()&&
        chapterWordDriveTokenReady()&&
        driveFolderId&&
        driveFolderUserUid===authenticatedUser.uid
      );
    }
    function chapterWordDriveSetupMessage() {
      if(!authenticatedUser)return "เข้าสู่ระบบด้วยบัญชี Google เพื่อซิงก์ไฟล์ Word";
      if(!firebaseDatabaseApi||!firebaseDatabase||!cloudWorkspaceLoaded)return "กำลังเชื่อมต่อคลังไฟล์บนคลาวด์…";
      if(!chapterWordDriveTokenReady())return "กด “เชื่อมต่อ Google Drive” เพื่ออนุญาตให้ Fable จัดการไฟล์ของแอป";
      if(!driveFolderId||driveFolderUserUid!==authenticatedUser.uid)return "ยังไม่ได้เตรียมโฟลเดอร์ Google Drive กรุณาเชื่อมต่ออีกครั้ง";
      return "";
    }
    function updateChapterWordDriveButton() {
      const button=$("#chapter-word-connect-drive");
      if(!button)return;
      button.hidden=!authenticatedUser||chapterWordDriveReady();
      button.textContent="เชื่อมต่อ Google Drive";
      button.removeAttribute("aria-pressed");
    }
    function chapterWordCloudPathSegment(value) {
      return encodeURIComponent(String(value)).replace(/\./g,"%2E");
    }
    function chapterWordCloudMetadataRef(novelId,fileId) {
      const base=`users/${authenticatedUser.uid}/wordArchive/${chapterWordCloudPathSegment(novelId)}`;
      return firebaseDatabaseApi.ref(firebaseDatabase,fileId?`${base}/${chapterWordCloudPathSegment(fileId)}`:base);
    }
    function chapterWordCloudMetadataFromValue(novelId,fileId,value) {
      if(!value||value.id!==fileId||value.novelId!==novelId||
        typeof value.name!=="string"||typeof value.type!=="string"||
        !Number.isFinite(value.size)||value.size<0||
        !Number.isFinite(value.createdAt)||typeof value.driveFileId!=="string"||!value.driveFileId){
        throw new Error("ข้อมูลไฟล์ Word ในรายการ Google Drive ไม่ถูกต้อง");
      }
      return {...value,blob:null,cloudSynced:true};
    }
    async function chapterWordDriveRequest(url,options={}) {
      if(!chapterWordDriveTokenReady())throw new Error(chapterWordDriveSetupMessage());
      const headers=new Headers(options.headers||{});
      headers.set("Authorization",`Bearer ${driveAccessToken}`);
      let response=await fetch(url,{...options,headers});
      if(response.status===401){
        const user=authenticatedUser;
        driveAccessToken=null;
        driveTokenUserUid=null;
        updateChapterWordDriveButton();
        try{
          const tokens=await refreshChapterWordDriveAccessToken(user);
          if(authenticatedUser?.uid!==user?.uid)throw new Error("บัญชีที่เข้าสู่ระบบเปลี่ยนไป กรุณาลองใหม่");
          driveAccessToken=tokens.accessToken;
          driveTokenUserUid=user.uid;
          headers.set("Authorization",`Bearer ${driveAccessToken}`);
          response=await fetch(url,{...options,headers});
          if(response.status===401)throw new Error("Google ปฏิเสธสิทธิ์ Drive ที่ต่ออายุแล้ว");
        }catch(error){
          driveAccessToken=null;
          driveTokenUserUid=null;
          driveFolderId=null;
          driveFolderUserUid=null;
          updateChapterWordDriveButton();
          const expiredError=new Error(
            `สิทธิ์ Google Drive หมดอายุและต่ออายุไม่สำเร็จ: ${error.message||"กรุณาเชื่อมต่อ Google Drive ใหม่"}`
          );
          expiredError.status=response.status;
          throw expiredError;
        }
      }
      if(!response.ok){
        let detail=response.statusText||"เกิดข้อผิดพลาด";
        const body=await response.text();
        if(body){
          try{detail=JSON.parse(body).error?.message||body;}
          catch{detail=body;}
        }
        const error=new Error(`Google Drive API: ${detail} (HTTP ${response.status})`);
        error.status=response.status;
        throw error;
      }
      return response;
    }
    async function ensureChapterWordDriveFolder() {
      if(!chapterWordDriveTokenReady())throw new Error(chapterWordDriveSetupMessage());
      if(driveFolderId&&driveFolderUserUid===authenticatedUser.uid)return driveFolderId;
      const query=new URLSearchParams({
        q:`mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='${GOOGLE_DRIVE_FOLDER_MARKER}' and value='1' }`,
        fields:"files(id,name,mimeType,appProperties)",
        pageSize:"100"
      });
      const listResponse=await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files?${query}`);
      const result=await listResponse.json();
      if(!Array.isArray(result.files))throw new Error("Google Drive ไม่ส่งรายการโฟลเดอร์กลับมา");
      let folder=result.files.find(file=>
        file.mimeType==="application/vnd.google-apps.folder"&&
        file.appProperties?.[GOOGLE_DRIVE_FOLDER_MARKER]==="1"
      );
      if(!folder){
        const createResponse=await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files?fields=id,name,mimeType`,{
          method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({
            name:GOOGLE_DRIVE_FOLDER_NAME,
            mimeType:"application/vnd.google-apps.folder",
            appProperties:{[GOOGLE_DRIVE_FOLDER_MARKER]:"1"}
          })
        });
        folder=await createResponse.json();
      }
      if(typeof folder.id!=="string"||!folder.id)throw new Error("สร้างหรือค้นหาโฟลเดอร์ Fable ใน Google Drive ไม่สำเร็จ");
      driveFolderId=folder.id;
      driveFolderUserUid=authenticatedUser.uid;
      updateChapterWordDriveButton();
      return folder.id;
    }
    function chapterWordDriveQueryValue(value) {
      return String(value).replace(/\\/g,"\\\\").replace(/'/g,"\\'");
    }
    async function ensureChapterWordNovelDriveFolder(novelId,novelTitle) {
      if(typeof novelId!=="string"||!novelId)throw new Error("ไม่พบรหัสนิยายสำหรับสร้างโฟลเดอร์ Google Drive");
      const rootFolderId=await ensureChapterWordDriveFolder();
      const escapedNovelId=chapterWordDriveQueryValue(novelId);
      const escapedRootFolderId=chapterWordDriveQueryValue(rootFolderId);
      const query=new URLSearchParams({
        q:`mimeType = 'application/vnd.google-apps.folder' and trashed = false and '${escapedRootFolderId}' in parents and appProperties has { key='${GOOGLE_DRIVE_NOVEL_FOLDER_MARKER}' and value='1' } and appProperties has { key='${GOOGLE_DRIVE_NOVEL_ID_PROPERTY}' and value='${escapedNovelId}' }`,
        fields:"files(id,name,mimeType,appProperties,parents)",
        pageSize:"100"
      });
      const listResponse=await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files?${query}`);
      const result=await listResponse.json();
      if(!Array.isArray(result.files))throw new Error("Google Drive ไม่ส่งรายการโฟลเดอร์นิยายกลับมา");
      let folder=result.files.find(file=>
        file.mimeType==="application/vnd.google-apps.folder"&&
        file.appProperties?.[GOOGLE_DRIVE_NOVEL_FOLDER_MARKER]==="1"&&
        file.appProperties?.[GOOGLE_DRIVE_NOVEL_ID_PROPERTY]===novelId
      );
      const title=typeof novelTitle==="string"&&novelTitle.trim()?novelTitle.trim():"นิยายไม่มีชื่อ";
      if(folder&&(typeof folder.id!=="string"||!folder.id)){
        throw new Error("พบโฟลเดอร์นิยายใน Google Drive แต่ไม่มีรหัสโฟลเดอร์ที่ถูกต้อง");
      }
      if(!folder){
        const createResponse=await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files?fields=id,name,mimeType,appProperties,parents`,{
          method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({
            name:title,
            mimeType:"application/vnd.google-apps.folder",
            parents:[rootFolderId],
            appProperties:{
              [GOOGLE_DRIVE_NOVEL_FOLDER_MARKER]:"1",
              [GOOGLE_DRIVE_NOVEL_ID_PROPERTY]:novelId
            }
          })
        });
        folder=await createResponse.json();
      }else if(folder.name!==title){
        const updateResponse=await chapterWordDriveRequest(
          `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(folder.id)}?fields=id,name`,
          {
            method:"PATCH",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify({name:title})
          }
        );
        folder=await updateResponse.json();
      }
      if(typeof folder.id!=="string"||!folder.id)throw new Error("สร้างหรือค้นหาโฟลเดอร์นิยายใน Google Drive ไม่สำเร็จ");
      return folder.id;
    }
    async function moveChapterWordDriveFileToFolder(driveFileId,folderId) {
      const query=new URLSearchParams({fields:"id,parents"});
      const response=await chapterWordDriveRequest(
        `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?${query}`
      );
      const file=await response.json();
      const parents=Array.isArray(file.parents)?file.parents:[];
      const parentsToRemove=parents.filter(parent=>parent!==folderId);
      if(parents.includes(folderId)&&!parentsToRemove.length)return;
      const updateQuery=new URLSearchParams({addParents:folderId,fields:"id,parents"});
      if(parentsToRemove.length)updateQuery.set("removeParents",parentsToRemove.join(","));
      await chapterWordDriveRequest(
        `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?${updateQuery}`,
        {method:"PATCH"}
      );
    }
    async function uploadChapterWordFileToDrive(record,current=null) {
      const folderId=await ensureChapterWordNovelDriveFolder(
        record.novelId,
        data?.id===record.novelId?data.title:""
      );
      const driveFileId=current?.driveFileId||record.driveFileId||"";
      if(driveFileId)await moveChapterWordDriveFileToFolder(driveFileId,folderId);
      const query=new URLSearchParams({uploadType:"resumable",fields:"id,name,mimeType,size,modifiedTime"});
      const url=driveFileId
        ?`${GOOGLE_DRIVE_UPLOAD_ROOT}/files/${encodeURIComponent(driveFileId)}?${query}`
        :`${GOOGLE_DRIVE_UPLOAD_ROOT}/files?${query}`;
      const contentType=record.type||record.blob.type||"application/octet-stream";
      const initiation=await chapterWordDriveRequest(url,{
        method:driveFileId?"PATCH":"POST",
        headers:{
          "Content-Type":"application/json; charset=UTF-8",
          "X-Upload-Content-Type":contentType,
          "X-Upload-Content-Length":String(record.blob.size)
        },
        body:JSON.stringify({
          name:record.name,
          ...(driveFileId?{}:{
            parents:[folderId],
            appProperties:{fableWordFile:"1"}
          })
        })
      });
      const uploadUrl=initiation.headers.get("Location");
      if(!uploadUrl)throw new Error("Google Drive ไม่ได้ส่ง URL สำหรับอัปโหลดไฟล์กลับมา");
      const uploadResponse=await chapterWordDriveRequest(uploadUrl,{
        method:"PUT",
        headers:{"Content-Type":contentType},
        body:record.blob
      });
      const uploaded=await uploadResponse.json();
      const uploadedId=uploaded.id||driveFileId;
      if(!uploadedId)throw new Error("Google Drive อัปโหลดเสร็จแล้วแต่ไม่ส่งรหัสไฟล์กลับมา");
      return {driveFileId:uploadedId,folderId};
    }
    async function downloadChapterWordFileFromDrive(driveFileId) {
      const response=await chapterWordDriveRequest(
        `${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?alt=media`
      );
      return response.blob();
    }
    async function renameChapterWordDriveFile(driveFileId,name) {
      await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}?fields=id,name`,{
        method:"PATCH",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({name})
      });
    }
    async function deleteChapterWordDriveFile(driveFileId) {
      try{
        await chapterWordDriveRequest(`${GOOGLE_DRIVE_API_ROOT}/files/${encodeURIComponent(driveFileId)}`,{
          method:"DELETE"
        });
      }catch(error){
        if(error.status!==404)throw error;
      }
    }
    async function listChapterWordArchiveFiles(novelId) {
      const localFiles=(await listLocalChapterWordArchiveFiles(novelId))
        .map(file=>({...file,cloudSynced:false}));
      if(!chapterWordCloudDatabaseReady())return localFiles;
      try{
        const snapshot=await firebaseDatabaseApi.get(chapterWordCloudMetadataRef(novelId));
        if(!snapshot.exists())return localFiles;
        const value=snapshot.val();
        if(!value||typeof value!=="object"||Array.isArray(value)){
          throw new Error("รายการไฟล์ Word ในบัญชี Google มีรูปแบบไม่ถูกต้อง");
        }
        const localById=new Map(localFiles.map(file=>[file.id,file]));
        const cloudFiles=Object.entries(value).map(([fileId,metadata])=>{
          const cloudFile=chapterWordCloudMetadataFromValue(novelId,fileId,metadata);
          const localFile=localById.get(fileId);
          return {
            ...cloudFile,
            blob:localFile?.blob||null,
            cloudPendingSync:Boolean(localFile?.cloudPendingSync),
            cloudSynced:!localFile?.cloudPendingSync
          };
        });
        const cloudIds=new Set(cloudFiles.map(file=>file.id));
        return [...cloudFiles,...localFiles.filter(file=>!cloudIds.has(file.id))]
          .sort((left,right)=>right.createdAt-left.createdAt||left.name.localeCompare(right.name,"th"));
      }catch(error){
        console.error("Could not load cloud chapter Word archive:",error);
        const status=$("#chapter-word-archive-status");
        if(status)status.textContent=`เชื่อมรายการไฟล์ในบัญชี Google ไม่สำเร็จ กำลังแสดงไฟล์ในเครื่อง: ${error.message||"ลองรีเฟรชหน้า"}`;
        return localFiles;
      }
    }
    async function saveChapterWordArchiveFile(record,{uploadBlob=true}={}) {
      const hasBlob=record.blob instanceof Blob;
      if(hasBlob)await saveLocalChapterWordArchiveFile({...record,cloudPendingSync:true});
      if(!chapterWordCloudDatabaseReady())return {cloudSynced:false};
      const metadataRef=chapterWordCloudMetadataRef(record.novelId,record.id);
      if(!uploadBlob||!hasBlob){
        const currentSnapshot=await firebaseDatabaseApi.get(metadataRef);
        if(!currentSnapshot.exists())return {cloudSynced:false};
        const current=chapterWordCloudMetadataFromValue(record.novelId,record.id,currentSnapshot.val());
        await renameChapterWordDriveFile(current.driveFileId,record.name);
        await firebaseDatabaseApi.set(metadataRef,{
          id:current.id,
          novelId:current.novelId,
          name:record.name,
          type:record.type||current.type,
          size:Number.isFinite(record.size)?record.size:current.size,
          createdAt:current.createdAt,
          driveFileId:current.driveFileId,
          updatedAt:Date.now()
        });
        let cacheWarning=null;
        if(hasBlob){
          try{await saveLocalChapterWordArchiveFile({...record,cloudPendingSync:false,cloudSynced:true});}
          catch(error){
            console.error("Could not update the local Word sync marker:",error);
            cacheWarning=error;
          }
        }
        return {cloudSynced:true,cacheWarning};
      }
      if(!chapterWordDriveReady())return {cloudSynced:false};
      if(record.blob.size>MAX_CHAPTER_WORD_FILE_SIZE){
        throw new Error("ไฟล์ Word มีขนาดเกินขีดจำกัด 100 MB");
      }
      const currentSnapshot=await firebaseDatabaseApi.get(metadataRef);
      const current=currentSnapshot.exists()
        ?chapterWordCloudMetadataFromValue(record.novelId,record.id,currentSnapshot.val())
        :null;
      const uploaded=await uploadChapterWordFileToDrive(record,current);
      const metadata={
        id:record.id,
        novelId:record.novelId,
        name:record.name,
        type:record.type||record.blob.type||"application/octet-stream",
        size:record.blob.size,
        createdAt:record.createdAt,
        driveFileId:uploaded.driveFileId,
        updatedAt:Date.now()
      };
      try{
        await firebaseDatabaseApi.set(metadataRef,metadata);
      }catch(error){
        if(!current){
          let cleanupError=null;
          try{await deleteChapterWordDriveFile(uploaded.driveFileId);}
          catch(errorDuringCleanup){
            cleanupError=errorDuringCleanup;
            console.error("Could not remove an unlinked Drive upload:",cleanupError);
          }
          if(cleanupError){
            throw new Error(
              `บันทึกรายการไฟล์ไม่สำเร็จ (${error.message||"เกิดข้อผิดพลาด"}) และลบไฟล์ที่อัปโหลดไม่สำเร็จ (${cleanupError.message||"เกิดข้อผิดพลาด"})`
            );
          }
        }
        throw error;
      }
      let cacheWarning=null;
      try{await saveLocalChapterWordArchiveFile({...record,cloudPendingSync:false,cloudSynced:true});}
      catch(error){
        console.error("Could not update the local Word sync marker:",error);
        cacheWarning=error;
      }
      return {cloudSynced:true,cacheWarning};
    }
    async function loadChapterWordArchiveFile(novelId,fileId) {
      const files=await listChapterWordArchiveFiles(novelId);
      const file=files.find(item=>item.id===fileId);
      if(!file)throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
      if(file.blob instanceof Blob)return file;
      if(!file.cloudSynced)throw new Error("ไม่พบข้อมูลไฟล์ในเบราว์เซอร์");
      if(!chapterWordDriveReady())throw new Error(chapterWordDriveSetupMessage());
      const blob=await downloadChapterWordFileFromDrive(file.driveFileId);
      const loadedFile={...file,blob,cloudSynced:true,cloudPendingSync:false};
      let cacheWarning=null;
      try{
        await saveLocalChapterWordArchiveFile(loadedFile);
      }catch(error){
        console.error("Could not cache downloaded chapter Word file:",error);
        cacheWarning=error;
      }
      return {...loadedFile,cacheWarning};
    }
    async function deleteChapterWordArchiveFile(id,novelId) {
      if(chapterWordCloudDatabaseReady()){
        const metadataRef=chapterWordCloudMetadataRef(novelId,id);
        const snapshot=await firebaseDatabaseApi.get(metadataRef);
        if(snapshot.exists()){
          if(!chapterWordDriveReady())throw new Error(chapterWordDriveSetupMessage());
          const cloudFile=chapterWordCloudMetadataFromValue(novelId,id,snapshot.val());
          await deleteChapterWordDriveFile(cloudFile.driveFileId);
          await firebaseDatabaseApi.remove(metadataRef);
        }
      }
      await deleteLocalChapterWordArchiveFile(id);
    }
    async function deleteChapterWordArchiveFilesForNovel(novelId) {
      if(chapterWordCloudDatabaseReady()){
        const metadataRef=chapterWordCloudMetadataRef(novelId);
        const snapshot=await firebaseDatabaseApi.get(metadataRef);
        if(snapshot.exists()){
          const value=snapshot.val();
          if(!value||typeof value!=="object"||Array.isArray(value)){
            throw new Error("รายการไฟล์ Word บนคลาวด์มีรูปแบบไม่ถูกต้อง");
          }
          const cloudFiles=Object.entries(value)
            .map(([fileId,metadata])=>chapterWordCloudMetadataFromValue(novelId,fileId,metadata));
          if(cloudFiles.length&&!chapterWordDriveReady()){
            throw new Error(chapterWordDriveSetupMessage());
          }
          await Promise.all(cloudFiles.map(file=>deleteChapterWordDriveFile(file.driveFileId)));
          await firebaseDatabaseApi.remove(metadataRef);
        }
      }
      const database=await openChapterWordArchiveDatabase();
      const transaction=database.transaction("files","readwrite");
      const done=chapterWordArchiveTransactionDone(transaction);
      const request=transaction.objectStore("files").index("novelId").openCursor(IDBKeyRange.only(novelId));
      request.onsuccess=()=>{
        const cursor=request.result;
        if(cursor){
          cursor.delete();
          cursor.continue();
        }
      };
      await done;
    }
    function formatChapterWordFileSize(size) {
      if(size<1024)return `${size} B`;
      if(size<1024*1024)return `${(size/1024).toFixed(1)} KB`;
      return `${(size/1024/1024).toFixed(1)} MB`;
    }
    const MAX_CHAPTER_WORD_FILE_SIZE=100*1024*1024;
    function createChapterWordArchiveId() {
      return typeof crypto.randomUUID==="function"?crypto.randomUUID():`word-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    const chapterWordXmlNamespace="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    function chapterWordXmlChild(parent,name) {
      return Array.from(parent?.children||[]).find(child=>child.namespaceURI===chapterWordXmlNamespace&&child.localName===name)||null;
    }
    function chapterWordXmlChildren(parent,name) {
      return Array.from(parent?.children||[]).filter(child=>child.namespaceURI===chapterWordXmlNamespace&&(!name||child.localName===name));
    }
    function chapterWordXmlAttr(element,name) {
      return element?.getAttributeNS(chapterWordXmlNamespace,name)||"";
    }
    function chapterWordReadThemeFonts(themeXml) {
      const themeFonts={major:{},minor:{}};
      if(!themeXml)return themeFonts;
      const parser=new DOMParser();
      const xml=parser.parseFromString(themeXml,"application/xml");
      if(xml.querySelector("parsererror"))throw new Error("อ่านฟอนต์ธีมในเอกสาร Word ไม่สำเร็จ");
      const drawingNamespace="http://schemas.openxmlformats.org/drawingml/2006/main";
      const scheme=xml.getElementsByTagNameNS(drawingNamespace,"fontScheme")[0];
      ["major","minor"].forEach(name=>{
        const fontSet=Array.from(scheme?.children||[]).find(element=>element.localName===`${name}Font`);
        if(!fontSet)return;
        const typeface=localName=>{
          const element=Array.from(fontSet.children).find(child=>child.localName===localName);
          return element?.getAttribute("typeface")||"";
        };
        const scripts=Array.from(fontSet.children)
          .filter(element=>element.localName==="font")
          .map(element=>({script:element.getAttribute("script")||"",typeface:element.getAttribute("typeface")||""}))
          .filter(font=>font.script&&font.typeface);
        themeFonts[name]={
          latin:typeface("latin"),
          eastAsia:typeface("ea"),
          cs:typeface("cs"),
          scripts
        };
      });
      return themeFonts;
    }
    function chapterWordResolveThemeFont(themeFonts,token,slot) {
      const themeToken=String(token||"").trim().toLowerCase();
      const standardMatch=themeToken.match(/^(major|minor)(ascii|hansi|eastasia|bidi)$/);
      const shorthandMatch=themeToken.match(/^\+(mn|mj)-(lt|ea|cs)$/);
      const themeName=standardMatch?.[1]||(shorthandMatch?(shorthandMatch[1]==="mn"?"minor":"major"):"");
      const themeSlot=standardMatch
        ?standardMatch[2]==="eastasia"?"eastAsia":standardMatch[2]==="bidi"?"cs":"latin"
        :shorthandMatch
          ?shorthandMatch[2]==="ea"?"eastAsia":shorthandMatch[2]==="cs"?"cs":"latin"
          :"";
      const fontSet=themeFonts?.[themeName];
      if(!fontSet||!themeSlot)return null;
      const family=fontSet[themeSlot];
      if(family)return family;
      if((slot==="eastAsia"&&themeSlot==="eastAsia")||
        (themeSlot==="cs"&&["ascii","hAnsi","cs"].includes(slot))){
        const scripts=Object.fromEntries(fontSet.scripts.map(font=>[font.script,font.typeface]));
        return Object.keys(scripts).length?{scripts}:null;
      }
      return null;
    }
    function chapterWordRunFontSlots(runProperties,themeFonts) {
      const fonts=chapterWordXmlChild(runProperties,"rFonts");
      const slots=[
        {name:"ascii",attribute:"ascii",themeAttribute:"asciiTheme"},
        {name:"hAnsi",attribute:"hAnsi",themeAttribute:"hAnsiTheme"},
        {name:"eastAsia",attribute:"eastAsia",themeAttribute:"eastAsiaTheme"},
        {name:"cs",attribute:"cs",themeAttribute:"cstheme"}
      ];
      const result={};
      slots.forEach(slot=>{
        const direct=chapterWordXmlAttr(fonts,slot.attribute);
        const theme=chapterWordXmlAttr(fonts,slot.themeAttribute);
        const family=direct&&!direct.startsWith("+")
          ?direct
          :chapterWordResolveThemeFont(themeFonts,direct.startsWith("+")?direct:theme,slot.name);
        if(family)result[slot.name]=family;
      });
      return result;
    }
    function chapterWordFontFamilies(value) {
      const families=value&&typeof value==="object"&&!Array.isArray(value)
        ?[value.default]
        :Array.isArray(value)?value:[value];
      return families
        .map(family=>String(family||"").trim())
        .filter(family=>family&&family.length<=100&&!family.startsWith("+"));
    }
    function chapterWordFirstFont(fontSlots) {
      for(const slot of ["hAnsi","ascii","eastAsia","cs"]){
        const family=chapterWordFontFamilies(fontSlots?.[slot])[0];
        if(family)return family;
      }
      return "";
    }
    function chapterWordCssFontFamily(fontSlots,preferredSlot,scriptCode) {
      const fallbacks={
        ascii:["ascii","hAnsi","eastAsia","cs"],
        hAnsi:["hAnsi","ascii","eastAsia","cs"],
        eastAsia:["eastAsia","cs","hAnsi","ascii"],
        cs:["cs","eastAsia","hAnsi","ascii"]
      };
      const order=fallbacks[preferredSlot]||["ascii","hAnsi","eastAsia","cs"];
      const scriptFamily=chapterWordFontFamilies(fontSlots?.[preferredSlot]?.scripts?.[scriptCode])[0];
      const families=[...new Set([scriptFamily,...order.flatMap(slot=>chapterWordFontFamilies(fontSlots?.[slot]))]
        .filter(Boolean))];
      if(!families.length)return "";
      return families.map(family=>`"${family.replace(/\\/g,"\\\\").replace(/"/g,'\\"')}"`).join(", ");
    }
    const chapterWordEastAsianScript=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u;
    const chapterWordComplexScript=/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
    const chapterWordWesternScript=/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u;
    function chapterWordThemeFontScriptForCharacter(character,eastAsiaLanguage,complexScriptLanguage,fontHint,complexScriptFontHint) {
      if(/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(character))return "Jpan";
      if(/\p{Script=Hangul}/u.test(character))return "Hang";
      if(/\p{Script=Bopomofo}/u.test(character))return "Hant";
      if(/\p{Script=Han}/u.test(character)){
        const language=String(eastAsiaLanguage||"").toLowerCase();
        if(language.startsWith("ja"))return "Jpan";
        if(language.startsWith("ko"))return "Hang";
        if(/^zh-(tw|hk|mo)/.test(language))return "Hant";
        return "Hans";
      }
      if(chapterWordWesternScript.test(character)&&
        (fontHint==="cs"||complexScriptFontHint)&&
        String(complexScriptLanguage||eastAsiaLanguage||"").toLowerCase().startsWith("th"))return "Thai";
      if(/\p{Script=Thai}/u.test(character))return "Thai";
      if((fontHint==="cs"||complexScriptFontHint)&&/\p{Script=Common}/u.test(character)&&
        /[\p{P}\p{S}\p{N}]/u.test(character)&&String(complexScriptLanguage||"").toLowerCase().startsWith("th"))return "Thai";
      return null;
    }
    function chapterWordFontSlotForCharacter(character,fontHint,complexScriptFontHint) {
      if(chapterWordEastAsianScript.test(character))return "eastAsia";
      if((fontHint==="cs"||complexScriptFontHint)&&/\p{Script=Common}/u.test(character)&&/[\p{P}\p{S}\p{N}]/u.test(character))return "cs";
      if(chapterWordComplexScript.test(character))return "cs";
      const codePoint=character.codePointAt(0);
      if(codePoint<128)return "ascii";
      if(chapterWordWesternScript.test(character))return "hAnsi";
      return null;
    }
    function chapterWordCreateScriptFontFragment(text,fontSlots,eastAsiaLanguage,scriptFormatting={}) {
      const characters=Array.from(text);
      const slots=characters.map(character=>chapterWordFontSlotForCharacter(
        character,
        scriptFormatting.fontHint,
        scriptFormatting.complexScriptFontHint
      ));
      const scripts=characters.map(character=>chapterWordThemeFontScriptForCharacter(
        character,
        eastAsiaLanguage,
        scriptFormatting.complexScriptLanguage,
        scriptFormatting.fontHint,
        scriptFormatting.complexScriptFontHint
      ));
      for(let index=0;index<slots.length;index++){
        if(!slots[index]||slots[index]==="eastAsia"&&!scripts[index]){
          let neighboringSlot=null;
          let neighboringScript=null;
          for(let distance=1;distance<slots.length&&!neighboringSlot;distance++){
            const previous=index-distance;
            const next=index+distance;
            neighboringSlot=slots[previous]||slots[next]||null;
            neighboringScript=scripts[previous]||scripts[next]||null;
          }
          if(!slots[index])slots[index]=neighboringSlot||"ascii";
          if(!scripts[index]&&(slots[index]==="eastAsia"||slots[index]==="cs"))scripts[index]=neighboringScript;
        }
      }
      const fragment=document.createDocumentFragment();
      let start=0;
      while(start<characters.length){
        let end=start+1;
        while(end<characters.length&&slots[end]===slots[start]&&scripts[end]===scripts[start])end++;
        const segment=characters.slice(start,end).join("");
        const fontFamily=chapterWordCssFontFamily(fontSlots,slots[start],scripts[start]);
        if(fontFamily){
          const fontSpan=document.createElement("span");
          fontSpan.className="chapter-word-script-font";
          fontSpan.dataset.wordFontSlot=slots[start];
          fontSpan.style.fontFamily=fontFamily;
          if(slots[start]==="cs"){
            if(scriptFormatting.fontSizeCs)fontSpan.style.fontSize=scriptFormatting.fontSizeCs;
            if(scriptFormatting.fontWeightCs)fontSpan.style.fontWeight=scriptFormatting.fontWeightCs;
            if(scriptFormatting.fontStyleCs)fontSpan.style.fontStyle=scriptFormatting.fontStyleCs;
          }
          fontSpan.textContent=segment;
          fragment.append(fontSpan);
        }else fragment.append(document.createTextNode(segment));
        start=end;
      }
      return fragment;
    }
    function chapterWordCreateEditableRunContents(text,fontSlots,eastAsiaLanguage,scriptFormatting={},trailingCaretPlaceholder=false) {
      const fragment=document.createDocumentFragment();
      const normalizedText=String(text||"").replace(/\r\n?/g,"\n");
      const lines=normalizedText.split("\n");
      lines.forEach((line,index)=>{
        if(line)fragment.append(chapterWordCreateScriptFontFragment(line,fontSlots,eastAsiaLanguage,scriptFormatting));
        if(index<lines.length-1){
          const lineBreak=document.createElement("br");
          lineBreak.dataset.docxLineBreak="";
          fragment.append(lineBreak);
        }
      });
      if(normalizedText.endsWith("\n")){
        if(trailingCaretPlaceholder)fragment.append(chapterWordCreateCaretPlaceholder());
        else fragment.append(document.createTextNode(""));
      }
      return fragment;
    }
    function chapterWordComplexScriptFormatting(formatting={}) {
      return {
        fontSizeCs:formatting.fontSizeCs||"",
        fontWeightCs:formatting.fontWeightCs||"",
        fontStyleCs:formatting.fontStyleCs||"",
        fontHint:formatting.fontHint||"",
        complexScriptLanguage:formatting.complexScriptLanguage||"",
        complexScriptFontHint:formatting.complexScriptFontHint===true
      };
    }
    function chapterWordMergeRunFormatting(...parts) {
      const result={};
      const fontSlots={};
      parts.forEach(part=>{
        if(!part)return;
        Object.entries(part).forEach(([name,value])=>{
          if(name!=="fontSlots")result[name]=value;
        });
        Object.assign(fontSlots,part.fontSlots||{});
      });
      if(Object.keys(fontSlots).length){
        result.fontSlots=fontSlots;
        result.fontFamily=chapterWordFirstFont(fontSlots)||result.fontFamily;
      }
      return result;
    }
    function chapterWordRunFormatting(runProperties,themeFonts) {
      const style={};
      const fontSlots=chapterWordRunFontSlots(runProperties,themeFonts);
      if(Object.keys(fontSlots).length){
        style.fontSlots=fontSlots;
        style.fontFamily=chapterWordFirstFont(fontSlots);
      }
      const language=chapterWordXmlChild(runProperties,"lang");
      const eastAsiaLanguage=chapterWordXmlAttr(language,"eastAsia")||chapterWordXmlAttr(language,"val");
      const complexScriptLanguage=chapterWordXmlAttr(language,"bidi");
      if(eastAsiaLanguage)style.eastAsiaLanguage=eastAsiaLanguage;
      if(complexScriptLanguage)style.complexScriptLanguage=complexScriptLanguage;
      const fonts=chapterWordXmlChild(runProperties,"rFonts");
      const fontHint=chapterWordXmlAttr(fonts,"hint").toLowerCase();
      const asciiFont=chapterWordXmlAttr(fonts,"ascii");
      const hAnsiFont=chapterWordXmlAttr(fonts,"hAnsi");
      const usesComplexTheme=token=>{
        const themeToken=String(token||"").trim().toLowerCase();
        return /^(major|minor)bidi$/.test(themeToken)||/^\+(mn|mj)-cs$/.test(themeToken);
      };
      const asciiTheme=chapterWordXmlAttr(fonts,"asciiTheme");
      const hAnsiTheme=chapterWordXmlAttr(fonts,"hAnsiTheme");
      const asciiUsesComplexTheme=asciiFont
        ?asciiFont.startsWith("+")&&usesComplexTheme(asciiFont)
        :usesComplexTheme(asciiTheme);
      const hAnsiUsesComplexTheme=hAnsiFont
        ?hAnsiFont.startsWith("+")&&usesComplexTheme(hAnsiFont)
        :usesComplexTheme(hAnsiTheme);
      const complexScriptFontHint=fontHint==="cs"||
        asciiUsesComplexTheme||hAnsiUsesComplexTheme;
      if(fontHint)style.fontHint=fontHint;
      if(complexScriptFontHint)style.complexScriptFontHint=true;
      const size=Number(chapterWordXmlAttr(chapterWordXmlChild(runProperties,"sz"),"val"));
      if(Number.isFinite(size)&&size>=8&&size<=400)style.fontSize=`${size/2}pt`;
      const complexSize=Number(chapterWordXmlAttr(chapterWordXmlChild(runProperties,"szCs"),"val"));
      if(Number.isFinite(complexSize)&&complexSize>=8&&complexSize<=400)style.fontSizeCs=`${complexSize/2}pt`;
      const color=chapterWordXmlAttr(chapterWordXmlChild(runProperties,"color"),"val");
      if(/^[0-9a-f]{6}$/i.test(color))style.color=`#${color}`;
      const hasFlag=(name)=>{
        const element=chapterWordXmlChild(runProperties,name);
        if(!element)return null;
        const value=chapterWordXmlAttr(element,"val").toLowerCase();
        return value==="0"||value==="false"||value==="off"?"off":"on";
      };
      const bold=hasFlag("b");
      const italic=hasFlag("i");
      const complexBold=hasFlag("bCs");
      const complexItalic=hasFlag("iCs");
      const underline=chapterWordXmlChild(runProperties,"u");
      const strike=hasFlag("strike");
      if(bold)style.fontWeight=bold==="on"?"bold":"normal";
      if(italic)style.fontStyle=italic==="on"?"italic":"normal";
      if(complexBold)style.fontWeightCs=complexBold==="on"?"bold":"normal";
      if(complexItalic)style.fontStyleCs=complexItalic==="on"?"italic":"normal";
      const decorations=[];
      if(underline&&chapterWordXmlAttr(underline,"val").toLowerCase()!=="none")decorations.push("underline");
      if(strike==="on")decorations.push("line-through");
      if(underline||strike)style.textDecoration=decorations.join(" ")||"none";
      return style;
    }
    function chapterWordParagraphFormatting(paragraphProperties) {
      const style={};
      const alignment=chapterWordXmlAttr(chapterWordXmlChild(paragraphProperties,"jc"),"val");
      if(alignment==="center")style.textAlign="center";
      else if(alignment==="right"||alignment==="end")style.textAlign="right";
      else if(alignment==="both"||alignment==="distribute")style.textAlign="justify";
      else if(alignment==="left"||alignment==="start")style.textAlign="left";
      const indent=chapterWordXmlChild(paragraphProperties,"ind");
      const twipsToPx=value=>`${Number(value)*96/1440}px`;
      const left=chapterWordXmlAttr(indent,"left")||chapterWordXmlAttr(indent,"start");
      const right=chapterWordXmlAttr(indent,"right")||chapterWordXmlAttr(indent,"end");
      const first=chapterWordXmlAttr(indent,"firstLine");
      const hanging=chapterWordXmlAttr(indent,"hanging");
      if(left&&Number.isFinite(Number(left)))style.marginLeft=twipsToPx(left);
      if(right&&Number.isFinite(Number(right)))style.marginRight=twipsToPx(right);
      if(first&&Number.isFinite(Number(first)))style.textIndent=twipsToPx(first);
      else if(hanging&&Number.isFinite(Number(hanging)))style.textIndent=twipsToPx(-Number(hanging));
      const spacing=chapterWordXmlChild(paragraphProperties,"spacing");
      const before=chapterWordXmlAttr(spacing,"before");
      const after=chapterWordXmlAttr(spacing,"after");
      const line=chapterWordXmlAttr(spacing,"line");
      if(before!==""&&Number.isFinite(Number(before)))style.marginTop=twipsToPx(before);
      if(after!==""&&Number.isFinite(Number(after)))style.marginBottom=twipsToPx(after);
      if(line&&Number.isFinite(Number(line))){
        const rule=chapterWordXmlAttr(spacing,"lineRule");
        style.lineHeight=!rule||rule==="auto"?String(Number(line)/240):twipsToPx(line);
      }
      return style;
    }
    function chapterWordReadStyles(stylesXml,themeFonts={major:{},minor:{}}) {
      const empty={defaults:{},records:new Map(),themeFonts};
      if(!stylesXml)return empty;
      const parser=new DOMParser();
      const xml=parser.parseFromString(stylesXml,"application/xml");
      if(xml.querySelector("parsererror"))throw new Error("อ่านรูปแบบในเอกสาร Word ไม่สำเร็จ");
      const documentDefaults=chapterWordXmlChild(xml.documentElement,"docDefaults");
      const defaults=chapterWordXmlChild(documentDefaults,"rPrDefault");
      const paragraphDefaults=chapterWordXmlChild(documentDefaults,"pPrDefault");
      const records=new Map();
      chapterWordXmlChildren(xml.documentElement,"style").forEach(style=>{
        const id=chapterWordXmlAttr(style,"styleId");
        if(!id)return;
        const name=chapterWordXmlAttr(chapterWordXmlChild(style,"name"),"val");
        const basedOn=chapterWordXmlAttr(chapterWordXmlChild(style,"basedOn"),"val");
        const paragraphRunProperties=chapterWordXmlChild(chapterWordXmlChild(style,"pPr"),"rPr");
        records.set(id,{
          name,
          basedOn,
          type:chapterWordXmlAttr(style,"type"),
          isDefault:/^(1|true|on)$/i.test(chapterWordXmlAttr(style,"default")),
          run:chapterWordMergeRunFormatting(
            chapterWordRunFormatting(paragraphRunProperties,themeFonts),
            chapterWordRunFormatting(chapterWordXmlChild(style,"rPr"),themeFonts)
          ),
          paragraph:chapterWordParagraphFormatting(chapterWordXmlChild(style,"pPr"))
        });
      });
      const defaultParagraphStyleId=[...records].find(([,record])=>
        record.type==="paragraph"&&record.isDefault
      )?.[0]||"";
      return {
        defaults:chapterWordMergeRunFormatting(
          chapterWordRunFormatting(chapterWordXmlChild(chapterWordXmlChild(paragraphDefaults,"pPr"),"rPr"),themeFonts),
          chapterWordRunFormatting(chapterWordXmlChild(defaults,"rPr"),themeFonts)
        ),
        paragraphDefaults:chapterWordParagraphFormatting(
          chapterWordXmlChild(paragraphDefaults,"pPr")
        ),
        defaultParagraphStyleId,
        records,
        themeFonts
      };
    }
    function chapterWordResolveStyle(styles,id,property,seen=new Set()) {
      if(!id||seen.has(id))return {};
      seen.add(id);
      const record=styles.records.get(id);
      if(!record)return {};
      const inherited=chapterWordResolveStyle(styles,record.basedOn,property,seen);
      return property==="run"
        ?chapterWordMergeRunFormatting(inherited,record.run)
        :{...inherited,...record[property]};
    }
    function chapterWordParseZipEntries(bytes) {
      const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
      let endRecord=-1;
      const searchStart=Math.max(0,bytes.length-65557);
      for(let offset=bytes.length-22;offset>=searchStart;offset--){
        if(view.getUint32(offset,true)===0x06054b50){endRecord=offset;break;}
      }
      if(endRecord<0)throw new Error("ไฟล์นี้ไม่ใช่ .docx ที่สมบูรณ์");
      const entryCount=view.getUint16(endRecord+10,true);
      if(entryCount===0xffff||view.getUint32(endRecord+16,true)===0xffffffff)throw new Error("ไฟล์ Word ใช้รูปแบบ ZIP64 ที่ยังไม่รองรับ");
      let directoryOffset=view.getUint32(endRecord+16,true);
      const decoder=new TextDecoder();
      const entries=[];
      for(let index=0;index<entryCount;index++){
        if(directoryOffset+46>bytes.length||view.getUint32(directoryOffset,true)!==0x02014b50)throw new Error("โครงสร้างไฟล์ .docx เสียหาย");
        const flags=view.getUint16(directoryOffset+8,true);
        const method=view.getUint16(directoryOffset+10,true);
        const compressedSize=view.getUint32(directoryOffset+20,true);
        const uncompressedSize=view.getUint32(directoryOffset+24,true);
        const nameLength=view.getUint16(directoryOffset+28,true);
        const extraLength=view.getUint16(directoryOffset+30,true);
        const commentLength=view.getUint16(directoryOffset+32,true);
        const localOffset=view.getUint32(directoryOffset+42,true);
        if(view.getUint16(directoryOffset+34,true)!==0||compressedSize===0xffffffff||uncompressedSize===0xffffffff||localOffset===0xffffffff)throw new Error("ไฟล์ Word ใช้รูปแบบ ZIP64 ที่ยังไม่รองรับ");
        if(directoryOffset+46+nameLength+extraLength+commentLength>bytes.length)throw new Error("โครงสร้างไฟล์ .docx เสียหาย");
        const nameBytes=bytes.subarray(directoryOffset+46,directoryOffset+46+nameLength);
        const name=decoder.decode(nameBytes);
        if(localOffset+30>bytes.length||view.getUint32(localOffset,true)!==0x04034b50)throw new Error("โครงสร้างไฟล์ .docx เสียหาย");
        const localNameLength=view.getUint16(localOffset+26,true);
        const localExtraLength=view.getUint16(localOffset+28,true);
        const dataOffset=localOffset+30+localNameLength+localExtraLength;
        if(dataOffset+compressedSize>bytes.length)throw new Error("ข้อมูลในไฟล์ .docx ไม่ครบ");
        entries.push({
          name,
          nameBytes:nameBytes.slice(),
          flags,
          method,
          crc32:view.getUint32(directoryOffset+16,true),
          compressedSize,
          uncompressedSize,
          modTime:view.getUint16(directoryOffset+12,true),
          modDate:view.getUint16(directoryOffset+14,true),
          versionMadeBy:view.getUint16(directoryOffset+4,true),
          versionNeeded:view.getUint16(directoryOffset+6,true),
          internalAttributes:view.getUint16(directoryOffset+36,true),
          externalAttributes:view.getUint32(directoryOffset+38,true),
          compressedData:bytes.subarray(dataOffset,dataOffset+compressedSize)
        });
        directoryOffset+=46+nameLength+extraLength+commentLength;
      }
      if(!entries.some(entry=>entry.name==="word/document.xml"))throw new Error("ไม่พบเนื้อหาเอกสาร Word ในไฟล์นี้");
      return entries;
    }
    async function chapterWordReadDocxXml(entries,path) {
      const entry=entries.find(item=>item.name===path);
      if(!entry)return null;
      if(entry.flags&1)throw new Error("ไฟล์ .docx นี้เข้ารหัสไว้ จึงไม่สามารถแสดงตัวอย่างได้");
      if(entry.uncompressedSize>30*1024*1024)throw new Error("เอกสารมีขนาดใหญ่เกินไปสำหรับแสดงตัวอย่างในหน้านี้");
      let output;
      if(entry.method===0)output=entry.compressedData;
      else if(entry.method===8&&typeof DecompressionStream==="function"){
        const stream=new Blob([entry.compressedData]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        output=new Uint8Array(await new Response(stream).arrayBuffer());
      }else throw new Error("เบราว์เซอร์นี้ไม่รองรับการคลายไฟล์ .docx");
      if(output.length!==entry.uncompressedSize)throw new Error("ไม่สามารถอ่านข้อมูลเอกสาร .docx ได้ครบ");
      if(chapterWordCrc32(output)!==entry.crc32)throw new Error("ตรวจสอบความถูกต้องของข้อมูลในไฟล์ .docx ไม่ผ่าน");
      return new TextDecoder().decode(output);
    }
    function chapterWordCrc32(bytes) {
      let crc=0xffffffff;
      bytes.forEach(byte=>{
        crc^=byte;
        for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
      });
      return (crc^0xffffffff)>>>0;
    }
    async function chapterWordCreateEditedDocx(entries,documentXmlBytes) {
      if(entries.length>=65535)throw new Error("ไฟล์ Word มีรายการภายในมากเกินกว่าจะบันทึกได้");
      if(!entries.some(entry=>entry.name==="word/document.xml"))throw new Error("ไม่พบเนื้อหาเอกสาร Word ที่จะแก้ไข");
      const localChunks=[];
      const centralChunks=[];
      let localOffset=0;
      for(const entry of entries){
        if(entry.flags&1)throw new Error("ไม่สามารถบันทึกไฟล์ Word ที่มีเนื้อหาซึ่งเข้ารหัสไว้ได้");
        let method=entry.method;
        let compressedData=entry.compressedData;
        let uncompressedSize=entry.uncompressedSize;
        let crc=entry.crc32;
        if(entry.name==="word/document.xml"){
          uncompressedSize=documentXmlBytes.length;
          crc=chapterWordCrc32(documentXmlBytes);
          if(typeof CompressionStream==="function"){
            const stream=new Blob([documentXmlBytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
            compressedData=new Uint8Array(await new Response(stream).arrayBuffer());
            method=8;
          }else{
            compressedData=documentXmlBytes;
            method=0;
          }
        }
        if(compressedData.length>0xffffffff||uncompressedSize>0xffffffff||localOffset>0xffffffff)throw new Error("ไฟล์ Word ที่แก้ไขมีขนาดเกินขีดจำกัด ZIP");
        const flags=entry.flags&~8;
        const localHeader=new Uint8Array(30+entry.nameBytes.length);
        const localView=new DataView(localHeader.buffer);
        localView.setUint32(0,0x04034b50,true);
        localView.setUint16(4,entry.versionNeeded||20,true);
        localView.setUint16(6,flags,true);
        localView.setUint16(8,method,true);
        localView.setUint16(10,entry.modTime,true);
        localView.setUint16(12,entry.modDate,true);
        localView.setUint32(14,crc,true);
        localView.setUint32(18,compressedData.length,true);
        localView.setUint32(22,uncompressedSize,true);
        localView.setUint16(26,entry.nameBytes.length,true);
        localHeader.set(entry.nameBytes,30);
        localChunks.push(localHeader,compressedData);

        const centralHeader=new Uint8Array(46+entry.nameBytes.length);
        const centralView=new DataView(centralHeader.buffer);
        centralView.setUint32(0,0x02014b50,true);
        centralView.setUint16(4,entry.versionMadeBy||20,true);
        centralView.setUint16(6,entry.versionNeeded||20,true);
        centralView.setUint16(8,flags,true);
        centralView.setUint16(10,method,true);
        centralView.setUint16(12,entry.modTime,true);
        centralView.setUint16(14,entry.modDate,true);
        centralView.setUint32(16,crc,true);
        centralView.setUint32(20,compressedData.length,true);
        centralView.setUint32(24,uncompressedSize,true);
        centralView.setUint16(28,entry.nameBytes.length,true);
        centralView.setUint16(36,entry.internalAttributes,true);
        centralView.setUint32(38,entry.externalAttributes,true);
        centralView.setUint32(42,localOffset,true);
        centralHeader.set(entry.nameBytes,46);
        centralChunks.push(centralHeader);
        localOffset+=localHeader.length+compressedData.length;
      }
      const centralSize=centralChunks.reduce((total,chunk)=>total+chunk.length,0);
      if(localOffset>0xffffffff||centralSize>0xffffffff)throw new Error("ไฟล์ Word ที่แก้ไขมีขนาดเกินขีดจำกัด ZIP");
      const endRecord=new Uint8Array(22);
      const endView=new DataView(endRecord.buffer);
      endView.setUint32(0,0x06054b50,true);
      endView.setUint16(8,entries.length,true);
      endView.setUint16(10,entries.length,true);
      endView.setUint32(12,centralSize,true);
      endView.setUint32(16,localOffset,true);
      return new Blob([...localChunks,...centralChunks,endRecord],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
    }
    function chapterWordApplyRunFormatting(element,formatting) {
      const fontFamily=chapterWordCssFontFamily(formatting.fontSlots||{});
      if(fontFamily)element.style.fontFamily=fontFamily;
      else if(formatting.fontFamily)element.style.fontFamily=formatting.fontFamily;
      if(formatting.fontSize)element.style.fontSize=formatting.fontSize;
      if(formatting.color){
        const hex=formatting.color.slice(1);
        const channels=[0,2,4].map(index=>parseInt(hex.slice(index,index+2),16));
        const luminance=(channels[0]*299+channels[1]*587+channels[2]*114)/1000;
        element.style.color=luminance<100?"var(--text)":formatting.color;
      }
      if(formatting.fontWeight)element.style.fontWeight=formatting.fontWeight;
      if(formatting.fontStyle)element.style.fontStyle=formatting.fontStyle;
      if(formatting.textDecoration)element.style.textDecoration=formatting.textDecoration;
    }
    const chapterWordGraphemeSegmenter=typeof Intl.Segmenter==="function"
      ?new Intl.Segmenter("th",{granularity:"grapheme"})
      :null;
    const chapterWordWordSegmenter=typeof Intl.Segmenter==="function"
      ?new Intl.Segmenter("th",{granularity:"word"})
      :null;
    function chapterWordPaginationTextChunks(text,maxGraphemes=16) {
      const graphemes=value=>chapterWordGraphemeSegmenter
        ?Array.from(chapterWordGraphemeSegmenter.segment(value),part=>part.segment)
        :Array.from(value);
      const tokens=chapterWordWordSegmenter
        ?Array.from(chapterWordWordSegmenter.segment(text),part=>part.segment)
        :graphemes(text);
      const chunks=[];
      let buffer="";
      let bufferLength=0;
      const flush=()=>{
        if(buffer)chunks.push(buffer);
        buffer="";
        bufferLength=0;
      };
      tokens.forEach(token=>{
        const parts=graphemes(token);
        if(parts.length>maxGraphemes){
          flush();
          for(let index=0;index<parts.length;index+=maxGraphemes){
            chunks.push(parts.slice(index,index+maxGraphemes).join(""));
          }
          return;
        }
        if(buffer&&bufferLength+parts.length>maxGraphemes)flush();
        buffer+=token;
        bufferLength+=parts.length;
      });
      flush();
      return chunks;
    }
    function chapterWordChunkEditableRuns(root,context) {
      const spans=Array.from(root.querySelectorAll(".chapter-word-edit-run"));
      for(let spanIndex=spans.length-1;spanIndex>=0;spanIndex--){
        const span=spans[spanIndex];
        const run=context.runs[Number(span.dataset.docxRunId)];
        if(!run)continue;
        const parts=chapterWordXmlChildren(run);
        if(parts.some(part=>part.localName!=="rPr"&&
          !["t","tab","noBreakHyphen","softHyphen","br","cr"].includes(part.localName)))continue;
        const text=chapterWordReadEditableRunText(span);
        const chunks=chapterWordPaginationTextChunks(text);
        if(chunks.length<2)continue;
        const runIndex=context.runs.indexOf(run);
        const runParent=run.parentNode;
        const spanParent=span.parentNode;
        if(runIndex<0||!runParent||!spanParent)continue;
        const runAnchor=run.nextSibling;
        const spanAnchor=span.nextSibling;
        const runSegments=chunks.map(()=>run.cloneNode(true));
        const spanSegments=chunks.map((chunk,index)=>{
          const segment=span.cloneNode(false);
          segment.append(chapterWordCreateEditableRunContents(
            chunk,
            JSON.parse(span.dataset.docxFontSlots||"{}"),
            span.dataset.docxEastAsiaLanguage||"",
            JSON.parse(span.dataset.docxScriptFormatting||"{}"),
            index===chunks.length-1&&chapterWordNeedsTrailingCaretPlaceholder(span,text)
          ));
          return segment;
        });
        runSegments.forEach((segment,index)=>chapterWordReplaceRunText(segment,chunks[index]));
        runSegments.forEach(segment=>runParent.insertBefore(segment,runAnchor));
        runParent.removeChild(run);
        spanSegments.forEach(segment=>spanParent.insertBefore(segment,spanAnchor));
        spanParent.removeChild(span);
        context.runs.splice(runIndex,1,...runSegments);
      }
      root.querySelectorAll(".chapter-word-edit-run").forEach((span,index)=>{
        span.dataset.docxRunId=String(index);
      });
    }
    function chapterWordAppendRunContent(parent,run,context,baseFormatting) {
      const properties=chapterWordXmlChild(run,"rPr");
      const runStyleId=chapterWordXmlAttr(chapterWordXmlChild(properties,"rStyle"),"val");
      const inheritedFormatting=chapterWordMergeRunFormatting(
        baseFormatting,
        chapterWordResolveStyle(context.styles,runStyleId,"run")
      );
      const formatting=chapterWordMergeRunFormatting(
        inheritedFormatting,
        chapterWordRunFormatting(properties,context.styles.themeFonts)
      );
      const runParts=chapterWordXmlChildren(run);
      const hasDrawing=runParts.some(part=>part.localName==="drawing"||part.localName==="pict"||part.localName==="object");
      const hasPageBreak=runParts.some(part=>part.localName==="br"&&chapterWordXmlAttr(part,"type")==="page");
      const hasUnsupportedContent=runParts.some(part=>
        part.localName!=="rPr"&&!["t","tab","noBreakHyphen","softHyphen","br","cr"].includes(part.localName)
      );
      const hasEditableText=runParts.some(part=>
        part.localName==="t"||part.localName==="tab"||part.localName==="noBreakHyphen"||part.localName==="softHyphen"||
        part.localName==="cr"||(part.localName==="br"&&chapterWordXmlAttr(part,"type")!=="page")
      );
      const runId=hasEditableText&&!hasDrawing&&!hasPageBreak&&!hasUnsupportedContent?context.runs.push(run)-1:null;
      let span;
      const createSpan=()=>{
        span=document.createElement("span");
        if(runId!==null){
          span.className="chapter-word-edit-run";
          span.dataset.docxRunId=String(runId);
        }else if(hasDrawing){
          span.contentEditable="false";
        }
        span.dataset.docxFontSlots=JSON.stringify(formatting.fontSlots||{});
        span.dataset.docxBaseFontSlots=JSON.stringify(inheritedFormatting.fontSlots||{});
        span.dataset.docxEastAsiaLanguage=formatting.eastAsiaLanguage||"";
        span.dataset.docxBaseEastAsiaLanguage=inheritedFormatting.eastAsiaLanguage||"";
        span.dataset.docxScriptFormatting=JSON.stringify(chapterWordComplexScriptFormatting(formatting));
        span.dataset.docxBaseScriptFormatting=JSON.stringify(chapterWordComplexScriptFormatting(inheritedFormatting));
        chapterWordApplyRunFormatting(span,formatting);
      };
      const flushSpan=()=>{
        if(runId!==null&&chapterWordReadEditableRunText(span)===""&&!span.querySelector("br")){
          span.replaceChildren(chapterWordCreateCaretPlaceholder());
        }
        if(span.childNodes.length||runId!==null)parent.append(span);
        createSpan();
      };
      createSpan();
      runParts.forEach(part=>{
        if(part.localName==="t")span.append(chapterWordCreateScriptFontFragment(
          part.textContent||"",
          formatting.fontSlots||{},
          formatting.eastAsiaLanguage,
          chapterWordComplexScriptFormatting(formatting)
        ));
        else if(part.localName==="tab")span.append(document.createTextNode("\t"));
        else if(part.localName==="noBreakHyphen")span.append(chapterWordCreateScriptFontFragment(
          "\u2011",formatting.fontSlots||{},formatting.eastAsiaLanguage,chapterWordComplexScriptFormatting(formatting)
        ));
        else if(part.localName==="softHyphen")span.append(chapterWordCreateScriptFontFragment(
          "\u00ad",formatting.fontSlots||{},formatting.eastAsiaLanguage,chapterWordComplexScriptFormatting(formatting)
        ));
        else if(part.localName==="br"||part.localName==="cr"){
          if(chapterWordXmlAttr(part,"type")==="page"){
            flushSpan();
            const pageBreak=document.createElement("hr");
            pageBreak.className="chapter-word-page-break";
            pageBreak.contentEditable="false";
            parent.append(pageBreak);
          }else{
            const lineBreak=document.createElement("br");
            lineBreak.dataset.docxLineBreak="";
            span.append(lineBreak);
          }
        }else if(part.localName==="drawing"||part.localName==="pict"){
          const placeholder=document.createElement("span");
          placeholder.textContent="[รูปภาพในเอกสาร Word]";
          placeholder.setAttribute("aria-label","รูปภาพในเอกสาร Word");
          placeholder.dataset.wordNonText="";
          placeholder.contentEditable="false";
          span.append(placeholder);
        }
      });
      flushSpan();
    }
    function chapterWordAppendParagraph(parent,paragraph,context) {
      const paragraphProperties=chapterWordXmlChild(paragraph,"pPr");
      const styleId=chapterWordXmlAttr(chapterWordXmlChild(paragraphProperties,"pStyle"),"val")||
        context.styles.defaultParagraphStyleId||"";
      const styleRecord=context.styles.records.get(styleId);
      const headingMatch=(styleRecord?.name||styleId).match(/heading\s*(\d+)/i);
      const headingLevel=headingMatch?Math.min(3,Number(headingMatch[1])):0;
      const element=document.createElement(headingLevel?`h${headingLevel}`:"p");
      const paragraphFormatting={
        ...(context.styles.paragraphDefaults||{}),
        ...chapterWordResolveStyle(context.styles,styleId,"paragraph"),
        ...chapterWordParagraphFormatting(paragraphProperties)
      };
      Object.entries(paragraphFormatting).forEach(([name,value])=>{element.style[name]=value;});
      const baseRunFormatting=chapterWordMergeRunFormatting(
        context.styles.defaults,
        chapterWordResolveStyle(context.styles,styleId,"run"),
        chapterWordRunFormatting(chapterWordXmlChild(paragraphProperties,"rPr"),context.styles.themeFonts)
      );
      chapterWordXmlChildren(paragraph).forEach(part=>{
        if(part.localName==="r")chapterWordAppendRunContent(element,part,context,baseRunFormatting);
        else if(part.localName==="hyperlink"){
          const link=document.createElement("span");
          link.style.color="#1558b0";
          link.style.textDecoration="underline";
          chapterWordXmlChildren(part,"r").forEach(run=>chapterWordAppendRunContent(link,run,context,baseRunFormatting));
          element.append(link);
        }
      });
      if(!element.childNodes.length){
        const emptyRun=document.createElementNS(chapterWordXmlNamespace,"w:r");
        const emptyText=document.createElementNS(chapterWordXmlNamespace,"w:t");
        emptyText.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve");
        emptyRun.append(emptyText);
        paragraph.append(emptyRun);
        chapterWordAppendRunContent(element,emptyRun,context,baseRunFormatting);
      }
      const lastRun=[...element.querySelectorAll(".chapter-word-edit-run")].pop();
      if(lastRun){
        const lastRunText=chapterWordReadEditableRunText(lastRun);
        if(chapterWordNeedsTrailingCaretPlaceholder(lastRun,lastRunText))lastRun.append(chapterWordCreateCaretPlaceholder());
      }
      parent.append(element);
    }
    function chapterWordAppendTable(parent,table,context) {
      const htmlTable=document.createElement("table");
      chapterWordXmlChildren(table,"tr").forEach(row=>{
        const htmlRow=document.createElement("tr");
        chapterWordXmlChildren(row,"tc").forEach(cell=>{
          const htmlCell=document.createElement("td");
          chapterWordXmlChildren(cell).forEach(block=>{
            if(block.localName==="p")chapterWordAppendParagraph(htmlCell,block,context);
            else if(block.localName==="tbl")chapterWordAppendTable(htmlCell,block,context);
          });
          htmlRow.append(htmlCell);
        });
        htmlTable.append(htmlRow);
      });
      parent.append(htmlTable);
    }
    async function chapterWordRenderDocx(blob) {
      if(!(blob instanceof Blob))throw new Error("ไม่พบข้อมูลไฟล์ Word");
      if(blob.size>50*1024*1024)throw new Error("ไฟล์มีขนาดใหญ่เกินไปสำหรับแสดงตัวอย่างในหน้านี้");
      const bytes=new Uint8Array(await blob.arrayBuffer());
      const entries=chapterWordParseZipEntries(bytes);
      const documentXml=await chapterWordReadDocxXml(entries,"word/document.xml");
      if(!documentXml)throw new Error("ไม่พบเนื้อหาเอกสาร Word ในไฟล์นี้");
      const stylesXml=await chapterWordReadDocxXml(entries,"word/styles.xml");
      const themeXml=await chapterWordReadDocxXml(entries,"word/theme/theme1.xml");
      const parser=new DOMParser();
      const xml=parser.parseFromString(documentXml,"application/xml");
      if(xml.querySelector("parsererror"))throw new Error("อ่านโครงสร้างเอกสาร Word ไม่สำเร็จ");
      const body=chapterWordXmlChild(xml.documentElement,"body");
      if(!body)throw new Error("ไม่พบเนื้อหาเอกสาร Word");
      const styles=chapterWordReadStyles(stylesXml,chapterWordReadThemeFonts(themeXml));
      const page=document.createElement("article");
      page.className="chapter-word-preview-page";
      const section=chapterWordXmlChild(body,"sectPr");
      const pageSize=chapterWordXmlChild(section,"pgSz");
      const pageWidth=Number(chapterWordXmlAttr(pageSize,"w"));
      const pageHeight=Number(chapterWordXmlAttr(pageSize,"h"));
      page.style.width=pageWidth>=5000&&pageWidth<=30000?`${pageWidth/1440*96}px`:"210mm";
      page.style.height=pageHeight>=7000&&pageHeight<=40000?`${pageHeight/1440*96}px`:"297mm";
      const margins=chapterWordXmlChild(section,"pgMar");
      const margin=(name,fallback)=>{
        const value=chapterWordXmlAttr(margins,name);
        return value!==""&&Number.isFinite(Number(value))?Number(value):fallback;
      };
      const twipsToPx=value=>`${value/1440*96}px`;
      page.style.padding=`${twipsToPx(margin("top",1440))} ${twipsToPx(margin("right",1440))} ${twipsToPx(margin("bottom",1440))} ${twipsToPx(margin("left",1440))}`;
      const context={styles,runs:[]};
      chapterWordXmlChildren(body).forEach(block=>{
        if(block.localName==="p")chapterWordAppendParagraph(page,block,context);
        else if(block.localName==="tbl")chapterWordAppendTable(page,block,context);
      });
      chapterWordChunkEditableRuns(page,context);
      const blocks=Array.from(page.childNodes);
      page.replaceChildren();
      const pages=document.createElement("div");
      pages.className="chapter-word-preview-pages";
      pages.setAttribute("aria-label","เอกสาร Word แบ่งหน้ากระดาษ");
      pages.append(page);
      const measureHost=document.createElement("div");
      measureHost.className="chapter-word-preview-measure";
      measureHost.append(pages);
      document.body.append(measureHost);
      blocks.forEach(block=>page.append(block));
      const layoutState={page:pages,runs:context.runs,layoutParagraphSequence:0};
      chapterWordReflowPages(layoutState,null,true);
      measureHost.remove();
      return {page:pages,xml,entries,runs:context.runs,styles,layoutParagraphSequence:layoutState.layoutParagraphSequence};
    }
    function chapterWordReadEditableRunText(root) {
      let value="";
      const append=(node,isRoot=false)=>{
        if(node.nodeType===Node.TEXT_NODE){
          value+=node.nodeValue||"";
          return;
        }
        if(node.nodeType!==Node.ELEMENT_NODE)return;
        if(node.dataset?.wordNonText!==undefined||node.dataset?.docxCaretPlaceholder!==undefined||
          node.getAttribute("contenteditable")==="false")return;
        if(node.tagName==="BR"){
          value+="\n";
          return;
        }
        const isBlock=!isRoot&&["DIV","P"].includes(node.tagName);
        if(isBlock&&value&&!value.endsWith("\n"))value+="\n";
        Array.from(node.childNodes).forEach(child=>append(child));
        if(isBlock&&node.nextSibling&&value&&!value.endsWith("\n"))value+="\n";
      };
      append(root,true);
      return value.replace(/\r\n?/g,"\n");
    }
    function chapterWordCreateCaretPlaceholder() {
      const placeholder=document.createElement("br");
      placeholder.dataset.docxCaretPlaceholder="";
      return placeholder;
    }
    function chapterWordHasEditableTextAfter(root,node) {
      if(!root||!node||root!==node&&!root.contains(node))return true;
      if(root===node)return false;
      const range=document.createRange();
      range.selectNodeContents(root);
      range.setStartAfter(node);
      const remainder=document.createElement("span");
      remainder.append(range.cloneContents());
      return chapterWordReadEditableRunText(remainder).length>0;
    }
    function chapterWordNeedsTrailingCaretPlaceholder(run,text,target=run) {
      if(!String(text||"").endsWith("\n"))return false;
      const paragraph=run?.closest("p,h1,h2,h3");
      return Boolean(paragraph&&!chapterWordHasEditableTextAfter(run,target)&&
        !chapterWordHasEditableTextAfter(paragraph,run));
    }
    function chapterWordReplaceRunText(run,text) {
      const properties=chapterWordXmlChild(run,"rPr");
      Array.from(run.children).forEach(child=>{
        if(child!==properties)run.removeChild(child);
      });
      const pieces=text.replace(/\r\n?/g,"\n").split(/([\n\t])/);
      pieces.forEach(piece=>{
        if(!piece)return;
        if(piece==="\n"||piece==="\t"){
          const breakElement=document.createElementNS(chapterWordXmlNamespace,"w:"+ (piece==="\n"?"br":"tab"));
          run.append(breakElement);
          return;
        }
        const textElement=document.createElementNS(chapterWordXmlNamespace,"w:t");
        textElement.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve");
        textElement.textContent=piece;
        run.append(textElement);
      });
      if(!pieces.some(Boolean)){
        const textElement=document.createElementNS(chapterWordXmlNamespace,"w:t");
        textElement.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve");
        textElement.textContent="";
        run.append(textElement);
      }
    }
    function chapterWordRunAtSelection(state) {
      const selection=window.getSelection();
      const node=selection?.anchorNode||selection?.focusNode;
      const element=node?.nodeType===Node.ELEMENT_NODE?node:node?.parentElement;
      const run=element?.closest(".chapter-word-edit-run");
      if(run&&state?.page.contains(run))return run;
      if(node?.nodeType!==Node.ELEMENT_NODE||!selection)return null;
      const findRun=(candidate,last=false)=>{
        if(!candidate)return null;
        if(candidate.nodeType===Node.ELEMENT_NODE&&candidate.matches(".chapter-word-edit-run"))return candidate;
        const runs=candidate.querySelectorAll?.(".chapter-word-edit-run");
        return runs?.length?runs[last?runs.length-1:0]:null;
      };
      const offset=selection.anchorOffset;
      const previous=findRun(node.childNodes[offset-1],true);
      const following=findRun(node.childNodes[offset]);
      const candidate=previous||following;
      return candidate&&state?.page.contains(candidate)?candidate:null;
    }
    function chapterWordPlaceRangeInRun(state,selection,range,run) {
      if(run.contains(range.commonAncestorContainer)||range.commonAncestorContainer===run)return true;
      const container=range.startContainer;
      if(!range.collapsed||container.nodeType!==Node.ELEMENT_NODE||!state.page.contains(container))return false;
      const findRun=(candidate,last=false)=>{
        if(!candidate)return null;
        if(candidate.nodeType===Node.ELEMENT_NODE&&candidate.matches(".chapter-word-edit-run"))return candidate;
        const runs=candidate.querySelectorAll?.(".chapter-word-edit-run");
        return runs?.length?runs[last?runs.length-1:0]:null;
      };
      const previous=findRun(container.childNodes[range.startOffset-1],true);
      const following=findRun(container.childNodes[range.startOffset]);
      if(previous!==run&&following!==run)return false;
      range.selectNodeContents(run);
      range.collapse(following===run);
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    }
    function chapterWordInsertLineBreak(state,run,selection,range) {
      state.pendingEdit={
        span:run,
        before:chapterWordReadEditableRunText(run),
        selectionBefore:chapterWordCaptureRunSelection(run),
        inputType:"insertParagraph",
        time:Date.now()
      };
      range.deleteContents();
      const lineBreak=document.createElement("br");
      lineBreak.dataset.docxLineBreak="";
      range.insertNode(lineBreak);
      const paragraph=run.closest("p,h1,h2,h3");
      const parent=lineBreak.parentNode;
      range.setStartAfter(lineBreak);
      range.collapse(true);
      const paragraphText=paragraph?chapterWordReadEditableRunText(paragraph):"";
      const caretOffset=paragraph
        ?chapterWordSelectionOffset(paragraph,range.startContainer,range.startOffset)
        :null;
      const needsCaretPlaceholder=Boolean(paragraph&&paragraphText.endsWith("\n")&&caretOffset===paragraphText.length);
      if(needsCaretPlaceholder){
        run.querySelectorAll("[data-docx-caret-placeholder]").forEach(placeholder=>placeholder.remove());
        parent.insertBefore(chapterWordCreateCaretPlaceholder(),lineBreak.nextSibling);
        range.setStartAfter(lineBreak);
        range.collapse(true);
      }else{
        const caret=document.createTextNode("");
        parent.insertBefore(caret,lineBreak.nextSibling);
        range.setStart(caret,0);
        range.collapse(true);
      }
      selection.removeAllRanges();
      selection.addRange(range);
      run.dispatchEvent(new Event("input",{bubbles:true}));
    }
    function chapterWordXmlParagraphForRun(run) {
      let node=run?.parentNode;
      while(node&&node.localName!=="p")node=node.parentNode;
      return node||null;
    }
    function chapterWordCaptureChildNodeTree(root) {
      const snapshot=new Map();
      const visit=node=>{
        if(node.nodeType!==Node.ELEMENT_NODE)return;
        snapshot.set(node,Array.from(node.childNodes));
        Array.from(node.childNodes).forEach(visit);
      };
      visit(root);
      return snapshot;
    }
    function chapterWordRestoreChildNodeTree(snapshot) {
      snapshot.forEach((children,parent)=>parent.replaceChildren(...children));
    }
    function chapterWordMergeLayoutParagraphFragments(state,paragraph) {
      const paragraphId=paragraph?.dataset.docxLayoutParagraphId;
      if(!paragraphId)return paragraph;
      const fragments=Array.from(state.page.children)
        .flatMap(page=>Array.from(page.children))
        .filter(block=>block.tagName===paragraph.tagName&&
          block.dataset.docxLayoutParagraphId===paragraphId);
      const first=fragments[0]||paragraph;
      fragments.slice(1).forEach(fragment=>{
        while(fragment.firstChild)first.append(fragment.firstChild);
        fragment.remove();
      });
      first.classList.remove("chapter-word-page-fragment-start","chapter-word-page-fragment-continuation");
      delete first.dataset.docxLayoutParagraphId;
      return first;
    }
    function chapterWordXmlRunParentForParagraph(sourceParagraph,sourceParent,newParagraph,wrapperClones) {
      const ancestors=[];
      let node=sourceParent;
      while(node&&node!==sourceParagraph){
        ancestors.push(node);
        node=node.parentNode;
      }
      if(node!==sourceParagraph)return null;
      let parent=newParagraph;
      for(let index=ancestors.length-1;index>=0;index--){
        const sourceWrapper=ancestors[index];
        let wrapper=wrapperClones.get(sourceWrapper);
        if(!wrapper){
          wrapper=sourceWrapper.cloneNode(false);
          parent.append(wrapper);
          wrapperClones.set(sourceWrapper,wrapper);
        }
        parent=wrapper;
      }
      return parent;
    }
    function chapterWordCreateEmptyParagraphRun(paragraph,xmlParagraph,templateSpan,templateRun,xmlBySpan) {
      const span=templateSpan.cloneNode(false);
      span.replaceChildren(chapterWordCreateCaretPlaceholder());
      const run=templateRun.cloneNode(true);
      chapterWordReplaceRunText(run,"");
      paragraph.append(span);
      xmlParagraph.append(run);
      xmlBySpan.set(span,run);
      return {span,run};
    }
    function chapterWordPrepareParagraphSplit(state,run,selection,range) {
      if(!range.collapsed||!run||!state.page.contains(run))return null;
      let paragraph=run.closest("p,h1,h2,h3");
      if(!paragraph||paragraph.querySelector(".chapter-word-page-break,[data-word-non-text],[contenteditable='false']"))return null;
      const runId=Number(run.dataset.docxRunId);
      const xmlRun=state.runs[runId];
      let xmlParagraph=chapterWordXmlParagraphForRun(xmlRun);
      if(!xmlParagraph)return null;
      const selectionBefore=chapterWordCaptureRunSelection(run);
      let splitOffset=chapterWordSelectionOffset(run,range.startContainer,range.startOffset);
      if(splitOffset===null)return null;
      paragraph=chapterWordMergeLayoutParagraphFragments(state,paragraph);
      paragraph.removeAttribute("data-docx-layout-paragraph-id");
      paragraph.classList.remove("chapter-word-page-fragment-start","chapter-word-page-fragment-continuation");
      const spans=Array.from(paragraph.querySelectorAll(".chapter-word-edit-run"));
      if(!spans.length||!spans.includes(run))return null;
      const xmlBySpan=new Map();
      const xmlParents=new Map();
      const textByRun=new Map();
      state.page.querySelectorAll(".chapter-word-edit-run").forEach(span=>{
        const mappedRun=state.runs[Number(span.dataset.docxRunId)];
        if(mappedRun)xmlBySpan.set(span,mappedRun);
      });
      for(const span of spans){
        const id=Number(span.dataset.docxRunId);
        const mappedRun=state.runs[id];
        if(!mappedRun||chapterWordXmlParagraphForRun(mappedRun)!==xmlParagraph)return null;
        xmlBySpan.set(span,mappedRun);
        xmlParents.set(mappedRun,mappedRun.parentNode);
        textByRun.set(mappedRun,chapterWordReadEditableRunText(span));
      }
      const targetText=chapterWordReadEditableRunText(run);
      splitOffset=Math.max(0,Math.min(targetText.length,splitOffset));
      return {
        paragraph,
        xmlParagraph,
        run,
        xmlRun,
        selectionBefore,
        splitOffset,
        targetText,
        spans,
        xmlBySpan,
        xmlParents,
        textByRun,
        runsBefore:state.runs.slice(),
        domSnapshot:chapterWordCaptureChildNodeTree(paragraph),
        xmlSnapshot:chapterWordCaptureChildNodeTree(xmlParagraph)
      };
    }
    function chapterWordCreateParagraphSplit(state,run,selection,range) {
      const prepared=chapterWordPrepareParagraphSplit(state,run,selection,range);
      if(!prepared)return null;
      const {
        paragraph,xmlParagraph,xmlRun,selectionBefore,splitOffset,targetText,
        xmlBySpan,xmlParents,textByRun,runsBefore,domSnapshot,xmlSnapshot
      }=prepared;
      const splitRun=splitOffset>0&&splitOffset<targetText.length;
      let suffixSpan=null;
      let suffixRun=null;
      let prefixText=targetText;
      let suffixText="";
      if(splitRun){
        prefixText=targetText.slice(0,splitOffset);
        suffixText=targetText.slice(splitOffset);
        suffixRun=xmlRun.cloneNode(true);
        chapterWordReplaceRunText(xmlRun,prefixText);
        chapterWordReplaceRunText(suffixRun,suffixText);
        const formatting={
          fontSlots:JSON.parse(run.dataset.docxFontSlots||"{}"),
          eastAsiaLanguage:run.dataset.docxEastAsiaLanguage||"",
          scriptFormatting:JSON.parse(run.dataset.docxScriptFormatting||"{}")
        };
        suffixSpan=run.cloneNode(false);
        run.replaceChildren(chapterWordCreateEditableRunContents(
          prefixText,formatting.fontSlots,formatting.eastAsiaLanguage,formatting.scriptFormatting
        ));
        suffixSpan.replaceChildren(chapterWordCreateEditableRunContents(
          suffixText,formatting.fontSlots,formatting.eastAsiaLanguage,formatting.scriptFormatting
        ));
        run.parentNode.insertBefore(suffixSpan,run.nextSibling);
        xmlBySpan.set(suffixSpan,suffixRun);
        xmlParents.set(suffixRun,xmlParents.get(xmlRun));
      }
      const newParagraph=paragraph.cloneNode(false);
      newParagraph.removeAttribute("data-docx-layout-paragraph-id");
      newParagraph.classList.remove("chapter-word-page-fragment-start","chapter-word-page-fragment-continuation");
      const splitRange=document.createRange();
      if(splitRun)splitRange.setStartBefore(suffixSpan);
      else if(splitOffset===0)splitRange.setStartBefore(run);
      else splitRange.setStartAfter(run);
      splitRange.setEnd(paragraph,paragraph.childNodes.length);
      newParagraph.append(splitRange.extractContents());
      paragraph.parentNode.insertBefore(newParagraph,paragraph.nextSibling);

      const newXmlParagraph=xmlParagraph.cloneNode(false);
      const paragraphProperties=chapterWordXmlChild(xmlParagraph,"pPr");
      if(paragraphProperties)newXmlParagraph.append(paragraphProperties.cloneNode(true));
      xmlParagraph.parentNode.insertBefore(newXmlParagraph,xmlParagraph.nextSibling);
      const wrapperClones=new Map();
      const suffixSpans=Array.from(newParagraph.querySelectorAll(".chapter-word-edit-run"));
      for(const suffixEditableSpan of suffixSpans){
        const movedRun=xmlBySpan.get(suffixEditableSpan);
        const originalParent=xmlParents.get(movedRun);
        const destination=chapterWordXmlRunParentForParagraph(
          xmlParagraph,originalParent,newXmlParagraph,wrapperClones
        );
        if(!movedRun||!destination)return null;
        destination.append(movedRun);
      }

      let emptySource=null;
      if(!paragraph.querySelector(".chapter-word-edit-run")){
        emptySource=chapterWordCreateEmptyParagraphRun(
          paragraph,xmlParagraph,run,xmlRun,xmlBySpan
        );
      }
      let emptyTarget=null;
      if(!newParagraph.querySelector(".chapter-word-edit-run")){
        emptyTarget=chapterWordCreateEmptyParagraphRun(
          newParagraph,newXmlParagraph,run,xmlRun,xmlBySpan
        );
      }
      const orderedRuns=[];
      state.page.querySelectorAll(".chapter-word-edit-run").forEach((span,index)=>{
        const mappedRun=xmlBySpan.get(span);
        if(!mappedRun)throw new Error("ไม่สามารถจับคู่ข้อความกับข้อมูลย่อหน้า Word ได้");
        span.dataset.docxRunId=String(index);
        orderedRuns.push(mappedRun);
      });
      state.runs=orderedRuns;
      const caretSpan=newParagraph.querySelector(".chapter-word-edit-run");
      const caretPoint=chapterWordTextPoint(caretSpan,0);
      const caretRange=document.createRange();
      caretRange.setStart(caretPoint.node,caretPoint.offset);
      caretRange.collapse(true);
      selection.removeAllRanges();
      selection.addRange(caretRange);
      state.savedSelection=caretRange.cloneRange();
      const operation={
        type:"paragraph-split",
        sourceParagraph:paragraph,
        newParagraph,
        newXmlParagraph,
        sourceSpan:run,
        caretSpan,
        splitOffset,
        selectionBefore,
        runsBefore,
        textByRun,
        domSnapshot,
        xmlSnapshot
      };
      return operation;
    }
    function chapterWordInsertParagraph(state,run,selection,range) {
      const operation=chapterWordCreateParagraphSplit(state,run,selection,range);
      if(!operation)return false;
      state.undoStack.push(operation);
      if(state.undoStack.length>100)state.undoStack.shift();
      state.redoStack=[];
      chapterWordMarkPreviewDirty(state);
      chapterWordReflowPages(state,operation.caretSpan,true);
      return true;
    }
    function chapterWordUndoParagraphSplit(state,operation) {
      chapterWordMergeLayoutParagraphFragments(state,operation.sourceParagraph);
      chapterWordMergeLayoutParagraphFragments(state,operation.newParagraph);
      chapterWordRestoreChildNodeTree(operation.domSnapshot);
      operation.textByRun.forEach((text,run)=>chapterWordReplaceRunText(run,text));
      chapterWordRestoreChildNodeTree(operation.xmlSnapshot);
      state.runs=operation.runsBefore;
      operation.sourceParagraph.removeAttribute("data-docx-layout-paragraph-id");
      operation.sourceParagraph.classList.remove("chapter-word-page-fragment-start","chapter-word-page-fragment-continuation");
      operation.newParagraph.remove();
      operation.newXmlParagraph.remove();
      chapterWordRenumberRunSpans(state);
      chapterWordRestoreRunSelection(operation.sourceSpan,operation.selectionBefore);
    }
    function chapterWordRetargetHistorySpan(operation,oldSpan,newSpan) {
      if(operation.span===oldSpan)operation.span=newSpan;
      if(operation.changes)operation.changes.forEach(change=>{
        if(change.span===oldSpan)change.span=newSpan;
      });
      ["selectionBefore","selectionAfter"].forEach(name=>{
        operation[name]?.forEach?.(selection=>{
          if(selection.span===oldSpan)selection.span=newSpan;
        });
      });
    }
    function chapterWordRedoParagraphSplit(state,operation) {
      chapterWordRestoreRunSelection(operation.sourceSpan,{
        anchor:operation.splitOffset,
        focus:operation.splitOffset
      });
      const selection=window.getSelection();
      if(!selection?.rangeCount)return null;
      const range=selection.getRangeAt(0);
      const recreated=chapterWordCreateParagraphSplit(state,operation.sourceSpan,selection,range);
      if(!recreated)return null;
      state.redoStack.forEach(historyOperation=>
        chapterWordRetargetHistorySpan(historyOperation,operation.caretSpan,recreated.caretSpan)
      );
      return recreated;
    }
    function chapterWordPageContentBottom(page) {
      const style=getComputedStyle(page);
      const bottomInset=(Number.parseFloat(style.borderBottomWidth)||0)+
        (Number.parseFloat(style.paddingBottom)||0);
      return page.getBoundingClientRect().bottom-bottomInset;
    }
    function chapterWordPageContentOverflows(page) {
      const lastBlock=page?.lastElementChild;
      return Boolean(lastBlock&&
        lastBlock.getBoundingClientRect().bottom>chapterWordPageContentBottom(page)+1);
    }
    function chapterWordSplitParagraphAtPageBoundary(state,paragraph,page) {
      if(!paragraph?.matches("p,h1,h2,h3"))return null;
      const spans=Array.from(paragraph.querySelectorAll(".chapter-word-edit-run"));
      if(spans.length<2)return null;
      const contentBottom=chapterWordPageContentBottom(page);
      const splitSpanIndex=spans.findIndex((span,index)=>index>0&&
        Array.from(span.getClientRects()).some(rect=>rect.bottom>contentBottom+1));
      if(splitSpanIndex<1)return null;
      const lineCount=(start,end)=>{
        const tops=[];
        for(let index=start;index<end;index++){
          Array.from(spans[index].getClientRects()).forEach(rect=>{
            if(rect.height>0&&!tops.some(top=>Math.abs(top-rect.top)<1))tops.push(rect.top);
          });
        }
        return tops.length;
      };
      let adjustedSplitSpanIndex=splitSpanIndex;
      while(adjustedSplitSpanIndex>1&&lineCount(adjustedSplitSpanIndex,spans.length)<2){
        adjustedSplitSpanIndex--;
      }
      if(lineCount(adjustedSplitSpanIndex,spans.length)<2)return null;
      if(paragraph.previousElementSibling&&lineCount(0,adjustedSplitSpanIndex)<2)return null;
      const splitSpan=spans[adjustedSplitSpanIndex];
      const range=document.createRange();
      range.setStartBefore(splitSpan);
      range.setEnd(paragraph,paragraph.childNodes.length);
      if(range.collapsed)return null;
      const suffix=range.extractContents();
      const continuation=paragraph.cloneNode(false);
      let paragraphId=paragraph.dataset.docxLayoutParagraphId;
      if(!paragraphId){
        state.layoutParagraphSequence=(Number(state.layoutParagraphSequence)||0)+1;
        paragraphId=`layout-${state.layoutParagraphSequence}`;
        paragraph.dataset.docxLayoutParagraphId=paragraphId;
      }
      continuation.dataset.docxLayoutParagraphId=paragraphId;
      continuation.classList.add("chapter-word-page-fragment-continuation");
      paragraph.classList.add("chapter-word-page-fragment-start");
      continuation.append(suffix);
      return continuation;
    }
    function chapterWordMergePageParagraphFragments(page) {
      let block=page.firstElementChild;
      while(block){
        const next=block.nextElementSibling;
        const paragraphId=block.dataset.docxLayoutParagraphId;
        if(paragraphId&&next&&next.tagName===block.tagName&&
          next.dataset.docxLayoutParagraphId===paragraphId){
          while(next.firstChild)block.append(next.firstChild);
          next.remove();
          continue;
        }
        block=next;
      }
    }
    function chapterWordNormalizeParagraphFragments(pagesRoot) {
      const blocks=Array.from(pagesRoot.children)
        .filter(page=>page.matches(".chapter-word-preview-page"))
        .flatMap(page=>Array.from(page.children));
      blocks.forEach((block,index)=>{
        const paragraphId=block.dataset.docxLayoutParagraphId;
        if(!paragraphId)return;
        const previous=blocks[index-1];
        const next=blocks[index+1];
        const hasPrevious=previous?.tagName===block.tagName&&
          previous.dataset.docxLayoutParagraphId===paragraphId;
        const hasNext=next?.tagName===block.tagName&&
          next.dataset.docxLayoutParagraphId===paragraphId;
        block.classList.toggle("chapter-word-page-fragment-continuation",hasPrevious);
        block.classList.toggle("chapter-word-page-fragment-start",hasNext);
        if(!hasPrevious&&!hasNext)delete block.dataset.docxLayoutParagraphId;
      });
    }
    function chapterWordReflowPages(state,changedRun=null,allowPullForward=false) {
      const pagesRoot=state?.page;
      if(!pagesRoot)return;
      let pages=Array.from(pagesRoot.children).filter(page=>page.matches(".chapter-word-preview-page"));
      if(!pages.length)return;
      const changedPage=changedRun?.closest(".chapter-word-preview-page");
      const changedPageIndex=changedPage?pages.indexOf(changedPage):-1;
      const startIndex=changedPageIndex>=0?Math.max(0,changedPageIndex-(allowPullForward?1:0)):0;
      const startPage=pages[startIndex];
      if(!allowPullForward&&!chapterWordPageContentOverflows(startPage))return;
      const savedSelection=chapterWordCapturePreviewSelection(state);
      for(let index=startIndex+1;index<pages.length;index++){
        while(pages[index].firstChild)startPage.append(pages[index].firstChild);
      }
      chapterWordMergePageParagraphFragments(startPage);
      const pendingBlocks=Array.from(startPage.childNodes);
      startPage.replaceChildren();
      const ensurePage=index=>{
        if(pages[index])return pages[index];
        const page=startPage.cloneNode(false);
        page.replaceChildren();
        pagesRoot.append(page);
        pages.push(page);
        return page;
      };
      let nextBlockIndex=0;
      const pendingContinuations=[];
      let pageIndex=startIndex;
      while(nextBlockIndex<pendingBlocks.length||pendingContinuations.length){
        const block=pendingContinuations.length
          ?pendingContinuations.pop()
          :pendingBlocks[nextBlockIndex++];
        const page=ensurePage(pageIndex);
        page.append(block);
        let advancePage=false;
        while(chapterWordPageContentOverflows(page)&&page.childNodes.length){
          const lastBlock=page.lastChild;
          const continuation=chapterWordSplitParagraphAtPageBoundary(state,lastBlock,page);
          if(continuation){
            pendingContinuations.push(continuation);
            advancePage=true;
            continue;
          }
          if(page.childNodes.length===1){
            advancePage=true;
            break;
          }
          page.removeChild(lastBlock);
          pendingContinuations.push(lastBlock);
          advancePage=true;
          break;
        }
        if(advancePage)pageIndex++;
      }
      while(pages.length>startIndex+1&&!pages[pages.length-1].childNodes.length){
        pages.pop().remove();
      }
      chapterWordNormalizeParagraphFragments(pagesRoot);
      chapterWordRestorePreviewSelection(state,savedSelection);
    }
    function chapterWordSetPreviewEditing(state,editing) {
      state.editing=editing;
      if(!editing)chapterWordClearSpellReview(state);
      state.page.contentEditable=String(editing);
      state.page.querySelectorAll(".chapter-word-preview-page").forEach(page=>page.classList.toggle("is-editing",editing));
      state.page.querySelectorAll(".chapter-word-edit-run").forEach(span=>span.removeAttribute("contenteditable"));
      state.page.setAttribute("aria-label",editing?"แก้ไขข้อความในเอกสาร Word":"ตัวอย่างเอกสาร Word");
      const editButton=$("#chapter-word-preview-edit");
      const saveButton=$("#chapter-word-preview-save");
      const cancelButton=$("#chapter-word-preview-cancel");
      const spellCheckButton=$("#chapter-word-spellcheck");
      const downloadButton=$("#chapter-editor .chapter-word-preview-controls [data-download-chapter-word-file]");
      const readerButton=$("#chapter-word-preview-reader");
      const note=$("#chapter-word-preview-note");
      const tools=$("#chapter-word-editor-tools");
      if(editButton)editButton.hidden=editing;
      if(spellCheckButton)spellCheckButton.hidden=editing;
      if(downloadButton)downloadButton.hidden=editing;
      if(readerButton)readerButton.hidden=editing;
      if(tools)tools.hidden=!editing;
      if(cancelButton)cancelButton.hidden=!editing;
      if(saveButton){
        saveButton.hidden=!editing;
        saveButton.disabled=!state.dirty;
      }
      if(editing)chapterWordUpdateFormatControls(state);
      if(note)note.textContent="";
    }
    function chapterWordMarkPreviewDirty(state) {
      state.dirty=true;
      const saveButton=$("#chapter-word-preview-save");
      if(saveButton)saveButton.disabled=false;
      const note=$("#chapter-word-preview-note");
      if(note)note.textContent="มีการแก้ไขที่ยังไม่บันทึก";
    }
    function chapterWordRunProperties(run) {
      return chapterWordXmlChild(run,"rPr");
    }
    function chapterWordSetWordAttribute(element,name,value) {
      element.setAttributeNS(chapterWordXmlNamespace,`w:${name}`,String(value));
    }
    function chapterWordSetRunFormatting(run,property,value) {
      let properties=chapterWordRunProperties(run);
      if(!properties&&value!==null&&value!==undefined){
        properties=document.createElementNS(chapterWordXmlNamespace,"w:rPr");
        run.insertBefore(properties,run.firstChild);
      }
      if(!properties)return;
      if(property==="bold"||property==="italic"){
        const elementNames=property==="bold"?["b","bCs"]:["i","iCs"];
        if(value===null){
          elementNames.forEach(name=>chapterWordXmlChild(properties,name)?.remove());
          return;
        }
        elementNames.forEach(name=>{
          let element=chapterWordXmlChild(properties,name);
          if(!element){
            element=document.createElementNS(chapterWordXmlNamespace,`w:${name}`);
            properties.append(element);
          }
          chapterWordSetWordAttribute(element,"val",value?"1":"0");
        });
      }else if(property==="fontFamily"){
        let fonts=chapterWordXmlChild(properties,"rFonts");
        if(value===null){
          if(fonts){
            ["ascii","hAnsi","eastAsia","cs"].forEach(name=>fonts.removeAttributeNS(chapterWordXmlNamespace,name));
            if(!fonts.attributes.length)fonts.remove();
          }
          return;
        }
        if(!fonts){
          fonts=document.createElementNS(chapterWordXmlNamespace,"w:rFonts");
          properties.insertBefore(fonts,properties.firstChild);
        }
        ["ascii","hAnsi","eastAsia","cs"].forEach(name=>chapterWordSetWordAttribute(fonts,name,value));
      }else if(property==="fontSize"){
        const sizes=["sz","szCs"].map(name=>({name,element:chapterWordXmlChild(properties,name)}));
        if(value===null){
          sizes.forEach(({element})=>element?.remove());
          return;
        }
        sizes.forEach(({name,element:existing})=>{
          let size=existing;
          if(!size){
            size=document.createElementNS(chapterWordXmlNamespace,`w:${name}`);
            properties.append(size);
          }
          chapterWordSetWordAttribute(size,"val",Math.round(Number(value)*2));
        });
      }
      if(!properties.children.length)properties.remove();
    }
    function chapterWordRefreshEditedFontNode(run) {
      const fontSlots=JSON.parse(run.dataset.docxFontSlots||"{}");
      if(!Object.keys(fontSlots).length)return;
      const scriptFormatting=JSON.parse(run.dataset.docxScriptFormatting||"{}");
      const selection=window.getSelection();
      const anchor=selection?.anchorNode;
      const focus=selection?.focusNode;
      if(!anchor||!run.contains(anchor))return;
      const anchorOffset=chapterWordSelectionOffset(run,anchor,selection.anchorOffset);
      const focusOffset=chapterWordSelectionOffset(run,focus,selection.focusOffset);
      const anchorElement=anchor.nodeType===Node.ELEMENT_NODE?anchor:anchor.parentElement;
      let target=anchorElement?.closest(".chapter-word-script-font");
      if(!target||!run.contains(target)){
        if(anchor.nodeType===Node.TEXT_NODE&&anchor.parentNode===run)target=anchor;
        else if(anchor===run)target=run.childNodes[selection.anchorOffset]||run.childNodes[selection.anchorOffset-1];
      }
      if(!target||target===run||target.nodeType!==Node.TEXT_NODE&&
        !(target.nodeType===Node.ELEMENT_NODE&&target.matches(".chapter-word-script-font")))return;
      if(target.nodeType===Node.TEXT_NODE&&!target.nodeValue)return;
      const targetText=chapterWordReadEditableRunText(target);
      const fragment=chapterWordCreateEditableRunContents(
        targetText,
        fontSlots,
        run.dataset.docxEastAsiaLanguage||"",
        scriptFormatting,
        chapterWordNeedsTrailingCaretPlaceholder(run,targetText,target)
      );
      target.replaceWith(fragment);
      if(anchorOffset===null||focusOffset===null)return;
      const anchorPoint=chapterWordTextPoint(run,anchorOffset);
      const focusPoint=chapterWordTextPoint(run,focusOffset);
      selection.removeAllRanges();
      if(selection.setBaseAndExtent)selection.setBaseAndExtent(anchorPoint.node,anchorPoint.offset,focusPoint.node,focusPoint.offset);
      else{
        const range=document.createRange();
        const startsFirst=anchorOffset<=focusOffset;
        const start=startsFirst?anchorPoint:focusPoint;
        const end=startsFirst?focusPoint:anchorPoint;
        range.setStart(start.node,start.offset);
        range.setEnd(end.node,end.offset);
        selection.addRange(range);
      }
    }
    function chapterWordRefreshRunSpan(span,run,themeFonts) {
      const baseFontSlots=JSON.parse(span.dataset.docxBaseFontSlots||"{}");
      const baseEastAsiaLanguage=span.dataset.docxBaseEastAsiaLanguage||"";
      const baseScriptFormatting=JSON.parse(span.dataset.docxBaseScriptFormatting||"{}");
      const formatting=chapterWordMergeRunFormatting(
        {fontSlots:baseFontSlots,eastAsiaLanguage:baseEastAsiaLanguage,...baseScriptFormatting},
        chapterWordRunFormatting(chapterWordRunProperties(run),themeFonts)
      );
      const text=chapterWordReadEditableRunText(span);
      const trailingCaretPlaceholder=chapterWordNeedsTrailingCaretPlaceholder(span,text);
      ["fontFamily","fontSize","color","fontWeight","fontStyle","textDecoration"].forEach(property=>{span.style[property]="";});
      span.dataset.docxFontSlots=JSON.stringify(formatting.fontSlots||{});
      span.dataset.docxEastAsiaLanguage=formatting.eastAsiaLanguage||"";
      span.dataset.docxScriptFormatting=JSON.stringify(chapterWordComplexScriptFormatting(formatting));
      chapterWordApplyRunFormatting(span,formatting);
      span.replaceChildren(chapterWordCreateEditableRunContents(
        text,
        formatting.fontSlots||{},
        formatting.eastAsiaLanguage,
        chapterWordComplexScriptFormatting(formatting),
        trailingCaretPlaceholder
      ));
    }
    function chapterWordSaveRunProperties(run) {
      const properties=chapterWordRunProperties(run);
      return properties?properties.cloneNode(true):null;
    }
    function chapterWordRestoreRunProperties(run,snapshot) {
      chapterWordRunProperties(run)?.remove();
      if(snapshot)run.insertBefore(snapshot.cloneNode(true),run.firstChild);
    }
    function chapterWordRunCanSplit(run,span) {
      const parts=chapterWordXmlChildren(run);
      return parts.filter(part=>part.localName!=="rPr").length===1&&
        parts.some(part=>part.localName==="t")&&
        Array.from(span.childNodes).every(node=>
          node.nodeType===Node.TEXT_NODE||
          node.nodeType===Node.ELEMENT_NODE&&node.matches(".chapter-word-script-font")&&
            Array.from(node.childNodes).every(child=>child.nodeType===Node.TEXT_NODE)
        );
    }
    function chapterWordMakeRunSegment(run,text) {
      const segment=run.cloneNode(true);
      chapterWordXmlChild(segment,"t").textContent=text;
      return segment;
    }
    function chapterWordSplitRunForFormat(state,span,run,start,end,property,value) {
      const fullText=span.textContent||"";
      if(!chapterWordRunCanSplit(run,span)||start<=0&&end>=fullText.length)return null;
      start=Math.max(0,Math.min(fullText.length,start));
      end=Math.max(start,Math.min(fullText.length,end));
      if(start===end)return null;
      const selectedText=fullText.slice(start,end);
      const pieces=[
        {text:fullText.slice(0,start),selected:false},
        {text:selectedText,selected:true},
        {text:fullText.slice(end),selected:false}
      ].filter(piece=>piece.text.length);
      if(pieces.length<2)return null;
      const newRuns=pieces.map(piece=>chapterWordMakeRunSegment(run,piece.text));
      const newSpans=pieces.map((piece,pieceIndex)=>{
        const element=span.cloneNode(false);
        const fontSlots=JSON.parse(span.dataset.docxFontSlots||"{}");
        element.append(chapterWordCreateEditableRunContents(
          piece.text,
          fontSlots,
          span.dataset.docxEastAsiaLanguage||"",
          JSON.parse(span.dataset.docxScriptFormatting||"{}"),
          pieceIndex===pieces.length-1&&chapterWordNeedsTrailingCaretPlaceholder(span,piece.text)
        ));
        return element;
      });
      const selectedIndex=pieces.findIndex(piece=>piece.selected);
      chapterWordSetRunFormatting(newRuns[selectedIndex],property,value);
      chapterWordRefreshRunSpan(newSpans[selectedIndex],newRuns[selectedIndex],state.styles?.themeFonts);
      const runIndex=state.runs.indexOf(run);
      const xmlParent=run.parentNode;
      const spanParent=span.parentNode;
      const runNextSibling=run.nextSibling;
      const spanNextSibling=span.nextSibling;
      newRuns.forEach(segment=>xmlParent.insertBefore(segment,run));
      xmlParent.removeChild(run);
      newSpans.forEach(segment=>spanParent.insertBefore(segment,span));
      spanParent.removeChild(span);
      state.runs.splice(runIndex,1,...newRuns);
      return {
        type:"split",
        oldRun:run,
        oldSpan:span,
        newRuns,
        newSpans,
        runNextSibling,
        spanNextSibling,
        selectedSpan:newSpans[selectedIndex],
        selectedLength:selectedText.length
      };
    }
    function chapterWordRenumberRunSpans(state) {
      state.page.querySelectorAll(".chapter-word-edit-run").forEach((span,index)=>{
        span.dataset.docxRunId=String(index);
      });
    }
    function chapterWordSelectionOffset(span,node,offset) {
      if(node!==span&&!span.contains(node))return null;
      const range=document.createRange();
      range.selectNodeContents(span);
      range.setEnd(node,offset);
      const contents=document.createElement("span");
      contents.append(range.cloneContents());
      return chapterWordReadEditableRunText(contents).length;
    }
    function chapterWordCaptureRunSelection(span) {
      const selection=window.getSelection();
      if(!selection?.rangeCount)return null;
      const anchor=chapterWordSelectionOffset(span,selection.anchorNode,selection.anchorOffset);
      const focus=chapterWordSelectionOffset(span,selection.focusNode,selection.focusOffset);
      return anchor===null||focus===null?null:{anchor,focus};
    }
    function chapterWordRestoreRunSelection(span,savedSelection) {
      if(!savedSelection)return;
      const anchor=chapterWordTextPoint(span,savedSelection.anchor);
      const focus=chapterWordTextPoint(span,savedSelection.focus);
      const selection=window.getSelection();
      selection.removeAllRanges();
      if(selection.setBaseAndExtent)selection.setBaseAndExtent(anchor.node,anchor.offset,focus.node,focus.offset);
      else{
        const range=document.createRange();
        const startsFirst=savedSelection.anchor<=savedSelection.focus;
        const start=startsFirst?anchor:focus;
        const end=startsFirst?focus:anchor;
        range.setStart(start.node,start.offset);
        range.setEnd(end.node,end.offset);
        selection.addRange(range);
      }
    }
    function chapterWordIsCaretAfterTrailingBreak(run,range) {
      if(!range.collapsed)return false;
      const text=chapterWordReadEditableRunText(run);
      if(!text.endsWith("\n")||chapterWordSelectionOffset(run,range.startContainer,range.startOffset)!==text.length)return false;
      const container=range.startContainer;
      const previousMeaningfulSibling=node=>{
        let sibling=node;
        while(sibling?.dataset?.docxCaretPlaceholder!==undefined)sibling=sibling.previousSibling;
        return sibling;
      };
      if(container.nodeType===Node.TEXT_NODE){
        return container.nodeValue===""&&previousMeaningfulSibling(container.previousSibling)?.nodeName==="BR";
      }
      return container.nodeType===Node.ELEMENT_NODE&&
        previousMeaningfulSibling(container.childNodes[range.startOffset-1])?.nodeName==="BR";
    }
    function chapterWordRestoreWordSelection(targets) {
      if(!targets?.length)return;
      const first=targets[0];
      const last=targets[targets.length-1];
      const start=chapterWordTextPoint(first.span,first.start);
      const end=chapterWordTextPoint(last.span,last.end);
      const range=document.createRange();
      range.setStart(start.node,start.offset);
      range.setEnd(end.node,end.offset);
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      first.span.focus();
      const state=chapterWordPreviewState;
      if(state)state.savedSelection=range.cloneRange();
    }
    function chapterWordSetEditableRunText(span,text) {
      const fontSlots=JSON.parse(span.dataset.docxFontSlots||"{}");
      const scriptFormatting=JSON.parse(span.dataset.docxScriptFormatting||"{}");
      const trailingCaretPlaceholder=chapterWordNeedsTrailingCaretPlaceholder(span,text);
      span.replaceChildren(chapterWordCreateEditableRunContents(
        text,
        fontSlots,
        span.dataset.docxEastAsiaLanguage||"",
        scriptFormatting,
        trailingCaretPlaceholder
      ));
    }
    function chapterWordRecordTextEdit(state,span) {
      const pending=state.pendingEdit;
      state.pendingEdit=null;
      if(!pending||pending.span!==span)return;
      const after=chapterWordReadEditableRunText(span);
      if(after===pending.before)return;
      const time=Date.now();
      const selectionAfter=chapterWordCaptureRunSelection(span);
      const previous=state.undoStack[state.undoStack.length-1];
      const wholeDocumentChange=previous?.type==="multi-text"&&previous.wholeDocument&&
        previous.changes[0]?.span===span&&time-previous.time<900&&
        previous.changes[0].after===pending.before&&
        /^(insertText|deleteContentBackward|deleteContentForward)$/.test(pending.inputType);
      const canCoalesce=previous?.type==="text"&&previous.span===span&&
        time-previous.time<900&&previous.after===pending.before&&
        previous.inputType===pending.inputType&&/^(insertText|deleteContentBackward|deleteContentForward)$/.test(pending.inputType);
      if(wholeDocumentChange){
        previous.changes[0].after=after;
        previous.changes[0].selectionAfter=selectionAfter;
        previous.selectionAfter=selectionAfter;
        previous.time=time;
      }else if(canCoalesce){
        previous.after=after;
        previous.selectionAfter=selectionAfter;
        previous.time=time;
      }else{
        state.undoStack.push({
          type:"text",
          span,
          before:pending.before,
          after,
          selectionBefore:pending.selectionBefore||null,
          selectionAfter,
          inputType:pending.inputType,
          time
        });
        if(state.undoStack.length>100)state.undoStack.shift();
      }
      state.redoStack=[];
      chapterWordMarkPreviewDirty(state);
    }
    function chapterWordReplaceWholeDocument(state,text) {
      const spans=[...state.page.querySelectorAll(".chapter-word-edit-run")];
      if(!spans.length)return;
      chapterWordClearSpellReview(state,"เนื้อหาเปลี่ยนแล้ว · ตรวจคำผิดใหม่ได้ทุกเมื่อ");
      state.pendingEdit=null;
      const changes=spans.map((span,index)=>({
        span,
        before:chapterWordReadEditableRunText(span),
        after:index===0?text:""
      })).filter(change=>change.before!==change.after);
      spans.forEach((span,index)=>chapterWordSetEditableRunText(span,index===0?text:""));
      state.selectAllActive=false;
      const first=spans[0];
      const range=document.createRange();
      range.selectNodeContents(first);
      range.collapse(false);
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      state.savedSelection=range.cloneRange();
      first.focus();
      chapterWordReflowPages(state,first,true);
      if(changes.length){
        state.undoStack.push({
          type:"multi-text",
          changes,
          wholeDocument:true,
          selectionBeforeAll:true,
          selectionAfter:chapterWordCaptureRunSelection(first),
          time:Date.now()
        });
        if(state.undoStack.length>100)state.undoStack.shift();
        state.redoStack=[];
        chapterWordMarkPreviewDirty(state);
      }
    }
    function chapterWordApplyHistoryOperation(state,operation,undo) {
      if(operation.type==="text"){
        chapterWordSetEditableRunText(operation.span,undo?operation.before:operation.after);
        chapterWordRestoreRunSelection(operation.span,undo?operation.selectionBefore:operation.selectionAfter);
      }else if(operation.type==="multi-text"){
        operation.changes.forEach(change=>{
          chapterWordSetEditableRunText(change.span,undo?change.before:change.after);
        });
        if(undo&&operation.selectionBeforeAll){
          const range=document.createRange();
          range.selectNodeContents(state.page);
          const selection=window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        }else{
          const change=operation.changes[0];
          const savedSelection=operation.wholeDocument?operation.selectionAfter:
            (undo?change?.selectionBefore:change?.selectionAfter);
          if(change)chapterWordRestoreRunSelection(change.span,savedSelection);
        }
      }else if(operation.type==="format"){
        const changes=undo?[...operation.changes].reverse():operation.changes;
        changes.forEach(change=>{
          if(change.type==="split"){
            const fromRuns=undo?change.newRuns:[change.oldRun];
            const toRuns=undo?[change.oldRun]:change.newRuns;
            const fromSpans=undo?change.newSpans:[change.oldSpan];
            const toSpans=undo?[change.oldSpan]:change.newSpans;
            const runParent=fromRuns[0].parentNode;
            const spanParent=fromSpans[0].parentNode;
            const runIndex=state.runs.indexOf(fromRuns[0]);
            const runAnchor=undo?change.runNextSibling:change.oldRun;
            const spanAnchor=undo?change.spanNextSibling:change.oldSpan;
            if(undo){
              fromRuns.forEach(node=>runParent.removeChild(node));
              fromSpans.forEach(node=>spanParent.removeChild(node));
              const validRunAnchor=runAnchor?.parentNode===runParent?runAnchor:null;
              const validSpanAnchor=spanAnchor?.parentNode===spanParent?spanAnchor:null;
              toRuns.forEach(node=>runParent.insertBefore(node,validRunAnchor));
              toSpans.forEach(node=>spanParent.insertBefore(node,validSpanAnchor));
            }else{
              toRuns.forEach(node=>runParent.insertBefore(node,runAnchor));
              toSpans.forEach(node=>spanParent.insertBefore(node,spanAnchor));
              runParent.removeChild(change.oldRun);
              spanParent.removeChild(change.oldSpan);
            }
            state.runs.splice(runIndex,fromRuns.length,...toRuns);
          }else{
            chapterWordRestoreRunProperties(change.run,undo?change.before:change.after);
            chapterWordRefreshRunSpan(change.span,change.run,state.styles?.themeFonts);
          }
        });
        chapterWordRenumberRunSpans(state);
        chapterWordRestoreWordSelection(undo?operation.selectionBefore:operation.selectionAfter);
      }
      chapterWordMarkPreviewDirty(state);
    }
    function chapterWordUndoRedo(undo) {
      const state=chapterWordPreviewState;
      if(!state?.editing)return;
      const source=undo?state.undoStack:state.redoStack;
      const target=undo?state.redoStack:state.undoStack;
      const operation=source.pop();
      if(!operation)return;
      if(operation.type==="format")chapterWordClearSpellingHighlights(state);
      else chapterWordClearSpellReview(state,"ข้อความเปลี่ยนแล้ว · ตรวจคำผิดใหม่ได้ทุกเมื่อ");
      if(operation.type==="paragraph-split"){
        if(undo){
          chapterWordUndoParagraphSplit(state,operation);
          target.push(operation);
          chapterWordMarkPreviewDirty(state);
          chapterWordReflowPages(state,operation.sourceSpan,true);
        }else{
          const recreated=chapterWordRedoParagraphSplit(state,operation);
          if(!recreated){
            source.push(operation);
            return;
          }
          target.push(recreated);
          chapterWordMarkPreviewDirty(state);
          chapterWordReflowPages(state,recreated.caretSpan,true);
        }
        return;
      }
      chapterWordApplyHistoryOperation(state,operation,undo);
      if(operation.type==="format")chapterWordApplySpellingHighlights(state);
      target.push(operation);
      const firstChange=operation.changes?.[0];
      const changedRun=operation.type==="text"?operation.span:
        operation.type==="format"
          ?firstChange?.span||(undo?firstChange?.oldSpan:firstChange?.newSpans?.[0])||firstChange?.oldSpan||firstChange?.newSpans?.[0]||null
          :firstChange?.span||null;
      chapterWordReflowPages(state,changedRun,true);
      if(operation.type==="format")chapterWordRestoreWordSelection(undo?operation.selectionBefore:operation.selectionAfter);
      if(undo&&operation.type==="multi-text"&&operation.selectionBeforeAll){
        const range=document.createRange();
        range.selectNodeContents(state.page);
        const selection=window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
    function chapterWordSelectionTargets(state,range=state.savedSelection) {
      if(!range||range.collapsed)return [];
      return [...state.page.querySelectorAll(".chapter-word-edit-run")].filter(span=>{
        try{return range.intersectsNode(span);}catch{return false;}
      }).map(span=>({span,run:state.runs[Number(span.dataset.docxRunId)]}))
        .filter(target=>target.run);
    }
    function chapterWordUpdateFormatControls(state) {
      const targets=chapterWordSelectionTargets(state);
      const status=state.editing
        ?$("#chapter-word-editor-tools .chapter-word-editor-status")
        :$("#chapter-word-preview-note");
      const bold=$("#chapter-word-editor-tools [data-word-format='bold']");
      const italic=$("#chapter-word-editor-tools [data-word-format='italic']");
      if(!targets.length){
        if(status)status.textContent="เลือกข้อความในเอกสารเพื่อจัดรูปแบบ";
        if(bold)bold.setAttribute("aria-pressed","false");
        if(italic)italic.setAttribute("aria-pressed","false");
        const font=$("#chapter-word-editor-tools .chapter-word-font-family");
        if(font)font.selectedIndex=-1;
        return;
      }
      const boldValues=targets.map(({span})=>Number.parseInt(getComputedStyle(span).fontWeight,10)>=600);
      const italicValues=targets.map(({span})=>getComputedStyle(span).fontStyle==="italic");
      if(bold)bold.setAttribute("aria-pressed",String(boldValues.every(Boolean)));
      if(italic)italic.setAttribute("aria-pressed",String(italicValues.every(Boolean)));
      const font=$("#chapter-word-editor-tools .chapter-word-font-family");
      const families=targets.map(({run})=>chapterWordRunFormatting(chapterWordRunProperties(run),state.styles?.themeFonts).fontFamily||"");
      if(font){
        const family=families.every(value=>value===families[0])?families[0]:"";
        font.selectedIndex=Array.from(font.options).findIndex(option=>option.value===family);
      }
      if(status)status.textContent=`เลือกข้อความใน ${targets.length} ส่วนของเอกสาร`;
    }
    function chapterWordApplySelectedFormat(property,value=null) {
      const state=chapterWordPreviewState;
      if(!state?.editing)return;
      const targets=chapterWordSelectionTargets(state);
      const status=$("#chapter-word-editor-tools .chapter-word-editor-status");
      if(!targets.length){
        if(status)status.textContent="ลากเลือกข้อความในเอกสารก่อนจัดรูปแบบ";
        return;
      }
      if(property==="bold"||property==="italic"){
        const isOn=targets.every(({span})=>{
          const style=getComputedStyle(span);
          return property==="bold"?Number.parseInt(style.fontWeight,10)>=600:style.fontStyle==="italic";
        });
        value=!isOn;
      }
      chapterWordClearSpellingHighlights(state);
      const range=state.savedSelection;
      const changes=[];
      const selectionBefore=[];
      const selectionAfter=[];
      [...targets].reverse().forEach(({span,run})=>{
        const start=range.startContainer===span||span.contains(range.startContainer)
          ?chapterWordSelectionOffset(span,range.startContainer,range.startOffset):0;
        const end=range.endContainer===span||span.contains(range.endContainer)
          ?chapterWordSelectionOffset(span,range.endContainer,range.endOffset):span.textContent.length;
        const localStart=start===null?0:start;
        const localEnd=end===null?span.textContent.length:end;
        selectionBefore.unshift({span,start:localStart,end:localEnd});
        const split=chapterWordSplitRunForFormat(state,span,run,localStart,localEnd,property,value);
        if(split){
          changes.unshift(split);
          selectionAfter.unshift({span:split.selectedSpan,start:0,end:split.selectedLength});
        }else{
          const change={type:"format",span,run,before:chapterWordSaveRunProperties(run)};
          chapterWordSetRunFormatting(run,property,value);
          chapterWordRefreshRunSpan(span,run,state.styles?.themeFonts);
          change.after=chapterWordSaveRunProperties(run);
          changes.unshift(change);
          selectionAfter.unshift({span,start:localStart,end:localEnd});
        }
      });
      chapterWordRenumberRunSpans(state);
      const operation={type:"format",changes,selectionBefore,selectionAfter,time:Date.now()};
      state.undoStack.push(operation);
      if(state.undoStack.length>100)state.undoStack.shift();
      state.redoStack=[];
      chapterWordMarkPreviewDirty(state);
      chapterWordReflowPages(state,selectionAfter[0]?.span||null,true);
      chapterWordRestoreWordSelection(selectionAfter);
      chapterWordApplySpellingHighlights(state);
      chapterWordUpdateFormatControls(state);
    }
    function chapterWordBuildTextIndex(state) {
      const spans=[...state.page.querySelectorAll(".chapter-word-edit-run")];
      const entries=[];
      let text="";
      let previousBlock=null;
      spans.forEach(span=>{
        const block=span.closest("p,h1,h2,h3,td,th");
        const sameParagraph=block?.dataset.docxLayoutParagraphId&&
          block.dataset.docxLayoutParagraphId===previousBlock?.dataset.docxLayoutParagraphId;
        if(previousBlock&&block!==previousBlock&&!sameParagraph)text+="\n";
        const value=chapterWordReadEditableRunText(span);
        entries.push({span,start:text.length,end:text.length+value.length,value});
        text+=value;
        previousBlock=block;
      });
      return {text,entries};
    }
    function chapterWordCapturePreviewSelection(state) {
      const selection=window.getSelection();
      if(!selection?.rangeCount||!state.page.contains(selection.anchorNode)||!state.page.contains(selection.focusNode))return null;
      if(selection.anchorNode===state.page&&selection.focusNode===state.page&&(
        selection.anchorOffset===0&&selection.focusOffset===state.page.childNodes.length||
        selection.focusOffset===0&&selection.anchorOffset===state.page.childNodes.length
      )){
        return {selectAll:true};
      }
      const {entries}=chapterWordBuildTextIndex(state);
      const getOffset=(node,offset)=>{
        const element=node.nodeType===Node.ELEMENT_NODE?node:node.parentElement;
        const span=element?.closest(".chapter-word-edit-run");
        const entry=entries.find(item=>item.span===span);
        const localOffset=span?chapterWordSelectionOffset(span,node,offset):null;
        return entry&&localOffset!==null?entry.start+localOffset:null;
      };
      const anchor=getOffset(selection.anchorNode,selection.anchorOffset);
      const focus=getOffset(selection.focusNode,selection.focusOffset);
      return anchor===null||focus===null?null:{anchor,focus};
    }
    function chapterWordRestorePreviewSelection(state,savedSelection) {
      if(!savedSelection)return;
      const selection=window.getSelection();
      selection.removeAllRanges();
      if(savedSelection.selectAll){
        const range=document.createRange();
        range.selectNodeContents(state.page);
        selection.addRange(range);
        state.selectAllActive=true;
        state.savedSelection=range.cloneRange();
        return;
      }
      const {entries}=chapterWordBuildTextIndex(state);
      const getPoint=offset=>{
        let entry=entries.find(item=>offset>=item.start&&offset<=item.end);
        if(!entry)entry=entries.find(item=>item.start>=offset)||entries[entries.length-1];
        if(!entry)return {node:state.page,offset:0};
        return chapterWordTextPoint(entry.span,Math.max(0,Math.min(entry.value.length,offset-entry.start)));
      };
      const anchor=getPoint(savedSelection.anchor);
      const focus=getPoint(savedSelection.focus);
      if(selection.setBaseAndExtent)selection.setBaseAndExtent(anchor.node,anchor.offset,focus.node,focus.offset);
      else{
        const range=document.createRange();
        const startsFirst=savedSelection.anchor<=savedSelection.focus;
        const start=startsFirst?anchor:focus;
        const end=startsFirst?focus:anchor;
        range.setStart(start.node,start.offset);
        range.setEnd(end.node,end.offset);
        selection.addRange(range);
      }
      state.selectAllActive=false;
      state.savedSelection=selection.getRangeAt(0).cloneRange();
    }
    function chapterWordClearSpellingHighlights(state) {
      state?.page.querySelectorAll(".spelling-highlight-mark[data-word-spelling-result]").forEach(mark=>{
        const parent=mark.parentNode;
        while(mark.firstChild)parent.insertBefore(mark.firstChild,mark);
        mark.remove();
      });
      state?.page.classList.remove("has-spelling-highlights");
      const popup=$("#chapter-word-spelling-popup");
      if(popup){
        popup.hidden=true;
        popup.replaceChildren();
      }
    }
    function chapterWordWrapSpellingRange(span,start,end,resultIndex,occurrenceIndex) {
      const startPoint=chapterWordTextPoint(span,start);
      const endPoint=chapterWordTextPoint(span,end);
      const range=document.createRange();
      range.setStart(startPoint.node,startPoint.offset);
      range.setEnd(endPoint.node,endPoint.offset);
      if(range.collapsed)return;
      const mark=document.createElement("mark");
      mark.className="spelling-highlight-mark";
      mark.dataset.wordSpellingResult=String(resultIndex);
      mark.dataset.wordSpellingOccurrence=String(occurrenceIndex);
      mark.append(range.extractContents());
      range.insertNode(mark);
    }
    function chapterWordApplySpellingHighlights(state) {
      chapterWordClearSpellingHighlights(state);
      if(!state?.spellingResults?.length||chapterWordBuildTextIndex(state).text!==state.spellingText)return;
      const {entries}=chapterWordBuildTextIndex(state);
      state.spellingResults.forEach((match,resultIndex)=>{
        match.occurrences.forEach((offset,occurrenceIndex)=>{
          const end=offset+match.word.length;
          entries.forEach(entry=>{
            const startInRun=Math.max(offset,entry.start);
            const endInRun=Math.min(end,entry.end);
            if(endInRun>startInRun){
              chapterWordWrapSpellingRange(entry.span,startInRun-entry.start,endInRun-entry.start,resultIndex,occurrenceIndex);
            }
          });
        });
      });
      state.page.classList.add("has-spelling-highlights");
    }
    function chapterWordPositionSpellingPopup(popup,anchor) {
      if(!popup||!anchor)return;
      const rect=anchor.getBoundingClientRect();
      window.requestAnimationFrame(()=>{
        if(popup.hidden)return;
        const bounds=popup.getBoundingClientRect();
        const margin=8;
        const left=Math.max(margin,Math.min(rect.left,window.innerWidth-bounds.width-margin));
        let top=rect.bottom+margin;
        if(top+bounds.height>window.innerHeight-margin)top=rect.top-bounds.height-margin;
        popup.style.left=`${left}px`;
        popup.style.top=`${Math.max(margin,Math.min(top,window.innerHeight-bounds.height-margin))}px`;
      });
    }
    function chapterWordShowSpellingPopup(state,mark) {
      if(chapterWordBuildTextIndex(state).text!==state.spellingText)return;
      const resultIndex=Number(mark.dataset.wordSpellingResult);
      const occurrenceIndex=Number(mark.dataset.wordSpellingOccurrence);
      const match=state.spellingResults[resultIndex];
      if(!match||!Number.isInteger(occurrenceIndex))return;
      const popup=$("#chapter-word-spelling-popup");
      if(!popup)return;
      const options=match.suggestions.map((word,suggestionIndex)=>`
        <div class="chapter-spelling-selection-option">
          <button type="button" class="button primary" data-word-spelling-replace="${resultIndex}" data-word-spelling-occurrence="${occurrenceIndex}" data-word-spelling-suggestion="${suggestionIndex}">แทนคำนี้ด้วย “${escapeHTML(word)}”</button>
          <button type="button" class="button" data-word-spelling-replace="${resultIndex}" data-word-spelling-replace-all data-word-spelling-suggestion="${suggestionIndex}">แทนทั้งหมด ${match.occurrences.length} จุด</button>
        </div>`).join("");
      popup.innerHTML=`<div class="chapter-spelling-selection-heading">สงสัยว่า “${escapeHTML(match.word)}” สะกดผิด</div><div class="chapter-spelling-selection-options">${options}</div>`;
      popup.hidden=false;
      chapterWordPositionSpellingPopup(popup,mark);
    }
    function chapterWordClearSpellReview(state,message="") {
      if(!state)return;
      state.spellingGeneration=(state.spellingGeneration||0)+1;
      if(state.spellingTask){
        if(state.spellingTaskIsIdle&&typeof window.cancelIdleCallback==="function")window.cancelIdleCallback(state.spellingTask);
        else window.clearTimeout(state.spellingTask);
      }
      state.spellingTask=0;
      state.spellingTaskIsIdle=false;
      state.spellingResults=[];
      state.spellingText="";
      state.spellingNavigation=null;
      chapterWordClearSpellingHighlights(state);
      const button=$("#chapter-word-spellcheck");
      if(button){
        button.textContent="ตรวจคำผิด";
        button.setAttribute("aria-pressed","false");
      }
      const status=$("#chapter-word-editor-tools .chapter-word-editor-status");
      if(status&&message)status.textContent=message;
      chapterWordRenderSpellingResults(state);
    }
    function chapterWordGoToSpellingResult(state,resultIndex) {
      const match=state?.spellingResults?.[resultIndex];
      if(!state||!match||chapterWordBuildTextIndex(state).text!==state.spellingText)return;
      const previous=state.spellingNavigation;
      const occurrenceIndex=previous?.resultIndex===resultIndex
        ?(previous.occurrenceIndex+1)%match.occurrences.length
        :0;
      const offset=match.occurrences[occurrenceIndex];
      const end=offset+match.word.length;
      const {entries}=chapterWordBuildTextIndex(state);
      const first=entries.find(entry=>offset>=entry.start&&offset<entry.end);
      const last=[...entries].reverse().find(entry=>end>entry.start&&end<=entry.end);
      if(!first||!last)return;
      const startPoint=chapterWordTextPoint(first.span,offset-first.start);
      const endPoint=chapterWordTextPoint(last.span,end-last.start);
      const range=document.createRange();
      range.setStart(startPoint.node,startPoint.offset);
      range.setEnd(endPoint.node,endPoint.offset);
      state.page.focus();
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      state.savedSelection=range.cloneRange();
      state.selectAllActive=false;
      state.spellingNavigation={resultIndex,occurrenceIndex};
      first.span.scrollIntoView({block:"center",inline:"nearest",behavior:"smooth"});
      const mark=state.page.querySelector(`mark[data-word-spelling-result="${resultIndex}"][data-word-spelling-occurrence="${occurrenceIndex}"]`);
      if(mark)chapterWordShowSpellingPopup(state,mark);
      chapterWordUpdateFormatControls(state);
    }
    function chapterWordTextPoint(span,offset) {
      let cursor=0;
      const walker=document.createTreeWalker(span,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{
        acceptNode:node=>node.nodeType===Node.TEXT_NODE||node.tagName==="BR"?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP
      });
      let node;
      while((node=walker.nextNode())){
        if(node.nodeType===Node.TEXT_NODE){
          const end=cursor+(node.nodeValue||"").length;
          if(offset<=end)return {node,offset:Math.max(0,offset-cursor)};
          cursor=end;
        }else{
          const parent=node.parentNode;
          const index=Array.prototype.indexOf.call(parent.childNodes,node);
          if(node.dataset?.docxCaretPlaceholder!==undefined){
            if(offset===cursor)return {node:parent,offset:index};
            continue;
          }
          if(offset===cursor)return {node:parent,offset:index};
          cursor++;
          if(offset===cursor){
            const emptyCaret=node.nextSibling;
            if(emptyCaret?.nodeType===Node.TEXT_NODE&&emptyCaret.nodeValue==="")return {node:emptyCaret,offset:0};
            return {node:parent,offset:index+1};
          }
        }
      }
      const last=span.lastChild;
      if(last?.nodeType===Node.TEXT_NODE)return {node:last,offset:(last.nodeValue||"").length};
      return {node:span,offset:span.childNodes.length};
    }
    function chapterWordReplaceSpellingRange(state,start,end,replacement) {
      const index=chapterWordBuildTextIndex(state);
      const first=index.entries.find(entry=>start>=entry.start&&start<entry.end);
      const last=[...index.entries].reverse().find(entry=>end>entry.start&&end<=entry.end);
      if(!first||!last)return false;
      const range=document.createRange();
      const startPoint=chapterWordTextPoint(first.span,start-first.start);
      const endPoint=chapterWordTextPoint(last.span,end-last.start);
      range.setStart(startPoint.node,startPoint.offset);
      range.setEnd(endPoint.node,endPoint.offset);
      const replacementContents=chapterWordCreateEditableRunContents(
        replacement,
        JSON.parse(first.span.dataset.docxFontSlots||"{}"),
        first.span.dataset.docxEastAsiaLanguage||"",
        JSON.parse(first.span.dataset.docxScriptFormatting||"{}")
      );
      const lastInsertedNode=replacementContents.lastChild;
      range.deleteContents();
      const insertionPoint=chapterWordTextPoint(
        first.span,
        Math.min(start-first.start,chapterWordReadEditableRunText(first.span).length)
      );
      range.setStart(insertionPoint.node,insertionPoint.offset);
      range.collapse(true);
      range.insertNode(replacementContents);
      if(lastInsertedNode)range.setStartAfter(lastInsertedNode);
      range.collapse(true);
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      state.savedSelection=range.cloneRange();
      state.selectAllActive=false;
      first.span.focus();
      return true;
    }
    function chapterWordApproveSpellingResult(state,resultIndex) {
      const match=state?.spellingResults?.[resultIndex];
      const word=match?.word.trim();
      if(!state||!word)return;
      if(!(state.approvedSpellingWords instanceof Set))state.approvedSpellingWords=new Set();
      state.approvedSpellingWords.add(word.normalize("NFC").toLocaleLowerCase("th"));
      state.spellingResults=state.spellingResults.filter((_,index)=>index!==resultIndex);
      chapterWordRenderSpellingResults(state);
      chapterWordApplySpellingHighlights(state);
      const status=state.editing
        ?$("#chapter-word-editor-tools .chapter-word-editor-status")
        :$("#chapter-word-preview-note");
      if(status)status.textContent=`ยืนยันว่า “${word}” ถูกต้องแล้ว`;
    }
    function chapterWordRenderSpellingResults(state) {
      const results=state.spellingResults||[];
      const panel=$("#chapter-word-spelling-results");
      if(!panel)return;
      panel.hidden=!results.length;
      if(!results.length){
        panel.replaceChildren();
        return;
      }
      panel.innerHTML=results.slice(0,20).map((match,index)=>`
        <div class="chapter-word-spelling-item">
          <button type="button" class="button" data-word-spelling-go="${index}" aria-label="ไปยังคำที่สงสัยว่า ${escapeHTML(match.word)}">ไปยัง “${escapeHTML(match.word)}”</button><span>พบ ${match.occurrences.length} จุด</span>
          ${match.suggestions.slice(0,3).map((word,suggestionIndex)=>`<button type="button" class="button" data-word-spelling-replace="${index}" data-word-spelling-suggestion="${suggestionIndex}">แทนด้วย “${escapeHTML(word)}”</button>`).join("")}
          <button type="button" class="button" data-word-spelling-approve="${index}" aria-label="ยืนยันว่า ${escapeHTML(match.word)} ถูกต้องแล้ว">คำนี้ถูกต้องแล้ว</button>
        </div>`).join("");
    }
    function chapterWordStartSpellingCheck() {
      const state=chapterWordPreviewState;
      const button=$("#chapter-word-spellcheck");
      const status=state?.editing
        ?$("#chapter-word-editor-tools .chapter-word-editor-status")
        :$("#chapter-word-preview-note");
      if(!state||!button)return;
      if(button.getAttribute("aria-pressed")==="true"){
        chapterWordClearSpellReview(state);
        if(status)status.textContent="ปิดการตรวจคำผิดแล้ว";
        return;
      }
      chapterWordClearSpellingHighlights(state);
      state.spellingResults=[];
      state.spellingText="";
      state.spellingNavigation=null;
      chapterWordRenderSpellingResults(state);
      const segmenters=getSpellingSegmenters();
      if(!segmenters){
        if(status)status.textContent="เบราว์เซอร์นี้ไม่รองรับการแบ่งคำเพื่อตรวจสะกด";
        return;
      }
      if(!data?.spellingDictionary?.entries.length){
        if(status)status.textContent="เพิ่มคำสะกดถูกต้องในคลังคำศัพท์ก่อน";
        return;
      }
      const {text}=chapterWordBuildTextIndex(state);
      if(!text.trim()){
        if(status)status.textContent="เอกสารนี้ยังไม่มีข้อความให้ตรวจ";
        return;
      }
      const index=createSpellingDictionaryIndex(segmenters);
      const generation=(state.spellingGeneration||0)+1;
      state.spellingGeneration=generation;
      const iterator=segmenters.words.segment(text)[Symbol.iterator]();
      const tokenBuffer=[];
      const matchGroups=new Map();
      let iteratorFinished=false;
      let totalOccurrences=0;
      button.textContent="ปิดตรวจคำผิด";
      button.setAttribute("aria-pressed","true");
      if(status)status.textContent="กำลังตรวจคำในเอกสาร Word…";
      const processChunk=deadline=>{
        state.spellingTask=0;
        state.spellingTaskIsIdle=false;
        let processed=0;
        while(processed<200&&(processed===0||!deadline||deadline.didTimeout||deadline.timeRemaining()>3)){
          while(tokenBuffer.length<12&&!iteratorFinished){
            const next=iterator.next();
            if(next.done)iteratorFinished=true;
            else tokenBuffer.push(next.value);
          }
          if(!tokenBuffer.length)break;
          processed++;
          const part=tokenBuffer[0];
          if(!part.isWordLike||part.segment.length>160){
            tokenBuffer.shift();
            continue;
          }
          const {best,consumedSegments}=findChapterSpellingTokenMatch(tokenBuffer,segmenters,index);
          const approvedWord=best?.word.normalize("NFC").toLocaleLowerCase("th");
          if(best&&!state.approvedSpellingWords?.has(approvedWord)){
            totalOccurrences++;
            const group=matchGroups.get(best.word);
            if(group)group.occurrences.push(best.index);
            else matchGroups.set(best.word,{word:best.word,distance:best.distance,suggestions:best.suggestions,occurrences:[best.index]});
          }
          tokenBuffer.splice(0,consumedSegments);
        }
        if(generation!==state.spellingGeneration)return;
        if(!iteratorFinished||tokenBuffer.length){
          if(typeof window.requestIdleCallback==="function"){
            state.spellingTask=window.requestIdleCallback(processChunk,{timeout:50});
            state.spellingTaskIsIdle=true;
          }else state.spellingTask=window.setTimeout(()=>processChunk(null),20);
          return;
        }
        state.spellingResults=[...matchGroups.values()];
        state.spellingText=text;
        if(status)status.textContent=totalOccurrences
          ?`ตรวจเสร็จแล้ว พบ ${totalOccurrences} จุด จาก ${state.spellingResults.length} รูปคำ`
          :"ตรวจเสร็จแล้ว ไม่พบคำที่ใกล้เคียงกับคำในคลัง";
        chapterWordRenderSpellingResults(state);
        chapterWordApplySpellingHighlights(state);
      };
      if(typeof window.requestIdleCallback==="function"){
        state.spellingTask=window.requestIdleCallback(processChunk,{timeout:50});
        state.spellingTaskIsIdle=true;
      }else state.spellingTask=window.setTimeout(()=>processChunk(null),20);
    }
    function chapterWordOpenReader() {
      const state=chapterWordPreviewState;
      const reader=$("[data-word-reader-dialog]");
      const content=$("[data-word-reader-content]");
      if(!state||!reader||!content)return;
      const copy=state.page.cloneNode(true);
      copy.contentEditable="false";
      copy.querySelectorAll("[contenteditable]").forEach(node=>node.removeAttribute("contenteditable"));
      copy.querySelectorAll(".is-editing").forEach(node=>node.classList.remove("is-editing"));
      content.replaceChildren(copy);
      reader.hidden=false;
      reader.querySelector("[data-word-reader-close]")?.focus();
    }
    function chapterWordCloseReader() {
      const reader=$("[data-word-reader-dialog]");
      if(!reader||reader.hidden)return;
      reader.hidden=true;
      reader.querySelector("[data-word-reader-content]")?.replaceChildren();
      $("#chapter-word-preview-reader")?.focus();
    }
    async function saveChapterWordPreviewEdits() {
      const state=chapterWordPreviewState;
      if(!state?.editing||!state.dirty)throw new Error("ยังไม่มีการแก้ไขให้บันทึก");
      const saveButton=$("#chapter-word-preview-save");
      const status=$("#chapter-word-archive-status");
      if(saveButton)saveButton.disabled=true;
      if(status)status.textContent="กำลังบันทึกทับไฟล์ Word เดิม…";
      try{
        const runText=new Map();
        state.page.querySelectorAll("[data-docx-run-id]").forEach(span=>{
          const id=Number(span.dataset.docxRunId);
          runText.set(id,(runText.get(id)||"")+chapterWordReadEditableRunText(span));
        });
        state.runs.forEach((run,index)=>chapterWordReplaceRunText(run,runText.get(index)||""));
        const xmlBytes=new TextEncoder().encode(new XMLSerializer().serializeToString(state.xml));
        const blob=await chapterWordCreateEditedDocx(state.entries,xmlBytes);
        const rendered=await chapterWordRenderDocx(blob);
        const record={
          id:state.file.id,
          novelId:state.file.novelId,
          category:state.file.category,
          name:state.file.name,
          type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size:blob.size,
          createdAt:state.file.createdAt,
          blob
        };
        const syncResult=await saveChapterWordArchiveFile(record);
        state.file={
          ...record,
          cloudSynced:syncResult.cloudSynced,
          cloudPendingSync:!syncResult.cloudSynced||Boolean(syncResult.cacheWarning)
        };
        state.blob=blob;
        state.page=rendered.page;
        state.xml=rendered.xml;
        state.entries=rendered.entries;
        state.runs=rendered.runs;
        state.layoutParagraphSequence=rendered.layoutParagraphSequence;
        state.dirty=false;
        state.undoStack=[];
        state.redoStack=[];
        state.pendingEdit=null;
        chapterWordPreviewFileId=record.id;
        const title=$("#chapter-word-preview-title");
        if(title)title.textContent=record.name;
        const stage=$("#chapter-word-preview-stage");
        if(stage)stage.replaceChildren(rendered.page);
        chapterWordSetPreviewEditing(state,false);
        if(status)status.textContent=syncResult.cloudSynced
          ?`บันทึกและซิงก์ไฟล์ไปยัง Google Drive แล้ว${syncResult.cacheWarning?" แต่บันทึกสถานะสำเนาในเครื่องไม่สำเร็จ":""}`
          :"บันทึกไฟล์ในเบราว์เซอร์นี้แล้ว · ไฟล์ยังไม่ซิงก์ข้ามอุปกรณ์";
        await renderChapterWordArchive();
      }catch(error){
        if(saveButton)saveButton.disabled=false;
        if(status)status.textContent=error.message||"บันทึกไฟล์ Word ไม่สำเร็จ";
        await renderChapterWordArchive();
        throw error;
      }
    }
    function downloadChapterWordArchiveFile(file) {
      const url=URL.createObjectURL(file.blob);
      const link=document.createElement("a");
      link.href=url;
      link.download=file.name;
      link.rel="noopener";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    async function showChapterWordPreview(file) {
      const editor=$("#chapter-editor");
      editor.hidden=false;
      chapterWordPreviewFileId=file.id;
      editor.replaceChildren();
      const preview=document.createElement("section");
      preview.className="chapter-word-preview";
      const toolbar=document.createElement("header");
      toolbar.className="chapter-word-preview-toolbar";
      const titleWrap=document.createElement("div");
      const title=document.createElement("h2");
      title.className="chapter-word-preview-title";
      title.id="chapter-word-preview-title";
      title.textContent=file.name;
      const note=document.createElement("p");
      note.className="chapter-word-preview-note";
      note.id="chapter-word-preview-note";
      note.textContent="";
      titleWrap.append(title,note);
      const controls=document.createElement("div");
      controls.className="chapter-word-preview-controls";
      const edit=document.createElement("button");
      edit.type="button";
      edit.className="button";
      edit.id="chapter-word-preview-edit";
      edit.dataset.editChapterWordPreview="";
      edit.textContent="แก้ไขข้อความ";
      const spellCheck=document.createElement("button");
      spellCheck.type="button";
      spellCheck.className="button";
      spellCheck.id="chapter-word-spellcheck";
      spellCheck.dataset.wordSpellcheck="";
      spellCheck.setAttribute("aria-pressed","false");
      spellCheck.textContent="ตรวจคำผิด";
      const save=document.createElement("button");
      save.type="button";
      save.className="button primary";
      save.id="chapter-word-preview-save";
      save.dataset.saveChapterWordPreview="";
      save.textContent="บันทึกการแก้ไข";
      save.hidden=true;
      save.disabled=true;
      const cancel=document.createElement("button");
      cancel.type="button";
      cancel.className="button";
      cancel.id="chapter-word-preview-cancel";
      cancel.dataset.cancelChapterWordPreview="";
      cancel.textContent="ยกเลิก";
      cancel.hidden=true;
      const download=document.createElement("button");
      download.type="button";
      download.className="button";
      download.dataset.downloadChapterWordFile=file.id;
      download.textContent="ดาวน์โหลด";
      const read=document.createElement("button");
      read.type="button";
      read.className="button";
      read.id="chapter-word-preview-reader";
      read.dataset.wordReader="";
      read.textContent="โหมดอ่าน";
      const families=[...chapterFontFamilyOptions].map(family=>`<option value="${escapeHTML(family)}">${escapeHTML(family)}</option>`).join("");
      const editorTools=document.createElement("section");
      editorTools.className="chapter-word-editor-tools";
      editorTools.id="chapter-word-editor-tools";
      editorTools.hidden=true;
      editorTools.setAttribute("aria-label","เครื่องมือแก้ไขเอกสาร Word");
      editorTools.innerHTML=`
        <div class="chapter-format-toolbar chapter-word-format-toolbar" role="toolbar" aria-label="เครื่องมือจัดรูปแบบข้อความ Word">
          <div class="chapter-format-controls">
            <div class="chapter-format-font-control"><select class="chapter-word-font-family" aria-label="เลือกแบบอักษร">
              ${families}
            </select></div>
            <button type="button" class="button chapter-format-button" data-word-format="bold" aria-label="ตัวหนา" aria-pressed="false"><strong>B</strong></button>
            <button type="button" class="button chapter-format-button" data-word-format="italic" aria-label="ตัวเอียง" aria-pressed="false"><em>I</em></button>
          </div>
          <span class="chapter-format-status chapter-word-editor-status" role="status" aria-live="polite">เลือกข้อความในเอกสารเพื่อจัดรูปแบบ</span>
        </div>`;
      const spellingResults=document.createElement("div");
      spellingResults.id="chapter-word-spelling-results";
      spellingResults.className="chapter-word-spelling-results";
      spellingResults.dataset.wordSpellingResults="";
      spellingResults.hidden=true;
      controls.append(edit,spellCheck,download,read,cancel,save);
      toolbar.append(titleWrap,controls);
      const stage=document.createElement("div");
      stage.className="chapter-word-preview-stage";
      stage.id="chapter-word-preview-stage";
      stage.setAttribute("aria-live","polite");
      stage.textContent="กำลังอ่านไฟล์ Word…";
      const spellingPopup=document.createElement("div");
      spellingPopup.id="chapter-word-spelling-popup";
      spellingPopup.className="chapter-spelling-selection";
      spellingPopup.setAttribute("role","region");
      spellingPopup.setAttribute("aria-label","คำแนะนำการแก้คำสะกดในเอกสาร Word");
      spellingPopup.setAttribute("aria-live","polite");
      spellingPopup.hidden=true;
      const reader=document.createElement("section");
      reader.className="chapter-word-reader";
      reader.dataset.wordReaderDialog="";
      reader.setAttribute("role","dialog");
      reader.setAttribute("aria-modal","true");
      reader.setAttribute("aria-label","โหมดอ่านเอกสาร Word");
      reader.hidden=true;
      reader.innerHTML=`<header class="chapter-word-reader-toolbar"><strong>${escapeHTML(file.name)}</strong><button type="button" class="button" data-word-reader-close>กลับไปหน้าแก้ไข</button></header><div class="chapter-word-reader-content" data-word-reader-content></div>`;
      preview.append(toolbar,editorTools,spellingResults,stage,spellingPopup,reader);
      editor.append(preview);
      edit.focus();
      try{
        const rendered=await chapterWordRenderDocx(file.blob);
        if(chapterWordPreviewFileId!==file.id)return;
        chapterWordPreviewState={
          ...rendered,
          file,
          blob:file.blob,
          page:rendered.page,
          editing:false,
          dirty:false,
          undoStack:[],
          redoStack:[],
          pendingEdit:null,
          spellingGeneration:0,
          spellingTask:0,
          spellingTaskIsIdle:false,
          spellingText:"",
          selectAllActive:false,
          spellingResults:[]
        };
        stage.replaceChildren(rendered.page);
      }catch(error){
        if(chapterWordPreviewFileId!==file.id)return;
        chapterWordPreviewState=null;
        const message=document.createElement("div");
        message.className="chapter-word-preview-error";
        message.setAttribute("role","alert");
        message.textContent=`แสดงตัวอย่างไฟล์นี้ไม่ได้: ${error.message||"เกิดข้อผิดพลาดในการอ่านไฟล์"} · ใช้ปุ่มดาวน์โหลดด้านบนเพื่อเปิดด้วย Word`;
        stage.replaceChildren(message);
      }
    }
    async function renderChapterWordArchive() {
      const list=$("#chapter-word-archive-list");
      const status=$("#chapter-word-archive-status");
      const migrateButton=$("#chapter-word-migrate-local");
      if(!list)return;
      if(!data){
        list.innerHTML=`<div class="chapter-word-empty">เลือกนิยายก่อนเพื่อเก็บไฟล์ Word</div>`;
        if(migrateButton)migrateButton.hidden=true;
        return;
      }
      const novelId=data.id;
      list.innerHTML=`<div class="chapter-word-empty">กำลังโหลดคลังไฟล์…</div>`;
      try{
        const files=await listChapterWordArchiveFiles(novelId);
        if(!list.isConnected||data?.id!==novelId)return;
        if(status&&chapterWordDriveReady()&&/^(กำลังเชื่อมต่อคลังไฟล์บนคลาวด์|กด “เชื่อมต่อ Google Drive”|ยังไม่ได้เตรียมโฟลเดอร์)/.test(status.textContent)){
          status.textContent="";
        }
        updateChapterWordDriveButton();
        const pendingFiles=files.filter(file=>!file.cloudSynced&&file.blob instanceof Blob);
        if(migrateButton){
          migrateButton.hidden=!pendingFiles.length||!chapterWordDriveReady();
          migrateButton.textContent=`ซิงก์ไฟล์เดิมขึ้น Google Drive (${pendingFiles.length})`;
        }
        if(status&&!chapterWordDriveReady()&&!status.textContent){
          status.textContent=chapterWordDriveSetupMessage();
        }
        if(!files.length){
          list.innerHTML=`<div class="chapter-word-empty">ยังไม่มีไฟล์ Word เพิ่มไฟล์ด้านบนเพื่อเริ่มต้น</div>`;
          return;
        }
        list.innerHTML=files.map(file=>`
          <article class="chapter-word-file">
            ${/\.docx$/i.test(file.name)
              ?`<button type="button" class="chapter-word-file-name chapter-word-file-open" data-open-chapter-word-file="${escapeHTML(file.id)}" aria-label="เปิดตัวอย่าง ${escapeHTML(file.name)}" title="${escapeHTML(file.name)}">${escapeHTML(file.name)}</button>`
              :`<div class="chapter-word-file-name" title="${escapeHTML(file.name)}">${escapeHTML(file.name)}</div>`}
            <div class="chapter-word-file-meta">${formatChapterWordFileSize(file.size)} · ${new Date(file.createdAt).toLocaleDateString("th-TH")} · ${file.cloudSynced?"ซิงก์แล้ว":"อยู่ในเครื่องนี้"}</div>
            <div class="chapter-word-file-actions">
              <button type="button" class="button" data-rename-chapter-word-file="${escapeHTML(file.id)}">แก้ไขชื่อ</button>
              <button type="button" class="button delete-button" data-delete-chapter-word-file="${escapeHTML(file.id)}" aria-label="ลบ ${escapeHTML(file.name)}">ลบ</button>
            </div>
          </article>`).join("");
      }catch(error){
        console.error("Could not load chapter Word archive:",error);
        list.innerHTML=`<div class="chapter-word-empty">โหลดคลังไฟล์ไม่สำเร็จ กรุณารีเฟรชหน้าแล้วลองอีกครั้ง</div>`;
        if(status)status.textContent=error.message||"เกิดข้อผิดพลาดในการอ่านคลังไฟล์";
      }
    }
    const chapterWordRenameDialog=$("#chapter-word-rename-dialog");
    const chapterWordRenameForm=$("#chapter-word-rename-form");
    const chapterWordRenameInput=$("#chapter-word-rename-input");
    function closeChapterWordRenameDialog() {
      if(chapterWordRenameDialog.open)chapterWordRenameDialog.close();
    }
    function openChapterWordRenameDialog(file,novelId) {
      const extensionMatch=file.name.match(/(\.[^.]+)$/);
      chapterWordRenameFileId=file.id;
      chapterWordRenameNovelId=novelId;
      chapterWordRenameExtension=extensionMatch?.[1]||"";
      chapterWordRenameInput.value=chapterWordRenameExtension
        ?file.name.slice(0,-chapterWordRenameExtension.length)
        :file.name;
      $("#chapter-word-rename-extension").textContent=chapterWordRenameExtension
        ?`นามสกุล ${chapterWordRenameExtension} จะคงเดิม`
        :"ไม่เปลี่ยนนามสกุลไฟล์";
      const error=$("#chapter-word-rename-error");
      error.textContent="";
      error.hidden=true;
      chapterWordRenameDialog.showModal();
      chapterWordRenameInput.focus();
      chapterWordRenameInput.select();
    }
    $("#close-chapter-word-rename").addEventListener("click",closeChapterWordRenameDialog);
    $("#cancel-chapter-word-rename").addEventListener("click",closeChapterWordRenameDialog);
    chapterWordRenameDialog.addEventListener("close",()=>{
      chapterWordRenameFileId=null;
      chapterWordRenameNovelId=null;
      chapterWordRenameExtension="";
    });
    chapterWordRenameForm.addEventListener("submit",async event=>{
      event.preventDefault();
      const error=$("#chapter-word-rename-error");
      const status=$("#chapter-word-archive-status");
      const submitButton=chapterWordRenameForm.querySelector('[type="submit"]');
      let newName=chapterWordRenameInput.value.trim();
      if(chapterWordRenameExtension&&newName.toLowerCase().endsWith(chapterWordRenameExtension.toLowerCase())){
        newName=newName.slice(0,-chapterWordRenameExtension.length).trim();
      }
      if(!newName||/[<>:"/\\|?*\u0000-\u001f]/.test(newName)){
        error.textContent="กรุณากรอกชื่อไฟล์ที่ถูกต้อง โดยไม่ใช้เครื่องหมายพิเศษ";
        error.hidden=false;
        chapterWordRenameInput.focus();
        return;
      }
      const fileId=chapterWordRenameFileId;
      const novelId=chapterWordRenameNovelId;
      if(!fileId||!novelId||data?.id!==novelId){
        error.textContent="ไม่พบไฟล์ที่ต้องการเปลี่ยนชื่อ กรุณาปิดแล้วลองใหม่";
        error.hidden=false;
        return;
      }
      submitButton.disabled=true;
      error.hidden=true;
      try{
        const files=await listChapterWordArchiveFiles(novelId);
        if(data?.id!==novelId)throw new Error("นิยายที่เลือกเปลี่ยนไป กรุณาลองใหม่");
        const file=files.find(item=>item.id===fileId);
        if(!file)throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
        const renamedFile={...file,name:`${newName}${chapterWordRenameExtension}`};
        const syncResult=await saveChapterWordArchiveFile(renamedFile,{uploadBlob:false});
        if(chapterWordPreviewState?.file.id===file.id){
          chapterWordPreviewState.file=renamedFile;
          const title=$("#chapter-word-preview-title");
          if(title)title.textContent=renamedFile.name;
          const readerTitle=$("#chapter-editor .chapter-word-reader-toolbar strong");
          if(readerTitle)readerTitle.textContent=renamedFile.name;
        }
        status.textContent=`เปลี่ยนชื่อไฟล์เป็น ${renamedFile.name} แล้ว${syncResult.cloudSynced?" และซิงก์ไปยังบัญชีแล้ว":" · ยังอยู่ในเบราว์เซอร์นี้เท่านั้น"}`;
        closeChapterWordRenameDialog();
        await renderChapterWordArchive();
      }catch(renameError){
        console.error("Could not rename chapter Word file:",renameError);
        error.textContent=renameError.message||"เปลี่ยนชื่อไฟล์ไม่สำเร็จ กรุณาลองอีกครั้ง";
        error.hidden=false;
        status.textContent=error.textContent;
        await renderChapterWordArchive();
      }finally{
        submitButton.disabled=false;
      }
    });
    async function deleteChapterWordFileFromArchive(fileId,isOpenFile) {
      const status=$("#chapter-word-archive-status");
      const novelId=data?.id;
      try{
        if(isOpenFile){
          chapterWordPreviewState=null;
          chapterWordPreviewFileId=null;
          renderChapters();
        }
        await deleteChapterWordArchiveFile(fileId,novelId);
        status.textContent="ลบไฟล์ออกจากคลังแล้ว";
        await renderChapterWordArchive();
      }catch(error){
        console.error("Could not delete chapter Word file:",error);
        status.textContent=error.message||"ลบไฟล์ไม่สำเร็จ";
      }
    }
    const chapterWordUploadForm=$("#chapter-word-upload-form");
    const chapterWordFileInput=$("#chapter-word-file");
    const chapterWordUploadButton=$("#chapter-word-upload-button");
    chapterWordUploadButton.addEventListener("click",()=>chapterWordFileInput.click());
    const submitSelectedChapterWordFile=()=>{
      if(chapterWordFileInput.files?.length)chapterWordUploadForm.requestSubmit();
    };
    chapterWordFileInput.addEventListener("change",submitSelectedChapterWordFile);
    chapterWordUploadForm.addEventListener("submit",async event=>{
      event.preventDefault();
      const status=$("#chapter-word-archive-status");
      const file=chapterWordFileInput.files?.[0];
      if(!data||!file)return;
      if(!/\.(docx|doc)$/i.test(file.name)){
        status.textContent="รองรับเฉพาะไฟล์ Word .docx และ .doc";
        return;
      }
      if(file.size>MAX_CHAPTER_WORD_FILE_SIZE){
        status.textContent="ไฟล์มีขนาดเกิน 100 MB ซึ่งเกินขนาดสูงสุดที่กำหนดไว้";
        return;
      }
      const novelId=data.id;
      status.textContent=chapterWordDriveReady()
        ?"กำลังบันทึกไฟล์และซิงก์ไปยัง Google Drive…"
        :"กำลังเก็บไฟล์ในเบราว์เซอร์…";
      chapterWordUploadButton.disabled=true;
      try{
        const syncResult=await saveChapterWordArchiveFile({
          id:createChapterWordArchiveId(),
          novelId,
          category:"ทั่วไป",
          name:file.name,
          type:file.type||"application/octet-stream",
          size:file.size,
          createdAt:Date.now(),
          blob:file
        });
        if(data?.id!==novelId)return;
        chapterWordFileInput.value="";
        status.textContent=syncResult.cloudSynced
          ?`บันทึกและซิงก์ไฟล์แล้ว · เปิดได้เมื่อเชื่อม Google Drive บัญชีเดียวกันบนอุปกรณ์อื่น${syncResult.cacheWarning?" แต่บันทึกสถานะสำเนาในเครื่องไม่สำเร็จ":""}`
          :`บันทึกไฟล์ในเบราว์เซอร์นี้แล้ว · ยังไม่ซิงก์ข้ามอุปกรณ์${chapterWordDriveSetupMessage()?` (${chapterWordDriveSetupMessage()})`:""}`;
        await renderChapterWordArchive();
      }catch(error){
        console.error("Could not save chapter Word file:",error);
        status.textContent=error.name==="QuotaExceededError"
          ?"พื้นที่จัดเก็บของเบราว์เซอร์ไม่พอ ลบไฟล์เก่าหรือลองไฟล์ที่เล็กลง"
          :`บันทึกหรือซิงก์ไฟล์ไม่สำเร็จ: ${error.message||"กรุณาลองอีกครั้ง"}`;
        await renderChapterWordArchive();
      }finally{
        chapterWordUploadButton.disabled=false;
      }
    });
    $("#chapter-word-migrate-local").addEventListener("click",async event=>{
      const button=event.currentTarget;
      const status=$("#chapter-word-archive-status");
      const novelId=data?.id;
      if(!novelId)return;
      try{
        const files=await listChapterWordArchiveFiles(novelId);
        const pendingFiles=files.filter(file=>!file.cloudSynced&&file.blob instanceof Blob);
        if(!pendingFiles.length){
          status.textContent="ไม่มีไฟล์ในเครื่องที่ต้องซิงก์";
          await renderChapterWordArchive();
          return;
        }
        const totalSize=pendingFiles.reduce((sum,file)=>sum+file.size,0);
        const confirmed=window.confirm(
          `จะอัปโหลดไฟล์เดิม ${pendingFiles.length} ไฟล์ (${formatChapterWordFileSize(totalSize)}) ไปยังบัญชี Google นี้ ต้องการดำเนินการต่อหรือไม่?`
        );
        if(!confirmed)return;
        if(!chapterWordDriveReady())throw new Error(chapterWordDriveSetupMessage());
        button.disabled=true;
        for(let index=0;index<pendingFiles.length;index++){
          if(data?.id!==novelId)throw new Error("นิยายที่เลือกเปลี่ยนไป กรุณาเปิดนิยายเดิมแล้วลองซิงก์อีกครั้ง");
          status.textContent=`กำลังซิงก์ไฟล์เดิม ${index+1}/${pendingFiles.length}: ${pendingFiles[index].name}`;
          const result=await saveChapterWordArchiveFile(pendingFiles[index]);
          if(!result.cloudSynced)throw new Error(chapterWordDriveSetupMessage()||"ไฟล์ยังไม่ถูกซิงก์");
        }
        status.textContent=`ซิงก์ไฟล์เดิมขึ้น Google Drive แล้ว ${pendingFiles.length} ไฟล์`;
        await renderChapterWordArchive();
      }catch(error){
        console.error("Could not migrate local chapter Word files:",error);
        status.textContent=`ซิงก์ไฟล์เดิมไม่สำเร็จ: ${error.message||"กรุณาลองอีกครั้ง"}`;
        await renderChapterWordArchive();
      }finally{
        button.disabled=false;
      }
    });
    $("#chapters").addEventListener("click",async event=>{
      const openButton=event.target.closest("[data-open-chapter-word-file]");
      const downloadButton=event.target.closest("[data-download-chapter-word-file]");
      const renameButton=event.target.closest("[data-rename-chapter-word-file]");
      const editPreviewButton=event.target.closest("[data-edit-chapter-word-preview]");
      const savePreviewButton=event.target.closest("[data-save-chapter-word-preview]");
      const cancelPreviewButton=event.target.closest("[data-cancel-chapter-word-preview]");
      const deleteButton=event.target.closest("[data-delete-chapter-word-file]");
      const status=$("#chapter-word-archive-status");
      const state=chapterWordPreviewState;
      const spellingPopup=$("#chapter-word-spelling-popup");
      const spellingMark=event.target.closest("mark.spelling-highlight-mark[data-word-spelling-result]");
      if(spellingMark&&state?.spellingResults?.length){
        chapterWordShowSpellingPopup(state,spellingMark);
        return;
      }
      if(!event.target.closest("#chapter-word-spelling-popup")&&spellingPopup)spellingPopup.hidden=true;
      if(event.target.closest("[data-word-spellcheck]")){
        chapterWordStartSpellingCheck();
        return;
      }
      if(event.target.closest("[data-word-reader-close]")){
        chapterWordCloseReader();
        return;
      }
      if(event.target.closest("[data-word-reader]")){
        chapterWordOpenReader();
        return;
      }
      const spellingGo=event.target.closest("[data-word-spelling-go]");
      if(spellingGo&&state?.spellingResults?.length){
        chapterWordGoToSpellingResult(state,Number(spellingGo.dataset.wordSpellingGo));
        return;
      }
      const spellingApprove=event.target.closest("[data-word-spelling-approve]");
      if(spellingApprove&&state){
        chapterWordApproveSpellingResult(state,Number(spellingApprove.dataset.wordSpellingApprove));
        return;
      }
      const spellingReplacement=event.target.closest("[data-word-spelling-replace]");
      if(spellingReplacement&&state){
        const match=state.spellingResults[Number(spellingReplacement.dataset.wordSpellingReplace)];
        const suggestion=match?.suggestions[Number(spellingReplacement.dataset.wordSpellingSuggestion)];
        if(!match||!suggestion)return;
        if(chapterWordBuildTextIndex(state).text!==state.spellingText){
          const message=$("#chapter-word-editor-tools .chapter-word-editor-status");
          if(message)message.textContent="ข้อความเปลี่ยนไปแล้ว กำลังตรวจคำสะกดใหม่";
          const spellButton=$("#chapter-word-spellcheck");
          if(spellButton){
            spellButton.textContent="ตรวจคำผิด";
            spellButton.setAttribute("aria-pressed","false");
            chapterWordStartSpellingCheck();
          }
          return;
        }
        if(!state.editing)chapterWordSetPreviewEditing(state,true);
        const replaceAll=spellingReplacement.hasAttribute("data-word-spelling-replace-all")||
          !spellingReplacement.hasAttribute("data-word-spelling-occurrence");
        const occurrenceIndex=Number(spellingReplacement.dataset.wordSpellingOccurrence);
        const offsets=replaceAll?match.occurrences:[match.occurrences[occurrenceIndex]]
          .filter(Number.isInteger);
        if(!offsets.length)return;
        chapterWordClearSpellingHighlights(state);
        state.pendingEdit=null;
        const beforeTexts=[...state.page.querySelectorAll(".chapter-word-edit-run")].map(span=>({
          span,
          before:chapterWordReadEditableRunText(span)
        }));
        [...offsets].sort((left,right)=>right-left).forEach(offset=>{
          chapterWordReplaceSpellingRange(state,offset,offset+match.word.length,suggestion);
        });
        const selectionAfterReplace=chapterWordCapturePreviewSelection(state);
        const changes=beforeTexts.map(change=>({...change,after:chapterWordReadEditableRunText(change.span)}))
          .filter(change=>change.before!==change.after);
        if(changes.length){
          state.undoStack.push({type:"multi-text",changes,time:Date.now()});
          if(state.undoStack.length>100)state.undoStack.shift();
          state.redoStack=[];
          chapterWordMarkPreviewDirty(state);
          chapterWordReflowPages(state,changes[0].span,true);
        }
        chapterWordClearSpellReview(state,"แทนคำแล้ว · กำลังตรวจคำสะกดใหม่");
        const spellButton=$("#chapter-word-spellcheck");
        if(spellButton){
          chapterWordStartSpellingCheck();
        }
        if(state.editing&&selectionAfterReplace){
          state.page.focus();
          chapterWordRestorePreviewSelection(state,selectionAfterReplace);
        }
        return;
      }
      const wordFormatButton=event.target.closest("[data-word-format]");
      if(wordFormatButton){
        chapterWordApplySelectedFormat(wordFormatButton.dataset.wordFormat);
        return;
      }
      if(editPreviewButton&&chapterWordPreviewState){
        chapterWordSetPreviewEditing(chapterWordPreviewState,true);
        chapterWordPreviewState.page.querySelector(".chapter-word-edit-run")?.focus();
        return;
      }
      if(cancelPreviewButton&&chapterWordPreviewState){
        const state=chapterWordPreviewState;
        if(state.dirty){
          requestChapterWordDiscardConfirmation(async()=>{
            chapterWordSetPreviewEditing(state,false);
            await showChapterWordPreview(state.file);
            $("#chapter-word-preview-edit")?.focus();
          });
          return;
        }
        chapterWordSetPreviewEditing(state,false);
        $("#chapter-word-preview-edit")?.focus();
        return;
      }
      if(savePreviewButton){
        try{
          await saveChapterWordPreviewEdits();
        }catch(error){
          console.error("Could not save edited chapter Word file:",error);
        }
        return;
      }
      if(openButton){
        try{
          const novelId=data?.id;
          if(!novelId)throw new Error("เลือกนิยายก่อนเปิดไฟล์");
          const file=await loadChapterWordArchiveFile(novelId,openButton.dataset.openChapterWordFile);
          if(data?.id!==novelId||!openButton.isConnected)return;
          if(chapterWordPreviewState?.dirty){
            requestChapterWordDiscardConfirmation(async()=>{
              await showChapterWordPreview(file);
              status.textContent=`กำลังแสดงตัวอย่าง ${file.name} ในพื้นที่เขียน${file.cacheWarning?" · แต่เก็บสำเนาในเบราว์เซอร์ไม่ได้":""}`;
            });
            return;
          }
          await showChapterWordPreview(file);
          status.textContent=`กำลังแสดงตัวอย่าง ${file.name} ในพื้นที่เขียน${file.cacheWarning?" · แต่เก็บสำเนาในเบราว์เซอร์ไม่ได้":""}`;
        }catch(error){
          console.error("Could not open chapter Word file:",error);
          status.textContent=error.message||"เปิดไฟล์ไม่สำเร็จ";
        }
        return;
      }
      if(downloadButton){
        try{
          const novelId=data?.id;
          if(!novelId)throw new Error("เลือกนิยายก่อนดาวน์โหลดไฟล์");
          const file=await loadChapterWordArchiveFile(novelId,downloadButton.dataset.downloadChapterWordFile);
          if(data?.id!==novelId||!downloadButton.isConnected)return;
          downloadChapterWordArchiveFile(file);
          status.textContent=`ดาวน์โหลดไฟล์แล้ว · เปิดไฟล์จากรายการดาวน์โหลดเพื่อใช้ใน Word${file.cacheWarning?" · แต่เก็บสำเนาในเบราว์เซอร์ไม่ได้":""}`;
        }catch(error){
          console.error("Could not download chapter Word file:",error);
          status.textContent=error.message||"ดาวน์โหลดไฟล์ไม่สำเร็จ";
        }
        return;
      }
      if(renameButton){
        try{
          const novelId=data?.id;
          const files=await listChapterWordArchiveFiles(novelId);
          if(data?.id!==novelId||!renameButton.isConnected)return;
          const file=files.find(item=>item.id===renameButton.dataset.renameChapterWordFile);
          if(!file)throw new Error("ไม่พบไฟล์ อาจถูกลบไปแล้ว");
          openChapterWordRenameDialog(file,novelId);
        }catch(error){
          console.error("Could not rename chapter Word file:",error);
          status.textContent=error.message||"เปลี่ยนชื่อไฟล์ไม่สำเร็จ";
        }
        return;
      }
      if(deleteButton){
        const fileId=deleteButton.dataset.deleteChapterWordFile;
        const isOpenFile=chapterWordPreviewFileId===fileId||chapterWordPreviewState?.file.id===fileId;
        const fileName=deleteButton.closest(".chapter-word-file")?.querySelector(".chapter-word-file-name")?.textContent?.trim()||"ไฟล์นี้";
        const confirmation=chapterWordPreviewState?.dirty&&isOpenFile
          ?`ไฟล์ “${fileName}” มีการแก้ไขที่ยังไม่บันทึก ต้องการละทิ้งและลบไฟล์นี้หรือไม่?`
          :`ต้องการลบไฟล์ “${fileName}” ออกจากคลังหรือไม่?`;
        requestDeleteConfirmation(
          confirmation,
          ()=>{deleteChapterWordFileFromArchive(fileId,isOpenFile);},
          "ยืนยันการลบไฟล์",
          "ลบไฟล์"
        );
      }
    });
    $("#chapters").addEventListener("input",event=>{
      const state=chapterWordPreviewState;
      const run=event.target.closest?.(".chapter-word-edit-run")||chapterWordRunAtSelection(state);
      if(!state?.editing||!run)return;
      const pendingEdit=state.pendingEdit?.span===run?state.pendingEdit:null;
      const beforeLength=pendingEdit?.before.length??null;
      if(!event.isComposing){
        chapterWordRefreshEditedFontNode(run);
        if(!chapterWordReadEditableRunText(run).endsWith("\n")){
          run.querySelectorAll("[data-docx-caret-placeholder]").forEach(placeholder=>placeholder.remove());
        }
      }
      const afterLength=chapterWordReadEditableRunText(run).length;
      if(state.pendingEdit?.span===run)chapterWordRecordTextEdit(state,run);
      else chapterWordMarkPreviewDirty(state);
      chapterWordClearSpellReview(state,"ข้อความเปลี่ยนแล้ว · ตรวจคำผิดใหม่ได้ทุกเมื่อ");
      if(!event.isComposing)chapterWordReflowPages(state,run,beforeLength!==null&&afterLength<beforeLength);
    });
    $("#chapters").addEventListener("compositionend",event=>{
      const state=chapterWordPreviewState;
      const run=event.target.closest?.(".chapter-word-edit-run")||chapterWordRunAtSelection(state);
      if(state?.editing&&run){
        chapterWordRefreshEditedFontNode(run);
        chapterWordReflowPages(state,run,true);
      }
    });
    $("#chapters").addEventListener("beforeinput",event=>{
      const state=chapterWordPreviewState;
      if(!state?.editing)return;
      if(state.selectAllActive){
        if(event.inputType==="insertFromPaste")return;
        const wholeDocumentText={
          insertText:event.data,
          insertReplacementText:event.data,
          insertParagraph:"\n",
          insertLineBreak:"\n",
          deleteContentBackward:"",
          deleteContentForward:""
        };
        if(Object.prototype.hasOwnProperty.call(wholeDocumentText,event.inputType)){
          if((event.inputType==="insertText"||event.inputType==="insertReplacementText")&&event.data===null)return;
          event.preventDefault();
          chapterWordReplaceWholeDocument(state,wholeDocumentText[event.inputType]||"");
          return;
        }
      }
      const run=event.target.closest?.(".chapter-word-edit-run")||chapterWordRunAtSelection(state);
      if(!run)return;
      const isLineBreak=event.inputType==="insertParagraph"||event.inputType==="insertLineBreak";
      const selection=window.getSelection();
      const range=selection?.rangeCount?selection.getRangeAt(0):null;
      if(isLineBreak){
        if(!range||!chapterWordPlaceRangeInRun(state,selection,range,run))return;
        event.preventDefault();
        if(!chapterWordInsertParagraph(state,run,selection,range)){
          chapterWordInsertLineBreak(state,run,selection,range);
        }
        return;
      }
      state.pendingEdit={
        span:run,
        before:chapterWordReadEditableRunText(run),
        selectionBefore:chapterWordCaptureRunSelection(run),
        inputType:event.inputType||"",
        time:Date.now()
      };
      if(event.inputType==="insertText"&&event.data!==null&&!event.isComposing){
        if(range&&(run.contains(range.commonAncestorContainer)||range.commonAncestorContainer===run)&&
          chapterWordIsCaretAfterTrailingBreak(run,range)){
          event.preventDefault();
          run.querySelectorAll("[data-docx-caret-placeholder]").forEach(placeholder=>placeholder.remove());
          range.deleteContents();
          const insertedText=document.createTextNode(event.data);
          range.insertNode(insertedText);
          range.setStartAfter(insertedText);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
          run.dispatchEvent(new Event("input",{bubbles:true}));
          return;
        }
      }
    });
    $("#chapters").addEventListener("paste",event=>{
      const state=chapterWordPreviewState;
      const run=event.target.closest?.(".chapter-word-edit-run")||chapterWordRunAtSelection(state);
      if(!state?.editing||!event.clipboardData)return;
      const text=event.clipboardData.getData("text/plain");
      if(state.selectAllActive){
        event.preventDefault();
        chapterWordReplaceWholeDocument(state,text);
        return;
      }
      if(!run)return;
      const selection=window.getSelection();
      if(!selection?.rangeCount)return;
      const range=selection.getRangeAt(0);
      if(!run.contains(range.commonAncestorContainer)&&range.commonAncestorContainer!==run)return;
      event.preventDefault();
      state.pendingEdit={
        span:run,
        before:chapterWordReadEditableRunText(run),
        selectionBefore:chapterWordCaptureRunSelection(run),
        inputType:"insertFromPaste",
        time:Date.now()
      };
      range.deleteContents();
      const fragment=document.createDocumentFragment();
      const lines=text.replace(/\r\n?/g,"\n").split("\n");
      lines.forEach((line,index)=>{
        if(line)fragment.append(document.createTextNode(line));
        if(index<lines.length-1){
          const lineBreak=document.createElement("br");
          lineBreak.dataset.docxLineBreak="";
          fragment.append(lineBreak);
        }
      });
      const lastNode=fragment.lastChild;
      range.insertNode(fragment);
      if(lastNode){
        range.setStartAfter(lastNode);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      run.dispatchEvent(new Event("input",{bubbles:true}));
    });
    $("#chapters").addEventListener("mousedown",event=>{
      if(event.target.closest("[data-word-format]"))event.preventDefault();
    });
    $("#chapters").addEventListener("change",event=>{
      const state=chapterWordPreviewState;
      if(!state?.editing)return;
      if(event.target.matches(".chapter-word-font-family")){
        const family=event.target.value;
        if(family)chapterWordApplySelectedFormat("fontFamily",family);
      }
    });
    $("#chapters").addEventListener("keydown",event=>{
      const state=chapterWordPreviewState;
      if(!state?.editing)return;
      const inPreview=state.page.contains(event.target)||$("#chapter-word-editor-tools")?.contains(event.target);
      if(!inPreview)return;
      const key=event.key.toLowerCase();
      const isShortcutKey=letter=>key===letter||event.code===`Key${letter.toUpperCase()}`;
      if(event.key==="Enter"&&!event.isComposing&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&state.page.contains(event.target)){
        if(state.selectAllActive){
          event.preventDefault();
          chapterWordReplaceWholeDocument(state,"\n");
          return;
        }
        const run=event.target.closest?.(".chapter-word-edit-run")||chapterWordRunAtSelection(state);
        const selection=window.getSelection();
        const range=selection?.rangeCount?selection.getRangeAt(0):null;
        if(run&&range&&chapterWordPlaceRangeInRun(state,selection,range,run)){
          event.preventDefault();
          if(!chapterWordInsertParagraph(state,run,selection,range)){
            chapterWordInsertLineBreak(state,run,selection,range);
          }
        }
      }else if((event.ctrlKey||event.metaKey)&&isShortcutKey("a")&&state.page.contains(event.target)){
        event.preventDefault();
        const range=document.createRange();
        range.selectNodeContents(state.page);
        const selection=window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        state.savedSelection=range.cloneRange();
        state.selectAllActive=true;
        chapterWordUpdateFormatControls(state);
      }else if((event.ctrlKey||event.metaKey)&&isShortcutKey("z")){
        event.preventDefault();
        chapterWordUndoRedo(!event.shiftKey);
      }else if((event.ctrlKey||event.metaKey)&&isShortcutKey("y")){
        event.preventDefault();
        chapterWordUndoRedo(false);
      }else if((event.ctrlKey||event.metaKey)&&(isShortcutKey("b")||isShortcutKey("i"))){
        event.preventDefault();
        chapterWordApplySelectedFormat(isShortcutKey("b")?"bold":"italic");
      }
    });
    document.addEventListener("selectionchange",()=>{
      const state=chapterWordPreviewState;
      const selection=window.getSelection();
      if(!state?.editing||!selection?.rangeCount)return;
      const range=selection.getRangeAt(0);
      if(!state.page.contains(range.startContainer)||!state.page.contains(range.endContainer))return;
      if(state.selectAllActive&&!(
        range.startContainer===state.page&&range.startOffset===0&&
        range.endContainer===state.page&&range.endOffset===state.page.childNodes.length
      ))state.selectAllActive=false;
      state.savedSelection=range.cloneRange();
      chapterWordUpdateFormatControls(state);
    });
    function renderChapters(discardUnsavedWordEdits=false) {
      if (!data) {
        $("#chapter-editor").hidden=true;
        return;
      }
      if(chapterWordPreviewState?.dirty&&!discardUnsavedWordEdits){
        requestChapterWordDiscardConfirmation(()=>renderChapters(true));
        return;
      }
      chapterWordPreviewState=null;
      chapterWordPreviewFileId=null;
      if(chapterPageReflowTimer){
        clearTimeout(chapterPageReflowTimer);
        chapterPageReflowTimer=0;
        chapterPendingReflowFromPage=0;
      }
      cancelSpellingScan();
      renderChapterWordArchive();
      if(!legacyChapterWriterEnabled){
        $("#chapter-editor").replaceChildren();
        $("#chapter-editor").hidden=true;
        return;
      }
      if (!data.chapters.some(chapter => chapter.id === activeChapterId)) activeChapterId = data.chapters[0]?.id || null;
      $("#chapter-count").textContent = `${data.chapters.length} ตอน`;
      $("#chapter-list").innerHTML = data.chapters.length ? data.chapters.map((chapter,index) => `
        <button type="button" class="${chapter.id === activeChapterId ? "active" : ""}" data-select-chapter="${escapeHTML(chapter.id)}">
          <span class="chapter-name">${escapeHTML(chapter.title || `ตอนที่ ${index+1}`)}</span><small>${(chapter.content || "").length.toLocaleString("th-TH")} อักขระ</small>
        </button>`).join("") : `<div class="chapter-empty">ยังไม่มีตอน<br>กด “เพิ่มตอน” เพื่อเริ่มเขียน</div>`;
      const chapter = data.chapters.find(item => item.id === activeChapterId);
      $("#add-chapter").hidden=Boolean(chapter);
      chapterContentFormatting=normalizeChapterContentFormatting(chapter?.contentFormatting,chapter?.content?.length||0);
      if(chapter)chapter.contentFormatting=chapterContentFormatting.map(range=>({...range}));
      chapterFormattingSelection=null;
      chapterSelectAllActive=false;
      chapterWholeDocumentMode=false;
      chapterPendingTextEdit=null;
      chapterPendingFormattingEdit=null;
      chapterPendingFormattingReplacements=null;
      $("#chapter-editor").innerHTML = chapter ? `
        <div class="chapter-editor-toolbar">
          <div class="field chapter-title-field"><label for="chapter-title">ชื่อตอน</label><input id="chapter-title" data-chapter-field="title" value="${escapeHTML(chapter.title)}" placeholder="เช่น ตอนที่ 1 · จุดเริ่มต้น"></div>
          <div class="chapter-editor-actions"><button type="button" class="button primary" data-add-chapter-inline>＋ เพิ่มตอน</button><button type="button" class="button" id="check-chapter-spelling" aria-pressed="false">ตรวจคำผิด</button><button type="button" class="button" id="open-chapter-reader">โหมดอ่าน</button></div>
        </div>
        <div class="chapter-spelling-status" id="chapter-spelling-status" role="status" aria-live="polite"></div>
        <div class="chapter-format-toolbar" role="toolbar" aria-label="เครื่องมือจัดรูปแบบข้อความ">
          <div class="chapter-format-controls">
            <div class="chapter-format-font-control"><select id="chapter-font-family" aria-label="เลือกแบบอักษร">
              <option value="Sarabun">Sarabun</option><option value="Noto Sans Thai">Noto Sans Thai</option><option value="Leelawadee UI">Leelawadee UI</option><option value="Arial">Arial</option><option value="Aptos">Aptos</option><option value="Calibri">Calibri</option><option value="Times New Roman">Times New Roman</option><option value="Tahoma">Tahoma</option><option value="Verdana">Verdana</option><option value="Georgia">Georgia</option><option value="Cordia New">Cordia New</option><option value="TH Sarabun New">TH Sarabun New</option><option value="TH SarabunPSK">TH SarabunPSK</option><option value="Angsana New">Angsana New</option><option value="Browallia New">Browallia New</option>
            </select></div>
            <div class="chapter-format-size-control"><select id="chapter-font-size" aria-label="ขนาดตัวอักษร (pt)">
              <option value="">—</option><option value="8">8</option><option value="9">9</option><option value="10">10</option><option value="10.5">10.5</option><option value="11">11</option><option value="12" selected>12</option><option value="14">14</option><option value="16">16</option><option value="18">18</option><option value="20">20</option><option value="22">22</option><option value="24">24</option><option value="26">26</option><option value="28">28</option><option value="36">36</option><option value="48">48</option><option value="72">72</option>
            </select></div>
            <button type="button" class="button chapter-format-button" id="chapter-format-bold" data-chapter-format="bold" aria-label="ตัวหนา" aria-pressed="false"><strong>B</strong></button>
            <button type="button" class="button chapter-format-button" id="chapter-format-italic" data-chapter-format="italic" aria-label="ตัวเอียง" aria-pressed="false"><em>I</em></button>
          </div>
          <span class="chapter-format-status" id="chapter-format-status" role="status" aria-live="polite">ลากเลือกข้อความในหน้าเดียวเพื่อจัดรูปแบบ</span>
        </div>
        <div class="field"><label class="chapter-content-label" for="chapter-content-highlight"><span>เนื้อหานิยาย</span><span class="chapter-page-count" id="chapter-page-count" aria-live="polite">1 หน้า</span></label><div class="spelling-editor-wrap"><div class="chapter-content-viewport"><div class="chapter-content-pages" id="chapter-content-highlight" contenteditable="true" spellcheck="false" role="textbox" aria-multiline="true" aria-label="เนื้อหานิยายแบ่งหน้ากระดาษ"></div></div><textarea id="chapter-content" data-chapter-field="content" class="chapter-content-source" spellcheck="false" hidden aria-hidden="true">${escapeHTML(chapter.content)}</textarea><div class="chapter-spelling-selection" id="chapter-spelling-selection" role="region" aria-label="คำแนะนำการแก้คำสะกด" aria-live="polite" hidden></div></div></div>
        <div class="spelling-alert" id="chapter-spelling-alert" hidden><span id="chapter-spelling-summary"></span></div>
        <div class="chapter-editor-footer"><span id="chapter-character-count">${(chapter.content || "").length.toLocaleString("th-TH")} อักขระ</span><button type="button" class="button delete-button" id="delete-chapter">ลบตอนนี้</button></div>
        <section class="chapter-reading-view" id="chapter-reading-view" role="dialog" aria-modal="true" aria-labelledby="chapter-reader-title" hidden>
          <header class="chapter-reader-toolbar"><span class="chapter-reader-toolbar-label">โหมดอ่าน</span><button type="button" class="button" id="close-chapter-reader">กลับหน้าเขียน</button></header>
          <div class="chapter-reader-main"><h1 class="chapter-reader-title" id="chapter-reader-title" tabindex="-1"></h1><div class="chapter-reader-content" id="chapter-reader-content"></div></div>
        </section>` :
        `<div class="empty-note">เพิ่มตอนใหม่เพื่อเริ่มเขียนเนื้อหานิยาย</div>`;
      const textarea=$("#chapter-content");
      if(textarea){
        resizeChapterContent(textarea);
      }
      updateChapterFormattingToolbar();
    }
    function chapterPageFits(text,start=0) {
      const wrapper=$("#chapter-content-highlight")?.closest(".spelling-editor-wrap");
      if(!wrapper)return true;
      if(!chapterPageMeasureTextarea||!chapterPageMeasureTextarea.isConnected){
        chapterPageMeasureTextarea=document.createElement("div");
        chapterPageMeasureTextarea.className="chapter-page-input spelling-editor-input chapter-page-measure";
        chapterPageMeasureTextarea.tabIndex=-1;
        chapterPageMeasureTextarea.setAttribute("aria-hidden","true");
        wrapper.append(chapterPageMeasureTextarea);
      }
      const ranges=chapterContentFormatting.filter(range=>range.end>start&&range.start<start+text.length)
        .map(range=>({...range,start:Math.max(0,range.start-start),end:Math.min(text.length,range.end-start)}));
      chapterPageMeasureTextarea.innerHTML=renderChapterFormattedText(text,ranges);
      return chapterPageMeasureTextarea.scrollHeight<=chapterPageMeasureTextarea.clientHeight+1;
    }
    function splitChapterTextRangeIntoPages(text,rangeStart,rangeEnd) {
      if(rangeStart>=rangeEnd)return [{start:rangeStart,end:rangeEnd,text:text.slice(rangeStart,rangeEnd)}];
      const boundaries=[];
      const rangeText=text.slice(rangeStart,rangeEnd);
      if(typeof Intl.Segmenter==="function"){
        const segmenter=new Intl.Segmenter("th",{granularity:"word"});
        for(const part of segmenter.segment(rangeText))boundaries.push(rangeStart+part.index+part.segment.length);
      }else{
        let offset=rangeStart;
        for(const character of Array.from(rangeText)){offset+=character.length;boundaries.push(offset);}
      }
      if(boundaries[boundaries.length-1]!==rangeEnd)boundaries.push(rangeEnd);
      const pages=[];
      let start=rangeStart;
      let firstBoundary=0;
      while(start<rangeEnd){
        while(firstBoundary<boundaries.length&&boundaries[firstBoundary]<=start)firstBoundary++;
        let low=firstBoundary;
        let high=boundaries.length-1;
        let bestBoundary=-1;
        while(low<=high){
          const middle=(low+high)>>1;
          if(chapterPageFits(text.slice(start,boundaries[middle]),start)){
            bestBoundary=middle;
            low=middle+1;
          }else high=middle-1;
        }
        let end;
        if(bestBoundary>=firstBoundary){
          end=boundaries[bestBoundary];
          firstBoundary=bestBoundary+1;
        }else{
          const graphemeEnds=[];
          if(typeof Intl.Segmenter==="function"){
            const segmenter=new Intl.Segmenter("th",{granularity:"grapheme"});
            for(const part of segmenter.segment(text.slice(start,rangeEnd)))graphemeEnds.push(start+part.index+part.segment.length);
          }else{
            let offset=start;
            for(const character of Array.from(text.slice(start,rangeEnd))){offset+=character.length;graphemeEnds.push(offset);}
          }
          let graphemeLow=0;
          let graphemeHigh=graphemeEnds.length-1;
          let bestGrapheme=-1;
          while(graphemeLow<=graphemeHigh){
            const middle=(graphemeLow+graphemeHigh)>>1;
            if(chapterPageFits(text.slice(start,graphemeEnds[middle]),start)){
              bestGrapheme=middle;
              graphemeLow=middle+1;
            }else graphemeHigh=middle-1;
          }
          end=graphemeEnds[Math.max(0,bestGrapheme)]||start+1;
          while(firstBoundary<boundaries.length&&boundaries[firstBoundary]<=end)firstBoundary++;
        }
        pages.push({start,end,text:text.slice(start,end)});
        start=end;
      }
      return pages;
    }
    function splitChapterContentIntoPages(text) {
      if(!text)return [{start:0,end:0,text:""}];
      return splitChapterTextRangeIntoPages(text,0,text.length);
    }
    function updateChapterPageRangesFromEditors() {
      const pages=$("#chapter-content-highlight");
      if(!pages)return;
      let offset=0;
      chapterPageRanges=[...pages.querySelectorAll("[data-chapter-page]")].map((editor,index)=>{
        const text=chapterEditableNodeText(editor);
        const range={start:offset,end:offset+text.length,text};
        editor.dataset.chapterPage=String(index);
        editor.setAttribute("aria-label",`เนื้อหานิยาย หน้า ${index+1}`);
        offset=range.end;
        return range;
      });
      const pageLabel=$("#chapter-page-count");
      if(pageLabel)pageLabel.textContent=`${chapterPageRanges.length.toLocaleString("th-TH")} หน้า`;
    }
    function chapterEditableNodeText(node) {
      if(node.nodeType===Node.TEXT_NODE)return node.nodeValue;
      if(node.nodeType!==Node.ELEMENT_NODE)return "";
      if(node.tagName==="BR")return "\n";
      let text="";
      for(const child of node.childNodes){
        const isBlock=child.nodeType===Node.ELEMENT_NODE&&["DIV","P"].includes(child.tagName);
        if(isBlock&&text&&!text.endsWith("\n"))text+="\n";
        text+=chapterEditableNodeText(child);
        if(isBlock&&text&&!text.endsWith("\n"))text+="\n";
      }
      return text.replace(/\u200b/g,"");
    }
    function guardChapterPageTrailingWhitespace(editor) {
      if(!/[ \t]$/.test(chapterEditableNodeText(editor)))return;
      const walker=document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);
      let node;
      let lastNode=null;
      while(node=walker.nextNode())lastNode=node;
      if(!lastNode?.nodeValue.endsWith("\u200b"))editor.append(document.createTextNode("\u200b"));
    }
    function restoreChapterPageTrailingWhitespace(editor,expectedText) {
      const currentText=chapterEditableNodeText(editor);
      const missing=expectedText.slice(currentText.length);
      if(expectedText.startsWith(currentText)&&/^[ \t]+$/.test(missing)){
        editor.append(document.createTextNode(missing+"\u200b"));
      }
    }
    function getChapterContentEditableText() {
      const pages=$("#chapter-content-highlight");
      return pages?[...pages.querySelectorAll("[data-chapter-page]")].map(chapterEditableNodeText).join(""):"";
    }
    function chapterContentEditableSelection() {
      const root=$("#chapter-content-highlight");
      const selection=window.getSelection();
      if(!root||!selection||!selection.rangeCount||!root.contains(selection.anchorNode)||!root.contains(selection.focusNode))return null;
      const pointOffset=(node,offset)=>{
        if(node===root){
          let total=0;
          const containers=[...root.querySelectorAll("[data-chapter-page-container]")];
          for(let index=0;index<Math.min(offset,containers.length);index++){
            total+=chapterEditableNodeText(containers[index].querySelector("[data-chapter-page]")).length;
          }
          return total;
        }
        const element=node.nodeType===Node.ELEMENT_NODE?node:node.parentElement;
        const editor=element?.closest("[data-chapter-page]");
        if(!editor)return null;
        const page=chapterPageRanges[Number(editor.dataset.chapterPage)];
        if(!page)return null;
        const range=document.createRange();
        range.selectNodeContents(editor);
        range.setEnd(node,offset);
        return page.start+range.toString().replace(/\u200b/g,"").length;
      };
      const anchor=pointOffset(selection.anchorNode,selection.anchorOffset);
      const focus=pointOffset(selection.focusNode,selection.focusOffset);
      if(!Number.isInteger(anchor)||!Number.isInteger(focus))return null;
      return {start:Math.min(anchor,focus),end:Math.max(anchor,focus)};
    }
    function setChapterContentEditableSelection(start,end,focus=false) {
      const root=$("#chapter-content-highlight");
      if(!root)return;
      const pointAt=(globalOffset,preferPrevious)=>{
        let pageIndex=chapterPageRanges.findIndex((page,index)=>
          preferPrevious?globalOffset<=page.end&&(globalOffset>page.start||index===0):globalOffset<page.end||index===chapterPageRanges.length-1
        );
        if(pageIndex<0)pageIndex=chapterPageRanges.length-1;
        const page=chapterPageRanges[pageIndex];
        const editor=root.querySelector(`[data-chapter-page="${pageIndex}"]`);
        if(!page||!editor)return null;
        const target=Math.max(0,Math.min(page.text.length,globalOffset-page.start));
        const walker=document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);
        if(target===page.text.length&&page.text.endsWith("\n")){
          let lastTextNode=null;
          let currentTextNode;
          while((currentTextNode=walker.nextNode()))lastTextNode=currentTextNode;
          if(lastTextNode?.textContent.endsWith("\u200b"))return {node:lastTextNode,offset:lastTextNode.textContent.length-1};
          walker.currentNode=editor;
        }
        let cursor=0;
        let node;
        while((node=walker.nextNode())){
          const text=node.textContent;
          const visibleText=text.replace(/\u200b/g,"");
          const next=cursor+visibleText.length;
          if(target<=next){
            let offset=0;
            let visibleOffset=cursor;
            while(offset<text.length&&visibleOffset<target){
              if(text[offset]!=="\u200b")visibleOffset++;
              offset++;
            }
            if(target===next&&text.endsWith("\u200b"))offset=text.length-1;
            return {node,offset};
          }
          cursor=next;
        }
        return {node:editor,offset:editor.childNodes.length};
      };
      const collapsed=start===end;
      const startPoint=pointAt(start,false);
      const endPoint=pointAt(end,!collapsed);
      if(!startPoint||!endPoint)return;
      const range=document.createRange();
      range.setStart(startPoint.node,startPoint.offset);
      range.setEnd(endPoint.node,endPoint.offset);
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      if(focus)root.focus({preventScroll:true});
    }
    function chapterPageTextPointAt(editor,target,preferNext=false) {
      const walker=document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);
      let cursor=0;
      let node;
      while(node=walker.nextNode()){
        const text=node.textContent||"";
        const next=cursor+text.replace(/\u200b/g,"").length;
        if(target===cursor&&preferNext){
          let offset=0;
          while(offset<text.length&&text[offset]==="\u200b")offset++;
          return offset<text.length?{node,offset}:null;
        }
        if(target<next||target===next&&!preferNext){
          let offset=0;
          let visibleOffset=cursor;
          while(offset<text.length&&visibleOffset<target){
            if(text[offset]!=="\u200b")visibleOffset++;
            offset++;
          }
          if(target===next&&text.endsWith("\u200b"))offset=text.length-1;
          return {node,offset};
        }
        cursor=next;
      }
      return null;
    }
    function setChapterVisualCaretAffinity(editor,clientX,clientY) {
      const selection=window.getSelection();
      if(!editor||!selection?.isCollapsed||!selection.rangeCount)return;
      const caretRect=selection.getRangeAt(0).getBoundingClientRect();
      if(caretRect.height>0&&clientY>=caretRect.top-2&&clientY<=caretRect.bottom+2&&Math.abs(caretRect.left-clientX)<=48)return;
      const page=chapterPageRanges[Number(editor.dataset.chapterPage)];
      if(!page)return;
      let closest=null;
      let closestScore=Infinity;
      let parts;
      if(typeof Intl.Segmenter==="function"){
        parts=[...new Intl.Segmenter("th",{granularity:"grapheme"}).segment(page.text)];
      }else{
        parts=[];
        let index=0;
        for(const segment of Array.from(page.text)){
          parts.push({index,segment});
          index+=segment.length;
        }
      }
      for(const part of parts){
        if(/^\s+$/.test(part.segment))continue;
        const startPoint=chapterPageTextPointAt(editor,part.index);
        const endPoint=chapterPageTextPointAt(editor,part.index+part.segment.length);
        if(!startPoint||!endPoint)continue;
        const range=document.createRange();
        range.setStart(startPoint.node,startPoint.offset);
        range.setEnd(endPoint.node,endPoint.offset);
        const rect=range.getBoundingClientRect();
        if(!rect.width||!rect.height)continue;
        const verticalDistance=Math.max(rect.top-clientY,0,clientY-rect.bottom);
        if(verticalDistance>2)continue;
        const horizontalDistance=Math.max(rect.left-clientX,0,clientX-rect.right);
        const score=verticalDistance*1000+horizontalDistance;
        if(score<closestScore){
          closest={part,rect,horizontalDistance};
          closestScore=score;
        }
      }
      if(!closest||closest.horizontalDistance>48)return;
      const preferNext=clientX<(closest.rect.left+closest.rect.right)/2;
      const offset=closest.part.index+(preferNext?0:closest.part.segment.length);
      const caretPoint=chapterPageTextPointAt(editor,offset,preferNext);
      if(!caretPoint||caretPoint.node.nodeType!==Node.TEXT_NODE)return;
      let caretNode=caretPoint.node;
      let caretOffset=caretPoint.offset;
      if(caretPoint.offset>0&&caretPoint.offset<caretPoint.node.textContent.length){
        const nextNode=caretNode.splitText(caretOffset);
        caretNode=preferNext?nextNode:caretNode;
        caretOffset=preferNext?0:caretNode.textContent.length;
      }
      const range=document.createRange();
      range.setStart(caretNode,Math.min(caretOffset,caretNode.textContent.length));
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      const globalOffset=page.start+offset;
      chapterFormattingSelection={start:globalOffset,end:globalOffset,pageIndex:0,allPages:false};
      chapterSelectAllActive=false;
      updateChapterFormattingToolbar();
    }
    function moveChapterCaretBeforeTrailingGuard() {
      const selection=window.getSelection();
      const node=selection?.anchorNode;
      if(!selection?.isCollapsed||node?.nodeType!==Node.TEXT_NODE||selection.anchorOffset===0||node.nodeValue[selection.anchorOffset-1]!=="\u200b")return;
      const range=document.createRange();
      range.setStart(node,selection.anchorOffset-1);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    function activeChapterContentPage() {
      const root=$("#chapter-content-highlight");
      const anchor=window.getSelection()?.anchorNode;
      const element=anchor?.nodeType===Node.ELEMENT_NODE?anchor:anchor?.parentElement;
      return element?.closest("[data-chapter-page]")||root?.querySelector("[data-chapter-page]")||null;
    }
    function chapterPageSelection(editor) {
      return chapterContentEditableSelection();
    }
    function normalizeChapterContentFormatting(ranges,textLength) {
      if(!Array.isArray(ranges)||!Number.isInteger(textLength)||textLength<1)return [];
      const normalized=ranges.filter(range=>range&&Number.isInteger(range.start)&&Number.isInteger(range.end))
        .map(range=>{
          const item={start:Math.max(0,Math.min(textLength,range.start)),end:Math.max(0,Math.min(textLength,range.end))};
          if(chapterFontFamilyOptions.has(range.fontFamily))item.fontFamily=range.fontFamily;
          if(isValidChapterFontSizePixels(range.fontSize))item.fontSize=Number(range.fontSize);
          if(range.bold===true)item.bold=true;
          if(range.italic===true)item.italic=true;
          return item;
        })
        .filter(range=>range.end>range.start&&(range.fontFamily||range.fontSize||range.bold||range.italic))
        .sort((left,right)=>left.start-right.start||left.end-right.end);
      const result=[];
      for(const range of normalized){
        const previous=result[result.length-1];
        if(previous&&range.start<previous.end)range.start=previous.end;
        if(range.end<=range.start)continue;
        if(previous&&previous.end===range.start&&previous.fontFamily===range.fontFamily&&previous.fontSize===range.fontSize&&previous.bold===range.bold&&previous.italic===range.italic)previous.end=range.end;
        else result.push(range);
      }
      return result;
    }
    function chapterFormattingMarkup(text,format) {
      const styles=[];
      if(format.fontFamily&&chapterFontFamilyOptions.has(format.fontFamily))styles.push(`font-family:${JSON.stringify(format.fontFamily)},sans-serif`);
      if(isValidChapterFontSizePixels(format.fontSize))styles.push(`font-size:${format.fontSize}px`);
      if(format.bold)styles.push("font-weight:700");
      if(format.italic)styles.push("font-style:italic");
      const content=escapeHTML(text);
      return styles.length?`<span style="${escapeHTML(styles.join(";"))}">${content}</span>`:content;
    }
    function renderChapterFormattedText(text,ranges) {
      const formatting=normalizeChapterContentFormatting(ranges,text.length);
      let html="";
      let cursor=0;
      for(const range of formatting){
        html+=escapeHTML(text.slice(cursor,range.start));
        html+=chapterFormattingMarkup(text.slice(range.start,range.end),range);
        cursor=range.end;
      }
      return html+escapeHTML(text.slice(cursor));
    }
    function chapterClipboardHtml(text,ranges) {
      const content=renderChapterFormattedText(text,ranges)
        .replace(/\t/g,"&#9;")
        .replace(/ {2,}/g,spaces=>"&nbsp;".repeat(spaces.length))
        .replace(/\n/g,"<br>");
      return `<html><head><meta charset="utf-8"></head><body><div style="font-family:&quot;Leelawadee UI&quot;,sans-serif;font-size:12pt;white-space:pre-wrap">${content}</div></body></html>`;
    }
    function chapterClipboardFontFamily(value) {
      if(!value)return null;
      const names=String(value).split(",");
      for(const name of names){
        const candidate=name.trim().replace(/^["']|["']$/g,"");
        const match=[...chapterFontFamilyOptions].find(family=>family.toLocaleLowerCase()===candidate.toLocaleLowerCase());
        if(match)return match;
      }
      return null;
    }
    function chapterClipboardFontSize(value,parentSize=16) {
      const match=String(value||"").trim().match(/^([0-9]+(?:\.[0-9]+)?)(px|pt|em|rem|%)?$/i);
      if(!match)return null;
      const amount=Number(match[1]);
      const unit=(match[2]||"px").toLowerCase();
      const pixels=unit==="pt"?amount*4/3:
        unit==="em"?amount*parentSize:
        unit==="rem"?amount*16:
        unit==="%"?amount*parentSize/100:amount;
      return isValidChapterFontSizePixels(pixels)?pixels:null;
    }
    function parseChapterClipboardHtml(html) {
      const documentCopy=new DOMParser().parseFromString(html,"text/html");
      const text="";
      const ranges=[];
      let output=text;
      const blockTags=new Set(["ADDRESS","ARTICLE","BLOCKQUOTE","DD","DIV","DL","DT","H1","H2","H3","H4","H5","H6","LI","OL","P","PRE","SECTION","TABLE","TBODY","TD","TFOOT","TH","THEAD","TR","UL"]);
      const ignoredTags=new Set(["SCRIPT","STYLE","META","LINK","HEAD","TITLE","XML"]);
      let hasTextBlock=false;
      const addText=(value,format)=>{
        const normalized=value.replace(/\u00a0/g," ");
        if(!normalized)return;
        const start=output.length;
        output+=normalized;
        if(Object.keys(format).length)ranges.push({start,end:output.length,...format});
      };
      const appendNode=(node,inherited={})=>{
        if(node.nodeType===Node.TEXT_NODE){
          const value=node.nodeValue||"";
          const previous=node.previousElementSibling;
          const next=node.nextElementSibling;
          if(!value.trim()&&((previous&&blockTags.has(previous.tagName))||(next&&blockTags.has(next.tagName))||
            previous?.tagName==="BR"||next?.tagName==="BR"))return;
          addText(value,inherited);
          return;
        }
        if(node.nodeType!==Node.ELEMENT_NODE)return;
        const tag=node.tagName.toUpperCase();
        if(ignoredTags.has(tag))return;
        const isBlock=blockTags.has(tag);
        const startsTextBlock=isBlock&&![...node.children].some(child=>blockTags.has(child.tagName.toUpperCase()));
        if(startsTextBlock){
          if(hasTextBlock)addText("\n",inherited);
          hasTextBlock=true;
        }
        const format={...inherited};
        const style=node.style;
        const fontFamily=chapterClipboardFontFamily(style.fontFamily||style.getPropertyValue("mso-bidi-font-family")||style.getPropertyValue("mso-ascii-font-family")||node.getAttribute("face"));
        if(fontFamily)format.fontFamily=fontFamily;
        const fontSize=chapterClipboardFontSize(style.fontSize||style.getPropertyValue("mso-bidi-font-size")||style.getPropertyValue("mso-ascii-font-size"),inherited.fontSize||16);
        if(fontSize)format.fontSize=fontSize;
        else if(tag==="FONT"){
          const legacySizes={1:8,2:10,3:12,4:14,5:18,6:24,7:36};
          const pointSize=legacySizes[node.getAttribute("size")];
          if(pointSize)format.fontSize=chapterFontSizeToPixels(pointSize);
        }
        const weight=style.fontWeight||style.getPropertyValue("mso-bidi-font-weight");
        if(["B","STRONG"].includes(tag)||weight==="bold"||weight==="bolder"||Number.parseInt(weight,10)>=600)format.bold=true;
        else if(weight==="normal"||Number(weight)===400)delete format.bold;
        const fontStyle=style.fontStyle;
        if(["I","EM"].includes(tag)||fontStyle==="italic"||fontStyle==="oblique")format.italic=true;
        else if(fontStyle==="normal")delete format.italic;
        if(tag==="BR"){
          addText("\n",inherited);
          return;
        }
        for(const child of node.childNodes)appendNode(child,format);
      };
      for(const child of documentCopy.body.childNodes)appendNode(child,{});
      return {
        text:output,
        ranges:normalizeChapterContentFormatting(ranges,output.length)
      };
    }
    function applyChapterPastedFormatting(start,end,pastedRanges,textLength) {
      const boundaries=[start,end];
      chapterContentFormatting.forEach(range=>boundaries.push(range.start,range.end));
      pastedRanges.forEach(range=>boundaries.push(start+range.start,start+range.end));
      const points=[...new Set(boundaries)].filter(point=>point>=0&&point<=textLength).sort((left,right)=>left-right);
      const updated=[];
      for(let index=0;index<points.length-1;index++){
        const segmentStart=points[index];
        const segmentEnd=points[index+1];
        if(segmentEnd<=segmentStart)continue;
        const inPaste=segmentStart>=start&&segmentEnd<=end;
        const format=inPaste
          ?pastedRanges.find(range=>start+range.start<=segmentStart&&start+range.end>=segmentEnd)
          :chapterContentFormatting.find(range=>range.start<=segmentStart&&range.end>=segmentEnd);
        if(format){
          const style={...format};
          delete style.start;
          delete style.end;
          updated.push({start:segmentStart,end:segmentEnd,...style});
        }
      }
      chapterContentFormatting=normalizeChapterContentFormatting(updated,textLength);
    }
    function adjustChapterFormattingRangesForEdit(ranges,start,end,insertedLength) {
      const delta=insertedLength-(end-start);
      const adjusted=[];
      const add=(range,rangeStart,rangeEnd)=>{
        if(rangeEnd>rangeStart)adjusted.push({...range,start:rangeStart,end:rangeEnd});
      };
      for(const range of ranges){
        if(start===end&&insertedLength>0&&range.start<start&&range.end===start){
          add(range,range.start,start+insertedLength);
        }else if(range.end<=start){
          add(range,range.start,range.end);
        }else if(range.start>=end){
          add(range,range.start+delta,range.end+delta);
        }else{
          if(range.start<start)add(range,range.start,start);
          if(insertedLength>0&&range.start<=start&&range.end>=end)add(range,start,start+insertedLength);
          if(range.end>end)add(range,Math.max(range.start,end)+delta,range.end+delta);
        }
      }
      return normalizeChapterContentFormatting(adjusted,Number.MAX_SAFE_INTEGER);
    }
    function updateChapterContentFormattingAfterEdit(oldText,newText,edit=null,replacements=null) {
      if(oldText===newText||!chapterContentFormatting.length)return;
      if(Array.isArray(replacements)&&replacements.length){
        for(const replacement of [...replacements].sort((left,right)=>right.start-left.start)){
          chapterContentFormatting=adjustChapterFormattingRangesForEdit(
            chapterContentFormatting,
            replacement.start,
            replacement.end,
            replacement.end-replacement.start+replacement.delta
          );
        }
        chapterContentFormatting=normalizeChapterContentFormatting(chapterContentFormatting,newText.length);
        return;
      }
      let start=edit?.start;
      let end=edit?.end;
      let insertedLength=edit?.insertedLength;
      if(!Number.isInteger(start)||!Number.isInteger(end)||!Number.isInteger(insertedLength)||start<0||end<start||end>oldText.length||insertedLength<0||newText.length!==oldText.length-(end-start)+insertedLength){
        start=0;
        while(start<oldText.length&&start<newText.length&&oldText[start]===newText[start])start++;
        let suffix=0;
        while(suffix<oldText.length-start&&suffix<newText.length-start&&oldText[oldText.length-1-suffix]===newText[newText.length-1-suffix])suffix++;
        end=oldText.length-suffix;
        insertedLength=newText.length-start-suffix;
      }
      chapterContentFormatting=adjustChapterFormattingRangesForEdit(chapterContentFormatting,start,end,insertedLength);
      chapterContentFormatting=normalizeChapterContentFormatting(chapterContentFormatting,newText.length);
    }
    function chapterFormattingStyleCovers(start,end,property) {
      let cursor=start;
      for(const range of chapterContentFormatting){
        if(range.end<=cursor)continue;
        if(range.start>cursor||range[property]!==true)return false;
        cursor=Math.min(end,range.end);
        if(cursor===end)return true;
      }
      return false;
    }
    function recordChapterUndoState(chapter,selectionStart=0,typingEdit=null,insertedLength=0) {
      if(!chapter)return;
      let history=chapterUndoHistory.get(chapter.id);
      if(!history){
        history={undo:[],redo:[]};
        chapterUndoHistory.set(chapter.id,history);
      }
      const now=Date.now();
      const inputType=typingEdit?.inputType;
      const isTextTyping=inputType==="insertText"&&typingEdit.start===typingEdit.end;
      const isCompositionTyping=inputType==="insertCompositionText";
      const isTyping=isTextTyping||isCompositionTyping;
      const continuesTyping=isTyping&&history.lastTyping&&history.lastTyping.inputType===inputType&&now-history.lastTyping.time<=1000&&(isCompositionTyping||history.lastTyping.caret===typingEdit.start);
      if(!continuesTyping){
        history.undo.push({
          content:chapter.content,
          contentFormatting:chapterContentFormatting.map(range=>({...range})),
          selectionStart
        });
        if(history.undo.length>100)history.undo.shift();
      }
      history.lastTyping=isTyping?{time:now,caret:typingEdit.start+insertedLength,inputType}:null;
      history.redo=[];
    }
    function enterChapterWholeDocumentMode(source) {
      if(!source)return;
      source.hidden=false;
      source.classList.add("chapter-content-source-capture");
      chapterWholeDocumentMode=true;
      chapterSelectAllActive=true;
      chapterFormattingSelection={start:0,end:source.value.length,pageIndex:0,allPages:true};
      source.focus({preventScroll:true});
      source.setSelectionRange(0,source.value.length);
      renderChapterSpellingHighlights(source.value);
      updateChapterFormattingToolbar();
    }
    function exitChapterWholeDocumentMode() {
      if(!chapterWholeDocumentMode)return;
      const source=$("#chapter-content");
      const pages=$("#chapter-content-highlight");
      if(!source||!pages)return;
      const selection={start:source.selectionStart,end:source.selectionEnd};
      const selectAll=selection.start===0&&selection.end===source.value.length;
      chapterWholeDocumentMode=false;
      source.hidden=true;
      source.classList.remove("chapter-content-source-capture");
      if(selectAll){
        chapterSelectAllActive=true;
        chapterFormattingSelection={start:0,end:source.value.length,pageIndex:0,allPages:true};
        pages.querySelectorAll("[data-chapter-page]").forEach(editor=>editor.setSelectionRange(0,editor.value.length));
        renderChapterSpellingHighlights(source.value);
        updateChapterFormattingToolbar();
      }else{
        chapterSelectAllActive=false;
        renderChapterPages(source.value,selection.start,selection.end,true);
      }
    }
    function restoreChapterUndoState(chapter,snapshot) {
      if(!chapter||!snapshot)return;
      chapterSelectAllActive=false;
      chapter.content=snapshot.content;
      chapterContentFormatting=normalizeChapterContentFormatting(snapshot.contentFormatting,snapshot.content.length);
      chapter.contentFormatting=chapterContentFormatting.map(range=>({...range}));
      const source=$("#chapter-content");
      if(source)source.value=chapter.content;
      cancelSpellingScan();
      const caret=Math.max(0,Math.min(chapter.content.length,snapshot.selectionStart));
      if(chapterWholeDocumentMode){
        chapterWholeDocumentMode=false;
        source.hidden=true;
        source.classList.remove("chapter-content-source-capture");
        renderChapterPages(chapter.content,caret,caret,true);
      }else renderChapterPages(chapter.content,caret,caret,true);
      $("#chapter-character-count").textContent=`${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
      const listCount=$(`#chapter-list [data-select-chapter="${chapter.id}"] small`);
      if(listCount)listCount.textContent=`${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
      save(0);
    }
    function undoChapterEdit(chapter,redo=false) {
      if(!chapter)return;
      const history=chapterUndoHistory.get(chapter.id);
      const sourceStack=redo?history?.redo:history?.undo;
      const targetStack=redo?history?.undo:history?.redo;
      if(!sourceStack?.length)return;
      history.lastTyping=null;
      targetStack.push({
        content:chapter.content,
        contentFormatting:chapterContentFormatting.map(range=>({...range})),
        selectionStart:chapterFormattingSelection?.start||0
      });
      restoreChapterUndoState(chapter,sourceStack.pop());
    }
    function updateChapterFormattingToolbar() {
      const selection=chapterFormattingSelection;
      const start=selection?.start;
      const end=selection?.end;
      const hasRange=Number.isInteger(start)&&Number.isInteger(end)&&end>start;
      const bold=$("#chapter-format-bold");
      const italic=$("#chapter-format-italic");
      if(bold)bold.setAttribute("aria-pressed",String(hasRange&&chapterFormattingStyleCovers(start,end,"bold")));
      if(italic)italic.setAttribute("aria-pressed",String(hasRange&&chapterFormattingStyleCovers(start,end,"italic")));
      const boundaries=hasRange?[start,end]:[];
      if(hasRange)chapterContentFormatting.forEach(range=>{
        if(range.end>start&&range.start<end)boundaries.push(Math.max(start,range.start),Math.min(end,range.end));
      });
      const points=hasRange?[...new Set(boundaries)].sort((left,right)=>left-right):[];
      const runs=points.slice(0,-1).map((point,index)=>chapterContentFormatting.find(range=>range.start<=point&&range.end>=points[index+1]));
      const font=$("#chapter-font-family");
      if(font){
        const families=hasRange?runs.map(range=>range?.fontFamily||"default"):[];
        font.value=hasRange?(families.every(family=>family===families[0])?families[0]:""):"default";
      }
      const fontSize=$("#chapter-font-size");
      if(fontSize){
        const sizes=hasRange?runs.map(range=>chapterFontSizeToPoints(range?.fontSize??16)):[];
        fontSize.value=hasRange?(sizes.every(size=>size!==null&&size===sizes[0])?String(sizes[0]):""):"12";
      }
      const status=$("#chapter-format-status");
      if(status)status.textContent=hasRange?`เลือก ${ (end-start).toLocaleString("th-TH") } อักขระ`:"ลากเลือกข้อความในหน้าเดียวเพื่อจัดรูปแบบ";
    }
    function rememberChapterFormattingSelection() {
      const selection=chapterContentEditableSelection();
      if(!selection)return;
      const text=$("#chapter-content")?.value||"";
      chapterFormattingSelection={...selection,pageIndex:0,allPages:selection.start===0&&selection.end===text.length};
      chapterSelectAllActive=chapterFormattingSelection.allPages;
      renderChapterSpellingHighlights(text);
      updateChapterFormattingToolbar();
    }
    function rememberChapterWholeDocumentSelection(editor) {
      const start=editor.selectionStart;
      const end=editor.selectionEnd;
      chapterFormattingSelection={
        start,
        end,
        pageIndex:0,
        allPages:start===0&&end===editor.value.length
      };
      chapterSelectAllActive=chapterFormattingSelection.allPages;
      renderChapterSpellingHighlights(editor.value);
      updateChapterFormattingToolbar();
    }
    function restoreChapterFormattingSelection() {
      const selection=chapterFormattingSelection;
      if(!selection)return;
      if(selection.allPages){
        chapterSelectAllActive=true;
        renderChapterSpellingHighlights($("#chapter-content")?.value||"");
        updateChapterFormattingToolbar();
      }
      setChapterContentEditableSelection(selection.start,selection.end,true);
      updateChapterFormattingToolbar();
    }
    function clearChapterFormattingSelection() {
      const source=$("#chapter-content");
      const pages=$("#chapter-content-highlight");
      if(chapterWholeDocumentMode&&source){
        chapterWholeDocumentMode=false;
        source.hidden=true;
        source.classList.remove("chapter-content-source-capture");
      }
      const selection=window.getSelection();
      if(pages&&selection&&pages.contains(selection.anchorNode))selection.removeAllRanges();
      chapterSelectAllActive=false;
      chapterFormattingSelection=null;
      if(source)renderChapterSpellingHighlights(source.value);
      updateChapterFormattingToolbar();
    }
    function applyChapterFormatting(property,value=null) {
      const selection=chapterFormattingSelection;
      const status=$("#chapter-format-status");
      const chapter=data?.chapters.find(item=>item.id===activeChapterId);
      if(!chapter||!selection||selection.end<=selection.start){
        if(status)status.textContent="ลากเลือกข้อความที่ต้องการจัดรูปแบบก่อน";
        updateChapterFormattingToolbar();
        return;
      }
      const start=Math.max(0,Math.min(chapter.content.length,selection.start));
      const end=Math.max(start,Math.min(chapter.content.length,selection.end));
      if(end<=start)return;
      if(property==="bold"||property==="italic")value=chapterFormattingStyleCovers(start,end,property)?null:true;
      else if(property==="fontFamily"&&value!==null&&!chapterFontFamilyOptions.has(value))return;
      else if(property==="fontSize"&&value!==null&&!chapterFontSizeOptions.has(Number(value)))return;
      recordChapterUndoState(chapter,start);
      const boundaries=[start,end];
      chapterContentFormatting.forEach(range=>{
        boundaries.push(range.start,range.end);
      });
      const points=[...new Set(boundaries)].sort((left,right)=>left-right);
      const updated=[];
      for(let index=0;index<points.length-1;index++){
        const segmentStart=points[index];
        const segmentEnd=points[index+1];
        if(segmentEnd<=segmentStart)continue;
        const existing=chapterContentFormatting.find(range=>range.start<=segmentStart&&range.end>=segmentEnd);
        const style={};
        if(existing?.fontFamily)style.fontFamily=existing.fontFamily;
        if(isValidChapterFontSizePixels(existing?.fontSize))style.fontSize=existing.fontSize;
        if(existing?.bold)style.bold=true;
        if(existing?.italic)style.italic=true;
        if(segmentStart>=start&&segmentEnd<=end){
          if(property==="fontFamily"){
            if(value)style.fontFamily=value;
            else delete style.fontFamily;
          }else if(property==="fontSize"){
            if(value!==null)style.fontSize=chapterFontSizeToPixels(value);
            else delete style.fontSize;
          }else if(value)style[property]=true;
          else delete style[property];
        }
        if(Object.keys(style).length)updated.push({start:segmentStart,end:segmentEnd,...style});
      }
      chapterContentFormatting=normalizeChapterContentFormatting(updated,chapter.content.length);
      chapter.contentFormatting=chapterContentFormatting.map(range=>({...range}));
      renderChapterPages(chapter.content,start,end,true);
      save(0);
      restoreChapterFormattingSelection();
      if(status)status.textContent="จัดรูปแบบข้อความแล้ว";
    }
    function renderChapterPages(text,focusStart=null,focusEnd=focusStart,restoreFocus=false,reflowFromPage=0) {
      const pagesElement=$("#chapter-content-highlight");
      if(!pagesElement)return;
      if(reflowFromPage>0){
        const previousPages=chapterPageRanges.slice(0,reflowFromPage);
        const pageStart=previousPages[previousPages.length-1]?.end||0;
        chapterPageRanges=previousPages.concat(pageStart<text.length?splitChapterTextRangeIntoPages(text,pageStart,text.length):[]);
      }else chapterPageRanges=splitChapterContentIntoPages(text);
      pagesElement.innerHTML=chapterPageRanges.map((page,index)=>`
        <div class="chapter-content-page" data-chapter-page-container="${index}">
          <div class="chapter-page-input spelling-editor-input" data-chapter-page="${index}" aria-label="เนื้อหานิยาย หน้า ${index+1}"></div>
        </div>`).join("");
      pagesElement.querySelectorAll("[data-chapter-page]").forEach((editor,index)=>{editor.textContent=chapterPageRanges[index].text;});
      const pageLabel=$("#chapter-page-count");
      if(pageLabel)pageLabel.textContent=`${chapterPageRanges.length.toLocaleString("th-TH")} หน้า`;
      if(restoreFocus&&Number.isInteger(focusStart)){
        chapterFormattingSelection={start:focusStart,end:focusEnd,pageIndex:0,allPages:focusStart===0&&focusEnd===text.length};
      }
      renderChapterSpellingHighlights(text);
      if(restoreFocus&&Number.isInteger(focusStart)){
        setChapterContentEditableSelection(focusStart,focusEnd??focusStart,true);
        updateChapterFormattingToolbar();
      }
    }
    function scheduleChapterPageReflow(pageIndex) {
      chapterPendingReflowFromPage=chapterPageReflowTimer?Math.min(chapterPendingReflowFromPage,pageIndex):pageIndex;
      if(chapterPageReflowTimer)clearTimeout(chapterPageReflowTimer);
      chapterPageReflowTimer=setTimeout(()=>{
        chapterPageReflowTimer=0;
        const source=$("#chapter-content");
        const pages=$("#chapter-content-highlight");
        if(!source||!pages)return;
        const selection=chapterContentEditableSelection();
        const restoreFocus=Boolean(selection&&(document.activeElement===pages||pages.contains(document.activeElement)));
        const start=selection?.start??chapterFormattingSelection?.start??0;
        const end=selection?.end??chapterFormattingSelection?.end??start;
        const reflowFromPage=chapterPendingReflowFromPage;
        chapterPendingReflowFromPage=0;
        renderChapterPages(source.value,start,end,restoreFocus,reflowFromPage);
      },500);
    }
    function resizeChapterContent(textarea) {
      if(!textarea)return;
      const selection=chapterContentEditableSelection();
      renderChapterPages(textarea.value,selection?.start,selection?.end,Boolean(selection));
    }
    function handleChapterPageInput(editor,event=null) {
      const source=$("#chapter-content");
      if(!source)return;
      const pageIndex=Number(editor.dataset.chapterPage);
      const pageStart=chapterPageRanges[pageIndex]?.start||0;
      const selection=chapterContentEditableSelection();
      const focusStart=selection?.start??pageStart;
      const focusEnd=selection?.end??focusStart;
      const chapter=data?.chapters.find(item=>item.id===activeChapterId);
      const pendingEdit=chapterPendingTextEdit;
      const pastedFormatting=chapterPendingPastedFormatting;
      const hadSpellingHighlights=Boolean($("#chapter-content-highlight .spelling-highlight-mark"));
      const hadSelectionHighlights=chapterSelectAllActive;
      const isSimpleInsertion=pendingEdit?.inputType==="insertText"&&pendingEdit.start===pendingEdit.end&&!pendingEdit.replaceAll;
      let expectedPageText=null;
      chapterPendingTextEdit=null;
      chapterPendingPastedFormatting=null;
      const nextContent=isSimpleInsertion&&typeof event?.data==="string"
        ?source.value.slice(0,pendingEdit.start)+event.data+source.value.slice(pendingEdit.end)
        :getChapterContentEditableText();
      if(isSimpleInsertion&&typeof event?.data==="string"){
        const page=chapterPageRanges[pageIndex];
        if(page){
          const localStart=Math.max(0,Math.min(page.text.length,pendingEdit.start-page.start));
          const localEnd=Math.max(localStart,Math.min(page.text.length,pendingEdit.end-page.start));
          expectedPageText=page.text.slice(0,localStart)+event.data+page.text.slice(localEnd);
          restoreChapterPageTrailingWhitespace(editor,expectedPageText);
        }
      }
      const insertedLength=pendingEdit&&typeof event?.data==="string"?event.data.length:
        pendingEdit?nextContent.length-source.value.length+(pendingEdit.end-pendingEdit.start):0;
      if(chapter&&nextContent!==source.value)recordChapterUndoState(chapter,focusStart,pendingEdit,insertedLength);
      if(pendingEdit){
        chapterPendingFormattingEdit={
          ...pendingEdit,
          insertedLength:nextContent.length-source.value.length+(pendingEdit.end-pendingEdit.start)
        };
      }
      source.value=nextContent;
      source.dispatchEvent(new Event("input",{bubbles:true}));
      if(chapter&&pastedFormatting&&pendingEdit){
        const pasteStart=pendingEdit.start;
        applyChapterPastedFormatting(pasteStart,pasteStart+insertedLength,pastedFormatting.ranges,source.value.length);
        chapter.contentFormatting=chapterContentFormatting.map(range=>({...range}));
      }
      chapterSelectAllActive=false;
      chapterFormattingSelection={start:focusStart,end:focusEnd,pageIndex:0,allPages:false};
      if(event?.isComposing){
        updateChapterPageRangesFromEditors();
        return;
      }
      if(isSimpleInsertion){
        guardChapterPageTrailingWhitespace(editor);
        const overflowing=editor.scrollHeight>editor.clientHeight+1;
        if(expectedPageText)restoreChapterPageTrailingWhitespace(editor,expectedPageText);
        updateChapterPageRangesFromEditors();
        if(expectedPageText){
          const expectedCaret=pendingEdit.start+event.data.length;
          chapterFormattingSelection={start:expectedCaret,end:expectedCaret,pageIndex:0,allPages:false};
          setChapterContentEditableSelection(expectedCaret,expectedCaret,true);
        }
        if(hadSpellingHighlights||hadSelectionHighlights)renderChapterSpellingHighlights(source.value);
        if(getChapterContentEditableText()!==source.value){
          const expectedCaret=pendingEdit.start+event.data.length;
          renderChapterPages(source.value,expectedCaret,expectedCaret,true,pageIndex);
          return;
        }
        if(overflowing)editor.closest(".chapter-content-page")?.classList.add("chapter-page-overflowing");
        if(overflowing||hadSpellingHighlights)scheduleChapterPageReflow(pageIndex);
        updateChapterFormattingToolbar();
        return;
      }
      if(chapterPageReflowTimer){
        clearTimeout(chapterPageReflowTimer);
        chapterPageReflowTimer=0;
        chapterPendingReflowFromPage=0;
      }
      let reflowFromPage=pageIndex;
      if(Number.isInteger(pendingEdit?.start)){
        const changedPage=chapterPageRanges.findIndex(page=>pendingEdit.start>=page.start&&pendingEdit.start<=page.end);
        if(changedPage>=0)reflowFromPage=Math.min(reflowFromPage,changedPage);
      }
      renderChapterPages(source.value,focusStart,focusEnd,true,reflowFromPage);
    }
    function setChapterContentAndRender(text,selectionStart,selectionEnd=selectionStart) {
      const source=$("#chapter-content");
      if(!source)return;
      const chapter=data?.chapters.find(item=>item.id===activeChapterId);
      if(chapter&&source.value!==text)recordChapterUndoState(chapter,selectionStart);
      source.value=text;
      source.dispatchEvent(new Event("input",{bubbles:true}));
      renderChapterPages(text,selectionStart,selectionEnd,true);
    }
    function chapterGraphemeBoundary(text,offset,direction) {
      if(typeof Intl.Segmenter==="function"){
        const segmenter=new Intl.Segmenter("th",{granularity:"grapheme"});
        for(const part of segmenter.segment(text)){
          const end=part.index+part.segment.length;
          if(direction<0&&end>=offset)return part.index;
          if(direction>0&&part.index>=offset)return end;
        }
      }else{
        const points=[];
        let cursor=0;
        for(const character of Array.from(text)){points.push({start:cursor,end:cursor+character.length});cursor+=character.length;}
        if(direction<0)return points.find(point=>point.end>=offset)?.start||0;
        return points.find(point=>point.start>=offset)?.end||text.length;
      }
      return direction<0?0:text.length;
    }
    document.addEventListener("keydown",event=>{
      const contentEditor=event.target.closest?.("#chapter-content-highlight");
      const commandKey=event.ctrlKey||event.metaKey;
      const key=event.key.toLowerCase();
      const undoKey=key==="z"||event.code==="KeyZ";
      const redoKey=key==="y"||event.code==="KeyY";
      const historyCommand=commandKey&&(undoKey||redoKey);
      const chapterPageActive=$("#chapters")?.classList.contains("active");
      const textField=event.target.matches?.("input,textarea")&&event.target.id!=="chapter-content";
      const readingView=event.target.closest?.("#chapter-reading-view");
      const modalDialog=event.target.closest?.("dialog[open]");
      const chapter=data?.chapters.find(item=>item.id===activeChapterId);
      if(historyCommand&&chapter&&chapterPageActive&&!textField&&!readingView&&!modalDialog){
        event.preventDefault();
        const redo=redoKey||(undoKey&&event.shiftKey);
        undoChapterEdit(chapter,redo);
        return;
      }
      if(!contentEditor)return;
      const pageEditor=event.target.closest?.("[data-chapter-page]")||activeChapterContentPage();
      if(!pageEditor)return;
      const source=$("#chapter-content");
      if(!source)return;
      if(commandKey&&event.key.toLowerCase()==="a"){
        event.preventDefault();
        const range=document.createRange();
        range.selectNodeContents(contentEditor);
        const selection=window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        chapterFormattingSelection={start:0,end:source.value.length,pageIndex:0,allPages:true};
        chapterSelectAllActive=true;
        renderChapterSpellingHighlights(source.value);
        updateChapterFormattingToolbar();
        return;
      }
      if(event.key==="Tab"&&!event.shiftKey){
        event.preventDefault();
        const selection=window.getSelection();
        const selectedText=chapterContentEditableSelection();
        if(!selection?.rangeCount||!selectedText)return;
        chapterPendingTextEdit={...selectedText,inputType:"insertTab"};
        const range=selection.getRangeAt(0);
        range.deleteContents();
        const indentation=document.createTextNode("\t");
        range.insertNode(indentation);
        range.setStartAfter(indentation);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        pageEditor.dispatchEvent(new Event("input",{bubbles:true}));
        return;
      }
      if(event.key==="Enter"&&!event.isComposing){
        const selection=window.getSelection();
        if(!selection?.rangeCount)return;
        event.preventDefault();
        const selectedText=chapterContentEditableSelection();
        if(!selectedText)return;
        chapterPendingTextEdit={...selectedText,inputType:"insertParagraph"};
        const paragraphStart=source.value.lastIndexOf("\n",selectedText.start-1)+1;
        const indentation=source.value.slice(paragraphStart).match(/^[\t ]*/)?.[0]||"";
        const range=selection.getRangeAt(0);
        range.deleteContents();
        const newline=document.createTextNode(`\n${indentation}`);
        range.insertNode(newline);
        range.setStartAfter(newline);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        pageEditor.dispatchEvent(new Event("input",{bubbles:true}));
        return;
      }
    });
    let chapterResizeFrame=0;
    window.addEventListener("resize",()=>{
      if(chapterResizeFrame)cancelAnimationFrame(chapterResizeFrame);
      chapterResizeFrame=requestAnimationFrame(()=>{
        chapterResizeFrame=0;
        const textarea=$("#chapter-content");
        if(textarea)resizeChapterContent(textarea);
      });
    },{passive:true});
    function openChapterReader() {
      const chapter=data?.chapters.find(item=>item.id===activeChapterId);
      const reader=$("#chapter-reading-view");
      if(!chapter||!reader)return;
      $("#chapter-reader-title").textContent=chapter.title||"เนื้อหานิยาย";
      $("#chapter-reader-content").innerHTML=renderChapterFormattedText(chapter.content||"ตอนนี้ยังไม่มีเนื้อหา",chapter.contentFormatting);
      reader.hidden=false;
      document.body.classList.add("chapter-reading-active");
      $("#chapter-reader-title").focus();
    }
    function closeChapterReader() {
      const reader=$("#chapter-reading-view");
      if(!reader||reader.hidden)return;
      reader.hidden=true;
      document.body.classList.remove("chapter-reading-active");
      $("#open-chapter-reader")?.focus();
    }
    function renderSpellingDictionary() {
      if(!data)return;
      resetSpellingDictionaryForm();
      const entries=data.spellingDictionary.entries;
      $("#spelling-dictionary-count").textContent=`${entries.length} คำ`;
      $("#spelling-dictionary-list").innerHTML=entries.length?entries.map(entry=>`
        <article class="spelling-dictionary-entry">
          <div class="spelling-dictionary-entry-copy"><div class="spelling-dictionary-correct">${escapeHTML(entry.correct)}</div></div>
          <div class="spelling-dictionary-actions"><button type="button" class="button" data-edit-spelling-entry="${escapeHTML(entry.id)}">แก้ไข</button><button type="button" class="button delete-button" data-delete-spelling-entry="${escapeHTML(entry.id)}">ลบ</button></div>
        </article>`).join(""):`<div class="spelling-dictionary-empty">ยังไม่มีคำศัพท์ เพิ่มคำสะกดถูกต้องเพื่อเริ่มตรวจในต้นฉบับ</div>`;
    }
    function resetSpellingDictionaryForm() {
      const form=$("#spelling-dictionary-form");
      form.reset();
      delete form.dataset.entryId;
      $("#spelling-dictionary-form-status").textContent="";
      $("#cancel-spelling-edit").hidden=true;
      $("#save-spelling-entry").textContent="เพิ่มคำศัพท์";
    }
    function getSpellingSegmenters() {
      if(typeof Intl==="undefined"||typeof Intl.Segmenter!=="function")return null;
      if(!spellingWordSegmenter)spellingWordSegmenter=new Intl.Segmenter("th",{granularity:"word"});
      if(!spellingGraphemeSegmenter)spellingGraphemeSegmenter=new Intl.Segmenter("th",{granularity:"grapheme"});
      return {words:spellingWordSegmenter,graphemes:spellingGraphemeSegmenter};
    }
    function createSpellingDictionaryIndex(segmenters) {
      if(spellingDictionaryIndex&&spellingDictionaryIndexNovelId===data?.id)return spellingDictionaryIndex;
      const byLength=new Map();
      const exactWords=new Set();
      const seen=new Set();
      for(const entry of data?.spellingDictionary.entries||[]){
        const word=entry.correct.trim().normalize("NFC");
        const key=word.toLocaleLowerCase("th");
        if(!word||seen.has(key))continue;
        seen.add(key);
        exactWords.add(key);
        const units=[...segmenters.graphemes.segment(key)].map(part=>part.segment);
        if(!units.length||units.length>80)continue;
        const candidates=byLength.get(units.length)||[];
        candidates.push({word,key,units});
        byLength.set(units.length,candidates);
      }
      spellingDictionaryIndex={byLength,exactWords};
      spellingDictionaryIndexNovelId=data?.id||null;
      return spellingDictionaryIndex;
    }
    function spellingEditDistance(left,right,limit) {
      if(Math.abs(left.length-right.length)>limit)return limit+1;
      let previousPrevious=null;
      let previous=Array.from({length:right.length+1},(_,index)=>index);
      for(let row=1;row<=left.length;row++){
        const current=Array(right.length+1).fill(limit+1);
        current[0]=row;
        const firstColumn=Math.max(1,row-limit);
        const lastColumn=Math.min(right.length,row+limit);
        for(let column=firstColumn;column<=lastColumn;column++){
          current[column]=Math.min(
            previous[column]+1,
            current[column-1]+1,
            previous[column-1]+(left[row-1]===right[column-1]?0:1)
          );
          if(previousPrevious&&row>1&&column>1&&left[row-1]===right[column-2]&&left[row-2]===right[column-1]){
            current[column]=Math.min(current[column],previousPrevious[column-2]+1);
          }
        }
        previousPrevious=previous;
        previous=current;
      }
      return previous[right.length];
    }
    function findSpellingSuggestions(token,segmenters,index) {
      const normalized=token.normalize("NFC").toLocaleLowerCase("th");
      const units=[...segmenters.graphemes.segment(normalized)].map(part=>part.segment);
      if(units.length<2||units.length>80)return null;
      const maxPossibleDistance=2;
      let bestDistance=maxPossibleDistance+1;
      let suggestions=[];
      if((index.byLength.get(units.length)||[]).some(candidate=>candidate.key===normalized))return null;
      for(let length=Math.max(1,units.length-maxPossibleDistance);length<=Math.min(80,units.length+maxPossibleDistance);length++){
        for(const candidate of index.byLength.get(length)||[]){
          const maxDistance=Math.max(units.length,candidate.units.length)>=4?2:1;
          const distance=spellingEditDistance(units,candidate.units,maxDistance);
          if(distance>maxDistance)continue;
          if(distance<bestDistance){
            bestDistance=distance;
            suggestions=[candidate.word];
          }else if(distance===bestDistance&&!suggestions.includes(candidate.word)&&suggestions.length<3){
            suggestions.push(candidate.word);
          }
        }
      }
      return suggestions.length?{suggestions,distance:bestDistance}:null;
    }
    function findChapterSpellingTokenMatch(tokenBuffer,segmenters,index) {
      let combined="";
      let best=null;
      let bestConsumedSegments=1;
      for(let groupEnd=0;groupEnd<tokenBuffer.length;groupEnd++){
        const nextPart=tokenBuffer[groupEnd];
        if(!nextPart.isWordLike||nextPart.segment.length>160)break;
        if(groupEnd&&nextPart.index!==tokenBuffer[groupEnd-1].index+tokenBuffer[groupEnd-1].segment.length)break;
        combined+=nextPart.segment;
        if(combined.length>160)break;
        if(index.exactWords.has(combined.normalize("NFC").toLocaleLowerCase("th"))){
          return {best:null,consumedSegments:groupEnd+1};
        }
        let suffix="";
        let containsExactSuffix=false;
        for(let suffixStart=groupEnd;suffixStart>0;suffixStart--){
          suffix=tokenBuffer[suffixStart].segment+suffix;
          if(index.exactWords.has(suffix.normalize("NFC").toLocaleLowerCase("th"))){
            containsExactSuffix=true;
            break;
          }
        }
        if(containsExactSuffix)break;
        const found=findSpellingSuggestions(combined,segmenters,index);
        if(found&&(!best||found.distance<best.distance||found.distance===best.distance&&combined.length>best.word.length)){
          best={word:combined,index:tokenBuffer[0].index,...found};
          bestConsumedSegments=groupEnd+1;
        }
      }
      return {best,consumedSegments:best?bestConsumedSegments:1};
    }
    function renderChapterSpellingAlert(matches,totalOccurrences,text) {
      const alert=$("#chapter-spelling-alert");
      const summary=$("#chapter-spelling-summary");
      if(!alert||!summary)return;
      alert.hidden=!matches.length;
      summary.textContent=matches.length?`พบคำที่อาจสะกดผิด ${totalOccurrences} จุด ใน ${matches.length} รูปคำ · คลิกคำที่ไฮไลต์เพื่อดูคำแนะนำ`:"";
      renderChapterSpellingHighlights(text);
    }
    function renderChapterSpellingHighlights(text) {
      const highlights=$("#chapter-content-highlight");
      if(!highlights)return;
      const previousSelection=chapterContentEditableSelection()||chapterFormattingSelection;
      const restoreFocus=highlights.contains(document.activeElement);
      const ranges=[];
      if(chapterSpellingText===text){
        chapterSpellingResults.forEach((match,resultIndex)=>{
          match.occurrences.forEach((offset,occurrenceIndex)=>ranges.push({start:offset,end:offset+match.word.length,resultIndex,occurrenceIndex}));
        });
      }
      ranges.sort((left,right)=>left.start-right.start||left.end-right.end);
      const mergedRanges=[];
      for(const range of ranges){
        const previous=mergedRanges[mergedRanges.length-1];
        if(previous&&range.start<previous.end){
          previous.end=Math.max(previous.end,range.end);
          previous.occurrences.push(range);
        }else mergedRanges.push({start:range.start,end:range.end,occurrences:[range]});
      }
      const pageEditors=highlights.querySelectorAll("[data-chapter-page]");
      const activeSelection=chapterFormattingSelection;
      const selectionStart=Number.isInteger(activeSelection?.start)?Math.max(0,Math.min(text.length,activeSelection.start)):0;
      const selectionEnd=Number.isInteger(activeSelection?.end)?Math.max(selectionStart,Math.min(text.length,activeSelection.end)):0;
      const hasRangeSelection=selectionEnd>selectionStart;
      const hasFormatting=chapterContentFormatting.length>0||chapterSelectAllActive||hasRangeSelection;
      let selectionNeedsRestore=false;
      highlights.classList.toggle("has-spelling-highlights",mergedRanges.length>0);
      highlights.classList.toggle("has-rich-formatting",hasFormatting);
      pageEditors.forEach((pageEditor,pageIndex)=>{
        const page=chapterPageRanges[pageIndex];
        if(!page)return;
        const pageRanges=mergedRanges.filter(range=>range.end>page.start&&range.start<page.end);
        const pageFormats=chapterContentFormatting.filter(range=>range.end>page.start&&range.start<page.end);
        const boundaries=[page.start,page.end];
        if(hasRangeSelection&&selectionEnd>page.start&&selectionStart<page.end)boundaries.push(Math.max(page.start,selectionStart),Math.min(page.end,selectionEnd));
        pageRanges.forEach(range=>boundaries.push(Math.max(page.start,range.start),Math.min(page.end,range.end)));
        pageFormats.forEach(range=>boundaries.push(Math.max(page.start,range.start),Math.min(page.end,range.end)));
        const points=[...new Set(boundaries)].sort((left,right)=>left-right);
        let html="";
        for(let index=0;index<points.length-1;index++){
          const start=points[index];
          const end=points[index+1];
          if(end<=start)continue;
          let segment=escapeHTML(text.slice(start,end));
          const format=pageFormats.find(range=>range.start<=start&&range.end>=end);
          if(format)segment=chapterFormattingMarkup(text.slice(start,end),format);
          const spelling=pageRanges.find(range=>range.start<=start&&range.end>=end);
          if(spelling){
            const occurrence=spelling.occurrences[0]||null;
            const attributes=occurrence?` data-spelling-result-index="${occurrence.resultIndex}" data-spelling-occurrence-index="${occurrence.occurrenceIndex}"`:"";
            segment=`<mark class="spelling-highlight-mark"${attributes}>${segment}</mark>`;
          }
          if(chapterSelectAllActive||hasRangeSelection&&selectionStart<=start&&selectionEnd>=end)segment=`<mark class="chapter-select-all-mark">${segment}</mark>`;
          html+=segment;
        }
        if(/\s$/.test(page.text))html+="\u200b";
        if(pageEditor.innerHTML!==html){
          pageEditor.innerHTML=html;
          if(previousSelection&&previousSelection.start<=page.end&&previousSelection.end>=page.start)selectionNeedsRestore=true;
        }
        guardChapterPageTrailingWhitespace(pageEditor);
      });
      if(selectionNeedsRestore)setChapterContentEditableSelection(previousSelection.start,previousSelection.end,restoreFocus);
    }
    function getChapterSpellingMatchAtPoint(event) {
      const highlights=$("#chapter-content-highlight");
      if(!highlights)return null;
      const targetMark=event.target?.closest?.(".spelling-highlight-mark[data-spelling-result-index]");
      if(targetMark&&highlights.contains(targetMark)){
        const resultIndex=Number(targetMark.dataset.spellingResultIndex);
        const occurrenceIndex=Number(targetMark.dataset.spellingOccurrenceIndex);
        const match=chapterSpellingResults[resultIndex];
        if(match&&Number.isInteger(occurrenceIndex)&&Number.isInteger(match.occurrences[occurrenceIndex])){
          return {match,resultIndex,occurrenceIndex};
        }
      }
      if(!Number.isFinite(event?.clientX)||!Number.isFinite(event?.clientY))return null;
      for(const mark of highlights.querySelectorAll(".spelling-highlight-mark[data-spelling-result-index]")){
        const resultIndex=Number(mark.dataset.spellingResultIndex);
        const occurrenceIndex=Number(mark.dataset.spellingOccurrenceIndex);
        const match=chapterSpellingResults[resultIndex];
        if(!match||!Number.isInteger(occurrenceIndex)||!Number.isInteger(match.occurrences[occurrenceIndex]))continue;
        for(const rect of mark.getClientRects()){
          if(event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom){
            return {match,resultIndex,occurrenceIndex};
          }
        }
      }
      return null;
    }
    function getChapterSpellingAnchorRect(start,end) {
      const highlights=$("#chapter-content-highlight");
      if(!highlights)return null;
      for(let pageIndex=0;pageIndex<chapterPageRanges.length;pageIndex++){
        const page=chapterPageRanges[pageIndex];
        if(start<page.start||start>=page.end||end>page.end)continue;
        const highlight=highlights.querySelector(`[data-chapter-page="${pageIndex}"]`);
        if(!highlight)return null;
        const walker=document.createTreeWalker(highlight,NodeFilter.SHOW_TEXT);
        const localStart=start-page.start;
        const localEnd=end-page.start;
        let cursor=0;
        let startNode=null;
        let startOffset=0;
        let endNode=null;
        let endOffset=0;
        let node;
        while((node=walker.nextNode())){
          const nodeEnd=cursor+node.textContent.length;
          if(!startNode&&localStart>=cursor&&localStart<nodeEnd){
            startNode=node;
            startOffset=localStart-cursor;
          }
          if(localEnd>cursor&&localEnd<=nodeEnd){
            endNode=node;
            endOffset=localEnd-cursor;
            break;
          }
          cursor=nodeEnd;
        }
        if(!startNode||!endNode)return null;
        const range=document.createRange();
        range.setStart(startNode,startOffset);
        range.setEnd(endNode,endOffset);
        return range.getBoundingClientRect();
      }
      return null;
    }
    function positionChapterSpellingSuggestion(panel,start,end) {
      const anchor=getChapterSpellingAnchorRect(start,end);
      if(!anchor)return;
      window.requestAnimationFrame(()=>{
        if(panel.hidden)return;
        const bounds=panel.getBoundingClientRect();
        const margin=8;
        const left=Math.max(margin,Math.min(anchor.left,window.innerWidth-bounds.width-margin));
        let top=anchor.bottom+margin;
        if(top+bounds.height>window.innerHeight-margin)top=anchor.top-bounds.height-margin;
        top=Math.max(margin,Math.min(top,window.innerHeight-bounds.height-margin));
        panel.style.left=`${left}px`;
        panel.style.top=`${top}px`;
      });
    }
    function showChapterSpellingSuggestionAtCursor(editor,clickEvent=null) {
      const panel=$("#chapter-spelling-selection");
      if(!panel)return;
      const source=$("#chapter-content");
      if(!source||!editor||!chapterSpellingResults.length||source.value!==chapterSpellingText){
        panel.hidden=true;
        panel.replaceChildren();
        return;
      }
      const selection=chapterContentEditableSelection()||chapterFormattingSelection;
      let selected=getChapterSpellingMatchAtPoint(clickEvent);
      if(selection){
        const selectionStart=selection.start;
        const selectionEnd=selection.end;
        for(let resultIndex=0;!selected&&resultIndex<chapterSpellingResults.length;resultIndex++){
          const match=chapterSpellingResults[resultIndex];
          for(let occurrenceIndex=0;occurrenceIndex<match.occurrences.length;occurrenceIndex++){
            const offset=match.occurrences[occurrenceIndex];
            const end=offset+match.word.length;
            const overlaps=selectionStart===selectionEnd?
              selectionStart>=offset&&selectionStart<=end:
              selectionStart<end&&selectionEnd>offset;
            if(overlaps&&(!selected||match.word.length<selected.match.word.length)){
              selected={match,resultIndex,occurrenceIndex};
            }
          }
        }
      }
      if(selected){
        const {match,resultIndex,occurrenceIndex}=selected;
        const options=match.suggestions.map((word,suggestionIndex)=>`
          <div class="chapter-spelling-selection-option">
            <button type="button" class="button primary" data-spelling-result-index="${resultIndex}" data-spelling-suggestion-index="${suggestionIndex}" data-spelling-occurrence-index="${occurrenceIndex}">แทนคำนี้ด้วย “${escapeHTML(word)}”</button>
            <button type="button" class="button" data-spelling-replace-all="${resultIndex}" data-spelling-suggestion-index="${suggestionIndex}">แทนทั้งหมด ${match.occurrences.length} จุด</button>
          </div>`).join("");
        panel.innerHTML=`<div class="chapter-spelling-selection-heading">สงสัยว่า “${escapeHTML(match.word)}” สะกดผิด</div><div class="chapter-spelling-selection-options">${options}</div>`;
        panel.hidden=false;
        positionChapterSpellingSuggestion(panel,match.occurrences[occurrenceIndex],match.occurrences[occurrenceIndex]+match.word.length);
        return;
      }
      panel.hidden=true;
      panel.replaceChildren();
    }
    function cancelSpellingScan(renderHighlights=true) {
      spellingScanGeneration++;
      if(spellingScanTask){
        if(spellingScanTaskIsIdle&&typeof window.cancelIdleCallback==="function")window.cancelIdleCallback(spellingScanTask);
        else window.clearTimeout(spellingScanTask);
      }
      spellingScanTask=0;
      spellingScanTaskIsIdle=false;
      chapterSpellingResults=[];
      chapterSpellingText="";
      const button=$("#check-chapter-spelling");
      if(button){button.disabled=false;button.textContent="ตรวจคำผิด";button.setAttribute("aria-pressed","false");}
      const status=$("#chapter-spelling-status");
      if(status)status.textContent="";
      const alert=$("#chapter-spelling-alert");
      if(alert){alert.hidden=true;$("#chapter-spelling-summary").textContent="";}
      const source=$("#chapter-content");
      if(source&&renderHighlights)renderChapterSpellingHighlights(source.value);
      const selection=$("#chapter-spelling-selection");
      if(selection){selection.hidden=true;selection.replaceChildren();}
    }
    function startChapterSpellingCheck() {
      cancelSpellingScan();
      const textarea=$("#chapter-content");
      const chapter=data?.chapters.find(item=>item.id===activeChapterId);
      const button=$("#check-chapter-spelling");
      const status=$("#chapter-spelling-status");
      if(!textarea||!chapter||!button||!status)return;
      const segmenters=getSpellingSegmenters();
      if(!segmenters){
        status.textContent="เบราว์เซอร์นี้ไม่รองรับการแบ่งคำเพื่อตรวจสะกด";
        return;
      }
      if(!data.spellingDictionary.entries.length){
        status.textContent="เพิ่มคำสะกดถูกต้องในคลังคำศัพท์ก่อน";
        return;
      }
      const index=createSpellingDictionaryIndex(segmenters);
      const generation=spellingScanGeneration;
      const text=textarea.value;
      const chapterId=chapter.id;
      const iterator=segmenters.words.segment(text)[Symbol.iterator]();
      const matchGroups=new Map();
      let totalOccurrences=0;
      const tokenBuffer=[];
      let iteratorFinished=false;
      const maxWordSegments=12;
      button.disabled=false;
      button.textContent="ปิดตรวจคำผิด";
      button.setAttribute("aria-pressed","true");
      status.textContent="กำลังตรวจคำในตอนนี้…";
      const processChunk=deadline=>{
        spellingScanTask=0;
        spellingScanTaskIsIdle=false;
        if(generation!==spellingScanGeneration||activeChapterId!==chapterId||$("#chapter-content")!==textarea)return;
        let finished=false;
        let processed=0;
        while(processed<40&&(processed===0||!deadline||deadline.didTimeout||deadline.timeRemaining()>3)){
          while(tokenBuffer.length<maxWordSegments&&!iteratorFinished){
            const next=iterator.next();
            if(next.done)iteratorFinished=true;
            else tokenBuffer.push(next.value);
          }
          if(!tokenBuffer.length){finished=iteratorFinished;break;}
          processed++;
          const part=tokenBuffer[0];
          if(!part.isWordLike||part.segment.length>160){
            tokenBuffer.shift();
            continue;
          }
          const {best,consumedSegments}=findChapterSpellingTokenMatch(tokenBuffer,segmenters,index);
          if(best){
            totalOccurrences++;
            const existingGroup=matchGroups.get(best.word);
            if(existingGroup){
              existingGroup.occurrences.push(best.index);
              if(best.distance<existingGroup.distance){
                existingGroup.distance=best.distance;
                existingGroup.suggestions=best.suggestions;
              }
            }else matchGroups.set(best.word,{word:best.word,distance:best.distance,suggestions:best.suggestions,occurrences:[best.index]});
          }
          tokenBuffer.splice(0,consumedSegments);
        }
        if(iteratorFinished&&!tokenBuffer.length)finished=true;
        if(!finished){
          if(typeof window.requestIdleCallback==="function"){
            spellingScanTaskIsIdle=true;
            spellingScanTask=window.requestIdleCallback(processChunk,{timeout:200});
          }else spellingScanTask=window.setTimeout(processChunk,20);
          return;
        }
        if(generation!==spellingScanGeneration||activeChapterId!==chapterId||$("#chapter-content")!==textarea)return;
        chapterSpellingResults=[...matchGroups.values()];
        chapterSpellingText=text;
        button.disabled=false;
        button.textContent="ปิดตรวจคำผิด";
        button.setAttribute("aria-pressed","true");
        status.textContent=totalOccurrences?`ตรวจเสร็จแล้ว พบ ${totalOccurrences} จุด จาก ${chapterSpellingResults.length} รูปคำ${chapterSpellingResults.length>20?" (แสดง 20 รูปคำแรก)":""}`:"ตรวจเสร็จแล้ว ไม่พบคำที่ใกล้เคียงกับคำในคลัง";
        renderChapterSpellingAlert(chapterSpellingResults,totalOccurrences,text);
      };
      if(typeof window.requestIdleCallback==="function"){
        spellingScanTaskIsIdle=true;
        spellingScanTask=window.requestIdleCallback(processChunk,{timeout:150});
      }else spellingScanTask=window.setTimeout(processChunk,0);
    }
    function adjustChapterSpellingResultsAfterReplacement(results,replacedRanges) {
      return results.flatMap(match=>{
        const occurrences=[];
        let rangeIndex=0;
        let shift=0;
        for(const offset of match.occurrences){
          const end=offset+match.word.length;
          while(rangeIndex<replacedRanges.length&&replacedRanges[rangeIndex].end<=offset){
            shift+=replacedRanges[rangeIndex].delta;
            rangeIndex++;
          }
          const currentRange=replacedRanges[rangeIndex];
          if(!currentRange||offset>=currentRange.end||end<=currentRange.start)occurrences.push(offset+shift);
        }
        return occurrences.length?[{...match,occurrences}]:[];
      });
    }
    function buildChapterSpellingCorrection(text,word,correction,offsets) {
      if(!word||typeof correction!=="string"||!Array.isArray(offsets)||!offsets.length||offsets.some(offset=>!Number.isInteger(offset)||offset<0))return null;
      const parts=[];
      const replacedRanges=[];
      const orderedOffsets=[...offsets].sort((left,right)=>left-right);
      let cursor=0;
      let firstOffset=null;
      for(const offset of orderedOffsets){
        const end=offset+word.length;
        if(offset<cursor||end>text.length||text.slice(offset,end)!==word)return null;
        parts.push(text.slice(cursor,offset),correction);
        cursor=end;
        replacedRanges.push({start:offset,end,delta:correction.length-word.length});
        if(firstOffset===null)firstOffset=offset;
      }
      parts.push(text.slice(cursor));
      return {text:parts.join(""),replacedRanges,firstOffset};
    }
    function applySpellingCorrection(resultIndex,suggestionIndex,occurrenceIndex=null,replaceAll=false) {
      const match=chapterSpellingResults[resultIndex];
      const correction=match?.suggestions[suggestionIndex];
      const textarea=$("#chapter-content");
      const chapter=data?.chapters.find(item=>item.id===activeChapterId);
      if(!match||!correction||!textarea||!chapter)return;
      const offsets=replaceAll?match.occurrences:[match.occurrences[occurrenceIndex]];
      const replacement=buildChapterSpellingCorrection(textarea.value,match.word,correction,offsets);
      if(!replacement){
        startChapterSpellingCheck();
        return;
      }
      const updatedResults=adjustChapterSpellingResultsAfterReplacement(chapterSpellingResults,replacement.replacedRanges);
      recordChapterUndoState(chapter,replacement.firstOffset);
      chapterPendingFormattingReplacements=replacement.replacedRanges;
      textarea.value=replacement.text;
      textarea.dispatchEvent(new Event("input",{bubbles:true}));
      renderChapterPages(replacement.text,replacement.firstOffset,replacement.firstOffset+correction.length,true);
      chapterSpellingResults=updatedResults;
      chapterSpellingText=textarea.value;
      const totalOccurrences=updatedResults.reduce((total,item)=>total+item.occurrences.length,0);
      const status=$("#chapter-spelling-status");
      const button=$("#check-chapter-spelling");
      if(button){button.disabled=false;button.textContent="ปิดตรวจคำผิด";button.setAttribute("aria-pressed","true");}
      if(status)status.textContent=totalOccurrences?`แทนคำแล้ว · ยังมีคำที่สงสัยอีก ${totalOccurrences} จุด`:"แทนคำแล้ว · ไม่มีคำที่ยังถูกไฮไลต์";
      renderChapterSpellingAlert(updatedResults,totalOccurrences,chapterSpellingText);
    }
    $("#spelling-dictionary-form").addEventListener("submit",event=>{
      event.preventDefault();
      if(!data)return;
      const form=event.currentTarget;
      const correct=$("#spelling-correct-word").value.trim();
      const status=$("#spelling-dictionary-form-status");
      if(!correct){
        status.textContent="กรอกคำที่สะกดถูกต้อง";
        return;
      }
      const editingId=form.dataset.entryId||"";
      const normalized=correct.normalize("NFC").toLocaleLowerCase("th");
      const duplicate=data.spellingDictionary.entries.find(entry=>entry.id!==editingId&&entry.correct.normalize("NFC").toLocaleLowerCase("th")===normalized);
      if(duplicate){
        status.textContent="คำนี้อยู่ในคลังแล้ว";
        return;
      }
      const existing=data.spellingDictionary.entries.find(entry=>entry.id===editingId);
      if(existing){
        existing.correct=correct;
      }else{
        data.spellingDictionary.entries.push({
          id:`spelling-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
          correct
        });
      }
      spellingDictionaryIndex=null;
      spellingDictionaryIndexNovelId=null;
      save();
      renderSpellingDictionary();
    });
    $("#cancel-spelling-edit").addEventListener("click",resetSpellingDictionaryForm);
    $("#spelling-dictionary-list").addEventListener("click",event=>{
      const edit=event.target.closest("[data-edit-spelling-entry]");
      if(edit){
        const entry=data?.spellingDictionary.entries.find(item=>item.id===edit.dataset.editSpellingEntry);
        if(!entry)return;
        const form=$("#spelling-dictionary-form");
        form.dataset.entryId=entry.id;
        $("#spelling-correct-word").value=entry.correct;
        $("#spelling-dictionary-form-status").textContent="";
        $("#cancel-spelling-edit").hidden=false;
        $("#save-spelling-entry").textContent="บันทึกการแก้ไข";
        $("#spelling-correct-word").focus();
        return;
      }
      const remove=event.target.closest("[data-delete-spelling-entry]");
      const entry=data?.spellingDictionary.entries.find(item=>item.id===remove?.dataset.deleteSpellingEntry);
      if(!entry)return;
      requestDeleteConfirmation(`ลบ “${entry.correct}” ออกจากคลังคำศัพท์หรือไม่?`,()=>{
        data.spellingDictionary.entries=data.spellingDictionary.entries.filter(item=>item.id!==entry.id);
        spellingDictionaryIndex=null;
        spellingDictionaryIndexNovelId=null;
        save();
        renderSpellingDictionary();
      },"ลบคำศัพท์?","ลบคำศัพท์");
    });
    function renderPhraseLibrary() {
      if(!data)return;
      phraseSearchCacheQuery=null;
      const categories=data.phraseLibrary.categories;
      if(!categories.some(category=>category.id===activePhraseCategoryId))activePhraseCategoryId=categories[0]?.id||null;
      const activeCategory=categories.find(category=>category.id===activePhraseCategoryId)||null;
      const categorySelect=$("#phrase-category-select");
      categorySelect.innerHTML=categories.length
        ?categories.map(category=>`<option value="${escapeHTML(category.id)}">${escapeHTML(category.name||"หมวดที่ยังไม่มีชื่อ")}</option>`).join("")
        :`<option value="">ยังไม่มีหมวดหมู่</option>`;
      categorySelect.value=activeCategory?.id||"";
      categorySelect.disabled=!activeCategory;
      refreshCustomSelect(categorySelect);
      const categoryOptions=$("#phrase-category-options");
      categoryOptions.hidden=!activeCategory;
      categoryOptions.open=false;
      const categoryLabel=activeCategory?.name||"หมวดที่ยังไม่มีชื่อ";
      const categoryMenuTrigger=$("#phrase-category-menu-trigger");
      categoryMenuTrigger.setAttribute("aria-label",activeCategory?`จัดการหมวด ${categoryLabel}`:"จัดการหมวดสำนวน");
      categoryMenuTrigger.title=activeCategory?`จัดการหมวด ${categoryLabel}`:"จัดการหมวดสำนวน";
      $("#rename-phrase-category").dataset.renamePhraseCategory=activeCategory?.id||"";
      $("#delete-phrase-category").dataset.deletePhraseCategory=activeCategory?.id||"";
      $("#add-phrase-entry").disabled=!activeCategory;
      $("#add-phrase-entry-floating").disabled=!activeCategory;
      renderPhraseLibraryEntries();
    }
    function resizePhraseEntry(textarea) {
      textarea.style.height="auto";
      textarea.style.height=`${Math.max(textarea.scrollHeight,40)}px`;
    }
    function resizePhraseEntries(root=$("#phrase-entry-list")) {
      root.querySelectorAll(".phrase-entry-text").forEach(resizePhraseEntry);
    }
    function cancelPhraseRenderQueue() {
      phraseRenderGeneration++;
      if(!phraseRenderTask)return;
      if(phraseRenderTaskIsIdle&&typeof window.cancelIdleCallback==="function")window.cancelIdleCallback(phraseRenderTask);
      else window.clearTimeout(phraseRenderTask);
      phraseRenderTask=0;
    }
    function schedulePhraseRender(generation) {
      if(phraseRenderTask)return;
      const renderNextBatch=()=>{
        phraseRenderTask=0;
        if(generation!==phraseRenderGeneration)return;
        renderPhraseLibraryEntries(false);
      };
      if(typeof window.requestIdleCallback==="function"){
        phraseRenderTaskIsIdle=true;
        phraseRenderTask=window.requestIdleCallback(renderNextBatch,{timeout:250});
      }else{
        phraseRenderTaskIsIdle=false;
        phraseRenderTask=window.setTimeout(renderNextBatch,50);
      }
    }
    function phraseEntryCardHTML(category,entry,index,showCategory) {
      return `<article class="phrase-entry-card">
        <div class="phrase-entry-heading"><span>${showCategory?`${escapeHTML(category.name||"หมวดที่ยังไม่มีชื่อ")} · `:""}สำนวน ${index+1}</span><input type="text" class="phrase-entry-tags" data-phrase-entry-tags="${escapeHTML(entry.id)}" data-phrase-category="${escapeHTML(category.id)}" maxlength="300" aria-label="แท็กสำนวนที่ ${index+1}" placeholder="แท็ก" value="${escapeHTML((entry.tags||[]).join(", "))}"><button type="button" class="phrase-entry-delete" data-delete-phrase-entry="${escapeHTML(entry.id)}" aria-label="ลบสำนวนที่ ${index+1}">ลบสำนวน</button></div>
        <textarea class="phrase-entry-text" rows="1" data-phrase-entry="${escapeHTML(entry.id)}" data-phrase-category="${escapeHTML(category.id)}" maxlength="4000" aria-label="ข้อความสำนวนที่ ${index+1}" placeholder="พิมพ์สำนวนหรือข้อความที่อยากเก็บไว้เป็นเรฟ">${escapeHTML(entry.text)}</textarea>
      </article>`;
    }
    function phraseEntriesForCurrentView(query,categories,activeCategory) {
      if(query){
        if(phraseSearchCacheQuery!==query){
          phraseSearchCacheQuery=query;
          phraseSearchMatches=categories.flatMap(category=>category.entries.map((entry,index)=>({category,entry,index})).filter(({category,entry})=>
            `${category.name} ${entry.text} ${(entry.tags||[]).join(" ")}`.toLocaleLowerCase().includes(query)
          ));
        }
        return phraseSearchMatches;
      }
      phraseSearchCacheQuery=null;
      return activeCategory?activeCategory.entries.map((entry,index)=>({category:activeCategory,entry,index})):null;
    }
    function renderPhraseLibraryEntries(reset=true) {
      if(!data)return;
      const categories=data.phraseLibrary.categories;
      const query=$("#phrase-search").value.trim().toLocaleLowerCase();
      const activeCategory=categories.find(category=>category.id===activePhraseCategoryId)||null;
      const list=$("#phrase-entry-list");
      const status=$("#phrase-search-status");
      const entries=phraseEntriesForCurrentView(query,categories,activeCategory);
      if(query){
        status.hidden=false;
        status.textContent=`${entries.length} รายการ`;
      }else status.hidden=true;
      if(reset){
        cancelPhraseRenderQueue();
        phraseSearchVisibleCount=0;
        phraseRenderedEntryIds=new Set();
        list.replaceChildren();
      }
      if(!entries){
        if(reset)list.innerHTML=`<div class="phrase-empty-state">เลือกหรือสร้างหมวดหมู่เพื่อดูสำนวนที่บันทึกไว้</div>`;
        return;
      }
      if(!entries.length){
        if(reset)list.innerHTML=query
          ?`<div class="phrase-empty-state">ไม่พบสำนวนที่ตรงกับ “${escapeHTML(query)}”</div>`
          :`<div class="phrase-empty-state">หมวด “${escapeHTML(activeCategory.name||"หมวดที่ยังไม่มีชื่อ")}” ยังไม่มีสำนวน<br>กด “เพิ่มสำนวน” เพื่อเก็บข้อความแรก</div>`;
        return;
      }
      const start=phraseSearchVisibleCount;
      const end=Math.min(start+(reset?40:20),entries.length);
      const batch=entries.slice(start,end).filter(({entry})=>!phraseRenderedEntryIds.has(entry.id));
      if(batch.length){
        const wrapper=document.createElement("div");
        wrapper.innerHTML=batch.map(({category,entry,index})=>phraseEntryCardHTML(category,entry,index,Boolean(query))).join("");
        const cards=[...wrapper.children];
        const fragment=document.createDocumentFragment();
        cards.forEach(card=>fragment.append(card));
        const pending=list.querySelector("[data-phrase-entry-pending]");
        list.insertBefore(fragment,pending||null);
        batch.forEach(({entry})=>phraseRenderedEntryIds.add(entry.id));
        cards.forEach(resizePhraseEntries);
      }
      phraseSearchVisibleCount=end;
      if(end<entries.length)schedulePhraseRender(phraseRenderGeneration);
    }
    const phraseCategoryDialog=$("#phrase-category-dialog");
    const closePhraseCategoryDialog=()=>phraseCategoryDialog.close();
    $("#add-phrase-category").addEventListener("click",()=>{
      $("#phrase-category-form").reset();
      phraseCategoryDialog.dataset.categoryId="";
      $("#phrase-category-dialog-title").textContent="เพิ่มหมวดสำนวน";
      $("#save-phrase-category").textContent="เพิ่มหมวด";
      phraseCategoryDialog.showModal();
      $("#phrase-category-name").focus();
    });
    $("#close-phrase-category-dialog").addEventListener("click",closePhraseCategoryDialog);
    $("#cancel-phrase-category-dialog").addEventListener("click",closePhraseCategoryDialog);
    $("#phrase-category-form").addEventListener("submit",event=>{
      event.preventDefault();
      if(!data)return;
      const name=$("#phrase-category-name").value.trim();
      if(!name)return;
      const categoryId=phraseCategoryDialog.dataset.categoryId;
      const existing=data.phraseLibrary.categories.find(category=>category.id===categoryId);
      if(existing)existing.name=name;
      else{
        const category={id:`phrase-category-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,name,entries:[]};
        data.phraseLibrary.categories.push(category);
        activePhraseCategoryId=category.id;
      }
      $("#phrase-search").value="";
      save();
      closePhraseCategoryDialog();
      renderPhraseLibrary();
    });
    const phraseEntryDialog=$("#phrase-entry-dialog");
    const phraseEntryText=$("#phrase-entry-text");
    const closePhraseEntryDialog=()=>phraseEntryDialog.close();
    const openPhraseEntryDialog=()=>{
      if(!data?.phraseLibrary.categories.some(category=>category.id===activePhraseCategoryId))return;
      $("#phrase-entry-form").reset();
      resizePhraseEntry(phraseEntryText);
      phraseEntryDialog.showModal();
      phraseEntryText.focus();
    };
    $("#add-phrase-entry").addEventListener("click",openPhraseEntryDialog);
    $("#add-phrase-entry-floating").addEventListener("click",openPhraseEntryDialog);
    phraseEntryText.addEventListener("input",()=>resizePhraseEntry(phraseEntryText));
    $("#close-phrase-entry-dialog").addEventListener("click",closePhraseEntryDialog);
    $("#cancel-phrase-entry-dialog").addEventListener("click",closePhraseEntryDialog);
    $("#phrase-entry-form").addEventListener("submit",event=>{
      event.preventDefault();
      if(!data)return;
      const category=data.phraseLibrary.categories.find(item=>item.id===activePhraseCategoryId);
      const text=$("#phrase-entry-text").value;
      const tags=parsePhraseTags($("#phrase-entry-tags").value);
      if(!category||!text.trim())return;
      const wasSearching=Boolean($("#phrase-search").value.trim());
      const entry={id:`phrase-entry-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,text,tags};
      category.entries.push(entry);
      $("#phrase-search").value="";
      phraseSearchCacheQuery=null;
      save();
      closePhraseEntryDialog();
      if(wasSearching)renderPhraseLibrary();
      if(!phraseRenderedEntryIds.has(entry.id)){
        const entryHTML=phraseEntryCardHTML(category,entry,category.entries.length-1,false);
        const wrapper=document.createElement("div");
        wrapper.innerHTML=entryHTML;
        const card=wrapper.firstElementChild;
        card.dataset.phraseEntryPending="";
        $("#phrase-entry-list").querySelector(".phrase-empty-state")?.remove();
        const list=$("#phrase-entry-list");
        const pending=list.querySelector("[data-phrase-entry-pending]");
        list.insertBefore(card,pending||null);
        phraseRenderedEntryIds.add(entry.id);
        resizePhraseEntries(card);
        if(phraseSearchVisibleCount<category.entries.length)schedulePhraseRender(phraseRenderGeneration);
      }
      $(`[data-phrase-entry="${entry.id}"]`)?.focus();
    });
    $("#phrase-category-select").addEventListener("change",event=>{
      const category=data?.phraseLibrary.categories.find(item=>item.id===event.target.value);
      if(!category)return;
      activePhraseCategoryId=category.id;
      $("#phrase-search").value="";
      renderPhraseLibrary();
    });
    $("#phrase-category-control").addEventListener("click",event=>{
      if(!data)return;
      const rename=event.target.closest("[data-rename-phrase-category]");
      if(rename){
        const category=data.phraseLibrary.categories.find(item=>item.id===rename.dataset.renamePhraseCategory);
        if(!category)return;
        rename.closest("details").open=false;
        phraseCategoryDialog.dataset.categoryId=category.id;
        $("#phrase-category-dialog-title").textContent="เปลี่ยนชื่อหมวด";
        $("#save-phrase-category").textContent="บันทึกชื่อ";
        $("#phrase-category-name").value=category.name;
        phraseCategoryDialog.showModal();
        $("#phrase-category-name").focus();
        return;
      }
      const remove=event.target.closest("[data-delete-phrase-category]");
      if(remove){
        const category=data.phraseLibrary.categories.find(item=>item.id===remove.dataset.deletePhraseCategory);
        if(!category)return;
        remove.closest("details").open=false;
        requestDeleteConfirmation(`เมื่อลบหมวด “${category.name||"หมวดที่ยังไม่มีชื่อ"}” สำนวน ${category.entries.length} รายการในหมวดนี้จะถูกลบไปด้วย และไม่สามารถกู้คืนได้`,()=>{
          data.phraseLibrary.categories=data.phraseLibrary.categories.filter(item=>item.id!==category.id);
          if(activePhraseCategoryId===category.id)activePhraseCategoryId=null;
          save();
          renderPhraseLibrary();
        },"ลบหมวดสำนวน?","ลบหมวดและสำนวน");
      }
    });
    let phraseSearchFrame=0;
    $("#phrase-search").addEventListener("input",()=>{
      if(phraseSearchFrame)cancelAnimationFrame(phraseSearchFrame);
      window.clearTimeout(phraseSearchTimer);
      cancelPhraseRenderQueue();
      phraseSearchTimer=window.setTimeout(()=>{
        phraseSearchFrame=requestAnimationFrame(()=>{
          phraseSearchFrame=0;
          renderPhraseLibraryEntries();
        });
      },160);
    });
    $("#phrase-entry-list").addEventListener("input",event=>{
      const tagsInput=event.target.closest("[data-phrase-entry-tags]");
      if(tagsInput){
        const category=data?.phraseLibrary.categories.find(item=>item.id===tagsInput.dataset.phraseCategory);
        const entry=category?.entries.find(item=>item.id===tagsInput.dataset.phraseEntryTags);
        if(!entry)return;
        entry.tags=parsePhraseTags(tagsInput.value);
        phraseSearchCacheQuery=null;
        save(800);
        return;
      }
      const input=event.target.closest("[data-phrase-entry]");
      if(!(input instanceof HTMLTextAreaElement))return;
      resizePhraseEntry(input);
      const category=data?.phraseLibrary.categories.find(item=>item.id===input?.dataset.phraseCategory);
      const entry=category?.entries.find(item=>item.id===input?.dataset.phraseEntry);
      if(!entry)return;
      entry.text=input.value;
      phraseSearchCacheQuery=null;
      save(800);
    });
    $("#phrase-entry-list").addEventListener("change",event=>{
      if(event.target.closest("[data-phrase-entry],[data-phrase-entry-tags]"))save();
    });
    $("#phrase-entry-list").addEventListener("click",event=>{
      const remove=event.target.closest("[data-delete-phrase-entry]");
      const category=data?.phraseLibrary.categories.find(item=>item.entries.some(entry=>entry.id===remove?.dataset.deletePhraseEntry));
      const entry=category?.entries.find(item=>item.id===remove?.dataset.deletePhraseEntry);
      if(!entry)return;
      requestDeleteConfirmation("ลบสำนวนนี้ออกจากคลังหรือไม่?",()=>{
        category.entries=category.entries.filter(item=>item.id!==entry.id);
        save();
        renderPhraseLibrary();
      },"ลบสำนวน?","ลบสำนวน");
    });
    $("#chapter-list").addEventListener("click", event => {
      const button = event.target.closest("[data-select-chapter]");
      if (!button) return;
      activeChapterId = button.dataset.selectChapter;
      renderChapters();
    });
    document.addEventListener("pointerdown",event=>{
      const contentEditor=event.target.closest?.("#chapter-content-highlight");
      if(contentEditor){
        if(event.button!==0||event.shiftKey||!chapterFormattingSelection&&!chapterSelectAllActive)return;
        if(chapterWholeDocumentMode){
          const source=$("#chapter-content");
          chapterWholeDocumentMode=false;
          if(source){
            source.hidden=true;
            source.classList.remove("chapter-content-source-capture");
          }
        }
        const selection=window.getSelection();
        if(selection&&contentEditor.contains(selection.anchorNode))selection.removeAllRanges();
        chapterSelectAllActive=false;
        chapterFormattingSelection=null;
        return;
      }
      if(event.target.closest?.(".chapter-format-controls, #chapter-spelling-selection"))return;
      if(chapterFormattingSelection||chapterSelectAllActive||chapterWholeDocumentMode)clearChapterFormattingSelection();
    },true);
    $("#chapter-editor").addEventListener("beforeinput",event=>{
      const editor=event.target.closest("[data-chapter-page]")||activeChapterContentPage();
      if(!editor)return;
      if(event.inputType==="insertText")moveChapterCaretBeforeTrailingGuard();
      const selection=chapterPageSelection(editor);
      if(!selection)return;
      const source=$("#chapter-content");
      if(chapterSelectAllActive&&chapterFormattingSelection?.allPages&&source){
        chapterPendingTextEdit={start:0,end:source.value.length,replaceAll:true,inputType:event.inputType};
        return;
      }
      if(chapterSelectAllActive){
        chapterSelectAllActive=false;
      }
      if(selection.start===selection.end&&source&&event.inputType==="deleteContentBackward"){
        const start=chapterGraphemeBoundary(source.value,selection.start,-1);
        chapterPendingTextEdit={start,end:selection.start,inputType:event.inputType};
      }else if(selection.start===selection.end&&source&&event.inputType==="deleteContentForward"){
        const end=chapterGraphemeBoundary(source.value,selection.end,1);
        chapterPendingTextEdit={start:selection.end,end,inputType:event.inputType};
      }else chapterPendingTextEdit={...selection,inputType:event.inputType};
    });
    $("#chapter-editor").addEventListener("copy",event=>{
      const editor=event.target.closest("#chapter-content-highlight");
      const source=$("#chapter-content");
      if(!source||!event.clipboardData||!editor&&!chapterSelectAllActive)return;
      const selection=chapterSelectAllActive&&chapterFormattingSelection?.allPages
        ?{start:0,end:source.value.length}
        :chapterContentEditableSelection();
      if(!selection||selection.end<=selection.start)return;
      event.preventDefault();
      const text=source.value.slice(selection.start,selection.end);
      const ranges=chapterContentFormatting.filter(range=>range.end>selection.start&&range.start<selection.end)
        .map(range=>({...range,start:Math.max(selection.start,range.start)-selection.start,end:Math.min(selection.end,range.end)-selection.start}));
      event.clipboardData.setData("text/plain",text);
      event.clipboardData.setData("text/html",chapterClipboardHtml(text,ranges));
    });
    $("#chapter-editor").addEventListener("select",event=>{
      if(event.target.closest("#chapter-content-highlight"))rememberChapterFormattingSelection();
    });
    $("#chapter-editor").addEventListener("keyup",event=>{
      if(event.target.closest("#chapter-content-highlight"))rememberChapterFormattingSelection();
    });
    $("#chapter-editor").addEventListener("mouseup",event=>{
      const pages=event.target.closest("#chapter-content-highlight");
      if(!pages||event.button!==0)return;
      const editor=event.target.closest("[data-chapter-page]");
      const clickX=event.clientX;
      const clickY=event.clientY;
      window.setTimeout(()=>{
        if(!pages.isConnected)return;
        if(chapterContentEditableSelection()){
          rememberChapterFormattingSelection();
          setChapterVisualCaretAffinity(editor,clickX,clickY);
        }
        else clearChapterFormattingSelection();
      },0);
    });
    $("#chapter-editor").addEventListener("paste",event=>{
      const editor=event.target.closest("[data-chapter-page]")||activeChapterContentPage();
      if(!editor||!event.clipboardData)return;
      const selection=chapterContentEditableSelection();
      if(!selection)return;
      const html=event.clipboardData.getData("text/html");
      const parsed=html?parseChapterClipboardHtml(html):null;
      const text=parsed?.text||event.clipboardData.getData("text/plain").replace(/\r\n?/g,"\n");
      event.preventDefault();
      chapterPendingTextEdit={...selection,inputType:"insertFromPaste"};
      chapterPendingPastedFormatting=parsed?.ranges.length?{ranges:parsed.ranges}:null;
      const range=window.getSelection().getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(text));
      range.collapse(false);
      const currentSelection=window.getSelection();
      currentSelection.removeAllRanges();
      currentSelection.addRange(range);
      editor.dispatchEvent(new Event("input",{bubbles:true}));
    });
    $("#chapter-editor").addEventListener("mousedown",event=>{
      if(event.target.closest(".chapter-format-controls"))rememberChapterFormattingSelection();
      if(event.target.closest("[data-chapter-format]"))event.preventDefault();
    });
    $("#chapter-editor").addEventListener("input", event => {
      const pageEditor=event.target.closest("[data-chapter-page]")||
        (event.target.closest("#chapter-content-highlight")&&activeChapterContentPage());
      if(pageEditor){
        handleChapterPageInput(pageEditor,event);
        return;
      }
      const field = event.target.closest("[data-chapter-field]");
      const chapter = data?.chapters.find(item => item.id === activeChapterId);
      if (!field || !chapter) return;
      if(field.dataset.chapterField==="content"){
        if(chapterWholeDocumentMode&&chapter.content!==field.value){
          recordChapterUndoState(chapter,field.selectionStart);
          if(chapterPendingTextEdit&&!chapterPendingFormattingReplacements?.length){
            chapterPendingFormattingEdit={
              ...chapterPendingTextEdit,
              insertedLength:field.value.length-chapter.content.length+(chapterPendingTextEdit.end-chapterPendingTextEdit.start)
            };
          }
        }
        updateChapterContentFormattingAfterEdit(
          chapter.content,
          field.value,
          chapterPendingFormattingEdit,
          chapterPendingFormattingReplacements
        );
        chapterPendingFormattingEdit=null;
        chapterPendingFormattingReplacements=null;
        chapterPendingTextEdit=null;
        chapter.contentFormatting=chapterContentFormatting.map(range=>({...range}));
      }
      chapter[field.dataset.chapterField] = field.value;
      if (field.dataset.chapterField === "title") {
        const listLabel = $(`#chapter-list [data-select-chapter="${chapter.id}"] .chapter-name`);
        if (listLabel) listLabel.textContent = chapter.title || `ตอนที่ ${data.chapters.indexOf(chapter)+1}`;
      } else {
        $("#chapter-character-count").textContent = `${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
        const listButton = $(`#chapter-list [data-select-chapter="${chapter.id}"] small`);
        if (listButton) listButton.textContent = `${chapter.content.length.toLocaleString("th-TH")} อักขระ`;
        cancelSpellingScan(false);
        if(chapterWholeDocumentMode){
          chapterFormattingSelection={start:field.selectionStart,end:field.selectionEnd,pageIndex:0,allPages:field.selectionStart===0&&field.selectionEnd===field.value.length};
          chapterSelectAllActive=chapterFormattingSelection.allPages;
          renderChapterPages(field.value,field.selectionStart,field.selectionEnd,!event.isComposing);
          if(!event.isComposing){
            chapterWholeDocumentMode=false;
            field.hidden=true;
            field.classList.remove("chapter-content-source-capture");
            chapterSelectAllActive=false;
            renderChapterPages(field.value,field.selectionStart,field.selectionEnd,true);
          }
          updateChapterFormattingToolbar();
        }
      }
      save(field.dataset.chapterField==="content"?1000:250);
    });
    $("#chapter-editor").addEventListener("compositionend",event=>{
      const pageEditor=event.target.closest("[data-chapter-page]")||
        (event.target.closest("#chapter-content-highlight")&&activeChapterContentPage());
      if(pageEditor)window.setTimeout(()=>handleChapterPageInput(pageEditor),0);
    });
    $("#chapter-editor").addEventListener("click", event => {
      const formatButton=event.target.closest("[data-chapter-format]");
      if(formatButton){
        applyChapterFormatting(formatButton.dataset.chapterFormat);
        return;
      }
      if(event.target.closest("[data-add-chapter-inline]")){
        addChapter();
        return;
      }
      if(event.target.closest("#open-chapter-reader")){
        if(chapterWholeDocumentMode)exitChapterWholeDocumentMode();
        openChapterReader();
        return;
      }
      if(event.target.closest("#close-chapter-reader")){
        closeChapterReader();
        return;
      }
      if(event.target.closest("#check-chapter-spelling")){
        if(chapterWholeDocumentMode)exitChapterWholeDocumentMode();
        if(event.target.closest("#check-chapter-spelling").getAttribute("aria-pressed")==="true"){
          cancelSpellingScan();
          return;
        }
        startChapterSpellingCheck();
        return;
      }
      const pageEditor=event.target.closest("[data-chapter-page]");
      if(pageEditor){
        showChapterSpellingSuggestionAtCursor(pageEditor,event);
        return;
      }
      if(event.target.matches("#chapter-content")){
        showChapterSpellingSuggestionAtCursor(event.target,event);
        return;
      }
      const replaceAll=event.target.closest("[data-spelling-replace-all]");
      if(replaceAll){
        applySpellingCorrection(Number(replaceAll.dataset.spellingReplaceAll),Number(replaceAll.dataset.spellingSuggestionIndex),null,true);
        return;
      }
      const correction=event.target.closest("[data-spelling-result-index]");
      if(correction){
        applySpellingCorrection(Number(correction.dataset.spellingResultIndex),Number(correction.dataset.spellingSuggestionIndex),Number(correction.dataset.spellingOccurrenceIndex));
        return;
      }
      if(!event.target.closest("#chapter-spelling-selection")){
        const selection=$("#chapter-spelling-selection");
        if(selection){selection.hidden=true;selection.replaceChildren();}
      }
      if (!event.target.closest("#delete-chapter") || !data) return;
      const chapter=data.chapters.find(item=>item.id===activeChapterId);
      if(!chapter)return;
      requestDeleteConfirmation(`ลบ “${chapter.title||"ตอนที่ไม่มีชื่อ"}” และเนื้อหาทั้งหมดในตอนนี้หรือไม่?`,()=>{
        data.chapters = data.chapters.filter(item => item.id !== chapter.id);
        activeChapterId = data.chapters[0]?.id || null;
        save(); renderChapters();
      },"ลบตอนนิยาย?","ลบตอน");
    });
    $("#chapter-editor").addEventListener("focusout",event=>{
      if(event.target.id==="chapter-content"&&chapterWholeDocumentMode){
        window.setTimeout(()=>{
          if(!$("#chapter-editor")?.contains(document.activeElement))exitChapterWholeDocumentMode();
        },0);
        return;
      }
      const editor=event.target.closest("[data-chapter-page]")||
        (event.target.closest("#chapter-content-highlight")&&activeChapterContentPage());
      if(!editor)return;
      window.setTimeout(()=>{
        const pages=$("#chapter-content-highlight");
        const panel=$("#chapter-spelling-selection");
        if(!pages||pages.contains(document.activeElement)||panel&&!panel.hidden&&panel.contains(document.activeElement))return;
        const source=$("#chapter-content");
        if(!source)return;
        const nextPages=splitChapterContentIntoPages(source.value);
        const currentPages=[...pages.querySelectorAll("[data-chapter-page]")];
        if(nextPages.length!==currentPages.length||nextPages.some((page,index)=>page.text!==chapterEditableNodeText(currentPages[index]))){
          renderChapterPages(source.value);
        }
      },0);
    });
    document.addEventListener("pointerdown",event=>{
      if(chapterWholeDocumentMode&&!event.target.closest("#chapter-editor"))exitChapterWholeDocumentMode();
    });
    document.addEventListener("keydown",event=>{
      const reader=$("#chapter-reading-view");
      if(!reader||reader.hidden)return;
      if(event.key==="Escape"){
        closeChapterReader();
        return;
      }
      if(event.key==="Tab"){
        event.preventDefault();
        $("#close-chapter-reader").focus();
      }
    });
    $("#chapter-editor").addEventListener("change",event=>{
      if(event.target.matches("#chapter-font-family")){
        const family=event.target.value;
        if(family)applyChapterFormatting("fontFamily",family==="default"?null:family);
        return;
      }
      if(event.target.matches("#chapter-font-size")){
        const size=Number(event.target.value);
        if(chapterFontSizeOptions.has(size))applyChapterFormatting("fontSize",size);
        return;
      }
      if(event.target.matches("[data-chapter-field='content'],[data-chapter-page]"))save(0);
    });
    function addChapter() {
      if (!data) return;
      const chapter = { id:`chapter-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, title:`ตอนที่ ${data.chapters.length+1}`, content:"" };
      data.chapters.push(chapter);
      activeChapterId = chapter.id;
      save(); renderChapters();
      $("#chapter-title")?.focus();
    }
    $("#add-chapter").addEventListener("click", addChapter);
    const weekdayLabels = ["อา","จ","อ","พ","พฤ","ศ","ส"];
    function renderCalendar() {
      const project = currentCheckinProject();
      const year = calendarMonth.getFullYear(), month = calendarMonth.getMonth();
      $("#calendar-month-label").textContent = new Intl.DateTimeFormat("th-TH", { month:"long", year:"numeric" }).format(calendarMonth);
      const firstWeekday = new Date(year,month,1).getDay();
      const daysInMonth = new Date(year,month+1,0).getDate();
      const daysInPrevious = new Date(year,month,0).getDate();
      const cells = weekdayLabels.map(label => `<div class="calendar-weekday">${label}</div>`);
      for (let index=0; index<42; index++) {
        const dayNumber = index-firstWeekday+1;
        let date, outside = false;
        if (dayNumber < 1) { date = new Date(year,month-1,daysInPrevious+dayNumber); outside = true; }
        else if (dayNumber > daysInMonth) { date = new Date(year,month+1,dayNumber-daysInMonth); outside = true; }
        else date = new Date(year,month,dayNumber);
        const key = localDateKey(date);
        const entry = project?.checkins?.[key];
        const hasEntry = entry && (entry.notes || entry.words || entry.mood || entry.chapterId);
        const today = key === localDateKey(new Date());
        cells.push(`<button type="button" class="calendar-day ${outside ? "outside" : ""} ${key === selectedCheckinDate ? "selected" : ""} ${today ? "today" : ""} ${hasEntry ? "has-entry" : ""}" data-calendar-date="${key}" aria-label="${date.toLocaleDateString("th-TH")}">${date.getDate()}</button>`);
      }
      $("#calendar-grid").innerHTML = cells.join("");
    }
    function renderCheckins() {
      renderCalendar();
      const project = currentCheckinProject();
      $("#checkin-project").innerHTML = workspace.projects.length
        ? workspace.projects.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.title || "นิยายไม่มีชื่อ")}</option>`).join("")
        : `<option value="">ยังไม่มีนิยาย</option>`;
      $("#checkin-project").value = project?.id || "";
      $("#checkin-project").disabled = !project;
      if(project&&!checkinProjectCache.has(project.id)){
        $("#checkin-save-status").textContent="กำลังโหลดบันทึกความคืบหน้า…";
        ["checkin-chapter","checkin-words","checkin-mood","checkin-notes","clear-checkin"].forEach(id=>{ $(`#${id}`).disabled=true; });
        if(!checkinProjectLoads.has(project.id)){
          const projectId=project.id;
          const load=loadCheckinProject(projectId).then(()=>{
            if(checkinProjectId===projectId||(!checkinProjectId&&workspace.projects[0]?.id===projectId))renderCheckins();
          }).catch(error=>{
            console.error("Could not load check-in data:",error);
            if(checkinProjectId===projectId)$("#checkin-save-status").textContent=`โหลดบันทึกไม่สำเร็จ: ${error.message||"กรุณาลองใหม่"}`;
          }).finally(()=>checkinProjectLoads.delete(projectId));
          checkinProjectLoads.set(projectId,load);
        }
        return;
      }
      const entry = project?.checkins?.[selectedCheckinDate] || {};
      $("#checkin-date-label").textContent = new Date(`${selectedCheckinDate}T12:00:00`).toLocaleDateString("th-TH", { weekday:"long", day:"numeric", month:"long", year:"numeric" });
      $("#checkin-chapter").innerHTML = `<option value="">ยังไม่ระบุ</option>${(project?.chapters || []).map((chapter,index) => `<option value="${escapeHTML(chapter.id)}">${escapeHTML(chapter.title || `ตอนที่ ${index+1}`)}</option>`).join("")}`;
      $("#checkin-chapter").value = entry.chapterId || "";
      $("#checkin-words").value = entry.words ?? "";
      $("#checkin-mood").value = entry.mood || "";
      $("#checkin-notes").value = entry.notes || "";
      $("#checkin-save-status").textContent = entry.updatedAt ? `บันทึกล่าสุด ${new Date(entry.updatedAt).toLocaleTimeString("th-TH", { hour:"2-digit", minute:"2-digit" })}` : "ยังไม่มีบันทึกของวันนี้";
      ["checkin-chapter","checkin-words","checkin-mood","checkin-notes","clear-checkin"].forEach(id => { $(`#${id}`).disabled = !project; });
    }
    function updateCheckin(field, value) {
      const project = currentCheckinProject();
      if (!project) return;
      const entry = project.checkins[selectedCheckinDate] || { chapterId:"", words:"", mood:"", notes:"" };
      entry[field] = value;
      entry.updatedAt = new Date().toISOString();
      project.checkins[selectedCheckinDate] = entry;
      $("#checkin-save-status").textContent = "บันทึกแล้ว";
      const day=$("#calendar-grid").querySelector(`[data-calendar-date="${selectedCheckinDate}"]`);
      day?.classList.toggle("has-entry",Boolean(entry.notes||entry.words||entry.mood||entry.chapterId));
      persistProjectSectionChange(project.id,"checkins",{checkins:project.checkins});
    }
    $("#checkin-project").addEventListener("change", event => {
      checkinProjectId = event.target.value || null;
      renderCheckins();
    });
    $("#calendar-grid").addEventListener("click", event => {
      const button = event.target.closest("[data-calendar-date]");
      if (!button) return;
      selectedCheckinDate = button.dataset.calendarDate;
      renderCheckins();
    });
    $("#calendar-prev").addEventListener("click", () => { calendarMonth.setMonth(calendarMonth.getMonth()-1); renderCalendar(); });
    $("#calendar-next").addEventListener("click", () => { calendarMonth.setMonth(calendarMonth.getMonth()+1); renderCalendar(); });
    $("#calendar-today").addEventListener("click", () => {
      const today = new Date(); selectedCheckinDate = localDateKey(today);
      calendarMonth = new Date(today.getFullYear(),today.getMonth(),1); renderCheckins();
    });
    $("#checkin-chapter").addEventListener("change", event => updateCheckin("chapterId", event.target.value));
    $("#checkin-words").addEventListener("input", event => updateCheckin("words", event.target.value));
    $("#checkin-mood").addEventListener("change", event => updateCheckin("mood", event.target.value));
    $("#checkin-notes").addEventListener("input", event => updateCheckin("notes", event.target.value));
    $("#clear-checkin").addEventListener("click", () => {
      const project = currentCheckinProject();
      if (!project || !project.checkins[selectedCheckinDate]) return;
      requestDeleteConfirmation(`ลบบันทึกความคืบหน้าของวันที่ ${selectedCheckinDate} ในนิยาย “${project.title||"นิยายไม่มีชื่อ"}” หรือไม่?`,()=>{
        delete project.checkins[selectedCheckinDate];
        renderCheckins(); persistProjectSectionChange(project.id,"checkins",{checkins:project.checkins});
      },"ลบบันทึกเช็คอิน?","ลบบันทึก");
    });
    function nodeCard(person, index, extraClass = "") {
      const color = person.color || colorFor(index);
      return `<button type="button" class="${extraClass}" data-character="${escapeHTML(person.id)}" style="--node-color:${escapeHTML(color)}">
        <span class="node-top"><span class="node-avatar" style="background:${escapeHTML(color)}">${escapeHTML((person.name || "?").slice(0,1))}</span><span class="node-name">${escapeHTML(person.name)}</span></span>
        <span class="node-role">${escapeHTML(person.role || "ยังไม่ระบุบทบาท")}</span>
        ${person.group ? `<span class="node-group">${escapeHTML(person.group)}</span>` : ""}
      </button>`;
    }
    function currentCharacterMap() {
      return data?.characterMaps.find(map=>map.id===activeMapId) || data?.characterMaps[0] || null;
    }
    function graphLayout() {
      const width=1080,height=700,result={}, people=data.characters;
      const levels=[];
      const visited=new Set();
      const placeBranch=(person,depth)=>{
        if(visited.has(person.id))return;
        visited.add(person.id);
        (levels[depth] ||= []).push(person);
        data.characters.filter(child=>currentCharacterMap().edges.some(edge=>edge.from===person.id && edge.to===child.id)).forEach(child=>placeBranch(child,depth+1));
      };
      const map=currentCharacterMap();
      const targets=new Set(map.edges.map(edge=>edge.to));
      const roots=people.filter(person=>!targets.has(person.id));
      (roots.length?roots:people).forEach(root=>placeBranch(root,0));
      people.filter(person=>!visited.has(person.id)).forEach(person=>placeBranch(person,0));
      levels.forEach((level,depth)=>level.forEach((person,index)=>{
        const saved=map.positions[person.id];
        result[person.id]=saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)
          ? {x:saved.x/100*width,y:saved.y/100*height}
          : {x:width*(index+1)/(level.length+1),y:105+depth*145};
      }));
      return result;
    }
    function visibleCharacters() {
      const group = $("#group-filter").value;
      return data.characters.filter(person => !group || person.group === group);
    }
    function graphEdgeControl(edge,from,to) {
      if(edge.curve&&Number.isFinite(edge.curve.x)&&Number.isFinite(edge.curve.y)) {
        return {x:edge.curve.x/100*1080,y:edge.curve.y/100*700};
      }
      return {x:(from.x+to.x)/2,y:(from.y+to.y)/2};
    }
    function graphClientPoint(event) {
      const svg=$("#graph-lines");
      const matrix=svg?.getScreenCTM();
      if(!svg||!matrix)return null;
      const point=svg.createSVGPoint();
      point.x=event.clientX;
      point.y=event.clientY;
      const local=point.matrixTransform(matrix.inverse());
      return {x:local.x,y:local.y};
    }
    function graphVisibleBounds(paddingX=0,paddingY=0) {
      const board=$("#character-board");
      const width=board?.clientWidth||0,height=board?.clientHeight||0;
      return {
        minX:(paddingX-graphPan.x)/graphZoom,
        maxX:(width-paddingX-graphPan.x)/graphZoom,
        minY:(paddingY-graphPan.y)/graphZoom,
        maxY:(height-paddingY-graphPan.y)/graphZoom
      };
    }
    function graphEdgeCurveInfluence(from,control,to,point) {
      let closestT=.5;
      let closestDistance=Infinity;
      for(let index=0;index<=100;index++){
        const t=index/100,complement=1-t;
        const x=complement*complement*from.x+2*complement*t*control.x+t*t*to.x;
        const y=complement*complement*from.y+2*complement*t*control.y+t*t*to.y;
        const distance=(x-point.x)**2+(y-point.y)**2;
        if(distance<closestDistance){closestDistance=distance;closestT=t;}
      }
      return 2*Math.max(.05,Math.min(.95,closestT))*(1-Math.max(.05,Math.min(.95,closestT)));
    }
    function scheduleGraphEdgeDraw() {
      if(graphEdgeDrawFrame)return;
      graphEdgeDrawFrame=requestAnimationFrame(()=>{
        graphEdgeDrawFrame=0;
        drawGraphEdges(visibleCharacters());
      });
    }
    function drawGraphEdges(visible) {
      if(graphEdgeDrawFrame){
        cancelAnimationFrame(graphEdgeDrawFrame);
        graphEdgeDrawFrame=0;
      }
      const map=currentCharacterMap();
      if(!map)return;
      const allowed = new Set(visible.map(person => person.id));
      const lines=map.edges.filter(edge=>allowed.has(edge.from)&&allowed.has(edge.to)&&graphPositions[edge.from]&&graphPositions[edge.to]).map((edge,index)=>{
        const from=graphPositions[edge.from],to=graphPositions[edge.to];
        const dx=to.x-from.x,dy=to.y-from.y,length=Math.hypot(dx,dy)||1;
        const ux=dx/length,uy=dy/length;
        const sourceOffset=Math.min(82/Math.max(Math.abs(ux),.0001),40/Math.max(Math.abs(uy),.0001),length*.35);
        const targetOffset=Math.min(82/Math.max(Math.abs(ux),.0001),40/Math.max(Math.abs(uy),.0001),length*.35);
        const x1=from.x+ux*sourceOffset,y1=from.y+uy*sourceOffset;
        const x2=to.x-ux*targetOffset,y2=to.y-uy*targetOffset;
        const control=graphEdgeControl(edge,{x:x1,y:y1},{x:x2,y:y2});
        const hasDetails=Boolean(edge.details?.trim());
        const fullDescription=edge.details.trim();
        const curvePath=`M ${x1} ${y1} Q ${control.x} ${control.y} ${x2} ${y2}`;
        const labelId=`graph-edge-label-${index}`;
        const midpointAngle=Math.atan2(y2-y1,x2-x1)*180/Math.PI;
        const tangentLength=Math.hypot(x2-x1,y2-y1)||1;
        let normalX=-(y2-y1)/tangentLength;
        let normalY=(x2-x1)/tangentLength;
        if(normalY>0){normalX=-normalX;normalY=-normalY;}
        const labelOffset=18;
        const labelStart={x:x1+normalX*labelOffset,y:y1+normalY*labelOffset};
        const labelControl={x:control.x+normalX*labelOffset,y:control.y+normalY*labelOffset};
        const labelEnd={x:x2+normalX*labelOffset,y:y2+normalY*labelOffset};
        const labelPath=midpointAngle>90||midpointAngle < -90
          ? `M ${labelEnd.x} ${labelEnd.y} Q ${labelControl.x} ${labelControl.y} ${labelStart.x} ${labelStart.y}`
          : `M ${labelStart.x} ${labelStart.y} Q ${labelControl.x} ${labelControl.y} ${labelEnd.x} ${labelEnd.y}`;
        return `<g data-edge-group="${escapeHTML(edge.id)}">
          <path class="graph-edge" d="${curvePath}" marker-end="url(#edge-arrow)" />
          <path class="graph-edge-flow" pathLength="1000" d="${curvePath}" />
          <path class="graph-edge-hit" data-edge-id="${escapeHTML(edge.id)}" d="${curvePath}" />
          ${hasDetails?`<g class="graph-edge-annotation" aria-label="${escapeHTML(fullDescription)}">
            <path id="${labelId}" d="${labelPath}" fill="none" />
            <text><textPath href="#${labelId}" startOffset="50%">${escapeHTML(fullDescription)}</textPath></text>
          </g>`:""}
        </g>`;
      }).join("");
      const svg = $("#graph-lines");
      if (svg) {
        svg.replaceChildren();
        if(lines)svg.insertAdjacentHTML("beforeend",lines);
      }
    }
    function updateGraphTransform() {
      const world=$("#graph-world");
      if(world)world.style.transform=`translate(${graphPan.x}px,${graphPan.y}px) scale(${graphZoom})`;
      const label=$("#zoom-level");
      if(label)label.textContent=`${Math.round(graphZoom*100)}%`;
    }
    function fitGraphToBoard() {
      const board=$("#character-board");
      const map=currentCharacterMap();
      const visible=visibleCharacters();
      if(!board||!map||!visible.length)return;
      const visibleIds=new Set(visible.map(person=>person.id));
      const points=[];
      visible.forEach(person=>{
        const position=graphPositions[person.id];
        if(position)points.push(
          {x:position.x-82,y:position.y-40},
          {x:position.x+82,y:position.y+40}
        );
      });
      map.edges.forEach(edge=>{
        if(!visibleIds.has(edge.from)||!visibleIds.has(edge.to))return;
        const from=graphPositions[edge.from],to=graphPositions[edge.to];
        if(!from||!to)return;
        const length=Math.hypot(to.x-from.x,to.y-from.y)||1;
        const ux=(to.x-from.x)/length,uy=(to.y-from.y)/length;
        const offset=Math.min(82/Math.max(Math.abs(ux),.0001),40/Math.max(Math.abs(uy),.0001),length*.35);
        const edgeFrom={x:from.x+ux*offset,y:from.y+uy*offset};
        const edgeTo={x:to.x-ux*offset,y:to.y-uy*offset};
        const control=graphEdgeControl(edge,edgeFrom,edgeTo);
        for(let index=0;index<=20;index++){
          const t=index/20,complement=1-t;
          points.push({
            x:complement*complement*edgeFrom.x+2*complement*t*control.x+t*t*edgeTo.x,
            y:complement*complement*edgeFrom.y+2*complement*t*control.y+t*t*edgeTo.y
          });
        }
      });
      if(!points.length)return;
      const padding=30;
      const minX=Math.min(...points.map(point=>point.x))-padding;
      const maxX=Math.max(...points.map(point=>point.x))+padding;
      const minY=Math.min(...points.map(point=>point.y))-padding;
      const maxY=Math.max(...points.map(point=>point.y))+padding;
      const boardWidth=board.clientWidth,boardHeight=board.clientHeight;
      graphZoom=Math.min(2.2,(boardWidth-24)/(maxX-minX),(boardHeight-24)/(maxY-minY));
      graphPan={
        x:(boardWidth-(minX+maxX)*graphZoom)/2,
        y:(boardHeight-(minY+maxY)*graphZoom)/2
      };
      updateGraphTransform();
    }
    function renderCharacters() {
      if (!data) return;
      if(!data.characterMaps.length)data.characterMaps.push(makeCharacterMap());
      if(!data.characterMaps.some(map=>map.id===activeMapId))activeMapId=data.characterMaps[0].id;
      const map=currentCharacterMap();
      $("#diagram-select").innerHTML=data.characterMaps.map((item,index)=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name||`แผนผัง ${index+1}`)}</option>`).join("");
      $("#diagram-select").value=map.id;
      $("#diagram-details").textContent=map.description||"ยังไม่มีรายละเอียดแผนผัง";
      $("#edit-diagram").disabled=!map;
      $("#delete-diagram").disabled=data.characterMaps.length<=1;
      const groups = [...new Set(data.characters.map(person => person.group).filter(Boolean))].sort((a,b) => a.localeCompare(b,"th"));
      const filter = $("#group-filter"), selectedGroup = filter.value;
      filter.innerHTML = `<option value="">ทุกกลุ่ม</option>${groups.map(group => `<option value="${escapeHTML(group)}">${escapeHTML(group)}</option>`).join("")}`;
      filter.value = groups.includes(selectedGroup) ? selectedGroup : "";
      $("#group-legend").innerHTML = groups.map(group => {
        const person = data.characters.find(item => item.group === group);
        return `<span class="group-chip"><span class="group-swatch" style="background:${escapeHTML(person.color || "#c4d2a0")}"></span>${escapeHTML(group)}</span>`;
      }).join("");
      const visible = visibleCharacters();
      graphPositions = graphLayout();
      $("#character-count").textContent = `${visible.length} / ${data.characters.length} ตัวละคร · ${map.edges.length} ความสัมพันธ์`;
      $("#character-board").innerHTML = `<div class="graph-world" id="graph-world">
        <svg class="graph-lines" id="graph-lines" viewBox="0 0 1080 700" aria-label="เส้นความสัมพันธ์">
          <defs><marker id="edge-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L10,4 L0,8 z" fill="#a4b18f"></path></marker></defs>
        </svg>
        ${visible.map(person => {
          const position = graphPositions[person.id];
          return `<div class="graph-node" data-graph-node="${escapeHTML(person.id)}" style="left:${position.x/1080*100}%;top:${position.y/700*100}%">${nodeCard(person,data.characters.indexOf(person),"tree-node")}</div>`;
        }).join("")}
      </div>
      <div class="zoom-controls"><button type="button" id="zoom-out" aria-label="ซูมออก">−</button><span class="zoom-level" id="zoom-level"></span><button type="button" id="zoom-in" aria-label="ซูมเข้า">＋</button><button type="button" id="zoom-reset">พอดี</button></div>
      <div class="graph-hint">ลากเส้นเพื่อดัดโค้ง · ลากพื้นหลังเพื่อเลื่อน</div>`;
      updateGraphTransform();
      drawGraphEdges(visible);
    }
    function characterFieldValues(fieldId) {
      return [...new Set(data.characters.flatMap(person=>
        person.customFields
          .filter(field=>field.fieldId===fieldId)
          .map(field=>field.value.trim())
          .filter(Boolean)
      ))];
    }
    function renderCharacterFieldSuggestions(input) {
      if(!input)return;
      const fieldId=input.dataset.customFieldId;
      const panel=input.closest(".character-custom-entry")?.querySelector(".character-value-suggestions");
      if(!panel||!data)return;
      const query=input.value.trim().toLocaleLowerCase();
      const values=characterFieldValues(fieldId).filter(value=>value.toLocaleLowerCase().includes(query));
      panel.innerHTML=values.map(value=>`<button type="button" class="character-value-suggestion" data-suggestion-value="${escapeHTML(value)}">${escapeHTML(value)}</button>`).join("");
      panel.classList.toggle("open",values.length>0&&document.activeElement===input);
    }
    function openCharacterFieldDialog(characterId) {
      const dialog=$("#character-field-dialog");
      dialog.dataset.characterId=characterId;
      $("#character-field-form").reset();
      dialog.showModal();
      $("#new-character-field-name").focus();
    }
    function centerCharacterNode(characterId) {
      const target=[...$("#character-board").querySelectorAll("[data-graph-node]")].find(node=>node.dataset.graphNode===characterId);
      const board=$("#character-board");
      if(!target){
        pendingCharacterFocusId=null;
        return;
      }
      const position=graphPositions[characterId];
      if(!position){
        pendingCharacterFocusId=null;
        return;
      }
      const boardTop=board.getBoundingClientRect().top+window.scrollY;
      window.scrollTo({top:Math.max(0,boardTop-(window.innerHeight-board.clientHeight)/2),behavior:"auto"});
      const boardRect=board.getBoundingClientRect();
      graphZoom=1.5;
      graphPan.x=window.innerWidth/2-boardRect.left-position.x*graphZoom;
      graphPan.y=window.innerHeight/2-boardRect.top-position.y*graphZoom;
      updateGraphTransform();
      target.classList.add("is-map-target");
      const centeredBoardTop=window.scrollY+boardRect.top-(window.innerHeight-boardRect.height)/2;
      window.scrollTo({top:Math.max(0,centeredBoardTop),behavior:"smooth"});
      window.setTimeout(()=>target.classList.remove("is-map-target"),2200);
      pendingCharacterFocusId=null;
    }
    function pruneCharacterFieldDefinitions() {
      if(!data)return;
      const used=new Set(data.characters.flatMap(person=>person.customFields.map(field=>field.fieldId)));
      data.characterFieldDefinitions=data.characterFieldDefinitions.filter(definition=>used.has(definition.id));
    }
    function deleteCharacterById(id) {
      if(!data||!data.characters.some(person=>person.id===id))return;
      data.characters=data.characters.filter(person=>person.id!==id);
      pruneCharacterFieldDefinitions();
      data.characterMaps.forEach(map=>{
        map.edges=map.edges.filter(edge=>edge.from!==id&&edge.to!==id);
        delete map.positions[id];
      });
      save();
      renderCharacters();
      renderCharacterRecords();
      renderLibrary();
    }
    const deleteCharacterRecordDialog=$("#delete-character-record-dialog");
    const closeDeleteCharacterRecordDialog=()=>deleteCharacterRecordDialog.close();
    $("#close-delete-character-record-dialog").addEventListener("click",closeDeleteCharacterRecordDialog);
    $("#cancel-delete-character-record").addEventListener("click",closeDeleteCharacterRecordDialog);
    $("#confirm-delete-character-record").addEventListener("click",()=>{
      const id=deleteCharacterRecordDialog.dataset.characterId;
      if(data)deleteCharacterById(id);
      closeDeleteCharacterRecordDialog();
    });
    function renderCharacterRecords() {
      if(!data)return;
      const container=$("#character-record-list");
      container.innerHTML=data.characters.length?data.characters.map(person=>`
        <article class="character-record" data-character-record="${escapeHTML(person.id)}">
          <div class="character-record-heading">
            <div class="character-record-name">${escapeHTML(person.name||"ตัวละครไม่มีชื่อ")}</div>
            <div class="character-record-actions">
              <button type="button" class="button" data-focus-character="${escapeHTML(person.id)}">เปิดในแผนผัง&nbsp; ${arrowIcon("up-right")}</button>
              <button type="button" class="button character-record-delete" data-delete-character-record="${escapeHTML(person.id)}">ลบตัวละคร</button>
            </div>
          </div>
          <div class="character-record-fields">
            <div class="character-record-identity-fields">
              <div class="field character-record-name-field"><label>ชื่อ</label><input data-character-record-id="${escapeHTML(person.id)}" data-character-field="name" maxlength="50" value="${escapeHTML(person.name||"")}" placeholder="ชื่อตัวละคร"></div>
              <div class="field character-record-sex-field"><label for="character-sex-${escapeHTML(person.id)}">เพศ</label>
                <div class="character-sex-control">
                  <input id="character-sex-${escapeHTML(person.id)}" data-character-record-id="${escapeHTML(person.id)}" data-character-field="sex" aria-label="เลือกหรือกรอกเพศของ ${escapeHTML(person.name||"ตัวละคร")}" maxlength="50" placeholder="เลือกหรือพิมพ์เพศ" value="${escapeHTML(person.sex||"")}">
                  <button type="button" class="character-sex-toggle" data-toggle-character-sex="${escapeHTML(person.id)}" aria-label="เลือกเพศ" aria-expanded="false">${arrowIcon()}</button>
                  <div class="character-sex-options" role="listbox" aria-label="ตัวเลือกเพศ">
                    <button type="button" role="option" class="character-sex-option" data-character-sex-option="ชาย">ชาย</button>
                    <button type="button" role="option" class="character-sex-option" data-character-sex-option="หญิง">หญิง</button>
                    <button type="button" role="option" class="character-sex-option" data-character-sex-option="กำหนดเอง">กำหนดเอง</button>
                  </div>
                </div>
              </div>
              <div class="field character-record-first-appearance-field"><label>ตอนที่ปรากฏตัวครั้งแรก</label><div class="first-appearance-control">
              <select class="first-appearance-select" data-character-record-id="${escapeHTML(person.id)}" data-character-field="firstAppearanceChapterId" aria-label="เลือกตอนที่ ${escapeHTML(person.name||"ตัวละคร")} ปรากฏตัวครั้งแรก">
                <option value="" ${!person.firstAppearanceChapterId&&!person.firstAppearance?"selected":""}>ยังไม่ได้เลือกตอน</option>
                ${person.firstAppearance&&!projectChapterOptions().some(chapter=>chapter.id===person.firstAppearanceChapterId)?`<option value="__legacy__" selected>${escapeHTML(person.firstAppearance)}</option>`:""}
                ${projectChapterOptions().map((chapter,index)=>`<option value="${escapeHTML(chapter.id)}" ${chapter.id===person.firstAppearanceChapterId?"selected":""}>${escapeHTML(chapter.title||`ตอนที่ ${index+1}`)}</option>`).join("")}
              </select>
              </div></div>
            </div>
            <section class="character-custom-section" aria-label="ข้อมูลเพิ่มเติม">
              <div class="character-custom-heading"><strong>ข้อมูลเพิ่มเติม</strong></div>
              <div class="character-custom-fields">
                ${(person.customFields||[]).map(field=>{
                  const definition=data.characterFieldDefinitions.find(item=>item.id===field.fieldId);
                  if(!definition)return "";
                  return `<div class="character-custom-row" data-character-custom-row="${escapeHTML(field.fieldId)}">
                    <input type="text" class="character-custom-label" data-character-record-id="${escapeHTML(person.id)}" data-custom-field-id="${escapeHTML(field.fieldId)}" data-custom-field-definition-id="${escapeHTML(definition.id)}" data-character-field="custom-label" aria-label="แก้ไขหัวข้อ ${escapeHTML(definition.label)}" value="${escapeHTML(definition.label)}">
                    <div class="character-custom-entry" data-character-custom-entry="${escapeHTML(field.fieldId)}">
                      <input type="text" class="character-custom-value" data-character-record-id="${escapeHTML(person.id)}" data-custom-field-id="${escapeHTML(field.fieldId)}" data-character-field="custom-value" aria-label="${escapeHTML(definition.label)}" placeholder="กรอกข้อมูล" autocomplete="off" value="${escapeHTML(field.value||"")}">
                      <div class="character-value-suggestions" role="listbox" aria-label="ค่าที่เคยกรอก"></div>
                    </div>
                    <button type="button" class="character-custom-remove" data-remove-character-field="${escapeHTML(field.fieldId)}" data-character-id="${escapeHTML(person.id)}" aria-label="นำหัวข้อนี้ออกจากตัวละคร">×</button>
                  </div>`;
                }).join("")}
              </div>
              <div class="character-custom-add">
                <select class="character-custom-select" data-add-character-field="${escapeHTML(person.id)}" aria-label="เลือกหัวข้อข้อมูลเพิ่มเติม">
                  <option value="">หัวข้อเพิ่มเติม</option>
                  <option value="__create__">＋ สร้างหัวข้อใหม่…</option>
                  ${data.characterFieldDefinitions.filter(definition=>!(person.customFields||[]).some(field=>field.fieldId===definition.id)).map(definition=>`<option value="${escapeHTML(definition.id)}">${escapeHTML(definition.label)}</option>`).join("")}
                </select>
              </div>
            </section>
          </div>
        </article>`).join(""):`<div class="character-record-empty">ยังไม่มีข้อมูลตัวละคร · เพิ่มตัวละครเพื่อเริ่มบันทึกข้อมูลได้เลย</div>`;
    }
    $("#group-filter").addEventListener("change",()=>{renderCharacters();fitGraphToBoard();});
    $("#diagram-select").addEventListener("change",event=>{
      activeMapId=event.target.value;connectFromId=null;
      $("#connect-characters").classList.remove("active");renderCharacters();fitGraphToBoard();
    });
    $("#character-board").addEventListener("pointerdown", event => {
      if(event.pointerType==="touch"&&data){
        graphTouchPointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
        if(graphPinch)return;
        if(graphTouchPointers.size===2){
          event.preventDefault();
          if(graphEdgeDrag){
            const edge=currentCharacterMap()?.edges.find(item=>item.id===graphEdgeDrag.id);
            if(edge)edge.curve=graphEdgeDrag.originalCurve;
            drawGraphEdges(visibleCharacters());
          }
          if(graphDrag){
            [...$("#character-board").querySelectorAll("[data-graph-node]")].find(item=>item.dataset.graphNode===graphDrag.id)?.classList.remove("dragging");
          }
          graphEdgeDrag=null;
          graphDrag=null;
          graphPanDrag=null;
          const [first,second]=[...graphTouchPointers.values()];
          const rect=$("#character-board").getBoundingClientRect();
          const centerX=(first.x+second.x)/2-rect.left;
          const centerY=(first.y+second.y)/2-rect.top;
          graphPinch={
            pointerIds:[...graphTouchPointers.keys()],
            startDistance:Math.max(1,Math.hypot(second.x-first.x,second.y-first.y)),
            startZoom:graphZoom,
            worldX:(centerX-graphPan.x)/graphZoom,
            worldY:(centerY-graphPan.y)/graphZoom
          };
          return;
        }
      }
      const node = event.target.closest("[data-graph-node]");
      if (!data || connectFromId) return;
      const edgePath=event.target.closest(".graph-edge-hit");
      if(edgePath){
        const map=currentCharacterMap();
        const edge=map?.edges.find(item=>item.id===edgePath.dataset.edgeId);
        const point=graphClientPoint(event);
        if(!edge||!point)return;
        const endpoints=[graphPositions[edge.from],graphPositions[edge.to]];
        if(endpoints.some(item=>!item))return;
        const length=Math.hypot(endpoints[1].x-endpoints[0].x,endpoints[1].y-endpoints[0].y)||1;
        const ux=(endpoints[1].x-endpoints[0].x)/length;
        const uy=(endpoints[1].y-endpoints[0].y)/length;
        const offset=Math.min(82/Math.max(Math.abs(ux),.0001),40/Math.max(Math.abs(uy),.0001),length*.35);
        const from={x:endpoints[0].x+ux*offset,y:endpoints[0].y+uy*offset};
        const to={x:endpoints[1].x-ux*offset,y:endpoints[1].y-uy*offset};
        const control=graphEdgeControl(edge,from,to);
        const influence=graphEdgeCurveInfluence(from,control,to,point);
        event.preventDefault();
        graphEdgeDrag={
          id:edge.id,
          mode:"edge",
          startX:event.clientX,
          startY:event.clientY,
          pointerX:point.x,
          pointerY:point.y,
          x:control.x,
          y:control.y,
          influence,
          originalCurve:edge.curve?{...edge.curve}:null,
          moved:false
        };
        return;
      }
      if(!node) {
        if(event.target.closest("[data-edge-id]"))return;
        event.preventDefault();
        graphPanDrag={x:event.clientX,y:event.clientY,panX:graphPan.x,panY:graphPan.y,moved:false};
        return;
      }
      const point = graphPositions[node.dataset.graphNode];
      graphDrag = { id:node.dataset.graphNode, startX:event.clientX, startY:event.clientY, x:point.x, y:point.y, moved:false };
    });
    window.addEventListener("pointermove", event => {
      if(graphPinch&&graphPinch.pointerIds.includes(event.pointerId)){
        graphTouchPointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
        const [firstId,secondId]=graphPinch.pointerIds;
        const first=graphTouchPointers.get(firstId),second=graphTouchPointers.get(secondId);
        if(!first||!second)return;
        const rect=$("#character-board").getBoundingClientRect();
        const centerX=(first.x+second.x)/2-rect.left;
        const centerY=(first.y+second.y)/2-rect.top;
        graphZoom=Math.max(.35,Math.min(2.2,graphPinch.startZoom*Math.hypot(second.x-first.x,second.y-first.y)/graphPinch.startDistance));
        graphPan={x:centerX-graphPinch.worldX*graphZoom,y:centerY-graphPinch.worldY*graphZoom};
        event.preventDefault();
        updateGraphTransform();
        return;
      }
      if(graphTouchPointers.has(event.pointerId))graphTouchPointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if(graphEdgeDrag){
        if(!graphEdgeDrag.moved&&Math.hypot(event.clientX-graphEdgeDrag.startX,event.clientY-graphEdgeDrag.startY)<3)return;
        if(!data){graphEdgeDrag=null;return;}
        graphEdgeDrag.moved=true;
        event.preventDefault();
        const point=graphClientPoint(event);
        if(!point)return;
        const bounds=graphVisibleBounds(8,8);
        const x=Math.max(bounds.minX,Math.min(bounds.maxX,graphEdgeDrag.x+(point.x-graphEdgeDrag.pointerX)/graphEdgeDrag.influence));
        const y=Math.max(bounds.minY,Math.min(bounds.maxY,graphEdgeDrag.y+(point.y-graphEdgeDrag.pointerY)/graphEdgeDrag.influence));
        const edge=currentCharacterMap()?.edges.find(item=>item.id===graphEdgeDrag.id);
        if(edge)edge.curve={x:x/1080*100,y:y/700*100};
        scheduleGraphEdgeDraw();
        return;
      }
      if(graphPanDrag){
        if(graphPanDrag.pointerId!==undefined&&graphPanDrag.pointerId!==event.pointerId)return;
        const dx=event.clientX-graphPanDrag.x,dy=event.clientY-graphPanDrag.y;
        graphPanDrag.moved ||= Math.hypot(dx,dy)>3;
        if(graphPanDrag.moved)event.preventDefault();
        graphPan={x:graphPanDrag.panX+dx,y:graphPanDrag.panY+dy};updateGraphTransform();return;
      }
      if (!graphDrag) return;
      if (!graphDrag.moved && Math.hypot(event.clientX-graphDrag.startX, event.clientY-graphDrag.startY) < 4) return;
      if (!data) { graphDrag=null; return; }
      if (!graphDrag.moved) {
        graphDrag.moved=true;
      }
      event.preventDefault();
      const draggedNode=[...$("#character-board").querySelectorAll("[data-graph-node]")].find(item=>item.dataset.graphNode===graphDrag.id);
      if(!draggedNode)return;
      const bounds=graphVisibleBounds(draggedNode.offsetWidth*graphZoom/2,draggedNode.offsetHeight*graphZoom/2);
      const x=Math.max(bounds.minX,Math.min(bounds.maxX,graphDrag.x+(event.clientX-graphDrag.startX)/graphZoom));
      const y=Math.max(bounds.minY,Math.min(bounds.maxY,graphDrag.y+(event.clientY-graphDrag.startY)/graphZoom));
      graphPositions[graphDrag.id]={x,y};
      draggedNode.style.left=`${x/1080*100}%`;
      draggedNode.style.top=`${y/700*100}%`;
      draggedNode.classList.add("dragging");
      scheduleGraphEdgeDraw();
    });
    window.addEventListener("pointerup", event => {
      graphTouchPointers.delete(event.pointerId);
      if(graphPinch&&graphPinch.pointerIds.includes(event.pointerId)){
        const pinchPointerIds=graphPinch.pointerIds;
        graphPinch=null;
        graphPanDrag=null;
        const remainingId=pinchPointerIds.find(pointerId=>graphTouchPointers.has(pointerId));
        if(remainingId){
          const point=graphTouchPointers.get(remainingId);
          graphPanDrag={x:point.x,y:point.y,panX:graphPan.x,panY:graphPan.y,moved:false,pointerId:remainingId};
        }
        ignoreNextGraphClick=true;
        window.setTimeout(()=>{ignoreNextGraphClick=false;},100);
        return;
      }
      if(graphEdgeDrag){
        const drag=graphEdgeDrag;
        graphEdgeDrag=null;
        if(drag.moved&&data){
          ignoreNextGraphClick=true;
          window.setTimeout(()=>{ignoreNextGraphClick=false;},100);
          save();
        }
        return;
      }
      graphPanDrag=null;
      if (!graphDrag) return;
      const drag=graphDrag;
      graphDrag=null;
      const draggedNode=[...$("#character-board").querySelectorAll("[data-graph-node]")].find(item=>item.dataset.graphNode===drag.id);
      draggedNode?.classList.remove("dragging");
      if (drag.moved && data) {
        ignoreNextGraphClick=true;
        window.setTimeout(()=>{ignoreNextGraphClick=false;},100);
        const position=graphPositions[drag.id];
        const map=currentCharacterMap();
        if (map && position) map.positions[drag.id]={x:position.x/1080*100,y:position.y/700*100};
        save();
      }
      if(drag.moved)window.setTimeout(()=>{graphDrag=null;},0);
    });
    window.addEventListener("pointercancel", event => {
      graphTouchPointers.delete(event.pointerId);
      if(graphPinch&&graphPinch.pointerIds.includes(event.pointerId)){
        graphPinch=null;
        graphPanDrag=null;
        graphDrag=null;
        graphEdgeDrag=null;
        ignoreNextGraphClick=true;
        window.setTimeout(()=>{ignoreNextGraphClick=false;},100);
        return;
      }
      if(graphEdgeDrag){
        const drag=graphEdgeDrag;
        graphEdgeDrag=null;
        const edge=currentCharacterMap()?.edges.find(item=>item.id===drag.id);
        if(edge)edge.curve=drag.originalCurve;
        drawGraphEdges(visibleCharacters());
        return;
      }
      graphPanDrag=null;
      if (!graphDrag) return;
      const node=[...$("#character-board").querySelectorAll("[data-graph-node]")].find(item=>item.dataset.graphNode===graphDrag.id);
      node?.classList.remove("dragging");
      graphDrag=null;
    });
    $("#character-board").addEventListener("click",event=>{
      if(ignoreNextGraphClick)return;
      const edge=event.target.closest("[data-edge-id]");
      if(edge){openEdge(edge.dataset.edgeId);return;}
      const node=event.target.closest("[data-character]");
      if(!node||!data)return;
      const id=node.dataset.character;
      if($("#connect-characters").classList.contains("active")){
        if(!connectFromId){
          connectFromId=id;
          node.closest("[data-graph-node]")?.classList.add("connect-selected");
          $("#character-count").textContent="เลือกตัวละครปลายทางเพื่อกำหนดทิศทางลูกศร";
          return;
        }
        if(connectFromId===id){connectFromId=null;$("#connect-characters").classList.remove("active");$("#character-count").textContent=`${visibleCharacters().length} / ${data.characters.length} ตัวละคร · เลือกต้นทางและปลายทาง`;renderCharacters();return;}
        const map=currentCharacterMap();
        const existing=map.edges.find(edge=>edge.from===connectFromId&&edge.to===id);
        if(existing){connectFromId=null;$("#connect-characters").classList.remove("active");$("#character-board").querySelectorAll(".connect-selected").forEach(item=>item.classList.remove("connect-selected"));openEdge(existing.id);return;}
        const edge={id:`edge-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,from:connectFromId,to:id,label:"",details:""};
        map.edges.push(edge);connectFromId=null;$("#connect-characters").classList.remove("active");save();renderCharacters();openEdge(edge.id);return;
      }
      openCharacter(id);
    });
    $("#character-board").addEventListener("wheel",event=>{
      event.preventDefault();
      const rect=$("#character-board").getBoundingClientRect();
      const px=event.clientX-rect.left,py=event.clientY-rect.top;
      const next=Math.max(.35,Math.min(2.2,graphZoom*(event.deltaY<0?1.12:.89)));
      const ratio=next/graphZoom;
      graphPan={x:px-(px-graphPan.x)*ratio,y:py-(py-graphPan.y)*ratio};graphZoom=next;updateGraphTransform();
    },{passive:false});
    function setZoom(next,anchor=null){
      const bounded=Math.max(.35,Math.min(2.2,next));
      if(anchor){
        const ratio=bounded/graphZoom;
        graphPan={x:anchor.x-(anchor.x-graphPan.x)*ratio,y:anchor.y-(anchor.y-graphPan.y)*ratio};
      }
      graphZoom=bounded;updateGraphTransform();
    }
    $("#character-board").addEventListener("click",event=>{
      if(event.target.closest("#zoom-in"))setZoom(graphZoom*1.2);
      if(event.target.closest("#zoom-out"))setZoom(graphZoom/1.2);
      if(event.target.closest("#zoom-reset"))fitGraphToBoard();
    });
    window.addEventListener("resize",()=>{
      if($("#characters").classList.contains("active"))fitGraphToBoard();
    });
    $("#connect-characters").addEventListener("click",()=>{
      $("#connect-characters").classList.toggle("active");
      connectFromId=null;
      $("#character-board").querySelectorAll(".connect-selected").forEach(node=>node.classList.remove("connect-selected"));
      $("#character-count").textContent=$("#connect-characters").classList.contains("active")
        ? "เลือกตัวละครต้นทาง แล้วเลือกตัวละครปลายทางเพื่อสร้างลูกศร"
        : `${visibleCharacters().length} / ${data.characters.length} ตัวละคร · ${currentCharacterMap().edges.length} ความสัมพันธ์`;
    });
    $("#add-diagram").addEventListener("click",()=>openDiagram());
    $("#edit-diagram").addEventListener("click",()=>openDiagram(currentCharacterMap()?.id));
    $("#delete-diagram").addEventListener("click",()=>{
      if(!data||data.characterMaps.length<=1)return;
      const map=currentCharacterMap();
      if(!map)return;
      requestDeleteConfirmation(`ลบแผนผัง “${map.name||"แผนผังไม่มีชื่อ"}” และความสัมพันธ์ในแผนผังนี้หรือไม่? ตัวละครจะยังอยู่ในนิยาย`,()=>{
        data.characterMaps=data.characterMaps.filter(item=>item.id!==map.id);
        activeMapId=data.characterMaps[0].id;save();renderCharacters();
      },"ลบแผนผัง?","ลบแผนผัง");
    });
    const diagramDialog=$("#diagram-dialog");
    function openDiagram(id=""){
      const map=data.characterMaps.find(item=>item.id===id);
      $("#diagram-dialog-title").textContent=map?"แก้รายละเอียดแผนผัง":"สร้างแผนผังใหม่";
      $("#diagram-name").value=map?.name||"";
      $("#diagram-description").value=map?.description||"";
      diagramDialog.dataset.mapId=map?.id||"";
      diagramDialog.showModal();$("#diagram-name").focus();
    }
    $("#close-diagram-dialog").addEventListener("click",()=>diagramDialog.close());
    $("#cancel-diagram-dialog").addEventListener("click",()=>diagramDialog.close());
    $("#diagram-form").addEventListener("submit",event=>{
      event.preventDefault();
      const id=diagramDialog.dataset.mapId;
      const existing=data.characterMaps.find(map=>map.id===id);
      if(existing){existing.name=$("#diagram-name").value.trim();existing.description=$("#diagram-description").value.trim();}
      else{
        const map=makeCharacterMap($("#diagram-name").value.trim(),$("#diagram-description").value.trim());
        data.characterMaps.push(map);activeMapId=map.id;graphZoom=.72;graphPan={x:0,y:0};
      }
      save();diagramDialog.close();renderCharacters();fitGraphToBoard();
    });
    const edgeDialog=$("#edge-dialog");
    function openEdge(id){
      const edge=currentCharacterMap()?.edges.find(item=>item.id===id);
      if(!edge)return;
      editingEdgeId=edge.id;
      const from=data.characters.find(person=>person.id===edge.from)?.name||"ตัวละคร";
      const to=data.characters.find(person=>person.id===edge.to)?.name||"ตัวละคร";
      $("#edge-direction").value=`${from}  →  ${to}`;
      $("#edge-details").value=edge.details||"";
      edgeDialog.showModal();
    }
    $("#close-edge-dialog").addEventListener("click",()=>edgeDialog.close());
    $("#cancel-edge-dialog").addEventListener("click",()=>edgeDialog.close());
    $("#edge-form").addEventListener("submit",event=>{
      event.preventDefault();
      const edge=currentCharacterMap()?.edges.find(item=>item.id===editingEdgeId);
      if(!edge)return;
      edge.details=$("#edge-details").value.trim();
      save();edgeDialog.close();renderCharacters();
    });
    $("#delete-edge").addEventListener("click",()=>{
      const map=currentCharacterMap();
      const edge=map?.edges.find(item=>item.id===editingEdgeId);
      if(!map||!edge)return;
      const from=data.characters.find(person=>person.id===edge.from)?.name||"ตัวละคร";
      const to=data.characters.find(person=>person.id===edge.to)?.name||"ตัวละคร";
      requestDeleteConfirmation(`ลบความสัมพันธ์ “${from} → ${to}”${edge.label?` (${edge.label})`:""} หรือไม่?`,()=>{
        map.edges=map.edges.filter(item=>item.id!==edge.id);
        save();edgeDialog.close();renderCharacters();
      },"ลบความสัมพันธ์?","ลบความสัมพันธ์");
    });
    function renderTreatment() {
      if(!data)return;
      const episodes=data.treatment.episodes;
      $("#treatment-count").textContent=`${episodes.length} ตอน`;
      $("#treatment-empty").hidden=episodes.length>0;
      $("#treatment-list").innerHTML=episodes.map((episode,index)=>`
        <article class="treatment-episode">
          <div class="treatment-episode-heading">
            <span class="treatment-order" aria-label="ตอนที่ ${index+1}">${index+1}</span>
            <div class="field"><label for="treatment-title-${escapeHTML(episode.id)}">ชื่อตอน</label><input id="treatment-title-${escapeHTML(episode.id)}" data-treatment-episode-id="${escapeHTML(episode.id)}" data-treatment-episode-key="title" maxlength="120" placeholder="เช่น จุดเริ่มต้นของการเดินทาง" value="${escapeHTML(episode.title)}"></div>
            <div class="treatment-episode-controls">
              <button type="button" class="icon-button" data-move-treatment-episode="${escapeHTML(episode.id)}" data-direction="-1" aria-label="เลื่อนตอนขึ้น" ${index===0?"disabled":""}>${arrowIcon("up")}</button>
              <button type="button" class="icon-button" data-move-treatment-episode="${escapeHTML(episode.id)}" data-direction="1" aria-label="เลื่อนตอนลง" ${index===episodes.length-1?"disabled":""}>${arrowIcon()}</button>
              <button type="button" class="button delete-button" data-delete-treatment-episode="${escapeHTML(episode.id)}" aria-label="ลบทรีตเมนต์ตอนที่ ${index+1}">ลบตอน</button>
            </div>
          </div>
          <div class="field">
            <label>ช่วงเวลาของเหตุการณ์</label>
            ${timelineEventsForEpisode(episode.id).length?"":`<div class="treatment-time-control">
              <input id="treatment-time-${escapeHTML(episode.id)}" data-treatment-episode-id="${escapeHTML(episode.id)}" data-treatment-episode-key="timeSpan" aria-label="ช่วงเวลาของเหตุการณ์" aria-autocomplete="list" aria-expanded="false" aria-controls="treatment-time-suggestions-${escapeHTML(episode.id)}" maxlength="120" placeholder="เช่น เช้าวันถัดมา, 3 วันต่อมา หรือเลือกเหตุการณ์จากไทม์ไลน์" value="${escapeHTML(episode.timeSpan)}" autocomplete="off">
              <button type="button" class="treatment-time-toggle" data-toggle-treatment-time="${escapeHTML(episode.id)}" aria-label="เลือกเหตุการณ์จากไทม์ไลน์" aria-expanded="false" aria-controls="treatment-time-suggestions-${escapeHTML(episode.id)}">${arrowIcon()}</button>
              <div class="treatment-time-suggestions" id="treatment-time-suggestions-${escapeHTML(episode.id)}" role="listbox" aria-label="เลือกเหตุการณ์จากไทม์ไลน์"></div>
            </div>`}
            ${renderTreatmentTimelineLinks(episode)}
          </div>
          <div class="field"><label for="treatment-details-${escapeHTML(episode.id)}">รายละเอียดในตอน</label><textarea id="treatment-details-${escapeHTML(episode.id)}" data-treatment-episode-id="${escapeHTML(episode.id)}" data-treatment-episode-key="details" placeholder="เล่าเหตุการณ์ จุดเปลี่ยน การตัดสินใจ และผลที่เกิดขึ้นในตอนนี้">${escapeHTML(episode.details)}</textarea></div>
        </article>`).join("");
    }
    const editingTreatmentLinks=new Set();
    const CREATE_LINKED_EVENT_VALUE="__create_linked_timeline_event__";
    function renderTreatmentLinkSelect(episode,currentLink=null) {
      const currentValue=currentLink?`${currentLink.timeline.id}|${currentLink.event.id}`:"";
      const options=data.treatment.timelines.map(timeline=>timeline.events.map(event=>{
        const alreadyLinked=event.treatmentEpisodeIds?.includes(episode.id);
        if(alreadyLinked&&event.id!==currentLink?.event.id)return "";
        const value=`${timeline.id}|${event.id}`;
        const label=treatmentTimelineEventLabel(timeline,event);
        return `<option value="${escapeHTML(value)}" ${value===currentValue?"selected":""}>${escapeHTML(label)}</option>`;
      }).join("")).join("");
      return `<select class="treatment-link-select" data-link-episode-id="${escapeHTML(episode.id)}" ${currentLink?`data-replace-event-id="${escapeHTML(currentLink.event.id)}"`:""} aria-label="${currentLink?"เลือกเหตุการณ์ใหม่เพื่อแทนที่การเชื่อม":"เลือกเหตุการณ์ไทม์ไลน์เพื่อเชื่อมกับตอนนี้"}">
        <option value="">${currentLink?"เลือกเหตุการณ์ใหม่":"เลือกเหตุการณ์ในไทม์ไลน์"}</option>
        ${options}
        <option value="${CREATE_LINKED_EVENT_VALUE}">＋ สร้างเหตุการณ์ใหม่ในไทม์ไลน์ที่เลือก</option>
      </select>`;
    }
    function treatmentTimelineEventLabel(timeline,event) {
      const parts=[timeline.name,timelineEventTime(event)||"ยังไม่ระบุเวลา",event.era,event.title||event.details?.trim().slice(0,48)||"เหตุการณ์ไม่มีชื่อ"];
      return parts.filter(Boolean).join(" · ");
    }
    function renderTreatmentTimeSuggestions(episode,input,forceOpen=false) {
      const panel=input.closest(".treatment-time-control")?.querySelector(".treatment-time-suggestions");
      const toggle=input.closest(".treatment-time-control")?.querySelector(".treatment-time-toggle");
      if(!panel||!toggle)return;
      const query=input.value.trim().toLocaleLowerCase();
      const options=data.treatment.timelines.flatMap(timeline=>timeline.events
        .filter(item=>!item.treatmentEpisodeIds?.includes(episode.id))
        .map(item=>({timeline,event:item,label:treatmentTimelineEventLabel(timeline,item)})))
        .filter(option=>!query||option.label.toLocaleLowerCase().includes(query));
      panel.innerHTML=options.length?options.map(({timeline,event,label})=>
        `<button type="button" class="treatment-time-suggestion" role="option" data-treatment-time-option data-episode-id="${escapeHTML(episode.id)}" data-timeline-id="${escapeHTML(timeline.id)}" data-event-id="${escapeHTML(event.id)}">${escapeHTML(label)}</button>`
      ).join(""):`<div class="treatment-time-suggestion-empty">${data.treatment.timelines.some(timeline=>timeline.events.length)?"ไม่พบเหตุการณ์ที่ตรงกัน":"ยังไม่มีเหตุการณ์ในไทม์ไลน์"}</div>`;
      const isOpen=forceOpen||document.activeElement===input;
      panel.classList.toggle("open",isOpen);
      input.setAttribute("aria-expanded",String(isOpen));
      toggle.setAttribute("aria-expanded",String(isOpen));
    }
    function renderTreatmentTimelineLinks(episode) {
      const linkedEvents=timelineEventsForEpisode(episode.id);
      return `<div class="treatment-linked-events">
        <div class="treatment-linked-list">${linkedEvents.map(({timeline,event})=>{
          const isEditing=editingTreatmentLinks.has(`${episode.id}:${event.id}`);
          return `
          <div class="treatment-linked-event">
            <button type="button" class="treatment-linked-event-label" data-open-linked-event="${escapeHTML(timeline.id)}" data-linked-event-id="${escapeHTML(event.id)}" title="เปิดเหตุการณ์นี้ในไทม์ไลน์">${escapeHTML(treatmentTimelineEventLabel(timeline,event))}</button>
            <span class="treatment-linked-event-actions">
              <button type="button" data-edit-linked-event="${escapeHTML(episode.id)}" data-linked-event-id="${escapeHTML(event.id)}">${isEditing?"ยกเลิก":"แก้ไข"}</button>
              <button type="button" class="unlink-event" data-unlink-event="${escapeHTML(event.id)}" data-unlink-timeline-id="${escapeHTML(timeline.id)}" data-unlink-episode-id="${escapeHTML(episode.id)}" aria-label="ยกเลิกการเชื่อมเหตุการณ์">×</button>
            </span>
            ${isEditing?`<div class="treatment-linked-edit">${renderTreatmentLinkSelect(episode,{timeline,event})}<button type="button" class="treatment-link-cancel" data-cancel-link-edit="${escapeHTML(episode.id)}" data-linked-event-id="${escapeHTML(event.id)}">ยกเลิกการแก้ไขการเชื่อม</button></div>`:""}
         </div>`;
       }).join("")||`<span class="checkin-summary">ยังไม่มีเหตุการณ์ที่เชื่อมไว้</span>`}</div>
      </div>`;
    }
    function timelineEventsForEpisode(episodeId) {
      return (data?.treatment.timelines||[]).flatMap(timeline=>
        timeline.events.filter(event=>event.treatmentEpisodeIds?.includes(episodeId)).map(event=>({timeline,event}))
      );
    }
    function timelineEventTime(event) {
      return event?.date||"";
    }
    $("#treatment-list").addEventListener("input",event=>{
      const input=event.target.closest("[data-treatment-episode-id]");
      if(!input||!data)return;
      const episode=data.treatment.episodes.find(item=>item.id===input.dataset.treatmentEpisodeId);
      if(!episode)return;
      episode[input.dataset.treatmentEpisodeKey]=input.value;
      if(input.dataset.treatmentEpisodeKey==="timeSpan")renderTreatmentTimeSuggestions(episode,input,true);
      save();
    });
    $("#treatment-list").addEventListener("focusin",event=>{
      const input=event.target.closest("[data-treatment-episode-key='timeSpan']");
      if(!input||!data)return;
      const episode=data.treatment.episodes.find(item=>item.id===input.dataset.treatmentEpisodeId);
      if(episode)renderTreatmentTimeSuggestions(episode,input,true);
    });
    $("#treatment-list").addEventListener("focusout",event=>{
      const input=event.target.closest("[data-treatment-episode-key='timeSpan']");
      if(input)window.setTimeout(()=>{
        if(input.closest(".treatment-time-control")?.contains(document.activeElement))return;
        const panel=input.closest(".treatment-time-control")?.querySelector(".treatment-time-suggestions");
        const toggle=input.closest(".treatment-time-control")?.querySelector(".treatment-time-toggle");
        panel?.classList.remove("open");
        input.setAttribute("aria-expanded","false");
        toggle?.setAttribute("aria-expanded","false");
      },120);
    });
    $("#treatment-list").addEventListener("keydown",event=>{
      const option=event.target.closest(".treatment-time-suggestion");
      if(option){
        const options=[...option.closest(".treatment-time-suggestions").querySelectorAll(".treatment-time-suggestion:not([hidden])")];
        const index=options.indexOf(option);
        if(event.key==="ArrowDown"){
          event.preventDefault();
          options[index+1]?.focus();
        }else if(event.key==="ArrowUp"){
          event.preventDefault();
          if(index>0)options[index-1].focus();
          else option.closest(".treatment-time-control")?.querySelector("[data-treatment-episode-key='timeSpan']")?.focus();
        }else if(event.key==="Escape"){
          option.closest(".treatment-time-suggestions")?.classList.remove("open");
          option.closest(".treatment-time-control")?.querySelector("[data-treatment-episode-key='timeSpan']")?.focus();
        }
        return;
      }
      const input=event.target.closest("[data-treatment-episode-key='timeSpan']");
      if(!input||!data)return;
      if(event.key==="ArrowDown"){
        event.preventDefault();
        const episode=data.treatment.episodes.find(item=>item.id===input.dataset.treatmentEpisodeId);
        if(episode)renderTreatmentTimeSuggestions(episode,input,true);
        input.closest(".treatment-time-control")?.querySelector(".treatment-time-suggestion:not([hidden])")?.focus();
      }else if(event.key==="Escape"){
        input.closest(".treatment-time-suggestions")?.classList.remove("open");
        input.setAttribute("aria-expanded","false");
        input.closest(".treatment-time-control")?.querySelector(".treatment-time-toggle")?.setAttribute("aria-expanded","false");
      }
    });
    $("#treatment-list").addEventListener("mousedown",event=>{
      if(event.target.closest(".treatment-time-suggestion"))event.preventDefault();
    });
    $("#treatment-list").addEventListener("click",event=>{
      const button=event.target.closest("[data-delete-treatment-episode]");
      const moveButton=event.target.closest("[data-move-treatment-episode]");
      const timeOption=event.target.closest("[data-treatment-time-option]");
      const timeToggle=event.target.closest("[data-toggle-treatment-time]");
      const openEventButton=event.target.closest("[data-open-linked-event]");
      const editLinkButton=event.target.closest("[data-edit-linked-event]");
      const cancelLinkEditButton=event.target.closest("[data-cancel-link-edit]");
      const unlinkButton=event.target.closest("[data-unlink-event]");
      if(!data)return;
      if(timeToggle){
        const input=document.getElementById(`treatment-time-${timeToggle.dataset.toggleTreatmentTime}`);
        const episode=data.treatment.episodes.find(item=>item.id===timeToggle.dataset.toggleTreatmentTime);
        if(!input||!episode)return;
        const panel=input.closest(".treatment-time-control").querySelector(".treatment-time-suggestions");
        renderTreatmentTimeSuggestions(episode,input,!panel.classList.contains("open"));
        input.focus();
        return;
      }
      if(timeOption){
        const episode=data.treatment.episodes.find(item=>item.id===timeOption.dataset.episodeId);
        const timeline=data.treatment.timelines.find(item=>item.id===timeOption.dataset.timelineId);
        const timelineEvent=timeline?.events.find(item=>item.id===timeOption.dataset.eventId);
        if(!episode||!timelineEvent)return;
        timelineEvent.treatmentEpisodeIds||=[];
        if(!timelineEvent.treatmentEpisodeIds.includes(episode.id))timelineEvent.treatmentEpisodeIds.push(episode.id);
        episode.timeSpan=timelineEventTime(timelineEvent);
        save();
        renderTreatment();
        return;
      }
      if(openEventButton){
        openTimelineEvent(openEventButton.dataset.openLinkedEvent,openEventButton.dataset.linkedEventId);
        return;
      }
      if(editLinkButton){
        const editKey=`${editLinkButton.dataset.editLinkedEvent}:${editLinkButton.dataset.linkedEventId}`;
        if(editingTreatmentLinks.has(editKey))editingTreatmentLinks.delete(editKey);
        else editingTreatmentLinks.add(editKey);
        renderTreatment();
        return;
      }
      if(cancelLinkEditButton){
        editingTreatmentLinks.delete(`${cancelLinkEditButton.dataset.cancelLinkEdit}:${cancelLinkEditButton.dataset.linkedEventId}`);
        renderTreatment();
        return;
      }
      if(unlinkButton){
        const timeline=data.treatment.timelines.find(item=>item.id===unlinkButton.dataset.unlinkTimelineId);
        const linked=timeline?.events.find(item=>item.id===unlinkButton.dataset.unlinkEvent);
        const episode=data.treatment.episodes.find(item=>item.id===unlinkButton.dataset.unlinkEpisodeId);
        if(!linked||!episode)return;
        requestDeleteConfirmation(`ยกเลิกการเชื่อมเหตุการณ์ “${linked.when||linked.details||"เหตุการณ์ไม่มีชื่อ"}” กับตอนทรีตเมนต์ “${episode.title||"ตอนที่ไม่มีชื่อ"}” หรือไม่? ข้อมูลทั้งสองส่วนจะยังคงอยู่`,()=>{
          linked.treatmentEpisodeIds=linked.treatmentEpisodeIds.filter(id=>id!==episode.id);
          editingTreatmentLinks.delete(`${episode.id}:${linked.id}`);
          save();
          renderTreatment();
        },"ยกเลิกการเชื่อม?","ยกเลิกการเชื่อม");
        return;
      }
      if(button){
        const deletedEpisodeId=button.dataset.deleteTreatmentEpisode;
        const episode=data.treatment.episodes.find(item=>item.id===deletedEpisodeId);
        if(!episode)return;
        requestDeleteConfirmation(`ลบตอนทรีตเมนต์ “${episode.title||"ตอนที่ไม่มีชื่อ"}” หรือไม่? การเชื่อมกับเหตุการณ์ในไทม์ไลน์จะถูกนำออกด้วย`,()=>{
          data.treatment.episodes=data.treatment.episodes.filter(item=>item.id!==deletedEpisodeId);
          data.treatment.timelines.forEach(timeline=>timeline.events.forEach(item=>{
            item.treatmentEpisodeIds=(item.treatmentEpisodeIds||[]).filter(id=>id!==deletedEpisodeId);
          }));
          save();
          renderTreatment();
        },"ลบตอนทรีตเมนต์?","ลบตอน");
        return;
      }
      if(moveButton){
        const index=data.treatment.episodes.findIndex(item=>item.id===moveButton.dataset.moveTreatmentEpisode);
        const target=index+Number(moveButton.dataset.direction);
        if(index<0||target<0||target>=data.treatment.episodes.length)return;
        [data.treatment.episodes[index],data.treatment.episodes[target]]=[data.treatment.episodes[target],data.treatment.episodes[index]];
      }
      if(button||moveButton){save();renderTreatment();}
    });
    $("#treatment-list").addEventListener("change",event=>{
      const select=event.target.closest("[data-link-episode-id]");
      if(!select||!data||!select.value)return;
      const episodeId=select.dataset.linkEpisodeId;
      const episode=data.treatment.episodes.find(item=>item.id===episodeId);
      if(!episode)return;
      const previousEventId=select.dataset.replaceEventId;
      if(select.value===CREATE_LINKED_EVENT_VALUE){
        const timeline=currentTimeline();
        if(!timeline)return;
        const previousEvent=previousEventId?data.treatment.timelines.flatMap(item=>item.events).find(item=>item.id===previousEventId):null;
        if(previousEvent)previousEvent.treatmentEpisodeIds=(previousEvent.treatmentEpisodeIds||[]).filter(id=>id!==episodeId);
        const linkedEvent={
          id:`event-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
          date:"",
          when:"",
          title:episode.title||"",
          cast:"",
          details:"",
          treatmentEpisodeIds:[episodeId]
        };
        timeline.events.push(linkedEvent);
        data.treatment.activeTimelineId=timeline.id;
        if(previousEventId)editingTreatmentLinks.delete(`${episodeId}:${previousEventId}`);
        save();
        renderTreatment();
        openTimelineEvent(timeline.id,linkedEvent.id);
        return;
      }
      const [timelineId,eventId]=select.value.split("|");
      const timeline=data.treatment.timelines.find(item=>item.id===timelineId);
      const timelineEvent=timeline?.events.find(item=>item.id===eventId);
      if(!timelineEvent)return;
      if(previousEventId===timelineEvent.id){
        editingTreatmentLinks.delete(`${episodeId}:${previousEventId}`);
        renderTreatment();
        return;
      }
      if(previousEventId){
        const previousEvent=data.treatment.timelines.flatMap(item=>item.events).find(item=>item.id===previousEventId);
        const episode=data.treatment.episodes.find(item=>item.id===episodeId);
        if(episode&&previousEvent&&episode.timeSpan===timelineEventTime(previousEvent))episode.timeSpan=timelineEventTime(timelineEvent);
        if(previousEvent)previousEvent.treatmentEpisodeIds=(previousEvent.treatmentEpisodeIds||[]).filter(id=>id!==episodeId);
        editingTreatmentLinks.delete(`${episodeId}:${previousEventId}`);
      }else{
        const episode=data.treatment.episodes.find(item=>item.id===episodeId);
        if(episode&&!episode.timeSpan)episode.timeSpan=timelineEventTime(timelineEvent);
      }
      timelineEvent.treatmentEpisodeIds ||= [];
      if(!timelineEvent.treatmentEpisodeIds.includes(episodeId))timelineEvent.treatmentEpisodeIds.push(episodeId);
      save();
      renderTreatment();
    });
    const addTreatmentEpisode=()=>{
      if(!data)return;
      const episode={
        id:`treatment-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
        title:"",
        timeSpan:"",
        details:"",
        notes:""
      };
      data.treatment.episodes.push(episode);
      save();
      renderTreatment();
      $(`#treatment-title-${episode.id}`)?.focus();
    };
    $("#add-treatment-episode").addEventListener("click",addTreatmentEpisode);
    $("#add-treatment-episode-floating").addEventListener("click",addTreatmentEpisode);
    function currentTimeline() {
      if(!data)return null;
      const timelines=data.treatment.timelines;
      return timelines.find(item=>item.id===data.treatment.activeTimelineId)||timelines[0]||null;
    }
    function openTimelineEvent(timelineId,eventId) {
      if(!data||!data.treatment.timelines.some(item=>item.id===timelineId))return;
      data.treatment.activeTimelineId=timelineId;
      pendingTimelineFocusId=eventId;
      save();
      showPage("timeline");
      window.setTimeout(()=>{
        const target=[...$("#timeline-list").querySelectorAll("[data-timeline-event-id]")].find(item=>item.dataset.timelineEventId===eventId);
        if(!target)return;
        target.scrollIntoView({behavior:"smooth",block:"center"});
        target.classList.add("is-linked-target");
        window.setTimeout(()=>target.classList.remove("is-linked-target"),2200);
        pendingTimelineFocusId=null;
      },50);
    }
    function renderTimeline() {
      if (!data) return;
      if(timelineSummaryTimer!==null)window.clearTimeout(timelineSummaryTimer);
      timelineSummaryTimer=null;
      pendingTimelineSummary=null;
      const timelines=data.treatment.timelines;
      if(!timelines.length)timelines.push({id:`timeline-${Date.now()}-main`,name:"ไทม์ไลน์หลัก",events:[]});
      if(!timelines.some(item=>item.id===data.treatment.activeTimelineId))data.treatment.activeTimelineId=timelines[0].id;
      $("#timeline-select").innerHTML=timelines.map((item,index)=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.name||`ไทม์ไลน์ ${index+1}`)}</option>`).join("");
      $("#timeline-select").value=data.treatment.activeTimelineId;
      const timeline=currentTimeline();
      timeline.events.forEach(item=>{if(typeof item.era!=="string")item.era="";});
      $("#timeline-name").value=timeline.name||"";
      $("#timeline-select").hidden=false;
      $("#timeline-name").hidden=true;
      $("#edit-timeline-name").hidden=false;
      $("#delete-timeline").disabled=timelines.length<=1;
      const events = currentTimeline().events;
      $("#timeline-count").textContent = `${events.length} เหตุการณ์`;
      $("#timeline-list").innerHTML = events.length ? events.map((item,index) => `
        <article class="timeline-item ${pendingTimelineFocusId===item.id?"is-linked-target":""}" data-timeline-event-id="${escapeHTML(item.id)}">
          <div class="timeline-marker">${String(index+1).padStart(2,"0")}</div>
          <div class="timeline-date-fields">
            <label>วันที่
              <input type="text" aria-label="วันที่ ${index+1}" data-event-index="${index}" data-event-key="date" placeholder="เช่น 12 มีนาคม ปีที่ 4" value="${escapeHTML(item.date)}">
            </label>
            <label>ช่วงเวลาของเหตุการณ์
              <div class="treatment-time-control">
                <input type="text" class="timeline-era-input" aria-label="ช่วงเวลาของเหตุการณ์ ${index+1}" aria-autocomplete="list" aria-expanded="false" aria-controls="timeline-era-suggestions-${index}" data-event-index="${index}" data-event-key="era" placeholder="เช่น ยุคก่อนล่มสลาย" value="${escapeHTML(item.era||"")}" autocomplete="off">
                <button type="button" class="treatment-time-toggle" data-toggle-timeline-era="${index}" aria-label="เลือกช่วงเวลาที่เคยใช้" aria-expanded="false" aria-controls="timeline-era-suggestions-${index}">${arrowIcon()}</button>
                <div class="treatment-time-suggestions" id="timeline-era-suggestions-${index}" role="listbox" aria-label="ช่วงเวลาที่เคยใช้"></div>
              </div>
            </label>
          </div>
          <div class="timeline-item-actions" aria-label="จัดการเหตุการณ์ ${index+1}">
            <button type="button" class="icon-button" data-move-event="${index}" data-direction="-1" aria-label="เลื่อนเหตุการณ์ขึ้น" ${index === 0 ? "disabled" : ""}>${arrowIcon("up")}</button>
            <button type="button" class="icon-button" data-move-event="${index}" data-direction="1" aria-label="เลื่อนเหตุการณ์ลง" ${index === events.length-1 ? "disabled" : ""}>${arrowIcon()}</button>
            <button type="button" class="icon-button delete-button" data-delete-event="${index}">ลบ</button>
          </div>
          <div class="timeline-card">
            <textarea aria-label="รายละเอียดเหตุการณ์ ${index+1}" data-event-index="${index}" data-event-key="details" placeholder="รายละเอียดเหตุการณ์"></textarea>
            <textarea aria-label="หมายเหตุเหตุการณ์ ${index+1}" data-event-index="${index}" data-event-key="notes" placeholder="หมายเหตุ"></textarea>
          </div>
        </article>`).join("") : `<div class="timeline-empty">ยังไม่มีเหตุการณ์ในเรื่อง<br>เพิ่มจุดเริ่มต้น จุดพลิกผัน หรือเหตุการณ์สำคัญเพื่อวางลำดับเรื่อง</div>`;
      $("#timeline-list").querySelectorAll('[data-event-key="details"]').forEach((textarea,index)=>{textarea.value=events[index].details;});
      $("#timeline-list").querySelectorAll('[data-event-key="notes"]').forEach((textarea,index)=>{textarea.value=events[index].notes||"";});
      renderTimelineSummary(timeline,events);
    }
    function renderTimelineEraOptions(timeline,events,forceOpen=false,targetInput=null) {
      const inputs=targetInput?[targetInput]:$("#timeline-list").querySelectorAll(".timeline-era-input");
      inputs.forEach(input=>{
        const eventIndex=Number(input.dataset.eventIndex);
        const values=[...new Set(events.filter((item,index)=>index!==eventIndex).map(item=>(item.era||"").trim()).filter(Boolean))];
        const panel=input.closest(".treatment-time-control").querySelector(".treatment-time-suggestions");
        const options=[...panel.querySelectorAll("[data-timeline-era-option]")];
        if(!panel.querySelector(".treatment-time-suggestion-empty")||options.length!==values.length||options.some((option,index)=>option.dataset.eraValue!==values[index])){
          panel.innerHTML=`${values.map(value=>
            `<button type="button" class="treatment-time-suggestion" role="option" data-timeline-era-option data-era-value="${escapeHTML(value)}">${escapeHTML(value)}</button>`
          ).join("")}<div class="treatment-time-suggestion-empty"></div>`;
        }
        filterTimelineEraOptions(input);
        const isOpen=forceOpen||document.activeElement===input;
        panel.classList.toggle("open",isOpen);
        input.setAttribute("aria-expanded",String(isOpen));
        input.closest(".treatment-time-control").querySelector(".treatment-time-toggle").setAttribute("aria-expanded",String(isOpen));
      });
    }
    function filterTimelineEraOptions(input) {
      const query=input.value.trim().toLocaleLowerCase();
      const panel=input.closest(".treatment-time-control").querySelector(".treatment-time-suggestions");
      const options=panel.querySelectorAll("[data-timeline-era-option]");
      let matchCount=0;
      options.forEach(option=>{
        option.hidden=!option.dataset.eraValue.toLocaleLowerCase().includes(query);
        if(!option.hidden)matchCount++;
      });
      const empty=panel.querySelector(".treatment-time-suggestion-empty");
      if(empty){
        empty.hidden=matchCount>0;
        empty.textContent=options.length?"ไม่พบช่วงเวลาที่ตรงกัน":"ยังไม่มีช่วงเวลาที่เคยใช้";
      }
    }
    function renderTimelineSummary(timeline,events) {
      if(!events.length){
        $("#timeline-summary").innerHTML=`<div class="timeline-summary-empty">เพิ่มเหตุการณ์เพื่อดูภาพรวมตามลำดับในเรื่อง</div>`;
        return;
      }
      const groups=[];
      events.forEach((item,index)=>{
        const era=(item.era||"").trim();
        let group=groups[groups.length-1];
        if(!group||group.era!==era)groups.push(group={era,events:[]});
        group.events.push({item,index});
      });
      $("#timeline-summary").innerHTML=groups.map(group=>{
        const dates=group.events.map(({item})=>(item.date||"").trim()).filter(Boolean);
        const firstDate=dates[0]||"";
        const lastDate=dates[dates.length-1]||"";
        const range=firstDate&&lastDate&&firstDate!==lastDate?`${firstDate} – ${lastDate}`:firstDate;
        const items=group.events.map(({item,index})=>{
          const summary=timelineEventSummary(item.details);
          const date=item.date||"ยังไม่ระบุวันที่";
          return `<button type="button" class="timeline-summary-item" data-summary-event-index="${index}" data-summary-event-id="${escapeHTML(item.id)}" data-summary-timeline-id="${escapeHTML(timeline.id)}" aria-label="เหตุการณ์ที่ ${index+1}: ${escapeHTML(summary)} วันที่ ${escapeHTML(date)}">
            <span class="timeline-summary-detail">${escapeHTML(summary)}</span>
            <span class="timeline-summary-dot" aria-hidden="true"></span>
            <span class="timeline-summary-date">${escapeHTML(date)}</span>
          </button>`;
        }).join("");
        return `<div class="timeline-summary-group" style="--event-count:${group.events.length}">
          <div class="timeline-summary-era ${group.era?"has-era":""}"><strong>${escapeHTML(group.era||"")}</strong><span class="timeline-summary-era-range">${escapeHTML(group.era?range:"")}</span></div>
          ${items}
        </div>`;
      }).join("");
    }
    function scheduleTimelineSummary(timeline,events) {
      if(!pendingTimelineSummary||pendingTimelineSummary.timeline!==timeline||pendingTimelineSummary.events!==events){
        pendingTimelineSummary={timeline,events,refreshAll:false,dateIndexes:new Set()};
      }
      pendingTimelineSummary.refreshAll=true;
      if(timelineSummaryTimer!==null)window.clearTimeout(timelineSummaryTimer);
      timelineSummaryTimer=window.setTimeout(flushTimelineSummary,300);
    }
    function scheduleTimelineDateSummary(timeline,events,index) {
      if(!pendingTimelineSummary||pendingTimelineSummary.timeline!==timeline||pendingTimelineSummary.events!==events){
        pendingTimelineSummary={timeline,events,refreshAll:false,dateIndexes:new Set()};
      }
      pendingTimelineSummary.dateIndexes.add(index);
      if(timelineSummaryTimer!==null)window.clearTimeout(timelineSummaryTimer);
      timelineSummaryTimer=window.setTimeout(flushTimelineSummary,150);
    }
    function flushTimelineSummary() {
      if(timelineSummaryTimer!==null)window.clearTimeout(timelineSummaryTimer);
      timelineSummaryTimer=null;
      const pending=pendingTimelineSummary;
      pendingTimelineSummary=null;
      if(pending&&data&&currentTimeline()===pending.timeline&&pending.timeline.events===pending.events){
        if(pending.refreshAll)renderTimelineSummary(pending.timeline,pending.events);
        else pending.dateIndexes.forEach(index=>updateTimelineDateSummary(pending.events[index],index,pending.events));
      }
    }
    function timelineEventSummary(details) {
      const description=(details||"").trim();
      if(!description)return "ยังไม่มีรายละเอียด";
      let summary="";
      let count=0;
      for(const character of description){
        if(count===84)return `${summary}…`;
        summary+=character;
        count++;
      }
      return summary;
    }
    function updateTimelineEventSummary(event,index) {
      const summary=timelineEventSummary(event.details);
      const item=$("#timeline-summary").querySelector(`[data-summary-event-index="${index}"]`);
      if(!item)return;
      item.querySelector(".timeline-summary-detail").textContent=summary;
      item.setAttribute("aria-label",`เหตุการณ์ที่ ${index+1}: ${summary} วันที่ ${event.date||"ยังไม่ระบุวันที่"}`);
    }
    function updateTimelineDateSummary(event,index,events) {
      const summaryItem=$("#timeline-summary").querySelector(`[data-summary-event-index="${index}"]`);
      if(!summaryItem)return;
      const date=event.date||"ยังไม่ระบุวันที่";
      summaryItem.querySelector(".timeline-summary-date").textContent=date;
      summaryItem.setAttribute("aria-label",`เหตุการณ์ที่ ${index+1}: ${summaryItem.querySelector(".timeline-summary-detail").textContent} วันที่ ${date}`);
      const group=summaryItem.closest(".timeline-summary-group");
      const eraHeader=group?.querySelector(".timeline-summary-era.has-era .timeline-summary-era-range");
      if(!eraHeader)return;
      const dates=[...group.querySelectorAll("[data-summary-event-index]")]
        .map(item=>events[Number(item.dataset.summaryEventIndex)]?.date?.trim()||"")
        .filter(Boolean);
      const firstDate=dates[0]||"";
      const lastDate=dates[dates.length-1]||"";
      eraHeader.textContent=firstDate&&lastDate&&firstDate!==lastDate?`${firstDate} – ${lastDate}`:firstDate;
    }
    $("#timeline-summary").addEventListener("click",event=>{
      const item=event.target.closest("[data-summary-event-id]");
      if(!item)return;
      openTimelineEvent(item.dataset.summaryTimelineId,item.dataset.summaryEventId);
    });
    $("#timeline-select").addEventListener("change",event=>{
      if(!data)return;
      data.treatment.activeTimelineId=event.target.value;
      save();
      renderTimeline();
    });
    $("#edit-timeline-name").addEventListener("click",()=>{
      if(!data)return;
      const timeline=currentTimeline();
      if(!timeline)return;
      timelineNameBeforeEdit=timeline.name||"";
      $("#timeline-select").hidden=true;
      $("#edit-timeline-name").hidden=true;
      $("#timeline-name").value=timelineNameBeforeEdit;
      $("#timeline-name").hidden=false;
      $("#timeline-name").focus();
      $("#timeline-name").select();
    });
    $("#timeline-name").addEventListener("keydown",event=>{
      if(event.key==="Enter"){
        event.preventDefault();
        event.target.blur();
      }else if(event.key==="Escape"){
        event.preventDefault();
        event.target.value=timelineNameBeforeEdit;
        event.target.dataset.cancelRename="true";
        event.target.blur();
      }
    });
    $("#timeline-name").addEventListener("blur",event=>{
      if(!data)return;
      const input=event.target;
      if(input.dataset.cancelRename){
        delete input.dataset.cancelRename;
        renderTimeline();
        return;
      }
      const timeline=currentTimeline();
      if(!timeline)return;
      timeline.name=input.value.trim()||timelineNameBeforeEdit||"ไทม์ไลน์ไม่มีชื่อ";
      save();
      renderTimeline();
    });
    $("#add-timeline").addEventListener("click",()=>{
      if(!data)return;
      const number=data.treatment.timelines.length+1;
      const timeline={
        id:`timeline-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
        name:`ไทม์ไลน์ ${number}`,
        events:[]
      };
      data.treatment.timelines.push(timeline);
      data.treatment.activeTimelineId=timeline.id;
      save();
      renderTimeline();
    });
    $("#delete-timeline").addEventListener("click",()=>{
      if(!data)return;
      const timelines=data.treatment.timelines;
      const timeline=currentTimeline();
      if(timelines.length<=1||!timeline)return;
      const dialog=$("#delete-timeline-dialog");
      dialog.dataset.timelineId=timeline.id;
      $("#delete-timeline-message").textContent=`“${timeline.name||"ไม่มีชื่อ"}” มีเหตุการณ์ ${timeline.events.length} รายการ ข้อมูลในไทม์ไลน์นี้จะถูกลบถาวร`;
      dialog.showModal();
    });
    const deleteTimelineDialog=$("#delete-timeline-dialog");
    const closeDeleteTimelineDialog=()=>deleteTimelineDialog.close();
    $("#close-delete-timeline-dialog").addEventListener("click",closeDeleteTimelineDialog);
    $("#cancel-delete-timeline").addEventListener("click",closeDeleteTimelineDialog);
    $("#confirm-delete-timeline").addEventListener("click",()=>{
      if(!data)return;
      const timelineId=deleteTimelineDialog.dataset.timelineId;
      const timelines=data.treatment.timelines;
      if(timelines.length<=1||!timelines.some(item=>item.id===timelineId)){
        closeDeleteTimelineDialog();
        return;
      }
      data.treatment.timelines=timelines.filter(item=>item.id!==timelineId);
      data.treatment.activeTimelineId=data.treatment.timelines[0].id;
      pendingTimelineFocusId=null;
      editingTreatmentLinks.clear();
      save();
      closeDeleteTimelineDialog();
      renderTimeline();
      renderTreatment();
    });
    $("#timeline-list").addEventListener("input", event => {
      const input = event.target.closest("[data-event-index]");
      if (!input || !data) return;
      const timeline=currentTimeline();
      const eventIndex=Number(input.dataset.eventIndex);
      const item=timeline.events[eventIndex];
      if(!item)return;
      item[input.dataset.eventKey] = input.value;
      save(800);
      if(input.dataset.eventKey==="details")updateTimelineEventSummary(item,eventIndex);
      else if(input.dataset.eventKey==="date")scheduleTimelineDateSummary(timeline,timeline.events,eventIndex);
      else if(input.dataset.eventKey==="era")scheduleTimelineSummary(timeline,timeline.events);
      if(input.dataset.eventKey==="era")filterTimelineEraOptions(input);
    });
    $("#timeline-list").addEventListener("focusin",event=>{
      const input=event.target.closest(".timeline-era-input");
      if(input&&data)renderTimelineEraOptions(currentTimeline(),currentTimeline().events,true,input);
    });
    $("#timeline-list").addEventListener("focusout",event=>{
      const input=event.target.closest("[data-event-index]");
      if(!input)return;
      window.setTimeout(()=>{
        const control=input.dataset.eventKey==="era"?input.closest(".treatment-time-control"):null;
        if(control?.contains(document.activeElement))return;
        flushTimelineSummary();
        save();
        if(control){
          control.querySelector(".treatment-time-suggestions").classList.remove("open");
          input.setAttribute("aria-expanded","false");
          control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded","false");
        }
      },120);
    });
    $("#timeline-list").addEventListener("keydown",event=>{
      const option=event.target.closest("[data-timeline-era-option]");
      if(option){
        const options=[...option.closest(".treatment-time-suggestions").querySelectorAll("[data-timeline-era-option]:not([hidden])")];
        const index=options.indexOf(option);
        if(event.key==="ArrowDown"){
          event.preventDefault();
          options[index+1]?.focus();
        }else if(event.key==="ArrowUp"){
          event.preventDefault();
          if(index>0)options[index-1].focus();
          else option.closest(".treatment-time-control").querySelector(".timeline-era-input").focus();
        }else if(event.key==="Escape"){
          const control=option.closest(".treatment-time-control");
          const input=control.querySelector(".timeline-era-input");
          input.focus();
          control.querySelector(".treatment-time-suggestions").classList.remove("open");
          input.setAttribute("aria-expanded","false");
          control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded","false");
        }
        return;
      }
      const input=event.target.closest(".timeline-era-input");
      if(!input)return;
      const control=input.closest(".treatment-time-control");
      const panel=control.querySelector(".treatment-time-suggestions");
      if(event.key==="ArrowDown"){
        event.preventDefault();
        if(!panel.classList.contains("open"))renderTimelineEraOptions(currentTimeline(),currentTimeline().events,true,input);
        panel.querySelector(".treatment-time-suggestion:not([hidden])")?.focus();
      }else if(event.key==="Escape"&&panel.classList.contains("open")){
        event.preventDefault();
        panel.classList.remove("open");
        input.setAttribute("aria-expanded","false");
        control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded","false");
      }
    });
    $("#timeline-list").addEventListener("mousedown",event=>{
      if(event.target.closest("[data-timeline-era-option]"))event.preventDefault();
    });
    $("#timeline-list").addEventListener("click", event => {
      const toggle=event.target.closest("[data-toggle-timeline-era]");
      const eraOption=event.target.closest("[data-timeline-era-option]");
      if(toggle){
        const control=toggle.closest(".treatment-time-control");
        const input=control.querySelector(".timeline-era-input");
        const panel=control.querySelector(".treatment-time-suggestions");
        if(panel.classList.contains("open")){
          panel.classList.remove("open");
          input.setAttribute("aria-expanded","false");
          toggle.setAttribute("aria-expanded","false");
        }else{
          input.focus();
          renderTimelineEraOptions(currentTimeline(),currentTimeline().events,true,input);
        }
        return;
      }
      if(eraOption){
        const control=eraOption.closest(".treatment-time-control");
        const input=control.querySelector(".timeline-era-input");
        input.value=eraOption.dataset.eraValue;
        input.dispatchEvent(new Event("input",{bubbles:true}));
        input.focus();
        control.querySelector(".treatment-time-suggestions").classList.remove("open");
        input.setAttribute("aria-expanded","false");
        control.querySelector(".treatment-time-toggle").setAttribute("aria-expanded","false");
        return;
      }
      const deleteButton = event.target.closest("[data-delete-event]");
      const moveButton = event.target.closest("[data-move-event]");
      if (!data) return;
      const events=currentTimeline().events;
      if(deleteButton){
        const index=Number(deleteButton.dataset.deleteEvent);
        const timeline=currentTimeline();
        const item=events[index];
        if(!item)return;
        requestDeleteConfirmation(`ลบเหตุการณ์ “${item.when||item.details||"เหตุการณ์ที่ยังไม่มีชื่อ"}” จากไทม์ไลน์ “${timeline.name||"ไทม์ไลน์ไม่มีชื่อ"}” หรือไม่?`,()=>{
          timeline.events.splice(index,1);
          save();
          renderTimeline();
          renderTreatment();
        },"ลบเหตุการณ์?","ลบเหตุการณ์");
        return;
      }
      if (moveButton) {
        const index = Number(moveButton.dataset.moveEvent), target = index + Number(moveButton.dataset.direction);
        if (target >= 0 && target < events.length) [events[index], events[target]] = [events[target], events[index]];
      }
      if (deleteButton || moveButton) { save(); renderTimeline(); }
    });
    function addTimelineEvent() {
      if (!data) return;
      currentTimeline().events.push({ id:`event-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, date:"", era:"", when:"", title:"", cast:"", details:"", notes:"", treatmentEpisodeIds:[] });
      save(); renderTimeline();
      $("#timeline-list .timeline-item:last-child textarea[data-event-key='details']")?.focus();
    }
    $("#add-event").addEventListener("click",addTimelineEvent);
    $("#add-event-bottom").addEventListener("click",addTimelineEvent);
    const characterDialog = $("#character-dialog");
    const characterColorPicker = $("#character-color-picker");
    function renderCharacterColorPicker(selectedColor) {
      characterColorPicker.innerHTML=palette.map((color,index)=>`<button type="button" class="color-choice" data-color="${color}" style="--choice-color:${color};background:${color}" aria-label="สีตัวเลือกที่ ${index+1}" title="สีตัวเลือกที่ ${index+1}" aria-pressed="${color===selectedColor}"></button>`).join("");
    }
    characterColorPicker.addEventListener("click",event=>{
      const choice=event.target.closest("[data-color]");
      if(!choice)return;
      renderCharacterColorPicker(choice.dataset.color);
      saveCharacterRecord();
    });
    function openCharacter(id = "") {
      const person = data.characters.find(item => item.id === id);
      const selectedColor=person?.color||colorFor(data.characters.length);
      $("#dialog-title").textContent = person ? "แก้ไขตัวละคร" : "เพิ่มตัวละคร";
      $("#character-id").value = person?.id || "";
      $("#character-name").value = person?.name || "";
      $("#character-role").value = person?.role || "";
      $("#character-group").value = person?.group || "";
      renderCharacterColorPicker(selectedColor);
      characterColorPicker.dataset.originalColor = selectedColor;
      $("#delete-character").style.display = person ? "inline-block" : "none";
      $("#open-character-record").style.display = person ? "inline-block" : "none";
      characterDialog.showModal();
      $("#character-name").focus();
    }
    $("#add-character").addEventListener("click", addCharacter);
    $("#close-dialog").addEventListener("click", () => characterDialog.close());
    $("#open-character-record").addEventListener("click",()=>{
      const person=saveCharacterRecord();
      if(!person)return;
      characterDialog.close();
      pendingCharacterRecordFocusId=person.id;
      showPage("character-info");
    });
    function saveCharacterRecord() {
      if(!data)return null;
      const id = $("#character-id").value;
      const existingPerson=data.characters.find(item=>item.id===id);
      const name=$("#character-name").value.trim();
      if(!name)return null;
      const group = $("#character-group").value.trim();
      const selectedColor=characterColorPicker.querySelector('[aria-pressed="true"]')?.dataset.color||colorFor(data.characters.length);
      const existingGroupMember = data.characters.find(item => item.group === group && item.id !== id);
      const changedGroupColor = selectedColor !== characterColorPicker.dataset.originalColor;
      const groupColor = group && existingGroupMember && !changedGroupColor ? existingGroupMember.color : selectedColor;
      const person = {
        ...(existingPerson||{}),
        id:id || `character-${Date.now()}`,
        name,
        role:$("#character-role").value.trim(),
        sex:existingPerson?.sex||"",
        firstAppearance:existingPerson?.firstAppearance||"",
        notes:existingPerson?.notes||"",
        customFields:Array.isArray(existingPerson?.customFields)?existingPerson.customFields:[],
        group,
        color:groupColor
      };
      if (id&&existingPerson) data.characters[data.characters.findIndex(item => item.id === id)] = person;
      else {
        $("#character-id").value=person.id;
        data.characters.push(person);
        $("#delete-character").style.display="inline-block";
        $("#open-character-record").style.display="inline-block";
      }
      if (group) data.characters.forEach(item => { if (item.group === group) item.color = person.color; });
      save(); renderCharacters(); renderCharacterRecords(); renderLibrary();
      return person;
    }
    $("#character-form").addEventListener("input",event=>{
      if(event.target.matches("#character-name,#character-role,#character-group"))saveCharacterRecord();
    });
    $("#character-form").addEventListener("submit",event=>{
      event.preventDefault();
      saveCharacterRecord();
    });
    $("#delete-character").addEventListener("click", () => {
      const id = $("#character-id").value;
      const person=data?.characters.find(item=>item.id===id);
      if(!person)return;
      requestDeleteConfirmation(`ลบตัวละคร “${person.name||"ตัวละครไม่มีชื่อ"}” และความสัมพันธ์ในแผนผังทั้งหมดหรือไม่?`,()=>{
        deleteCharacterById(id);
        characterDialog.close();
      },"ลบตัวละคร?","ลบตัวละคร");
    });
    const novelDialog = $("#novel-dialog");
    $("#create-novel").addEventListener("click", () => { $("#novel-form").reset(); novelDialog.showModal(); $("#new-novel-title").focus(); });
    $("#close-novel-dialog").addEventListener("click", () => novelDialog.close());
    $("#cancel-novel-dialog").addEventListener("click", () => novelDialog.close());
    const deleteNovelDialog=$("#delete-novel-dialog");
    const closeDeleteNovelDialog=()=>{
      deleteNovelDialog.close();
      $("#delete-novel-confirmation").value="";
      $("#confirm-delete-novel").disabled=true;
    };
    $("#close-delete-novel-dialog").addEventListener("click",closeDeleteNovelDialog);
    $("#cancel-delete-novel").addEventListener("click",closeDeleteNovelDialog);
    $("#delete-novel-confirmation").addEventListener("input",event=>{
      const project=workspace.projects.find(item=>item.id===deleteNovelDialog.dataset.novelId);
      $("#confirm-delete-novel").disabled=!project||event.target.value!==(project.title||"นิยายไม่มีชื่อ");
    });
    $("#confirm-delete-novel").addEventListener("click",async()=>{
      const project=workspace.projects.find(item=>item.id===deleteNovelDialog.dataset.novelId);
      if(!project||$("#delete-novel-confirmation").value!==(project.title||"นิยายไม่มีชื่อ"))return;
      const confirmButton=$("#confirm-delete-novel");
      confirmButton.disabled=true;
      let archiveCleanupError=null;
      try{
        await deleteChapterWordArchiveFilesForNovel(project.id);
      }catch(error){
        console.error("Could not remove Word archive for deleted novel:",error);
        archiveCleanupError=error;
      }
      try{
        if(window.indexedDB)await deleteLocalProjectSections(project.id,"local");
        if(authenticatedUser){
          if(window.indexedDB)await deleteLocalProjectSections(project.id,authenticatedUser.uid);
          if(firebaseDatabaseApi.remove)await firebaseDatabaseApi.remove(projectContentReference(authenticatedUser,project.id));
        }
      }catch(error){
        console.error("Could not remove split novel data:",error);
        window.alert(`ลบนิยายไม่สำเร็จ: ${error.message||"ลบข้อมูลที่แยกเก็บไว้ไม่ได้"}`);
        confirmButton.disabled=false;
        return;
      }
      pendingLegacyProjectPayloads.delete(legacyProjectKey(project.id));
      if(authenticatedUser)pendingLegacyProjectPayloads.delete(legacyProjectKey(project.id,authenticatedUser.uid));
      checkinProjectCache.delete(project.id);
      const deletingActiveProject=data?.id===project.id;
      workspace.projects=workspace.projects.filter(item=>item.id!==project.id);
      if(workspace.activeProjectId===project.id)workspace.activeProjectId=null;
      if(deletingActiveProject)data=null;
      if(checkinProjectId===project.id)checkinProjectId=workspace.projects[0]?.id||null;
      closeDeleteNovelDialog();
      save();
      if(deletingActiveProject)showPage("library");
      else renderLibrary();
      if(archiveCleanupError)window.alert(`ลบนิยายแล้ว แต่ลบไฟล์ Word ที่ผูกไว้ไม่สำเร็จ: ${archiveCleanupError.message||"เกิดข้อผิดพลาด"}`);
    });
    $("#novel-form").addEventListener("submit", event => {
      event.preventDefault();
      const project = makeNovel($("#new-novel-title").value.trim(), $("#new-novel-genre").value.trim());
      workspace.projects.push(project);
      save(); novelDialog.close(); renderLibrary(); openNovel(project.id);
    });
    refreshAllCustomSelects();
    $("#auth-retry").addEventListener("click",()=>{
      void retryCloudSync();
    });
    void initializeCloudSync();
