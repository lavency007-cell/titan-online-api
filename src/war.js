function J(d,s=200){return new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"Content-Type,Authorization"}})}
async function body(r){try{return await r.json()}catch{return {}}}
function tok(r){const a=r.headers.get("Authorization")||"";return a.replace(/^Bearer\s+/i,"").trim()||null}
function n(v,d=0){v=Number(v);return Number.isFinite(v)?v:d}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
async function player(r,e){
 const t=tok(r);if(!t)return null;
 try{
  if(e.AUTH_KV){
   const x=await e.AUTH_KV.get(`session:${t}`);
   if(x){
    const s=JSON.parse(x);
    if(s?.player_id){
     const p=await e.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(n(s.player_id)).first();
     if(p)return p;
    }
   }
  }
 }catch{}
 try{
  const x=await e.DB.prepare("PRAGMA table_info(player_sessions)").all();
  const c=(x.results||[]).map(v=>String(v.name));
  for(const k of ["token","session_token","access_token"]){
   if(c.includes(k)){
    const p=await e.DB.prepare(`SELECT p.* FROM player_sessions s JOIN players p ON p.id=s.player_id WHERE s.${k}=? LIMIT 1`).bind(t).first();
    if(p)return p;
   }
  }
 }catch{}
 return null
}
async function cols(e,t){try{const x=await e.DB.prepare(`PRAGMA table_info(${t})`).all();return(x.results||[]).map(v=>String(v.name))}catch{return[]}}
function has(c,x){return c.includes(x)}
async function war(e,id){try{return await e.DB.prepare("SELECT * FROM tw_wars WHERE id=? LIMIT 1").bind(n(id)).first()}catch{return null}}
async function country(e,id){try{return await e.DB.prepare("SELECT * FROM countries WHERE id=? LIMIT 1").bind(n(id)).first()}catch{return null}}
function active(w){return w&&["ACTIVE","PREPARATION","CEASEFIRE","NEGOTIATION"].includes(String(w.status||"").toUpperCase())}
async function event(e,w,o={}){
 try{await e.DB.prepare("INSERT INTO tw_war_events(war_id,front_id,player_id,country_id,event_type,title,message,importance,data) VALUES(?,?,?,?,?,?,?,?,?)").bind(n(w),o.front_id??null,o.player_id??null,o.country_id??null,o.event_type||"WAR_EVENT",o.title||"رویداد جنگی",o.message||"",n(o.importance,1),JSON.stringify(o.data||{})).run()}catch{}
}
async function news(e,t,m){
 try{
  const c=await cols(e,"news"),tc=c.includes("title")?"title":null,mc=c.includes("message")?"message":c.includes("content")?"content":null;
  if(!tc||!mc)return;
  await e.DB.prepare(`INSERT INTO news(${tc},${mc}) VALUES(?,?)`).bind(t,m).run()
 }catch{}
}
async function scoreInit(e,w,c){
 try{await e.DB.prepare("INSERT OR IGNORE INTO tw_war_scores(war_id,country_id) VALUES(?,?)").bind(n(w),n(c)).run()}catch{}
}
async function getScore(e,w,c){
 await scoreInit(e,w,c);
 return await e.DB.prepare("SELECT * FROM tw_war_scores WHERE war_id=? AND country_id=? LIMIT 1").bind(n(w),n(c)).first()
}
async function score(e,w,c,x={}){
 await scoreInit(e,w,c);
 const a=["war_score","military_score","defensive_score","operation_score","objective_score","support_score","momentum","economy_power","logistics_power","technology_power","stability","supply"],s=[],v=[];
 for(const k of a)if(x[k]!==undefined){s.push(`${k}=?`);v.push(n(x[k]))}
 if(!s.length)return;
 s.push("updated_at=CURRENT_TIMESTAMP");
 v.push(n(w),n(c));
 try{await e.DB.prepare(`UPDATE tw_war_scores SET ${s.join(",")} WHERE war_id=? AND country_id=?`).bind(...v).run()}catch{}
}
async function frontInit(e,w){
 try{
  const x=await e.DB.prepare("SELECT COUNT(*) c FROM tw_war_fronts WHERE war_id=?").bind(n(w)).first();
  if(n(x?.c)>0)return;
  await e.DB.prepare("INSERT INTO tw_war_fronts(war_id,name,code,attacker_control,defender_control,momentum,pressure,stability,supply,activity,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(n(w),"جبهه اصلی","MAIN",50,50,50,50,100,100,0,"ACTIVE").run()
 }catch{}
}
async function objectiveInit(e,w){
 try{
  const x=await e.DB.prepare("SELECT COUNT(*) c FROM tw_war_objectives WHERE war_id=?").bind(n(w)).first();
  if(n(x?.c)>0)return;
  await e.DB.prepare("INSERT INTO tw_war_objectives(war_id,title,description,type,target_value,current_value,reward_score,status) VALUES(?,?,?,?,?,?,?,?)").bind(n(w),"برتری استراتژیک","کسب امتیاز جنگی و حفظ فشار بر حریف","PRIMARY",100,0,100,"ACTIVE").run()
 }catch{}
}
async function commanderInit(e,w,p){
 try{
  await e.DB.prepare("INSERT OR IGNORE INTO tw_war_commanders(war_id,player_id,country_id,role) VALUES(?,?,?,?)").bind(n(w),n(p.id),n(p.country_id),"COMMANDER").run()
 }catch{}
}
async function ensureWar(e,w){
 await frontInit(e,w.id);
 await objectiveInit(e,w.id);
 await scoreInit(e,w.id,w.attacker_country_id);
 await scoreInit(e,w.id,w.defender_country_id);
}
async function listWars(e){
 try{
  const x=await e.DB.prepare("SELECT * FROM tw_wars ORDER BY id DESC LIMIT 50").all();
  return J({success:true,wars:x.results||[]})
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}
}
async function createWar(r,e){
 const p=await player(r,e);if(!p)return J({success:false,error:"احراز هویت انجام نشده است"},401);
 const b=await body(r),def=n(b.defender_country_id||b.country_id);
 if(!p.country_id)return J({success:false,error:"فرمانده هنوز کشوری انتخاب نکرده است"},400);
 if(!def||def===n(p.country_id))return J({success:false,error:"کشور هدف نامعتبر است"},400);
 const dc=await country(e,def);if(!dc)return J({success:false,error:"کشور هدف پیدا نشد"},404);
 try{
  const old=await e.DB.prepare("SELECT id FROM tw_wars WHERE status='ACTIVE' AND ((attacker_country_id=? AND defender_country_id=?) OR (attacker_country_id=? AND defender_country_id=?)) LIMIT 1").bind(n(p.country_id),def,def,n(p.country_id)).first();
  if(old)return J({success:false,error:"بین این دو کشور جنگ فعال وجود دارد"},409);
 }catch{}
 const c=await cols(e,"tw_wars");
 const names=[],vals=[];
 const put=(k,v)=>{if(has(c,k)){names.push(k);vals.push(v)}};
 put("attacker_country_id",n(p.country_id));
 put("defender_country_id",def);
 put("initiator_player_id",n(p.id));
 put("status","ACTIVE");
 put("phase","ACTIVE");
 put("war_score",0);
 put("reason",String(b.reason||"STRATEGIC"));
 put("objective",String(b.objective||"STRATEGIC_SUPERIORITY"));
 put("name",String(b.name||"جنگ جدید"));
 if(!names.length)return J({success:false,error:"ساختار جدول جنگ قابل استفاده نیست"},500);
 let id;
 try{
  const x=await e.DB.prepare(`INSERT INTO tw_wars(${names.join(",")}) VALUES(${names.map(()=>"?").join(",")})`).bind(...vals).run();
  id=x.meta?.last_row_id;
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}
 if(!id)return J({success:false,error:"شناسه جنگ ساخته نشد"},500);
 const w=await war(e,id);await ensureWar(e,w);await commanderInit(e,id,p);
 await event(e,id,{player_id:p.id,country_id:p.country_id,event_type:"WAR_DECLARED",title:"جنگ آغاز شد",message:"یک جنگ جدید در جهان DELTA آغاز شد",importance:5,data:{defender_country_id:def}});
 await news(e,"جنگ جدید آغاز شد","یک جنگ جدید در جهان DELTA آغاز شد");
 return J({success:true,war:w})
}
async function details(r,e,id){
 const w=await war(e,id);if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 await ensureWar(e,w);
 const fronts=await e.DB.prepare("SELECT * FROM tw_war_fronts WHERE war_id=? ORDER BY id").bind(n(id)).all();
 const objectives=await e.DB.prepare("SELECT * FROM tw_war_objectives WHERE war_id=? ORDER BY id").bind(n(id)).all();
 const commanders=await e.DB.prepare("SELECT * FROM tw_war_commanders WHERE war_id=? ORDER BY contribution DESC").bind(n(id)).all();
 const scores=await e.DB.prepare("SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC").bind(n(id)).all();
 const events=await e.DB.prepare("SELECT * FROM tw_war_events WHERE war_id=? ORDER BY id DESC LIMIT 20").bind(n(id)).all();
 return J({success:true,war:w,fronts:fronts.results||[],objectives:objectives.results||[],commanders:commanders.results||[],scores:scores.results||[],events:events.results||[]})
}
async function join(r,e,id){
 const p=await player(r,e);if(!p)return J({success:false,error:"احراز هویت انجام نشده است"},401);
 const w=await war(e,id);if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 if(!active(w))return J({success:false,error:"این جنگ دیگر فعال نیست"},400);
 const side=n(p.country_id)===n(w.attacker_country_id)?"ATTACKER":n(p.country_id)===n(w.defender_country_id)?"DEFENDER":null;
 if(!side)return J({success:false,error:"کشور شما در این جنگ حضور ندارد"},403);
 await commanderInit(e,id,p);
 await event(e,id,{player_id:p.id,country_id:p.country_id,event_type:"COMMANDER_JOINED",title:"فرمانده جدید وارد جنگ شد",message:`فرمانده ${p.username||"ناشناس"} به جبهه ${side==="ATTACKER"?"مهاجم":"مدافع"} پیوست`,importance:2});
 return J({success:true,side})
}
async function leave(r,e,id){
 const p=await player(r,e);if(!p)return J({success:false,error:"احراز هویت انجام نشده است"},401);
 try{
  await e.DB.prepare("UPDATE tw_war_commanders SET status='LEFT' WHERE war_id=? AND player_id=?").bind(n(id),n(p.id)).run();
  await event(e,id,{player_id:p.id,country_id:p.country_id,event_type:"COMMANDER_LEFT",title:"فرمانده از جنگ خارج شد",message:"یک فرمانده از عملیات جنگی خارج شد",importance:1});
  return J({success:true})
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}
}
async function operations(r,e,id){
 const p=await player(r,e);if(!p)return J({success:false,error:"احراز هویت نشده است"},401);
 const w=await war(e,id);if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 if(!active(w))return J({success:false,error:"جنگ فعال نیست"},400);
 if(![n(w.attacker_country_id),n(w.defender_country_id)].includes(n(p.country_id)))return J({success:false,error:"شما عضو این جنگ نیستید"},403);
 const b=await body(r),type=String(b.type||"OFFENSIVE").toUpperCase();
 const allowed=["OFFENSIVE","DEFENSIVE","RECON","SUPPORT","LOGISTICS","INTELLIGENCE","ECONOMIC","COUNTER"];
 if(!allowed.includes(type))return J({success:false,error:"نوع عملیات نامعتبر است"},400);
 const front=await e.DB.prepare("SELECT * FROM tw_war_fronts WHERE war_id=? AND status='ACTIVE' ORDER BY id LIMIT 1").bind(n(id)).first();
 if(!front)return J({success:false,error:"جبهه فعال وجود ندارد"},400);
 const my=await getScore(e,id,p.country_id);
 const enemyCountry=n(p.country_id)===n(w.attacker_country_id)?n(w.defender_country_id):n(w.attacker_country_id);
 const enemy=await getScore(e,id,enemyCountry);
 const base={
  OFFENSIVE:25,
  DEFENSIVE:20,
  RECON:12,
  SUPPORT:16,
  LOGISTICS:14,
  INTELLIGENCE:15,
  ECONOMIC:13,
  COUNTER:22
 }[type];
 const condition=(n(my?.momentum,50)+n(my?.supply,100)/2+n(my?.stability,100)/2+n(my?.logistics_power,50)+n(my?.technology_power,50))-(n(enemy?.momentum,50)+n(enemy?.supply,100)/2+n(enemy?.stability,100)/2+n(enemy?.logistics_power,50)+n(enemy?.technology_power,50));
 let power=Math.round(base+condition/8);
 power=clamp(power,5,60);
 const scoreChange=Math.max(2,Math.round(power/4));
 const momentumChange=type==="DEFENSIVE"?Math.round(scoreChange*.7):scoreChange;
 const supplyCost=type==="LOGISTICS"?4:type==="RECON"?3:type==="INTELLIGENCE"?3:8;
 const economyCost=type==="ECONOMIC"?10:type==="LOGISTICS"?6:4;
 const enemySide=n(p.country_id)===n(w.attacker_country_id)?n(w.defender_country_id):n(w.attacker_country_id);
 try{
  const x=await e.DB.prepare("INSERT INTO tw_war_operations(war_id,front_id,player_id,country_id,type,status,power,score_change,momentum_change,supply_cost,economy_cost,duration_seconds,result,metadata) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(n(id),n(front.id),n(p.id),n(p.country_id),type,"COMPLETED",power,scoreChange,momentumChange,supplyCost,economyCost,0,"SUCCESS",JSON.stringify({logic:"server_calculated",condition})).run();
  await score(e,id,p.country_id,{war_score:n(my?.war_score)+scoreChange,military_score:n(my?.military_score)+(type==="OFFENSIVE"||type==="COUNTER"?scoreChange:0),defensive_score:n(my?.defensive_score)+(type==="DEFENSIVE"?scoreChange:0),operation_score:n(my?.operation_score)+scoreChange,momentum:clamp(n(my?.momentum,50)+momentumChange,0,100),supply:clamp(n(my?.supply,100)-supplyCost,0,100),stability:clamp(n(my?.stability,100)-(type==="ECONOMIC"?2:0),0,100)});
  await score(e,id,enemySide,{momentum:clamp(n(enemy?.momentum,50)-Math.round(momentumChange*.5),0,100)});
  const newControl=clamp(n(front.attacker_control,50)+(n(p.country_id)===n(w.attacker_country_id)?momentumChange:-momentumChange),0,100);
  await e.DB.prepare("UPDATE tw_war_fronts SET attacker_control=?,defender_control=?,momentum=?,activity=activity+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(newControl,100-newControl,clamp(50+(newControl-50),0,100),n(front.id)).run();
  await e.DB.prepare("UPDATE tw_war_commanders SET contribution=contribution+?,war_score=war_score+?,operations_count=operations_count+1,successful_operations=successful_operations+1,last_active_at=CURRENT_TIMESTAMP WHERE war_id=? AND player_id=?").bind(scoreChange,scoreChange,n(id),n(p.id)).run();
  await event(e,id,{front_id:front.id,player_id:p.id,country_id:p.country_id,event_type:"OPERATION_COMPLETED",title:"عملیات تکمیل شد",message:`عملیات ${type} با موفقیت انجام شد`,importance:3,data:{type,power,scoreChange,momentumChange}});
  await news(e,"رویداد جنگی جدید",`یک عملیات ${type} در جنگ شماره ${id} انجام شد`);
  return J({success:true,operation:{type,power,score_change:scoreChange,momentum_change:momentumChange},front_id:front.id})
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}
}
async function peace(r,e,id,pid=null){
 const p=await player(r,e);if(!p)return J({success:false,error:"احراز هویت نشده است"},401);
 const w=await war(e,id);if(!w)return J({success:false,error:"جنگ پیدا نشد"},404);
 if(!active(w))return J({success:false,error:"جنگ فعال نیست"},400);
 const b=await body(r),target=n(p.country_id)===n(w.attacker_country_id)?n(w.defender_country_id):n(w.attacker_country_id);
 const type=String(b.type||"CEASEFIRE").toUpperCase();
 try{
  const x=await e.DB.prepare("INSERT INTO tw_war_peace(war_id,proposer_country_id,target_country_id,type,status,duration_hours,terms) VALUES(?,?,?,?,?,?,?)").bind(n(id),n(p.country_id),target,type,"PENDING",n(b.duration_hours,24),JSON.stringify(b.terms||{})).run();
  await event(e,id,{player_id:p.id,country_id:p.country_id,event_type:"PEACE_PROPOSED",title:"پیشنهاد صلح ارسال شد",message:"یک پیشنهاد دیپلماتیک برای پایان درگیری ارسال شد",importance:4});
  await news(e,"پیشنهاد صلح","یک پیشنهاد صلح در جریان یک جنگ فعال ارائه شد");
  return J({success:true,peace_id:x.meta?.last_row_id,status:"PENDING"})
 }catch(err){return J({success:false,error:String(err?.message||err)},500)}
}
async function respondPeace(r,e,id,pid){
 const p=await player(r,e);if(!p)return J({success:false,error:"احراز هویت نشده است"},401);
 const b=await body(r),accept=!!b.accept;
 const q=await e.DB.prepare("SELECT * FROM tw_war_peace WHERE id=? AND war_id=? LIMIT 1").bind(n(pid),n(id)).first();
 if(!q)return J({success:false,error:"پیشنهاد صلح پیدا نشد"},404);
 if(n(q.target_country_id)!==n(p.country_id))return J({success:false,error:"شما گیرنده این پیشنهاد نیستید"},403);
 await e.DB.prepare("UPDATE tw_war_peace SET status=?,responded_at=CURRENT_TIMESTAMP WHERE id=?").bind(accept?"ACCEPTED":"REJECTED",n(pid)).run();
 if(accept){
  await e.DB.prepare("UPDATE tw_wars SET status='ENDED' WHERE id=?").bind(n(id)).run();
  await event(e,id,{player_id:p.id,country_id:p.country_id,event_type:"WAR_ENDED",title:"جنگ پایان یافت",message:"طرفین با پیشنهاد صلح موافقت کردند",importance:5});
  await news(e,"جنگ پایان یافت","یک جنگ با توافق صلح به پایان رسید");
 }
 return J({success:true,status:accept?"ACCEPTED":"REJECTED"})
}
async function getRows(e,table,w,limit=100){
 try{return(await e.DB.prepare(`SELECT * FROM ${table} WHERE war_id=? ORDER BY id DESC LIMIT ?`).bind(n(w),n(limit)).all()).results||[]}catch{return[]}
}
export async function war(r,e){
 const u=new URL(r.url);
 if(r.method==="OPTIONS")return J({success:true});
 const path=u.pathname.replace(/^\/api\/wars\/?/,"").replace(/\/+$/,"");
 if(r.method==="GET"&&!path)return listWars(e);
 const m=path.match(/^(\d+)(?:\/(.*))?$/);
 if(!m)return J({success:false,error:"مسیر نامعتبر است"},404);
 const id=n(m[1]),sub=m[2]||"";
 if(r.method==="GET"&&sub==="")return details(r,e,id);
 if(r.method==="POST"&&sub==="create")return createWar(r,e);
 if(r.method==="POST"&&sub==="join")return join(r,e,id);
 if(r.method==="POST"&&sub==="leave")return leave(r,e,id);
 if(r.method==="POST"&&sub==="operations")return operations(r,e,id);
 if(r.method==="POST"&&sub==="battle")return operations(r,e,id);
 if(r.method==="GET"&&sub==="fronts")return J({success:true,fronts:await getRows(e,"tw_war_fronts",id)});
 if(r.method==="GET"&&sub==="objectives")return J({success:true,objectives:await getRows(e,"tw_war_objectives",id)});
 if(r.method==="GET"&&sub==="commanders")return J({success:true,commanders:await getRows(e,"tw_war_commanders",id)});
 if(r.method==="GET"&&sub==="operations")return J({success:true,operations:await getRows(e,"tw_war_operations",id)});
 if(r.method==="GET"&&sub==="timeline")return J({success:true,events:await getRows(e,"tw_war_events",id)});
 if(r.method==="GET"&&sub==="news")return J({success:true,events:await getRows(e,"tw_war_events",id)});
 if(r.method==="GET"&&sub==="score"){
  const x=await e.DB.prepare("SELECT * FROM tw_war_scores WHERE war_id=? ORDER BY war_score DESC").bind(id).all();
  return J({success:true,scores:x.results||[]})
 }
 if(r.method==="GET"&&sub==="peace"){
  const x=await e.DB.prepare("SELECT * FROM tw_war_peace WHERE war_id=? ORDER BY id DESC").bind(id).all();
  return J({success:true,peace:x.results||[]})
 }
 if(r.method==="POST"&&sub==="peace")return peace(r,e,id);
 const pm=sub.match(/^peace\/(\d+)\/respond$/);
 if(r.method==="POST"&&pm)return respondPeace(r,e,id,n(pm[1]));
 return J({success:false,error:"Endpoint پیدا نشد"},404);
}
export default war;
