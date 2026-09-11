import {newsFromEvent} from "./news.js";

function J(d,s=200){return new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"Content-Type,Authorization,X-Auth-Token,X-Token,X-Player-ID"}})}
async function B(r){try{return await r.json()}catch{return{}}}
function T(r){const a=r.headers.get("Authorization")||r.headers.get("X-Auth-Token")||r.headers.get("X-Token")||r.headers.get("X-Player-ID")||"";return a.replace(/^Bearer\s+/i,"").trim()||null}
function N(v,d=0){const x=Number(v);return Number.isFinite(x)?x:d}
function C(v,a,b){return Math.max(a,Math.min(b,v))}
function A(w){return w&&["ACTIVE","PREPARATION","CEASEFIRE","NEGOTIATION"].includes(String(w.status||"").toUpperCase())}

async function P(r,e){
 const t=T(r);
 if(t){
  try{
   if(e.AUTH_KV){
    const x=await e.AUTH_KV.get(`session:${t}`);
    if(x){
     const s=JSON.parse(x);
     if(s?.player_id){
      const p=await e.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(N(s.player_id)).first();
      if(p)return p;
     }
    }
   }
  }catch{}
  try{
   const x=await e.DB.prepare("PRAGMA table_info(player_sessions)").all();
   const c=(x.results||[]).map(v=>String(v.name));
   for(const k of["token","session_token","access_token"]){
    if(c.includes(k)){
     const p=await e.DB.prepare(`SELECT p.* FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.${k}=? LIMIT 1`).bind(t).first();
     if(p)return p;
    }
   }
  }catch{}
 }
 const u=new URL(r.url);
 const tid=u.searchParams.get("telegram_id")||u.searchParams.get("telegramId");
 if(tid){
  try{
   const p=await e.DB.prepare("SELECT * FROM players WHERE telegram_id=? LIMIT 1").bind(tid).first();
   if(p)return p;
  }catch{}
 }
 const pid=u.searchParams.get("player_id")||u.searchParams.get("playerId");
 if(pid){
  try{
   const p=await e.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(N(pid)).first();
   if(p)return p;
  }catch{}
 }
 return null;
}

async function W(e,id){
 try{return await e.DB.prepare("SELECT * FROM tw_wars WHERE id=? LIMIT 1").bind(N(id)).first()}catch{return null}
}
async function K(e,id){
 try{return await e.DB.prepare("SELECT * FROM countries WHERE id=? LIMIT 1").bind(N(id)).first()}catch{return null}
}
async function COL(e,t){
 try{
  const x=await e.DB.prepare(`PRAGMA table_info(${t})`).all();
  return(x.results||[]).map(v=>String(v.name));
 }catch{return[]}
}
function HC(c,x){return c.includes(x)}

async function EV(e,w,o={}){
 try{

  await e.DB.prepare(
   "INSERT INTO tw_war_events(war_id,front_id,player_id,country_id,event_type,title,message,importance,data) VALUES(?,?,?,?,?,?,?,?,?)"
  )
  .bind(
   N(w),
   o.front_id??null,
   o.player_id??null,
   o.country_id??null,
   o.event_type||"WAR_EVENT",
   o.title||"رویداد جنگی",
   o.message||"",
   N(o.importance,1),
   JSON.stringify(o.data||{})
  )
  .run();

  try{

   await newsFromEvent(e,{
    war_id:N(w),
    front_id:o.front_id??null,
    player_id:o.player_id??null,
    country_id:o.country_id??null,
    event_type:o.event_type||"WAR_EVENT",
    title:o.title||"رویداد جنگی",
    message:o.message||"",
    importance:N(o.importance,1),
    data:o.data||{}
   });

  }catch(newsError){

   console.log(
    "WAR_NEWS",
    String(newsError?.message||newsError)
   );

  }

 }catch(err){

  console.log(
   "WAR_EVENT",
   String(err?.message||err)
  );

 }
}

async function NW(e,title,msg,type="war",countryId=null){
 try{
  const c=await COL(e,"news");
  if(HC(c,"title")&&HC(c,"content")&&HC(c,"type")&&HC(c,"country_id")){
   await e.DB.prepare("INSERT INTO news(title,content,type,country_id) VALUES(?,?,?,?)").bind(title,msg,type,countryId??null).run();
   return;
  }
  if(HC(c,"title")&&HC(c,"content")){
   await e.DB.prepare("INSERT INTO news(title,content) VALUES(?,?)").bind(title,msg).run();
   return;
  }
  if(HC(c,"title")&&HC(c,"message")){
   await e.DB.prepare("INSERT INTO news(title,message) VALUES(?,?)").bind(title,msg).run();
  }
 }catch(err){console.log("WAR_NEWS",String(err?.message||err))}
}

function PAIR(a,b){return N(a)<N(b)?[N(a),N(b)]:[N(b),N(a)]}

async function DR(e,a,b){
 const [x,y]=PAIR(a,b);
 try{
  return await e.DB.prepare("SELECT * FROM tw_diplomacy WHERE country_a_id=? AND country_b_id=? LIMIT 1").bind(x,y).first();
 }catch{return null}
}

async function UD(e,a,b,relation="HOSTILE",tension=100){
 const [x,y]=PAIR(a,b);
 try{
  const old=await DR(e,x,y);
  if(old){
   await e.DB.prepare("UPDATE tw_diplomacy SET relation=?,tension=?,updated_at=CURRENT_TIMESTAMP WHERE country_a_id=? AND country_b_id=?")
   .bind(relation,C(tension,0,100),x,y).run();
  }else{
   await e.DB.prepare("INSERT INTO tw_diplomacy(country_a_id,country_b_id,relation,tension) VALUES(?,?,?,?)")
   .bind(x,y,relation,C(tension,0,100)).run();
  }
  return await DR(e,x,y);
 }catch(err){
  console.log("WAR_DIPLOMACY",String(err?.message||err));
  return null;
 }
}

async function GA(e,c){
 try{
  return await e.DB.prepare("SELECT m.alliance_id,a.name,a.tag,a.description,a.leader_player_id,a.max_members,a.status FROM tw_alliance_members m JOIN tw_alliances a ON a.id=m.alliance_id WHERE m.player_id=? AND a.status='ACTIVE' LIMIT 1").bind(N(c)).first();
 }catch{return null}
}

async function GAC(e,c){
 try{
  return await e.DB.prepare("SELECT m.alliance_id,a.name,a.tag,a.description,a.leader_player_id,a.max_members,a.status FROM tw_alliance_members m JOIN tw_alliances a ON a.id=m.alliance_id WHERE m.player_id=? AND a.status='ACTIVE' LIMIT 1").bind(N(c)).first();
 }catch{return null}
}

async function COUNTRY_ALLIANCE(e,c){
 try{
  return await e.DB.prepare("SELECT m.alliance_id,a.name,a.tag,a.description,a.leader_player_id,a.max_members,a.status FROM tw_alliance_members m JOIN tw_alliances a ON a.id=m.alliance_id JOIN players p ON p.id=m.player_id WHERE p.country_id=? AND a.status='ACTIVE' ORDER BY m.id LIMIT 1").bind(N(c)).first();
 }catch{return null}
}

async function ALLIANCE_SIDE(e,playerCountry,w){
 const own=await COUNTRY_ALLIANCE(e,playerCountry);
 if(!own)return null;
 const aa=await COUNTRY_ALLIANCE(e,w.attacker_country_id);
 const da=await COUNTRY_ALLIANCE(e,w.defender_country_id);
 if(aa&&N(aa.alliance_id)===N(own.alliance_id))return{side:"ATTACKER",alliance:own,mainCountry:N(w.attacker_country_id)};
 if(da&&N(da.alliance_id)===N(own.alliance_id))return{side:"DEFENDER",alliance:own,mainCountry:N(w.defender_country_id)};
 return null;
}

async function SI(e,w,c){
 try{
  await e.DB.prepare("INSERT OR IGNORE INTO tw_war_scores(war_id,country_id) VALUES(?,?)").bind(N(w),N(c)).run();
 }catch{}
}

async function GS(e,w,c){
 await SI(e,w,c);
 try{return await e.DB.prepare("SELECT * FROM tw_war_scores WHERE war_id=? AND country_id=? LIMIT 1").bind(N(w),N(c)).first()}catch{return null}
}

async function US(e,w,c,x={}){
 await SI(e,w,c);
 const q=["war_score","military_score","defensive_score","operation_score","objective_score","support_score","momentum","economy_power","logistics_power","technology_power","stability","supply"];
 const s=[],v=[];
 for(const k of q){
  if(x[k]!==undefined){s.push(`${k}=?`);v.push(N(x[k]))}
 }
 if(!s.length)return;
 s.push("updated_at=CURRENT_TIMESTAMP");
 v.push(N(w),N(c));
 try{
  await e.DB.prepare(`UPDATE tw_war_scores SET ${s.join(",")} WHERE war_id=? AND country_id=?`).bind(...v).run();
 }catch(err){console.log("WAR_SCORE",String(err?.message||err))}
}

async function FI(e,w){
 try{
  const x=await e.DB.prepare("SELECT COUNT(*) c FROM tw_war_fronts WHERE war_id=?").bind(N(w)).first();
  if(N(x?.c)>0)return;
  await e.DB.prepare("INSERT INTO tw_war_fronts(war_id,name,code,attacker_control,defender_control,momentum,pressure,stability,supply,activity,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
  .bind(N(w),"جبهه اصلی","MAIN",50,50,50,50,100,100,0,"ACTIVE").run();
 }catch(err){console.log("WAR_FRONT",String(err?.message||err))}
}

async function OI(e,w){
 try{
  const x=await e.DB.prepare("SELECT COUNT(*) c FROM tw_war_objectives WHERE war_id=?").bind(N(w)).first();
  if(N(x?.c)>0)return;
  await e.DB.prepare("INSERT INTO tw_war_objectives(war_id,title,description,type,target_value,current_value,reward_score,status) VALUES(?,?,?,?,?,?,?,?)")
  .bind(N(w),"برتری استراتژیک","کسب امتیاز جنگی و حفظ فشار استراتژیک","PRIMARY",100,0,100,"ACTIVE").run();
 }catch(err){console.log("WAR_OBJECTIVE",String(err?.message||err))}
}

async function CI(e,w,p,role="COMMANDER"){
 try{
  await e.DB.prepare("INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role) VALUES(?,?,?,?)")
  .bind(N(w),N(p.id),N(p.country_id),role).run();
  await e.DB.prepare("UPDATE tw_war_commanders SET status='ACTIVE',last_active_at=CURRENT_TIMESTAMP WHERE war_id=? AND player_id=?")
  .bind(N(w),N(p.id)).run();
 }catch(err){console.log("WAR_COMMANDER",String(err?.message||err))}
}

async function EI(e,w){
 if(!w)return;
 await FI(e,w.id);
 await OI(e,w.id);
 await SI(e,w.id,w.attacker_country_id);
 await SI(e,w.id,w.defender_country_id);
}

async function LW(e){
 try{
  const x=await e.DB.prepare("SELECT * FROM tw_wars ORDER BY id DESC LIMIT 50").all();
  const wars=x.results||[];
  for(const w of wars){
   w.attacker_alliance=await COUNTRY_ALLIANCE(e,w.attacker_country_id);
   w.defender_alliance=await COUNTRY_ALLIANCE(e,w.defender_country_id);
   w.attacker=await K(e,w.attacker_country_id);
   w.defender=await K(e,w.defender_country_id);
  }
  return J({success:true,wars});
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}
}

async function CW(r,e){
 const p=await P(r,e);
 if(!p)return J({success:false,error:"احراز هویت انجام نشده است"},401);
 if(!p.country_id)return J({success:false,error:"ابتدا کشور خود را انتخاب کنید"},400);
 const b=await B(r);
 const dc=N(b.defender_country_id||b.country_id);
 if(!dc||dc===N(p.country_id))return J({success:false,error:"کشور هدف نامعتبر است"},400);
 const target=await K(e,dc);
 if(!target)return J({success:false,error:"کشور هدف پیدا نشد"},404);

 try{
  const old=await e.DB.prepare("SELECT id FROM tw_wars WHERE status='ACTIVE' AND ((attacker_country_id=? AND defender_country_id=?) OR (attacker_country_id=? AND defender_country_id=?)) LIMIT 1")
  .bind(N(p.country_id),dc,dc,N(p.country_id)).first();
  if(old)return J({success:false,error:"بین این دو کشور جنگ فعال وجود دارد"},409);
 }catch{}

 const diplomacy=await DR(e,p.country_id,dc);
 const attackerAlliance=await COUNTRY_ALLIANCE(e,p.country_id);
 const defenderAlliance=await COUNTRY_ALLIANCE(e,dc);

 const c=await COL(e,"tw_wars");
 const names=[],vals=[];
 const put=(k,v)=>{if(HC(c,k)){names.push(k);vals.push(v)}};

 put("attacker_country_id",N(p.country_id));
 put("defender_country_id",dc);
 put("initiator_player_id",N(p.id));
 put("status","ACTIVE");
 put("phase","ACTIVE");
 put("war_score",0);
 put("reason",String(b.reason||"STRATEGIC"));
 put("objective",String(b.objective||"STRATEGIC_SUPERIORITY"));
 put("name",String(b.name||"جنگ جدید"));

 if(!names.length)return J({success:false,error:"ساختار جدول tw_wars قابل استفاده نیست"},500);

 let id=null;
 try{
  const x=await e.DB.prepare(`INSERT INTO tw_wars(${names.join(",")}) VALUES(${names.map(()=>"?").join(",")})`).bind(...vals).run();
  id=x.meta?.last_row_id;
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}

 if(!id)return J({success:false,error:"جنگ ساخته نشد"},500);

 const w=await W(e,id);
 await EI(e,w);
 await CI(e,id,p,"COMMANDER");

 const dip=await UD(e,p.country_id,dc,"HOSTILE",100);

 await EV(e,id,{
  player_id:p.id,
  country_id:p.country_id,
  event_type:"WAR_DECLARED",
  title:"جنگ آغاز شد",
  message:`جنگ میان کشور ${p.country_id} و کشور ${dc} آغاز شد`,
  importance:5,
  data:{
   reason:b.reason||"STRATEGIC",
   objective:b.objective||"STRATEGIC_SUPERIORITY",
   diplomacy:diplomacy?.relation||"NEUTRAL",
   new_relation:dip?.relation||"HOSTILE",
   attacker_alliance_id:attackerAlliance?.alliance_id||null,
   defender_alliance_id:defenderAlliance?.alliance_id||null
  }
 });

 await NW(e,"جنگ جدید آغاز شد",`یک جنگ جدید میان دو کشور در جهان DELTA آغاز شد`,"war",p.country_id);
 return J({
  success:true,
  war:w,
  diplomacy:dip,
  alliances:{attacker:attackerAlliance,defender:defenderAlliance}
 });
}

async function WD(r,e,id){
 const w=await W(e,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 await EI(e,w);

 const f=await e.DB.prepare("SELECT * FROM tw_war_fronts WHERE war_id=? ORDER BY id").bind(N(id)).all();
 const o=await e.DB.prepare("SELECT * FROM tw_war_objectives WHERE war_id=? ORDER BY id").bind(N(id)).all();
 const c=await e.DB.prepare("SELECT * FROM tw_war_commanders WHERE war_id=? ORDER BY contribution DESC").bind(N(id)).all();
 const s=await e.DB.prepare("SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC").bind(N(id)).all();
 const v=await e.DB.prepare("SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 30").bind(N(id)).all();

 const attacker=await K(e,w.attacker_country_id);
 const defender=await K(e,w.defender_country_id);
 const attackerAlliance=await COUNTRY_ALLIANCE(e,w.attacker_country_id);
 const defenderAlliance=await COUNTRY_ALLIANCE(e,w.defender_country_id);
 const diplomacy=await DR(e,w.attacker_country_id,w.defender_country_id);

 return J({
  success:true,
  war:w,
  countries:{attacker,defender},
  alliances:{attacker:attackerAlliance,defender:defenderAlliance},
  diplomacy,
  fronts:f.results||[],
  objectives:o.results||[],
  commanders:c.results||[],
  scores:s.results||[],
  events:v.results||[]
 });
}

async function JOIN(r,e,id){
 const p=await P(r,e);
 if(!p)return J({success:false,error:"احراز هویت انجام نشده است"},401);
 if(!p.country_id)return J({success:false,error:"کشور شما انتخاب نشده است"},400);

 const w=await W(e,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 if(!A(w))return J({success:false,error:"جنگ فعال نیست"},400);

 let side=null;
 let role="COMMANDER";
 let alliance=null;

 if(N(p.country_id)===N(w.attacker_country_id)){
  side="ATTACKER";
 }else if(N(p.country_id)===N(w.defender_country_id)){
  side="DEFENDER";
 }else{
  const as=await ALLIANCE_SIDE(e,p.country_id,w);
  if(!as)return J({success:false,error:"کشور شما در این جنگ یا اتحاد پشتیبان آن حضور ندارد"},403);
  side=as.side;
  role="ALLY_COMMANDER";
  alliance=as.alliance;
 }

 await CI(e,id,p,role);

 await EV(e,id,{
  player_id:p.id,
  country_id:p.country_id,
  event_type:"COMMANDER_JOINED",
  title:role==="ALLY_COMMANDER"?"متحد وارد جنگ شد":"فرمانده وارد جنگ شد",
  message:role==="ALLY_COMMANDER"?`کشور ${p.country_id} به عنوان متحد وارد جبهه شد`:`فرمانده ${p.username||"ناشناس"} به جبهه ${side==="ATTACKER"?"مهاجم":"مدافع"} پیوست`,
  importance:2,
  data:{side,role,alliance_id:alliance?.alliance_id||null}
 });

 await NW(
  e,
  role==="ALLY_COMMANDER"?"ورود متحد به جنگ":"ورود فرمانده به جنگ",
  role==="ALLY_COMMANDER"?`یک کشور متحد به جنگ شماره ${id} پیوست`:`یک فرمانده به جنگ شماره ${id} پیوست`,
  "war",
  p.country_id
 );

 return J({
  success:true,
  side,
  role,
  alliance
 });
}

async function LEAVE(r,e,id){
 const p=await P(r,e);
 if(!p)return J({success:false,error:"احراز هویت انجام نشده است"},401);
 try{
  await e.DB.prepare("UPDATE tw_war_commanders SET status='LEFT' WHERE war_id=? AND player_id=?").bind(N(id),N(p.id)).run();
  await EV(e,id,{
   player_id:p.id,
   country_id:p.country_id,
   event_type:"COMMANDER_LEFT",
   title:"فرمانده خارج شد",
   message:"یک فرمانده از جنگ خارج شد",
   importance:1
  });
  return J({success:true});
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}
}

function OPBASE(t){
 return{
  OFFENSIVE:25,
  DEFENSIVE:20,
  RECON:12,
  SUPPORT:16,
  LOGISTICS:14,
  INTELLIGENCE:15,
  ECONOMIC:13,
  COUNTER:22
 }[t]||15;
}

async function OP(r,e,id){
 const p=await P(r,e);
 if(!p)return J({success:false,error:"احراز هویت نشده است"},401);
 if(!p.country_id)return J({success:false,error:"کشور شما انتخاب نشده است"},400);

 const w=await W(e,id);
 if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 if(!A(w))return J({success:false,error:"جنگ فعال نیست"},400);

 let side=null;
 let role="COMMANDER";
 let alliance=null;

 if(N(p.country_id)===N(w.attacker_country_id)){
  side="ATTACKER";
 }else if(N(p.country_id)===N(w.defender_country_id)){
  side="DEFENDER";
 }else{
  const as=await ALLIANCE_SIDE(e,p.country_id,w);
  if(!as)return J({success:false,error:"کشور شما عضو این جنگ نیست"},403);
  side=as.side;
  role="ALLY_COMMANDER";
  alliance=as.alliance;
 }

 await CI(e,id,p,role);

 const b=await B(r);
 const type=String(b.type||"OFFENSIVE").toUpperCase();
 const allowed=["OFFENSIVE","DEFENSIVE","RECON","SUPPORT","LOGISTICS","INTELLIGENCE","ECONOMIC","COUNTER"];
 if(!allowed.includes(type))return J({success:false,error:"نوع عملیات نامعتبر است"},400);

 const f=await e.DB.prepare("SELECT * FROM tw_war_fronts WHERE war_id=? AND status='ACTIVE' ORDER BY id LIMIT 1").bind(N(id)).first();
 if(!f)return J({success:false,error:"جبهه فعال وجود ندارد"},400);

 const my=await GS(e,id,p.country_id);
 const enemyCountry=side==="ATTACKER"?N(w.defender_country_id):N(w.attacker_country_id);
 const enemy=await GS(e,id,enemyCountry);

 const supply=N(my?.supply,100);
 const stability=N(my?.stability,100);
 const momentum=N(my?.momentum,50);
 const logistics=N(my?.logistics_power,50);
 const tech=N(my?.technology_power,50);

 const es=N(enemy?.supply,100);
 const et=N(enemy?.technology_power,50);
 const el=N(enemy?.logistics_power,50);
 const em=N(enemy?.momentum,50);

 const condition=
  ((momentum*.35)+(supply*.2)+(stability*.15)+(logistics*.15)+(tech*.15))-
  ((em*.35)+(es*.2)+(N(enemy?.stability,100)*.15)+(el*.15)+(et*.15));

 let power=Math.round(OPBASE(type)+(condition/4));
 power=C(power,5,60);

 let sc=Math.max(2,Math.round(power/4));
 let mc=Math.max(1,Math.round(sc*(type==="DEFENSIVE"?.7:1)));

 const supplyCost=
  type==="LOGISTICS"?4:
  type==="RECON"||type==="INTELLIGENCE"?3:
  type==="SUPPORT"?5:8;

 const ecoCost=
  type==="ECONOMIC"?10:
  type==="LOGISTICS"?6:4;

 if(supply<supplyCost)return J({success:false,error:"ذخیره تدارکات کافی نیست"},400);

 const newMom=C(momentum+mc,0,100);
 const enemyMom=C(em-Math.round(mc*.5),0,100);

 const delta=side==="ATTACKER"?mc:-mc;
 const ac=C(N(f.attacker_control,50)+delta,0,100);
 const dc=100-ac;

 try{
  const x=await e.DB.prepare("INSERT INTO tw_war_operations(war_id,front_id,player_id,country_id,type,status,power,score_change,momentum_change,supply_cost,economy_cost,duration_seconds,completed_at,result,metadata) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,?,?)")
  .bind(
   N(id),
   N(f.id),
   N(p.id),
   N(p.country_id),
   type,
   "COMPLETED",
   power,
   sc,
   mc,
   supplyCost,
   ecoCost,
   0,
   "SUCCESS",
   JSON.stringify({
    condition:Math.round(condition),
    side,
    role,
    alliance_id:alliance?.alliance_id||null
   })
  ).run();

  await US(e,id,p.country_id,{
   war_score:N(my?.war_score)+sc,
   military_score:N(my?.military_score)+(type==="OFFENSIVE"||type==="COUNTER"?sc:0),
   defensive_score:N(my?.defensive_score)+(type==="DEFENSIVE"?sc:0),
   operation_score:N(my?.operation_score)+sc,
   support_score:N(my?.support_score)+(type==="SUPPORT"?sc:0),
   momentum:newMom,
   supply:C(supply-supplyCost,0,100),
   stability:C(stability-(type==="ECONOMIC"?2:0),0,100)
  });

  await US(e,id,enemyCountry,{momentum:enemyMom});

  await e.DB.prepare("UPDATE tw_war_fronts SET attacker_control=?,defender_control=?,momentum=?,pressure=?,activity=activity+1,updated_at=CURRENT_TIMESTAMP WHERE id=?")
  .bind(
   ac,
   dc,
   C(50+(ac-50),0,100),
   C(50+Math.abs(ac-50),0,100),
   N(f.id)
  ).run();

  await e.DB.prepare("UPDATE tw_war_commanders SET contribution=contribution+?,war_score=war_score+?,operations_count=operations_count+1,successful_operations=successful_operations+1,last_active_at=CURRENT_TIMESTAMP WHERE war_id=? AND player_id=?")
  .bind(sc,sc,N(id),N(p.id)).run();

  await e.DB.prepare("UPDATE tw_war_objectives SET current_value=MIN(target_value,current_value+?),status=CASE WHEN current_value+?>=target_value THEN 'COMPLETED' ELSE status END,completed_at=CASE WHEN current_value+?>=target_value THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE war_id=? AND status='ACTIVE'")
  .bind(sc,sc,sc,N(id)).run();

  await EV(e,id,{
   front_id:f.id,
   player_id:p.id,
   country_id:p.country_id,
   event_type:"OPERATION_COMPLETED",
   title:"عملیات تکمیل شد",
   message:`عملیات ${type} با موفقیت انجام شد`,
   importance:3,
   data:{
      type,
      power,
      score_change:sc,
      momentum_change:mc,
      supply_cost:supplyCost,
      side,
      role,
      alliance_id:alliance?.alliance_id||null
   }
 });

 await NW(
   e,
   "رویداد جنگی جدید",
   `یک عملیات ${type} در جنگ شماره ${id} انجام شد`,
   "war",
   p.country_id
 );

 return J({
   success:true,
   operation_id:x.meta?.last_row_id,
   type,
   power,
   score_change:sc,
   momentum_change:mc,
   supply_remaining:C(supply-supplyCost,0,100),
   side,
   role,
   alliance,
   front_control:{
      attacker:ac,
      defender:dc
   }
 });

 }catch(err){
   return J({
      success:false,
      error:String(err?.message||err)
   },500);
 }
}

async function PEACE(r,e,id){
 const p=await P(r,e);
 if(!p)return J({
   success:false,
   error:"احراز هویت نشده است"
 },401);

 const w=await W(e,id);
 if(!w)return J({
   success:false,
   error:"جنگ پیدا نشد"
 },404);

 if(!A(w))return J({
   success:false,
   error:"جنگ فعال نیست"
 },400);

 if(![
   N(w.attacker_country_id),
   N(w.defender_country_id)
 ].includes(N(p.country_id))){
   return J({
      success:false,
      error:"کشور شما عضو اصلی این جنگ نیست"
   },403);
 }

 const b=await B(r);

 const target=
   N(p.country_id)===N(w.attacker_country_id)
   ?N(w.defender_country_id)
   :N(w.attacker_country_id);

 const type=String(
   b.type||"CEASEFIRE"
 ).toUpperCase();

 if(![
   "CEASEFIRE",
   "PEACE",
   "SURRENDER"
 ].includes(type)){
   return J({
      success:false,
      error:"نوع توافق نامعتبر است"
   },400);
 }

 try{

   const x=await e.DB.prepare(
     "INSERT INTO tw_war_peace(war_id,proposer_country_id,target_country_id,type,status,duration_hours,terms) VALUES(?,?,?,?,?,?,?)"
   ).bind(
     N(id),
     N(p.country_id),
     target,
     type,
     "PENDING",
     N(b.duration_hours,24),
     JSON.stringify(b.terms||{})
   ).run();

   await EV(e,id,{
      player_id:p.id,
      country_id:p.country_id,
      event_type:"PEACE_PROPOSED",
      title:"پیشنهاد صلح ارسال شد",
      message:"یک پیشنهاد دیپلماتیک ارسال شد",
      importance:4,
      data:{
         type,
         target_country_id:target
      }
   });

   await NW(
      e,
      "پیشنهاد صلح",
      `یک پیشنهاد ${type} برای جنگ شماره ${id} ارائه شد`,
      "diplomacy",
      p.country_id
   );

   return J({
      success:true,
      peace_id:x.meta?.last_row_id,
      status:"PENDING"
   });

 }catch(err){

   return J({
      success:false,
      error:String(err?.message||err)
   },500);

 }
}

async function PR(r,e,id,pid){

 const p=await P(r,e);

 if(!p)return J({
   success:false,
   error:"احراز هویت نشده است"
 },401);

 const b=await B(r);

 const q=await e.DB.prepare(
   "SELECT * FROM tw_war_peace WHERE id=? AND war_id=? LIMIT 1"
 ).bind(
   N(pid),
   N(id)
 ).first();

 if(!q)return J({
   success:false,
   error:"پیشنهاد صلح پیدا نشد"
 },404);

 if(
   N(q.target_country_id)!==
   N(p.country_id)
 ){
   return J({
      success:false,
      error:"این پیشنهاد برای کشور شما نیست"
   },403);
 }

 if(String(q.status)!=="PENDING"){
   return J({
      success:false,
      error:"این پیشنهاد قبلاً بررسی شده است"
   },400);
 }

 const ok=!!b.accept;

 await e.DB.prepare(
   "UPDATE tw_war_peace SET status=?,responded_at=CURRENT_TIMESTAMP WHERE id=?"
 ).bind(
   ok?"ACCEPTED":"REJECTED",
   N(pid)
 ).run();

 if(ok){

   await e.DB.prepare(
      "UPDATE tw_wars SET status='ENDED' WHERE id=?"
   ).bind(N(id)).run();

   const dip=await UD(
      e,
      q.proposer_country_id,
      q.target_country_id,
      "NEUTRAL",
      0
   );

   await EV(e,id,{
      player_id:p.id,
      country_id:p.country_id,
      event_type:"WAR_ENDED",
      title:"جنگ پایان یافت",
      message:"طرفین با توافق صلح به جنگ پایان دادند",
      importance:5,
      data:{
         peace_id:N(pid),
         relation_after_peace:
            dip?.relation||"NEUTRAL"
      }
   });

   await NW(
      e,
      "جنگ پایان یافت",
      `جنگ شماره ${id} با توافق صلح به پایان رسید`,
      "war",
      p.country_id
   );

   return J({
      success:true,
      status:"ACCEPTED",
      war_status:"ENDED",
      diplomacy:dip
   });

 }

 await EV(e,id,{
    player_id:p.id,
    country_id:p.country_id,
    event_type:"PEACE_REJECTED",
    title:"پیشنهاد صلح رد شد",
    message:"پیشنهاد صلح توسط کشور مقصد رد شد",
    importance:3,
    data:{
       peace_id:N(pid)
    }
 });

 await NW(
    e,
    "پیشنهاد صلح رد شد",
    `پیشنهاد صلح جنگ شماره ${id} رد شد`,
    "diplomacy",
    p.country_id
 );

 return J({
    success:true,
    status:"REJECTED"
 });
}

async function ROW(e,t,id,limit=100){
 try{
   return(
      await e.DB.prepare(
         `SELECT * FROM ${t} WHERE war_id=? ORDER BY id DESC LIMIT ?`
      ).bind(
         N(id),
         N(limit)
      ).all()
   ).results||[];
 }catch{
   return[];
 }
}

async function SUMMARY(e,id){

 const w=await W(e,id);

 if(!w)return null;

 const s=(
   await e.DB.prepare(
      "SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC"
   ).bind(N(id)).all()
 ).results||[];

 const f=(
   await e.DB.prepare(
      "SELECT * FROM tw_war_fronts WHERE war_id=?"
   ).bind(N(id)).all()
 ).results||[];

 const o=(
   await e.DB.prepare(
      "SELECT * FROM tw_war_objectives WHERE war_id=?"
   ).bind(N(id)).all()
 ).results||[];

 const ops=
   await e.DB.prepare(
      "SELECT COUNT(*) c FROM tw_war_operations WHERE war_id=?"
   ).bind(N(id)).first();

 const ev=
   await e.DB.prepare(
      "SELECT COUNT(*) c FROM tw_war_events WHERE war_id=?"
   ).bind(N(id)).first();

 const attackerAlliance=
   await COUNTRY_ALLIANCE(
      e,
      w.attacker_country_id
   );

 const defenderAlliance=
   await COUNTRY_ALLIANCE(
      e,
      w.defender_country_id
   );

 const diplomacy=
   await DR(
      e,
      w.attacker_country_id,
      w.defender_country_id
   );

 return{
   war:w,

   alliances:{
      attacker:attackerAlliance,
      defender:defenderAlliance
   },

   diplomacy,

   scores:s,

   fronts:f,

   objectives:o,

   operations:N(ops?.c),

   events:N(ev?.c)
 };
}

export async function war(r,e){

 const u=new URL(r.url);

 if(r.method==="OPTIONS"){
   return J({
      success:true
   });
 }

 const parts=
   u.pathname
   .split("/")
   .filter(Boolean);

 if(
   parts[0]!=="api"||
   parts[1]!=="wars"
 ){
   return J({
      success:false,
      error:"مسیر نامعتبر است"
   },404);
 }

 if(
   r.method==="GET"&&
   parts.length===2
 ){
   return LW(e);
 }

 if(
   r.method==="POST"&&
   parts.length===3&&
   parts[2]==="create"
 ){
   return CW(r,e);
 }

 if(parts.length<3){
   return J({
      success:false,
      error:"مسیر نامعتبر است"
   },404);
 }

 const id=N(parts[2]);

 if(!id){
   return J({
      success:false,
      error:"شناسه جنگ نامعتبر است"
   },400);
 }

 const sub=parts[3]||"";

 if(
   r.method==="GET"&&
   parts.length===3
 ){
   return WD(r,e,id);
 }

 if(
   r.method==="POST"&&
   sub==="join"
 ){
   return JOIN(r,e,id);
 }

 if(
   r.method==="POST"&&
   sub==="leave"
 ){
   return LEAVE(r,e,id);
 }

 if(
   r.method==="POST"&&
   sub==="operations"
 ){
   return OP(r,e,id);
 }

 if(
   r.method==="POST"&&
   sub==="battle"
 ){
   return OP(r,e,id);
 }

 if(
   r.method==="GET"&&
   sub==="fronts"
 ){
   return J({
      success:true,
      fronts:await ROW(
         e,
         "tw_war_fronts",
         id
      )
   });
 }

 if(
   r.method==="GET"&&
   sub==="objectives"
 ){
   return J({
      success:true,
      objectives:await ROW(
         e,
         "tw_war_objectives",
         id
      )
   });
 }

 if(
   r.method==="GET"&&
   sub==="commanders"
 ){
   const commanders=
      await ROW(
         e,
         "tw_war_commanders",
         id
      );

   for(const c of commanders){
      c.alliance=
         await COUNTRY_ALLIANCE(
            e,
            c.country_id
         );
   }

   return J({
      success:true,
      commanders
   });
 }

 if(
   r.method==="GET"&&
   sub==="operations"
 ){
   const operations=
      await ROW(
         e,
         "tw_war_operations",
         id
      );

   for(const o of operations){
      o.alliance=
         await COUNTRY_ALLIANCE(
            e,
            o.country_id
         );
   }

   return J({
      success:true,
      operations
   });
 }

 if(
   r.method==="GET"&&
   (sub==="timeline"||
    sub==="news")
 ){
   return J({
      success:true,
      events:await ROW(
         e,
         "tw_war_events",
         id
      )
   });
 }

 if(
   r.method==="GET"&&
   sub==="score"
 ){
   const x=
      await e.DB.prepare(
         "SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC"
      ).bind(id).all();

   return J({
      success:true,
      scores:x.results||[]
   });
 }

 if(
   r.method==="GET"&&
   sub==="peace"
 ){
   const x=
      await e.DB.prepare(
         "SELECT * FROM tw_war_peace WHERE war_id=? ORDER BY id DESC"
      ).bind(id).all();

   return J({
      success:true,
      peace:x.results||[]
   });
 }

 if(
   r.method==="GET"&&
   sub==="summary"
 ){
   const x=
      await SUMMARY(e,id);

   return x
      ?J({
         success:true,
         ...x
       })
      :J({
         success:false,
         error:"جنگ پیدا نشد"
       },404);
 }

 if(
   r.method==="POST"&&
   sub==="peace"&&
   parts.length===6&&
   parts[5]==="respond"
 ){
   return PR(
      r,
      e,
      id,
      N(parts[4])
   );
 }

 if(
   r.method==="POST"&&
   sub==="peace"
 ){
   return PEACE(
      r,
      e,
      id
   );
 }

 return J({
   success:false,
   error:"Endpoint پیدا نشد"
 },404);
}

export default war;
     
