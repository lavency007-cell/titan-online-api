import{createWarFromDiplomaticPlay}from"./warcore.js";
import{newsFromEvent}from"./news.js";

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const B=async r=>{try{return await r.json()}catch{return{}}};
const P=r=>(r.headers.get("authorization")||r.headers.get("x-admin-token")||"").replace(/^Bearer\s+/i,"").trim();
const N=v=>Number(v||0);
const U=v=>String(v||"").trim().toUpperCase();
const NOW=()=>new Date().toISOString();
const DB=e=>e?.DB;
const clamp=(v,min=0,max=100)=>Math.max(min,Math.min(max,N(v)));

async function player(r,e){
 const db=DB(e),t=P(r);
 if(!db||!t)return null;
 try{
  let s=e.AUTH_KV?await e.AUTH_KV.get(`session:${t}`):null;
  if(s){
   s=JSON.parse(s);
   if(s?.player_id){
    const p=await db.prepare("SELECT * FROM players WHERE id=?").bind(N(s.player_id)).first();
    if(p)return p;
   }
  }
  const s2=await db.prepare("SELECT * FROM player_sessions WHERE token=? LIMIT 1").bind(t).first().catch(()=>null);
  if(s2?.player_id)return await db.prepare("SELECT * FROM players WHERE id=?").bind(N(s2.player_id)).first();
 }catch{}
 return null;
}

async function country(e,id){
 const db=DB(e);
 if(!db||!N(id))return null;
 return await db.prepare("SELECT * FROM countries WHERE id=? LIMIT 1").bind(N(id)).first().catch(()=>null);
}

async function schema(e){
 const db=DB(e);
 if(!db)return;
 const q=[
 `CREATE TABLE IF NOT EXISTS tw_diplomacy(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 country_a_id INTEGER NOT NULL,
 country_b_id INTEGER NOT NULL,
 trust REAL DEFAULT 50,
 tension REAL DEFAULT 0,
 trade REAL DEFAULT 0,
 military_cooperation REAL DEFAULT 0,
 economic_dependency REAL DEFAULT 0,
 public_opinion REAL DEFAULT 50,
 influence_a REAL DEFAULT 0,
 influence_b REAL DEFAULT 0,
 reputation_impact REAL DEFAULT 0,
 state TEXT DEFAULT 'NEUTRAL',
 last_action TEXT,
 last_action_at TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE UNIQUE INDEX IF NOT EXISTS idx_tw_diplomacy_pair ON tw_diplomacy(country_a_id,country_b_id)`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_plays(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 crisis_id INTEGER,
 initiator_country_id INTEGER,
 target_country_id INTEGER,
 status TEXT DEFAULT 'OPEN',
 demands TEXT,
 concessions TEXT,
 war_support REAL DEFAULT 0,
 peace_support REAL DEFAULT 50,
 international_interest REAL DEFAULT 0,
 escalation REAL DEFAULT 0,
 public_pressure REAL DEFAULT 0,
 economic_pressure REAL DEFAULT 0,
 military_pressure REAL DEFAULT 0,
 negotiation_progress REAL DEFAULT 0,
 deadline TEXT,
 outcome TEXT,
 war_authorized INTEGER DEFAULT 0,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_support(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 play_id INTEGER NOT NULL,
 country_id INTEGER NOT NULL,
 position TEXT DEFAULT 'NEUTRAL',
 weight REAL DEFAULT 1,
 interest REAL DEFAULT 50,
 reason TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(play_id,country_id)
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_actions(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 play_id INTEGER NOT NULL,
 country_id INTEGER NOT NULL,
 type TEXT NOT NULL,
 value REAL DEFAULT 0,
 data TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_demands(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 play_id INTEGER NOT NULL,
 country_id INTEGER NOT NULL,
 target_country_id INTEGER,
 type TEXT,
 title TEXT,
 description TEXT,
 value REAL DEFAULT 0,
 status TEXT DEFAULT 'OPEN',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_offers(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 play_id INTEGER NOT NULL,
 from_country_id INTEGER NOT NULL,
 to_country_id INTEGER NOT NULL,
 type TEXT,
 terms TEXT,
 status TEXT DEFAULT 'PENDING',
 parent_offer_id INTEGER,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 responded_at TEXT
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_events(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 play_id INTEGER NOT NULL,
 country_id INTEGER,
 type TEXT,
 title TEXT,
 content TEXT,
 data TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_negotiations(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 play_id INTEGER NOT NULL,
 country_a_id INTEGER NOT NULL,
 country_b_id INTEGER NOT NULL,
 status TEXT DEFAULT 'OPEN',
 progress REAL DEFAULT 0,
 rounds INTEGER DEFAULT 0,
 last_action TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_proposals(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 negotiation_id INTEGER NOT NULL,
 from_country_id INTEGER NOT NULL,
 to_country_id INTEGER NOT NULL,
 proposal TEXT,
 status TEXT DEFAULT 'PENDING',
 parent_proposal_id INTEGER,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 responded_at TEXT
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_treaties(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 country_a_id INTEGER NOT NULL,
 country_b_id INTEGER NOT NULL,
 type TEXT NOT NULL,
 status TEXT DEFAULT 'ACTIVE',
 title TEXT,
 terms TEXT,
 start_at TEXT DEFAULT CURRENT_TIMESTAMP,
 end_at TEXT,
 violations INTEGER DEFAULT 0,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_treaty_terms(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 treaty_id INTEGER NOT NULL,
 type TEXT,
 value REAL DEFAULT 0,
 data TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_treaty_violations(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 treaty_id INTEGER NOT NULL,
 country_id INTEGER,
 type TEXT,
 severity REAL DEFAULT 0,
 description TEXT,
 resolved INTEGER DEFAULT 0,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_reputation(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 country_id INTEGER UNIQUE,
 score REAL DEFAULT 50,
 treaties_honored INTEGER DEFAULT 0,
 treaties_broken INTEGER DEFAULT 0,
 diplomatic_success INTEGER DEFAULT 0,
 diplomatic_failures INTEGER DEFAULT 0,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_pressure(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 country_id INTEGER NOT NULL,
 source_country_id INTEGER,
 type TEXT,
 value REAL DEFAULT 0,
 reason TEXT,
 expires_at TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`,
 `CREATE TABLE IF NOT EXISTS tw_diplomatic_interventions(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 play_id INTEGER NOT NULL,
 country_id INTEGER NOT NULL,
 type TEXT,
 target_country_id INTEGER,
 value REAL DEFAULT 0,
 reason TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
 )`;
 for(const x of q)await db.prepare(x).run().catch(()=>{});
 const alters=[
  "ALTER TABLE tw_diplomatic_plays ADD COLUMN public_pressure REAL DEFAULT 0",
  "ALTER TABLE tw_diplomatic_plays ADD COLUMN economic_pressure REAL DEFAULT 0",
  "ALTER TABLE tw_diplomatic_plays ADD COLUMN military_pressure REAL DEFAULT 0",
  "ALTER TABLE tw_diplomatic_plays ADD COLUMN negotiation_progress REAL DEFAULT 0",
  "ALTER TABLE tw_diplomatic_events ADD COLUMN data TEXT",
  "ALTER TABLE tw_diplomatic_offers ADD COLUMN parent_offer_id INTEGER",
  "ALTER TABLE tw_diplomatic_proposals ADD COLUMN parent_proposal_id INTEGER"
 ];
 for(const x of alters)await db.prepare(x).run().catch(()=>{});
}

function normalizePair(a,b){
 a=N(a);b=N(b);
 return a<b?[a,b]:[b,a];
}

function calcState(x){
 const t=N(x.tension),trust=N(x.trust),mil=N(x.military_cooperation),trade=N(x.trade);
 if(t>=90)return"CONFRONTATIONAL";
 if(t>=75)return"HOSTILE";
 if(t>=60)return"STRAINED";
 if(trust>=80&&mil>=55)return"FRIENDLY";
 if(trust>=65&&trade>=45)return"COOPERATIVE";
 if(trust<35&&t>=40)return"HOSTILE";
 if(t>=30)return"COOL";
 return"NEUTRAL";
}

async function ensureRelation(e,a,b){
 const db=DB(e);
 [a,b]=normalizePair(a,b);
 let x=await db.prepare("SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1").bind(a,b).first();
 if(x)return x;
 await db.prepare("INSERT INTO tw_diplomacy(country_a_id,country_b_id,trust,tension,trade,military_cooperation,economic_dependency,public_opinion,influence_a,influence_b,reputation_impact,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(a,b,50,0,0,0,0,50,0,0,0,"NEUTRAL").run();
 return await db.prepare("SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1").bind(a,b).first();
}

async function relation(e,a,b){
 if(!N(a)||!N(b)||N(a)===N(b))return null;
 return await ensureRelation(e,a,b);
}

async function relationView(e,x,a,b){
 if(!x)return null;
 const [ca,cb]=await Promise.all([country(e,a),country(e,b)]);
 return{
  ...x,
  country_a:ca?.name||`Country ${a}`,
  country_b:cb?.name||`Country ${b}`,
  relationship_state:x.state||calcState(x),
  trust:N(x.trust),
  tension:N(x.tension),
  trade:N(x.trade),
  military_cooperation:N(x.military_cooperation),
  economic_dependency:N(x.economic_dependency),
  public_opinion:N(x.public_opinion),
  influence_a:N(x.influence_a),
  influence_b:N(x.influence_b)
 };
}

function actionEffects(type){
 const t=U(type);
 const m={
  TRADE:{trust:3,tension:-2,trade:8,economic_dependency:5},
  DIPLOMATIC_GESTURE:{trust:5,tension:-4,public_opinion:3},
  MEDIATION:{trust:4,tension:-6,public_opinion:2},
  MILITARY_COOPERATION:{trust:5,tension:-2,military_cooperation:10},
  ECONOMIC_PARTNERSHIP:{trust:4,tension:-3,trade:10,economic_dependency:8},
  PUBLIC_SUPPORT:{trust:2,tension:-1,public_opinion:6},
  PRESSURE:{trust:-4,tension:7,public_opinion:-2},
  THREAT:{trust:-8,tension:12,public_opinion:4},
  DEESCALATE:{trust:4,tension:-8,public_opinion:2},
  BUILD_INFLUENCE:{trust:1,influence:8},
  NEGOTIATE:{trust:2,tension:-3,public_opinion:1},
  CONCEDE:{trust:5,tension:-7,public_opinion:-2},
  ESCALATE:{trust:-5,tension:9,public_opinion:4},
  PUBLIC_CAMPAIGN:{trust:-2,tension:4,public_opinion:7},
  SECURITY_GUARANTEE:{trust:4,tension:-3,military_cooperation:5},
  ECONOMIC_PRESSURE:{trust:-4,tension:6,economic_dependency:-4,public_opinion:-1}
 };
 return m[t]||{};
}

async function updateRelation(e,a,b,type,value=1){
 const db=DB(e);
 let x=await relation(e,a,b);
 if(!x)return null;
 const z=actionEffects(type),f=Math.max(.25,N(value));
 let trust=clamp(N(x.trust)+N(z.trust)*f);
 let tension=clamp(N(x.tension)+N(z.tension)*f);
 let trade=clamp(N(x.trade)+N(z.trade)*f);
 let mil=clamp(N(x.military_cooperation)+N(z.military_cooperation)*f);
 let dep=clamp(N(x.economic_dependency)+N(z.economic_dependency)*f);
 let pub=clamp(N(x.public_opinion)+N(z.public_opinion)*f);
 let ia=N(x.influence_a),ib=N(x.influence_b);
 if(z.influence){
  if(N(a)===N(x.country_a_id))ia=clamp(ia+N(z.influence)*f);
  else ib=clamp(ib+N(z.influence)*f);
 }
 const state=calcState({trust,tension,trade,military_cooperation:mil});
 [a,b]=normalizePair(a,b);
 await db.prepare("UPDATE tw_diplomacy SET trust=?,tension=?,trade=?,military_cooperation=?,economic_dependency=?,public_opinion=?,influence_a=?,influence_b=?,state=?,last_action=?,last_action_at=?,updated_at=? WHERE country_a_id=? AND country_b_id=?").bind(trust,tension,trade,mil,dep,pub,ia,ib,state,U(type),NOW(),NOW(),a,b).run();
 return await db.prepare("SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=?").bind(a,b).first();
}

async function reputation(e,c,delta,field=""){
 const db=DB(e);
 let x=await db.prepare("SELECT * FROM tw_diplomatic_reputation WHERE country_id=?").bind(N(c)).first();
 if(!x){
  await db.prepare("INSERT INTO tw_diplomatic_reputation(country_id,score) VALUES(?,?)").bind(N(c),clamp(50+N(delta))).run();
 }else{
  const score=clamp(N(x.score)+N(delta));
  let sql="UPDATE tw_diplomatic_reputation SET score=?,updated_at=CURRENT_TIMESTAMP";
  const args=[score];
  if(field==="honor"){sql+=",treaties_honored=treaties_honored+1"}
  if(field==="break"){sql+=",treaties_broken=treaties_broken+1"}
  if(field==="success"){sql+=",diplomatic_success=diplomatic_success+1"}
  if(field==="failure"){sql+=",diplomatic_failures=diplomatic_failures+1"}
  sql+=" WHERE country_id=?";
  args.push(N(c));
  await db.prepare(sql).bind(...args).run();
 }
 return await db.prepare("SELECT * FROM tw_diplomatic_reputation WHERE country_id=?").bind(N(c)).first();
}

async function logEvent(e,playId,countryId,type,title,content,data={}){
 const db=DB(e);
 await db.prepare("INSERT INTO tw_diplomatic_events(play_id,country_id,type,title,content,data,created_at) VALUES(?,?,?,?,?,?,?)").bind(N(playId)||0,N(countryId)||null,U(type),title,content,JSON.stringify(data||{}),NOW()).run().catch(()=>{});
 if(N(playId)){
  await newsFromEvent(e,{
   category:"DIPLOMACY",
   source:"DIPLOMACY_CORE",
   play_id:N(playId),
   country_id:N(countryId)||null,
   importance:Math.max(1,Math.min(5,N(data?.importance)||2)),
   title,
   content
  }).catch(()=>{});
 }
}

async function relationAction(r,e){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const b=await B(r);
 const a=N(p.country_id),target=N(b.target_country_id||b.country_id);
 if(!a||!target||a===target)return J({success:false,error:"کشور مقصد نامعتبر است"},400);
 const type=U(b.type||b.action);
 const allowed=["TRADE","DIPLOMATIC_GESTURE","MEDIATION","MILITARY_COOPERATION","ECONOMIC_PARTNERSHIP","PUBLIC_SUPPORT","PRESSURE","THREAT","DEESCALATE","BUILD_INFLUENCE"];
 if(!allowed.includes(type))return J({success:false,error:"اقدام دیپلماتیک نامعتبر است"},400);
 const x=await updateRelation(e,a,target,type,clamp(b.value||1,.25,3));
 const db=DB(e);
 await db.prepare("INSERT INTO tw_diplomatic_actions(play_id,country_id,type,value,data,created_at) VALUES(?,?,?,?,?,?)").bind(0,a,type,N(b.value||1),JSON.stringify(b),NOW()).run().catch(()=>{});
 await reputation(e,a,type==="THREAT"||type==="PRESSURE"?-1:1,type==="THREAT"?"failure":"success");
 return J({success:true,action:type,relation:await relationView(e,x,a,target)});
}

async function relationList(r,e){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const db=DB(e),rows=await db.prepare("SELECT * FROM tw_diplomacy WHERE country_a_id=? OR country_b_id=? ORDER BY updated_at DESC").bind(N(p.country_id),N(p.country_id)).all();
 const out=[];
 for(const x of rows.results||[]){
  const other=N(x.country_a_id)===N(p.country_id)?N(x.country_b_id):N(x.country_a_id);
  out.push(await relationView(e,x,x.country_a_id,x.country_b_id));
  out[out.length-1].other_country_id=other;
 }
 return J({success:true,relations:out});
}

async function createPlay(r,e){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const b=await B(r),initiator=N(p.country_id),target=N(b.target_country_id||b.country_id);
 if(!initiator||!target||initiator===target)return J({success:false,error:"طرف‌های بازی دیپلماتیک نامعتبر هستند"},400);
 const rel=await relation(e,initiator,target);
 const force=U(b.force)==="TRUE";
 if(N(rel.tension)<25&&!force)return J({success:false,error:"تنش برای ایجاد بازی دیپلماتیک کافی نیست",tension:N(rel.tension),required:25},400);
 const crisisId=N(b.crisis_id)||null;
 if(crisisId){
  const existing=await DB(e).prepare("SELECT * FROM tw_diplomatic_plays WHERE crisis_id=? AND status IN ('OPEN','WAR_AUTHORIZED','WAR_ACTIVE') ORDER BY id DESC LIMIT 1").bind(crisisId).first();
  if(existing)return J({success:true,already_exists:true,play:await getPlayObject(e,N(existing.id))});
 }
 const deadline=b.deadline||new Date(Date.now()+72*3600000).toISOString();
 const demands=b.demands||[];
 const concessions=b.concessions||[];
 const db=DB(e);
 const q=await db.prepare("INSERT INTO tw_diplomatic_plays(crisis_id,initiator_country_id,target_country_id,status,demands,concessions,war_support,peace_support,international_interest,escalation,public_pressure,economic_pressure,military_pressure,negotiation_progress,deadline,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(crisisId,initiator,target,"OPEN",JSON.stringify(demands),JSON.stringify(concessions),0,50,50,N(rel.tension),0,0,0,0,deadline,NOW(),NOW()).run();
 const id=N(q.meta?.last_row_id);
 await db.prepare("INSERT INTO tw_diplomatic_negotiations(play_id,country_a_id,country_b_id,status,progress,rounds,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").bind(id,initiator,target,"OPEN",0,0,NOW(),NOW()).run().catch(()=>{});
 await logEvent(e,id,initiator,"PLAY_CREATED","بازی دیپلماتیک آغاز شد",`کشور ${initiator} یک بازی دیپلماتیک علیه کشور ${target} آغاز کرد.`,{importance:3});
 await recalcPlay(e,id);
 return J({success:true,play:await getPlayObject(e,id)});
}

async function getPlayObject(e,id){
 const db=DB(e),x=await db.prepare("SELECT * FROM tw_diplomatic_plays WHERE id=?").bind(N(id)).first();
 if(!x)return null;
 const [a,b]=await Promise.all([country(e,x.initiator_country_id),country(e,x.target_country_id)]);
 const supports=await db.prepare("SELECT * FROM tw_diplomatic_support WHERE play_id=? ORDER BY weight DESC").bind(N(id)).all().catch(()=>({results:[]}));
 const actions=await db.prepare("SELECT * FROM tw_diplomatic_actions WHERE play_id=? ORDER BY id DESC LIMIT 50").bind(N(id)).all().catch(()=>({results:[]}));
 const demands=await db.prepare("SELECT * FROM tw_diplomatic_demands WHERE play_id=? ORDER BY id DESC").bind(N(id)).all().catch(()=>({results:[]}));
 const offers=await db.prepare("SELECT * FROM tw_diplomatic_offers WHERE play_id=? ORDER BY id DESC").bind(N(id)).all().catch(()=>({results:[]}));
 const events=await db.prepare("SELECT * FROM tw_diplomatic_events WHERE play_id=? ORDER BY id DESC LIMIT 50").bind(N(id)).all().catch(()=>({results:[]}));
 const neg=await db.prepare("SELECT * FROM tw_diplomatic_negotiations WHERE play_id=? ORDER BY id DESC LIMIT 1").bind(N(id)).first().catch(()=>null);
 return{
  ...x,
  initiator_country:a?.name||`Country ${x.initiator_country_id}`,
  target_country:b?.name||`Country ${x.target_country_id}`,
  demands:JSONSAFE(x.demands,[]),
  concessions:JSONSAFE(x.concessions,[]),
  supports:supports.results||[],
  actions:actions.results||[],
  demands_list:demands.results||[],
  offers:offers.results||[],
  events:events.results||[],
  negotiation:neg||null
 };
}

async function getPlay(r,e,id){
 await schema(e);
 const x=await getPlayObject(e,id);
 if(!x)return J({success:false,error:"بازی دیپلماتیک پیدا نشد"},404);
 return J({success:true,play:x});
}

async function support(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const b=await B(r),position=U(b.position||"NEUTRAL");
 if(!["SUPPORT","OPPOSE","NEUTRAL"].includes(position))return J({success:false,error:"موضع نامعتبر است"},400);
 const play=await getPlayObject(e,id);
 if(!play)return J({success:false,error:"بازی پیدا نشد"},404);
 const db=DB(e);
 await db.prepare("INSERT INTO tw_diplomatic_support(play_id,country_id,position,weight,interest,reason,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(play_id,country_id) DO UPDATE SET position=excluded.position,weight=excluded.weight,interest=excluded.interest,reason=excluded.reason").bind(N(id),N(p.country_id),position,clamp(b.weight||1,.25,5),clamp(b.interest||50),String(b.reason||""),NOW()).run();
 await logEvent(e,id,N(p.country_id),"SUPPORT_CHANGED","موضع دیپلماتیک تغییر کرد",`کشور ${p.country_id} موضع خود را روی ${position} قرار داد.`,{importance:2});
 await recalcPlay(e,id);
 return J({success:true,play:await getPlayObject(e,id)});
}

async function addDemand(r,e,id){
 const p=await player(r,e);
 if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);
 const play=await getPlayObject(e,id);
 if(!play)return J({success:false,error:"بازی پیدا نشد"},404);
 if(![N(play.initiator_country_id),N(play.target_country_id)].includes(N(p.country_id)))return J({success:false,error:"شما عضو این بازی نیستید"},403);
 const b=await B(r),type=U(b.type||"POLITICAL");
 const db=DB(e);
 await db.prepare("INSERT INTO tw_diplomatic_demands(play_id,country_id,target_country_id,type,title,description,value,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
.bind(
    N(id),
    N(p.country_id),
    N(b.target_country_id||play.target_country_id),
    type,
    String(b.title||"خواسته دیپلماتیک"),
    String(b.description||""),
    N(b.value||0),
    "OPEN",
    NOW()
)
.run();

await logEvent(
    e,
    id,
    N(p.country_id),
    "DEMAND",
    "خواسته جدید مطرح شد",
    String(b.title||"خواسته دیپلماتیک"),
    {
        importance:3,
        demand_type:type,
        value:N(b.value||0)
    }
);

await recalcPlay(e,id);

return J({
    success:true,
    demand_created:true,
    play:await getPlayObject(e,id)
});
}

async function offer(r,e,id){
    const p=await player(r,e);
    if(!p)return J({success:false,error:"احراز هویت ناموفق است"},401);

    const play=await getPlayObject(e,id);
    if(!play)return J({success:false,error:"بازی پیدا نشد"},404);

    if(![
        N(play.initiator_country_id),
        N(play.target_country_id)
    ].includes(N(p.country_id)))return J({
        success:false,
        error:"شما عضو این بازی نیستید"
    },403);

    const b=await B(r);

    const to=N(b.to_country_id)||(
        N(play.initiator_country_id)===N(p.country_id)
        ?N(play.target_country_id)
        :N(play.initiator_country_id)
    );

    if(!to)return J({
        success:false,
        error:"کشور مقصد پیشنهاد مشخص نیست"
    },400);

    const db=DB(e);

    const terms=b.terms||{
        title:b.title||"پیشنهاد دیپلماتیک",
        description:b.description||"",
        value:N(b.value||0)
    };

    await db.prepare(
        "INSERT INTO tw_diplomatic_offers(play_id,from_country_id,to_country_id,type,terms,status,parent_offer_id,created_at) VALUES(?,?,?,?,?,?,?,?)"
    ).bind(
        N(id),
        N(p.country_id),
        to,
        U(b.type||"PEACE"),
        JSON.stringify(terms),
        "PENDING",
        N(b.parent_offer_id)||null,
        NOW()
    ).run();

    await db.prepare(
        "UPDATE tw_diplomatic_negotiations SET rounds=rounds+1,updated_at=? WHERE play_id=?"
    ).bind(NOW(),N(id)).run().catch(()=>{});

    await logEvent(
        e,
        id,
        N(p.country_id),
        "OFFER",
        "پیشنهاد دیپلماتیک ارسال شد",
        "یک پیشنهاد جدید در مذاکرات ثبت شد.",
        {
            importance:3,
            offer_type:U(b.type||"PEACE")
        }
    );

    await recalcPlay(e,id);

    return J({
        success:true,
        offer_created:true,
        play:await getPlayObject(e,id)
    });
}

async function offerResponse(r,e,id){
    const p=await player(r,e);
    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const b=await B(r);
    const offerId=N(b.offer_id);

    if(!offerId)return J({
        success:false,
        error:"شناسه پیشنهاد نامعتبر است"
    },400);

    const db=DB(e);

    const o=await db.prepare(
        "SELECT * FROM tw_diplomatic_offers WHERE id=? AND play_id=?"
    ).bind(offerId,N(id)).first();

    if(!o)return J({
        success:false,
        error:"پیشنهاد پیدا نشد"
    },404);

    if(N(o.to_country_id)!==N(p.country_id))return J({
        success:false,
        error:"این پیشنهاد برای کشور شما نیست"
    },403);

    if(U(o.status)!=="PENDING")return J({
        success:false,
        error:"این پیشنهاد قبلاً پاسخ داده شده است"
    },400);

    const s=U(b.status||"REJECTED");

    if(!["ACCEPTED","REJECTED","COUNTER"].includes(s))return J({
        success:false,
        error:"پاسخ پیشنهاد نامعتبر است"
    },400);

    await db.prepare(
        "UPDATE tw_diplomatic_offers SET status=?,responded_at=? WHERE id=?"
    ).bind(s,NOW(),offerId).run();

    if(s==="ACCEPTED"){
        await db.prepare(
            "UPDATE tw_diplomatic_negotiations SET progress=MIN(100,progress+20),updated_at=? WHERE play_id=?"
        ).bind(NOW(),N(id)).run().catch(()=>{});

        await updateRelation(
            e,
            N(o.from_country_id),
            N(o.to_country_id),
            "CONCEDE",
            1
        );
    }else if(s==="COUNTER"){
        await db.prepare(
            "UPDATE tw_diplomatic_negotiations SET progress=MIN(100,progress+5),rounds=rounds+1,updated_at=? WHERE play_id=?"
        ).bind(NOW(),N(id)).run().catch(()=>{});

        if(b.counter_terms){
            await db.prepare(
                "INSERT INTO tw_diplomatic_offers(play_id,from_country_id,to_country_id,type,terms,status,parent_offer_id,created_at) VALUES(?,?,?,?,?,?,?,?)"
            ).bind(
                N(id),
                N(p.country_id),
                N(o.from_country_id),
                U(b.type||o.type||"PEACE"),
                JSON.stringify(b.counter_terms),
                "PENDING",
                offerId,
                NOW()
            ).run().catch(()=>{});
        }
    }else{
        await db.prepare(
            "UPDATE tw_diplomatic_negotiations SET progress=MAX(0,progress-10),updated_at=? WHERE play_id=?"
        ).bind(NOW(),N(id)).run().catch(()=>{});
    }

    await logEvent(
        e,
        id,
        N(p.country_id),
        "OFFER_RESPONSE",
        "پاسخ به پیشنهاد دیپلماتیک ثبت شد",
        `پیشنهاد ${offerId}: ${s}`,
        {
            importance:4,
            offer_id:offerId,
            status:s
        }
    );

    await recalcPlay(e,id);

    return J({
        success:true,
        status:s,
        play:await getPlayObject(e,id)
    });
}

async function action(r,e,id){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const play=await getPlayObject(e,id);

    if(!play)return J({
        success:false,
        error:"بازی پیدا نشد"
    },404);

    if(![
        N(play.initiator_country_id),
        N(play.target_country_id)
    ].includes(N(p.country_id)))return J({
        success:false,
        error:"شما عضو این بازی نیستید"
    },403);

    const b=await B(r);
    const type=U(b.type||b.action);

    const allowed=[
        "NEGOTIATE",
        "CONCEDE",
        "PRESSURE",
        "MEDIATE",
        "ESCALATE",
        "DEESCALATE",
        "PUBLIC_CAMPAIGN",
        "SECURITY_GUARANTEE",
        "ECONOMIC_PRESSURE"
    ];

    if(!allowed.includes(type))return J({
        success:false,
        error:"اقدام نامعتبر است"
    },400);

    const db=DB(e);
    const v=clamp(b.value||1,.25,3);

    await db.prepare(
        "INSERT INTO tw_diplomatic_actions(play_id,country_id,type,value,data,created_at) VALUES(?,?,?,?,?,?)"
    ).bind(
        N(id),
        N(p.country_id),
        type,
        v,
        JSON.stringify(b),
        NOW()
    ).run();

    const other=
        N(play.initiator_country_id)===N(p.country_id)
        ?N(play.target_country_id)
        :N(play.initiator_country_id);

    await updateRelation(
        e,
        N(p.country_id),
        other,
        type,
        v
    );

    await logEvent(
        e,
        id,
        N(p.country_id),
        type,
        "اقدام دیپلماتیک انجام شد",
        `کشور ${p.country_id} اقدام ${type} را انجام داد.`,
        {
            importance:
                type==="ESCALATE"||
                type==="PRESSURE"
                ?3
                :2,
            value:v
        }
    );

    await recalcPlay(e,id);

    return J({
        success:true,
        action:type,
        play:await getPlayObject(e,id)
    });
}

async function mediate(r,e,id){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const play=await getPlayObject(e,id);

    if(!play)return J({
        success:false,
        error:"بازی پیدا نشد"
    },404);

    if([
        N(play.initiator_country_id),
        N(play.target_country_id)
    ].includes(N(p.country_id)))return J({
        success:false,
        error:"کشورهای درگیر نمی‌توانند میانجی بی‌طرف باشند"
    },403);

    const b=await B(r);
    const db=DB(e);

    await db.prepare(
        "INSERT INTO tw_diplomatic_interventions(play_id,country_id,type,value,reason,created_at) VALUES(?,?,?,?,?,?)"
    ).bind(
        N(id),
        N(p.country_id),
        "MEDIATION",
        10,
        String(b.reason||"میانجی‌گری دیپلماتیک"),
        NOW()
    ).run();

    await db.prepare(
        "INSERT INTO tw_diplomatic_support(play_id,country_id,position,weight,interest,reason,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(play_id,country_id) DO UPDATE SET position='NEUTRAL',weight=excluded.weight,interest=excluded.interest,reason=excluded.reason"
    ).bind(
        N(id),
        N(p.country_id),
        "NEUTRAL",
        1.5,
        70,
        "Mediation",
        NOW()
    ).run();

    await logEvent(
        e,
        id,
        N(p.country_id),
        "MEDIATION",
        "میانجی‌گری آغاز شد",
        "یک کشور ثالث برای کاهش تنش وارد مذاکرات شد.",
        {
            importance:4
        }
    );

    await recalcPlay(e,id);

    return J({
        success:true,
        mediation:true,
        play:await getPlayObject(e,id)
    });
      }
async function recalcPlay(e,id){
    const db=DB(e);

    const p=await db.prepare(
        "SELECT * FROM tw_diplomatic_plays WHERE id=?"
    ).bind(N(id)).first();

    if(!p)return null;

    const rel=await relation(
        e,
        p.initiator_country_id,
        p.target_country_id
    );

    const supports=await db.prepare(
        "SELECT * FROM tw_diplomatic_support WHERE play_id=?"
    ).bind(N(id)).all().catch(()=>({results:[]}));

    const actions=await db.prepare(
        "SELECT * FROM tw_diplomatic_actions WHERE play_id=?"
    ).bind(N(id)).all().catch(()=>({results:[]}));

    const neg=await db.prepare(
        "SELECT * FROM tw_diplomatic_negotiations WHERE play_id=? ORDER BY id DESC LIMIT 1"
    ).bind(N(id)).first().catch(()=>null);

    let war=N(rel?.tension)*.35;
    let peace=55-N(rel?.tension)*.15;
    let intl=50;
    let pub=0;
    let econ=0;
    let mil=0;
    let esc=N(rel?.tension);

    for(const s of supports.results||[]){
        const w=N(s.weight)||1;
        const interest=N(s.interest)||50;

        if(U(s.position)==="SUPPORT")war+=8*w;
        if(U(s.position)==="OPPOSE")peace+=8*w;

        intl+=((interest-50)*.2)*w;
    }

    for(const a of actions.results||[]){
        const v=N(a.value)||1;
        const t=U(a.type);

        if([
            "ESCALATE",
            "THREAT",
            "PRESSURE",
            "ECONOMIC_PRESSURE"
        ].includes(t)){
            war+=3*v;
            esc+=4*v;
        }

        if([
            "DEESCALATE",
            "NEGOTIATE",
            "CONCEDE",
            "MEDIATE"
        ].includes(t)){
            peace+=4*v;
            esc-=4*v;
        }

        if(t==="PUBLIC_CAMPAIGN")pub+=5*v;
        if(t==="ECONOMIC_PRESSURE")econ+=7*v;

        if(t==="PRESSURE"||t==="THREAT")mil+=5*v;
    }

    const progress=clamp(
        N(neg?.progress)+
        Math.max(0,peace-war)*.08
    );

    war=clamp(war);
    peace=clamp(peace);
    intl=clamp(intl);
    pub=clamp(pub+N(p.public_pressure));
    econ=clamp(econ+N(p.economic_pressure));
    mil=clamp(mil+N(p.military_pressure));
    esc=clamp(esc);

    await db.prepare(
        "UPDATE tw_diplomatic_plays SET war_support=?,peace_support=?,international_interest=?,public_pressure=?,economic_pressure=?,military_pressure=?,negotiation_progress=?,escalation=?,updated_at=? WHERE id=?"
    ).bind(
        war,
        peace,
        intl,
        pub,
        econ,
        mil,
        progress,
        esc,
        NOW(),
        N(id)
    ).run();

    return await db.prepare(
        "SELECT * FROM tw_diplomatic_plays WHERE id=?"
    ).bind(N(id)).first();
}

async function resolvePlay(r,e,id){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const pl=await getPlayObject(e,id);

    if(!pl)return J({
        success:false,
        error:"بازی پیدا نشد"
    },404);

    if(![
        N(pl.initiator_country_id),
        N(pl.target_country_id)
    ].includes(N(p.country_id)))return J({
        success:false,
        error:"شما در این بازی حضور ندارید"
    },403);

    await recalcPlay(e,id);

    const x=await DB(e).prepare(
        "SELECT * FROM tw_diplomatic_plays WHERE id=?"
    ).bind(N(id)).first();

    let outcome="NEGOTIATION";

    if(
        N(x.peace_support)>=65&&
        N(x.peace_support)>N(x.war_support)
    ){
        outcome="AGREEMENT";
    }else if(
        N(x.war_support)>=70&&
        N(x.war_support)>N(x.peace_support)
    ){
        outcome="WAR";
    }else if(
        N(x.negotiation_progress)>=80
    ){
        outcome="AGREEMENT";
    }

    const status=
        outcome==="WAR"
        ?"WAR_AUTHORIZED"
        :"RESOLVED";

    await DB(e).prepare(
        "UPDATE tw_diplomatic_plays SET status=?,outcome=?,war_authorized=?,updated_at=? WHERE id=?"
    ).bind(
        status,
        outcome,
        outcome==="WAR"?1:0,
        NOW(),
        N(id)
    ).run();

    await logEvent(
        e,
        id,
        N(p.country_id),
        "RESOLVED",
        "نتیجه بازی دیپلماتیک مشخص شد",
        `نتیجه: ${outcome}`,
        {
            importance:5,
            outcome
        }
    );

    return J({
        success:true,
        outcome,
        status,
        play:await getPlayObject(e,id)
    });
}

async function authorizeWar(r,e,id){
    const db=DB(e);

    if(!db)return J({
        success:false,
        error:"اتصال دیتابیس برقرار نیست"
    },500);

    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    await schema(e);

    const pid=N(id);

    if(!pid)return J({
        success:false,
        error:"شناسه بازی دیپلماتیک نامعتبر است"
    },400);

    const pl=await getPlayObject(e,pid);

    if(!pl)return J({
        success:false,
        error:"بازی دیپلماتیک پیدا نشد"
    },404);

    const initiator=N(pl.initiator_country_id);
    const target=N(pl.target_country_id);

    if(!initiator||!target)return J({
        success:false,
        error:"طرف‌های بازی دیپلماتیک مشخص نیستند"
    },400);

    if(N(p.country_id)!==initiator)return J({
        success:false,
        error:"فقط کشور آغازکننده می‌تواند جنگ را مجاز کند"
    },403);

    const status=U(pl.status);

    if(["WAR_AUTHORIZED","WAR","WAR_ACTIVE"].includes(status)){
        const existing=await db.prepare(
            "SELECT * FROM tw_wars WHERE diplomatic_play_id=? ORDER BY id DESC LIMIT 1"
        ).bind(pid).first().catch(()=>null);

        if(existing)return J({
            success:true,
            already_authorized:true,
            war_created:true,
            war_id:N(existing.id),
            status:existing.status,
            diplomatic_play_id:pid,
            crisis_id:N(pl.crisis_id)||null,
            war:existing
        });
    }

    const ws=N(pl.war_support);
    const esc=N(pl.escalation);

    if(ws<60)return J({
        success:false,
        error:"حمایت جنگی هنوز برای آغاز جنگ کافی نیست",
        code:"WAR_SUPPORT_TOO_LOW",
        war_support:ws,
        required:60
    },400);

    if(esc<50)return J({
        success:false,
        error:"تنش بازی هنوز برای آغاز جنگ کافی نیست",
        code:"ESCALATION_TOO_LOW",
        escalation:esc,
        required:50
    },400);

    const rel=await db.prepare(
        "SELECT * FROM tw_diplomacy WHERE (country_a_id=? AND country_b_id=?) OR (country_a_id=? AND country_b_id=?) LIMIT 1"
    ).bind(
        initiator,
        target,
        target,
        initiator
    ).first().catch(()=>null);

    const tension=N(rel?.tension);

    if(tension<40)return J({
        success:false,
        error:"تنش میان دو کشور هنوز به سطح لازم نرسیده است",
        code:"TENSION_TOO_LOW",
        tension,
        required:40
    },400);

    await db.prepare(
        "UPDATE tw_diplomatic_plays SET status='WAR_AUTHORIZED',war_authorized=1,updated_at=? WHERE id=?"
    ).bind(NOW(),pid).run();

    await logEvent(
        e,
        pid,
        N(p.country_id),
        "WAR_AUTHORIZED",
        "مجوز جنگ صادر شد",
        "بازی دیپلماتیک پس از عبور از آستانه‌های سیاسی وارد War Core شد.",
        {
            importance:5,
            war_support:ws,
            escalation:esc,
            tension
        }
    );

    const core=await createWarFromDiplomaticPlay(
        e,
        pid,
        {
            player_id:N(p.id),
            crisis_id:N(pl.crisis_id)||null
        }
    );

    if(!core?.success){
        await db.prepare(
            "UPDATE tw_diplomatic_plays SET status='WAR_AUTHORIZATION_FAILED',war_authorized=0,updated_at=? WHERE id=?"
        ).bind(NOW(),pid).run().catch(()=>{});

        await logEvent(
            e,
            pid,
            N(p.country_id),
            "WAR_CORE_FAILED",
            "فعال‌سازی جنگ ناموفق بود",
            core?.error||"War Core نتوانست جنگ را ایجاد کند.",
            {
                importance:5
            }
        );

        return J({
            success:false,
            error:core?.error||"War Core نتوانست جنگ را ایجاد کند",
            code:core?.code||"WAR_CORE_FAILED",
            war_core:core
        },500);
    }

    await db.prepare(
        "UPDATE tw_diplomatic_plays SET status='WAR_ACTIVE',war_authorized=1,updated_at=? WHERE id=?"
    ).bind(NOW(),pid).run().catch(()=>{});

    await logEvent(
        e,
        pid,
        N(p.country_id),
        "WAR_ACTIVE",
        "جنگ فعال شد",
        "جنگ دیپلماتیک به War Core منتقل شد و اکنون فعال است.",
        {
            importance:5,
            war_id:N(core.war_id)
        }
    );

    return J({
        success:true,
        authorized:true,
        war_created:true,
        war_id:N(core.war_id),
        diplomatic_play_id:pid,
        crisis_id:N(core.crisis_id||pl.crisis_id)||null,
        status:"WAR_ACTIVE",
        attacker_country_id:N(core.attacker_country_id||initiator),
        defender_country_id:N(core.defender_country_id||target),
        target_region_id:N(core.region_id),
        war:core.war||null
    });
}

async function createTreaty(r,e){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const b=await B(r);

    const a=N(p.country_id);
    const bb=N(b.target_country_id||b.country_id);

    if(!a||!bb||a===bb)return J({
        success:false,
        error:"کشور مقصد نامعتبر است"
    },400);

    const type=U(b.type||"NON_AGGRESSION");

    const allowed=[
        "TRADE_AGREEMENT",
        "ECONOMIC_PARTNERSHIP",
        "NON_AGGRESSION",
        "DEFENSE_PACT",
        "MILITARY_COOPERATION",
        "CEASEFIRE",
        "PEACE_TREATY",
        "DIPLOMATIC_RECOGNITION"
    ];

    if(!allowed.includes(type))return J({
        success:false,
        error:"نوع قرارداد نامعتبر است"
    },400);

    const db=DB(e);

    const existing=await db.prepare(
        "SELECT * FROM tw_diplomatic_treaties WHERE ((country_a_id=? AND country_b_id=?) OR (country_a_id=? AND country_b_id=?)) AND type=? AND status='ACTIVE' LIMIT 1"
    ).bind(a,bb,bb,a,type).first().catch(()=>null);

    if(existing)return J({
        success:false,
        error:"قرارداد مشابه از قبل فعال است",
        treaty:existing
    },409);

    const terms=JSON.stringify(b.terms||{});

    const q=await db.prepare(
        "INSERT INTO tw_diplomatic_treaties(country_a_id,country_b_id,type,status,title,terms,start_at,end_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)"
    ).bind(
        a,
        bb,
        type,
        "ACTIVE",
        String(b.title||type),
        terms,
        NOW(),
        b.end_at||null,
        NOW(),
        NOW()
    ).run();

    const id=N(q.meta?.last_row_id);

    await updateRelation(e,a,bb,"DIPLOMATIC_GESTURE",1);

    await reputation(e,a,2,"success");

    await logEvent(
        e,
        0,
        a,
        "TREATY_SIGNED",
        "قرارداد دیپلماتیک امضا شد",
        `قرارداد ${type} میان دو کشور ایجاد شد.`,
        {
            importance:4,
            treaty_id:id
        }
    );

    return J({
        success:true,
        treaty:await db.prepare(
            "SELECT * FROM tw_diplomatic_treaties WHERE id=?"
        ).bind(id).first()
    });
}

async function treatyList(r,e){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const db=DB(e);

    const x=await db.prepare(
        "SELECT * FROM tw_diplomatic_treaties WHERE country_a_id=? OR country_b_id=? ORDER BY id DESC"
    ).bind(N(p.country_id),N(p.country_id)).all();

    return J({
        success:true,
        treaties:x.results||[]
    });
}

async function treatyViolation(r,e,id){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const db=DB(e);

    const t=await db.prepare(
        "SELECT * FROM tw_diplomatic_treaties WHERE id=?"
    ).bind(N(id)).first();

    if(!t)return J({
        success:false,
        error:"قرارداد پیدا نشد"
    },404);

    if(![
        N(t.country_a_id),
        N(t.country_b_id)
    ].includes(N(p.country_id)))return J({
        success:false,
        error:"شما عضو این قرارداد نیستید"
    },403);

    const b=await B(r);

    const severity=clamp(b.severity||10);
    const type=U(b.type||"VIOLATION");

    await db.prepare(
        "INSERT INTO tw_diplomatic_treaty_violations(treaty_id,country_id,type,severity,description,created_at) VALUES(?,?,?,?,?,?)"
    ).bind(
        N(id),
        N(p.country_id),
        type,
        severity,
        String(b.description||"نقض قرارداد"),
        NOW()
    ).run();

    await db.prepare(
        "UPDATE tw_diplomatic_treaties SET violations=violations+1,status=CASE WHEN ? >= 70 THEN 'BROKEN' ELSE status END,updated_at=? WHERE id=?"
    ).bind(
        severity,
        NOW(),
        N(id)
    ).run();

    await reputation(
        e,
        p.country_id,
        -Math.max(2,severity*.12),
        "break"
    );

    await updateRelation(
        e,
        t.country_a_id,
        t.country_b_id,
        "THREAT",
        Math.min(2,severity/40)
    );

    return J({
        success:true,
        violation:true,
        treaty:await db.prepare(
            "SELECT * FROM tw_diplomatic_treaties WHERE id=?"
        ).bind(N(id)).first()
    });
}

async function countries(r,e){
    const db=DB(e);

    const x=await db.prepare(
        "SELECT id,name,code,flag FROM countries ORDER BY name"
    ).all().catch(()=>({results:[]}));

    return J({
        success:true,
        countries:x.results||[]
    });
}

async function reputationGet(r,e){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const x=await reputation(
        e,
        p.country_id,
        0
    );

    return J({
        success:true,
        reputation:x
    });
}

async function listPlays(r,e){
    const p=await player(r,e);

    if(!p)return J({
        success:false,
        error:"احراز هویت ناموفق است"
    },401);

    const db=DB(e);

    const x=await db.prepare(
        "SELECT * FROM tw_diplomatic_plays WHERE initiator_country_id=? OR target_country_id=? ORDER BY id DESC LIMIT 100"
    ).bind(
        N(p.country_id),
        N(p.country_id)
    ).all();

    const out=[];

    for(const z of x.results||[]){
        const item=await getPlayObject(e,z.id);
        if(item)out.push(item);
    }

    return J({
        success:true,
        plays:out
    });
}

async function tick(r,e){
    const db=DB(e);

    const rows=await db.prepare(
        "SELECT id,status,deadline FROM tw_diplomatic_plays WHERE status='OPEN'"
    ).all().catch(()=>({results:[]}));

    let closed=0;

    for(const x of rows.results||[]){
        if(
            x.deadline&&
            new Date(x.deadline).getTime()<=Date.now()
        ){
            await recalcPlay(e,x.id);

            const p=await db.prepare(
                "SELECT * FROM tw_diplomatic_plays WHERE id=?"
            ).bind(x.id).first();

            let out="NEGOTIATION_FAILED";

            if(N(p?.peace_support)>=65){
                out="AGREEMENT";
            }else if(N(p?.war_support)>=70){
                out="WAR";
            }

            await db.prepare(
                "UPDATE tw_diplomatic_plays SET status=?,outcome=?,updated_at=? WHERE id=?"
            ).bind(
                out==="WAR"?"WAR_AUTHORIZED":"RESOLVED",
                out,
                NOW(),
                x.id
            ).run();

            await logEvent(
                e,
                x.id,
                0,
                "DEADLINE",
                "مهلت بازی دیپلماتیک به پایان رسید",
                `نتیجه: ${out}`,
                {
                    importance:4,
                    outcome:out
                }
            );

            closed++;
        }
    }

    return J({
        success:true,
        closed
    });
}

async function diplomacy(r,e){
    try{
        await schema(e);

        const u=new URL(r.url);
        const p=u.pathname;
        const m=r.method.toUpperCase();

        if(m==="OPTIONS"){
            return J({success:true});
        }

        if(m==="GET"&&p==="/api/diplomacy")
            return relationList(r,e);

        if(m==="GET"&&p==="/api/diplomacy/countries")
            return countries(r,e);

        if(m==="GET"&&p==="/api/diplomacy/plays")
            return listPlays(r,e);

        if(m==="POST"&&p==="/api/diplomacy/relation/action")
            return relationAction(r,e);

        if(m==="POST"&&p==="/api/diplomacy/play")
            return createPlay(r,e);

        if(m==="POST"&&p==="/api/diplomacy/treaty")
            return createTreaty(r,e);

        if(m==="GET"&&p==="/api/diplomacy/treaties")
            return treatyList(r,e);

        if(m==="GET"&&p==="/api/diplomacy/reputation")
            return reputationGet(r,e);

        if(m==="POST"&&p==="/api/diplomacy/tick")
            return tick(r,e);

        let z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)$/
        );

        if(z&&m==="GET")
            return getPlay(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/support$/
        );

        if(z&&m==="POST")
            return support(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/demand$/
        );

        if(z&&m==="POST")
            return addDemand(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/offer$/
        );

        if(z&&m==="POST")
            return offer(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/offer-response$/
        );

        if(z&&m==="POST")
            return offerResponse(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/action$/
        );

        if(z&&m==="POST")
            return action(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/mediate$/
        );

        if(z&&m==="POST")
            return mediate(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/resolve$/
        );

        if(z&&m==="POST")
            return resolvePlay(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/plays\/(\d+)\/authorize-war$/
        );

        if(z&&m==="POST")
            return authorizeWar(r,e,N(z[1]));

        z=p.match(
            /^\/api\/diplomacy\/treaties\/(\d+)\/violation$/
        );

        if(z&&m==="POST")
            return treatyViolation(r,e,N(z[1]));

        return J({
            success:false,
            error:"Diplomacy route not found"
        },404);

    }catch(err){
        console.log(
            "DIPLOMACY_FATAL",
            err?.stack||
            err?.message||
            err
        );

        return J({
            success:false,
            error:err?.message||String(err)
        },500);
    }
}

export{
    diplomacy
};
