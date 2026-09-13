const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const B=async r=>{try{return await r.json()}catch{return{}}};
const P=r=>(r.headers.get("authorization")||r.headers.get("x-admin-token")||"").replace(/^Bearer\s+/i,"").trim();
const TG=async(env,m,b)=>{
 if(!env.TELEGRAM_BOT_TOKEN)return null;
 try{
  const r=await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${m}`,{
   method:"POST",
   headers:{"content-type":"application/json"},
   body:JSON.stringify(b)
  });
  return await r.json();
 }catch{return null}
};
const now=()=>new Date().toISOString();

async function getAdmin(env,tg){
 if(!tg)return null;
 try{
  const x=await env.AUTH_KV.get(`admin:${String(tg)}`);
  return x?JSON.parse(x):null;
 }catch{return null}
}

async function saveAdmin(env,tg,data){
 await env.AUTH_KV.put(`admin:${String(tg)}`,JSON.stringify(data));
}

async function createAdminSession(env,admin){
 const t=crypto.randomUUID();
 await env.AUTH_KV.put(`admin_session:${t}`,JSON.stringify({
  telegram_id:String(admin.telegram_id),
  player_id:admin.player_id||null,
  username:admin.username||"",
  role:admin.role||"ADMIN",
  permissions:admin.permissions||[]
 }),{expirationTtl:86400});
 return t;
}

async function getAuthContext(request,env){
 const t=P(request);
 if(!t)return null;
 try{
  const raw=await env.AUTH_KV.get(`admin_session:${t}`);
  if(!raw)return null;
  const s=JSON.parse(raw);
  const a=await getAdmin(env,s.telegram_id);
  if(!a)return null;
  return {...a,session_token:t};
 }catch{return null}
}

function REQUIRE(ctx,permission){
 if(!ctx)return J({success:false,error:"unauthorized"},401);
 if(ctx.role==="OWNER")return null;
 if(permission&&!(ctx.permissions||[]).includes(permission))return J({success:false,error:"permission_denied"},403);
 return null;
}

async function ADMIN_LOG(env,ctx,action,target="",details=""){
 try{
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_admin_logs(
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   telegram_id TEXT,
   username TEXT DEFAULT '',
   role TEXT DEFAULT '',
   action TEXT NOT NULL,
   target TEXT DEFAULT '',
   details TEXT DEFAULT '',
   created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await env.DB.prepare(`INSERT INTO tw_admin_logs
   (telegram_id,username,role,action,target,details)
   VALUES(?,?,?,?,?,?)`)
   .bind(
    String(ctx?.telegram_id||""),
    ctx?.username||"",
    ctx?.role||"",
    action,
    target,
    details
   ).run();
 }catch{}
}

async function SETUP_OWNER(request,env){
 try{
  const key=request.headers.get("x-admin-setup-key")||request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
  if(!env.ADMIN_SETUP_KEY||key!==env.ADMIN_SETUP_KEY)return J({success:false,error:"invalid_setup_key"},401);
  const b=await B(request);
  const telegram_id=String(b.telegram_id||"");
  if(!telegram_id)return J({success:false,error:"telegram_id_required"},400);
  const old=await getAdmin(env,telegram_id);
  const admin={
   telegram_id,
   username:b.username||old?.username||"",
   player_id:b.player_id||old?.player_id||null,
   role:"OWNER",
   permissions:[
    "MANAGE_PLAYERS",
    "MANAGE_MONEY",
    "MANAGE_STORE",
    "MANAGE_NEWS",
    "MANAGE_MISSIONS",
    "MANAGE_SETTINGS"
   ],
   active:true,
   created_at:old?.created_at||now(),
   updated_at:now()
  };
  await saveAdmin(env,telegram_id,admin);
  return J({success:true,admin});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function TELEGRAM_START(request,env){
 try{
  const b=await B(request);
  let tg=String(b.telegram_id||"");
  if(!tg){
   const u=new URL(request.url);
   tg=String(u.searchParams.get("telegram_id")||"");
  }
  if(!tg)return J({success:false,error:"telegram_id_required"},400);
  const admin=await getAdmin(env,tg);
  if(!admin||admin.active===false)return J({success:false,error:"admin_not_found",message:"این حساب دسترسی مدیریت ندارد."},403);

  const challenge=crypto.randomUUID();
  await env.AUTH_KV.put(`admin_challenge:${challenge}`,JSON.stringify({
   telegram_id:tg,
   created_at:Date.now()
  }),{expirationTtl:600});

  let username="";
  try{
   const x=await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`);
   const j=await x.json();
   username=j?.result?.username||"";
  }catch{}

  return J({
   success:true,
   challenge,
   telegram_url:username?`https://t.me/${username}?start=admin_${challenge}`:"",
   expires_in:600
  });
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function TELEGRAM_STATUS(request,env){
 try{
  const u=new URL(request.url);
  const challenge=u.searchParams.get("challenge");
  if(!challenge)return J({success:false,error:"challenge_required"},400);

  const raw=await env.AUTH_KV.get(`admin_challenge:${challenge}`);
  if(!raw)return J({success:false,status:"expired",error:"challenge_expired"},404);

  const ch=JSON.parse(raw);
  if(!ch.verified)return J({success:true,status:"pending"});

  const admin=await getAdmin(env,ch.telegram_id);
  if(!admin||admin.active===false)return J({success:false,error:"admin_not_found"},403);

  const session_token=await createAdminSession(env,admin);
  await env.AUTH_KV.delete(`admin_challenge:${challenge}`);
  await ADMIN_LOG(env,{...admin}, "ADMIN_LOGIN","", "Telegram admin login");

  return J({
   success:true,
   status:"complete",
   session_token,
   role:admin.role,
   permissions:admin.permissions||[],
   telegram_id:String(admin.telegram_id)
  });
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function TELEGRAM_WEBHOOK(request,env){
 try{
  const u=await B(request);
  const m=u?.message;
  if(!m)return J({success:true});

  const chat_id=m.chat?.id;
  const telegram_id=String(m.from?.id||"");
  const username=m.from?.username||m.from?.first_name||"";
  const text=(m.text||"").trim();

  if(!chat_id||!telegram_id)return J({success:true});

  if(text.startsWith("/start")){
   const arg=text.split(/\s+/)[1]||"";

   if(arg.startsWith("admin_")){
    const challenge=arg.substring(6);
    const raw=await env.AUTH_KV.get(`admin_challenge:${challenge}`);

    if(raw){
     const ch=JSON.parse(raw);

     if(String(ch.telegram_id)===telegram_id){
      const a=await getAdmin(env,telegram_id);

      if(a&&a.active!==false){
       ch.verified=true;
       ch.username=username;
       await env.AUTH_KV.put(
        `admin_challenge:${challenge}`,
        JSON.stringify(ch),
        {expirationTtl:600}
       );

       await TG(env,"sendMessage",{
        chat_id,
        text:"👑 تأیید مدیریت انجام شد.\n\nبه برنامه Titan World War برگردید."
       });

       return J({success:true,status:"verified"});
      }
     }
    }

    await TG(env,"sendMessage",{
     chat_id,
     text:"❌ این درخواست مدیریت معتبر نیست یا منقضی شده است."
    });

    return J({success:false});
   }

   await TG(env,"sendMessage",{
    chat_id,
    text:"🎮 Titan World War\n\nبرای حساب معمولی از ورود داخل بازی استفاده کنید."
   });

   return J({success:true});
  }

  if(text==="/admin"){
   const a=await getAdmin(env,telegram_id);

   if(!a||a.active===false){
    await TG(env,"sendMessage",{chat_id,text:"❌ شما دسترسی مدیریت ندارید."});
    return J({success:false});
   }

   await TG(env,"sendMessage",{
    chat_id,
    text:`👑 دسترسی مدیریت فعال است.\n\nRole: ${a.role}\nUsername: ${a.username||username}`
   });

   return J({success:true});
  }

  return J({success:true});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function AUTH(request,env){
 const ctx=await getAuthContext(request,env);
 if(!ctx)return J({success:false,error:"unauthorized"},401);
 return J({
  success:true,
  admin:{
   telegram_id:ctx.telegram_id,
   username:ctx.username,
   role:ctx.role,
   permissions:ctx.permissions||[],
   player_id:ctx.player_id||null
  }
 });
}

async function ADMIN_PLAYERS(request,env){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_PLAYERS");
 if(x)return x;

 try{
  const u=new URL(request.url);
  const limit=Math.min(Number(u.searchParams.get("limit")||100),500);
  const offset=Math.max(Number(u.searchParams.get("offset")||0),0);
  const q=(u.searchParams.get("q")||"").trim();

  let r;

  if(q){
   const like=`%${q}%`;
   r=await env.DB.prepare(`
    SELECT * FROM players
    WHERE CAST(id AS TEXT) LIKE ?
    OR CAST(telegram_id AS TEXT) LIKE ?
    OR username LIKE ?
    ORDER BY id DESC LIMIT ? OFFSET ?
   `).bind(like,like,like,limit,offset).all();
  }else{
   r=await env.DB.prepare(`
    SELECT * FROM players
    ORDER BY id DESC LIMIT ? OFFSET ?
   `).bind(limit,offset).all();
  }

  return J({success:true,players:r.results||[],limit,offset});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_PLAYER(request,env,id){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_PLAYERS");
 if(x)return x;

 try{
  const p=await env.DB.prepare("SELECT * FROM players WHERE id=? LIMIT 1").bind(id).first();
  if(!p)return J({success:false,error:"player_not_found"},404);

  let wallet=null,army=[],inventory=[];

  try{wallet=await env.DB.prepare("SELECT * FROM player_wallets WHERE player_id=? LIMIT 1").bind(id).first()}catch{}
  try{army=(await env.DB.prepare("SELECT * FROM tw_army WHERE player_id=?").bind(id).all()).results||[]}catch{}
  try{inventory=(await env.DB.prepare("SELECT * FROM tw_inventory WHERE player_id=?").bind(id).all()).results||[]}catch{}

  return J({success:true,player:p,wallet,army,inventory});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_PLAYER_MONEY(request,env,id){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_MONEY");
 if(x)return x;

 try{
  const b=await B(request);
  const amount=Number(b.amount);

  if(!Number.isFinite(amount))return J({success:false,error:"invalid_amount"},400);

  await env.DB.prepare(`
   CREATE TABLE IF NOT EXISTS player_wallets(
    player_id INTEGER PRIMARY KEY,
    money INTEGER DEFAULT 0
   )
  `).run();

  await env.DB.prepare(`
   INSERT INTO player_wallets(player_id,money)
   VALUES(?,?)
   ON CONFLICT(player_id)
   DO UPDATE SET money=excluded.money
  `).bind(id,Math.trunc(amount)).run();

  await ADMIN_LOG(env,ctx,"SET_PLAYER_MONEY",String(id),String(amount));

  const wallet=await env.DB.prepare(
   "SELECT * FROM player_wallets WHERE player_id=? LIMIT 1"
  ).bind(id).first();

  return J({success:true,wallet});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_ADJUST_MONEY(request,env,id){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_MONEY");
 if(x)return x;

 try{
  const b=await B(request);
  const amount=Number(b.amount);

  if(!Number.isFinite(amount))return J({success:false,error:"invalid_amount"},400);

  await env.DB.prepare(`
   CREATE TABLE IF NOT EXISTS player_wallets(
    player_id INTEGER PRIMARY KEY,
    money INTEGER DEFAULT 0
   )
  `).run();

  const old=await env.DB.prepare(
   "SELECT * FROM player_wallets WHERE player_id=? LIMIT 1"
  ).bind(id).first();

  const current=Number(old?.money||0);
  const next=current+Math.trunc(amount);

  await env.DB.prepare(`
   INSERT INTO player_wallets(player_id,money)
   VALUES(?,?)
   ON CONFLICT(player_id)
   DO UPDATE SET money=excluded.money
  `).bind(id,next).run();

  await ADMIN_LOG(env,ctx,"ADJUST_PLAYER_MONEY",String(id),String(amount));

  return J({
   success:true,
   player_id:Number(id),
   previous_money:current,
   amount:Math.trunc(amount),
   money:next
  });
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_ADMINS(request,env){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_SETTINGS");
 if(x)return x;

 return J({
  success:true,
  message:"Admin accounts are stored in AUTH_KV."
 });
}

async function ADMIN_CREATE_ADMIN(request,env){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_SETTINGS");
 if(x)return x;
 if(ctx.role!=="OWNER")return J({success:false,error:"owner_required"},403);

 try{
  const b=await B(request);
  const telegram_id=String(b.telegram_id||"");

  if(!telegram_id)return J({success:false,error:"telegram_id_required"},400);

  const role=b.role==="OWNER"?"OWNER":"ADMIN";

  const admin={
   telegram_id,
   username:b.username||"",
   player_id:b.player_id||null,
   role,
   permissions:Array.isArray(b.permissions)?b.permissions:[
    "MANAGE_PLAYERS",
    "MANAGE_MONEY"
   ],
   active:true,
   created_at:now(),
   updated_at:now()
  };

  await saveAdmin(env,telegram_id,admin);
  await ADMIN_LOG(env,ctx,"CREATE_ADMIN",telegram_id,role);

  return J({success:true,admin});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_REMOVE_ADMIN(request,env,tg){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_SETTINGS");
 if(x)return x;
 if(ctx.role!=="OWNER")return J({success:false,error:"owner_required"},403);

 const a=await getAdmin(env,tg);

 if(!a)return J({success:false,error:"admin_not_found"},404);
 if(a.role==="OWNER")return J({success:false,error:"cannot_remove_owner"},403);

 a.active=false;
 a.updated_at=now();

 await saveAdmin(env,tg,a);
 await ADMIN_LOG(env,ctx,"DISABLE_ADMIN",String(tg),"");

 return J({success:true});
}

async function ADMIN_NEWS(request,env){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_NEWS");
 if(x)return x;

 try{
  const r=await env.DB.prepare(
   "SELECT id,title,content,image_url,active,created_at FROM tw_news ORDER BY id DESC"
  ).all();

  return J({success:true,news:r.results||[]});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_CREATE_NEWS(request,env){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_NEWS");
 if(x)return x;

 try{
  const b=await B(request);

  if(!b.title)return J({success:false,error:"title_required"},400);

  await env.DB.prepare(`
   CREATE TABLE IF NOT EXISTS tw_news(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT DEFAULT '',
    image_url TEXT DEFAULT '',
    active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )
  `).run();

  const r=await env.DB.prepare(`
   INSERT INTO tw_news(title,content,image_url,active)
   VALUES(?,?,?,?)
  `).bind(
   String(b.title),
   String(b.content||""),
   String(b.image_url||""),
   b.active===false?0:1
  ).run();

  await ADMIN_LOG(env,ctx,"CREATE_NEWS",String(r.meta?.last_row_id||""),String(b.title));

  return J({success:true,id:r.meta?.last_row_id||null});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_DELETE_NEWS(request,env,id){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_NEWS");
 if(x)return x;

 try{
  await env.DB.prepare("DELETE FROM tw_news WHERE id=?").bind(id).run();
  await ADMIN_LOG(env,ctx,"DELETE_NEWS",String(id),"");
  return J({success:true});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_MISSIONS(request,env){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_MISSIONS");
 if(x)return x;

 try{
  const r=await env.DB.prepare("SELECT * FROM tw_missions ORDER BY id DESC").all();
  return J({success:true,missions:r.results||[]});
 }catch(e){return J({success:true,missions:[]})}
}

async function ADMIN_LOGS(request,env){
 const ctx=await getAuthContext(request,env);
 const x=REQUIRE(ctx,"MANAGE_SETTINGS");
 if(x)return x;

 try{
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS tw_admin_logs(
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   telegram_id TEXT,
   username TEXT DEFAULT '',
   role TEXT DEFAULT '',
   action TEXT NOT NULL,
   target TEXT DEFAULT '',
   details TEXT DEFAULT '',
   created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`).run();

  const r=await env.DB.prepare(
   "SELECT * FROM tw_admin_logs ORDER BY id DESC LIMIT 500"
  ).all();

  return J({success:true,logs:r.results||[]});
 }catch(e){return J({success:false,error:String(e)},500)}
}

async function ADMIN_STATUS(request,env){
 const ctx=await getAuthContext(request,env);
 if(!ctx)return J({success:false,error:"unauthorized"},401);

 return J({
  success:true,
  status:"online",
  admin:{
   telegram_id:String(ctx.telegram_id),
   username:ctx.username||"",
   role:ctx.role,
   permissions:ctx.permissions||[],
   player_id:ctx.player_id||null
  }
 });
}

export async function admin(request,env){
 try{
  const u=new URL(request.url);
  const p=u.pathname;
  const method=request.method.toUpperCase();

  if(p==="/api/admin/setup-owner"&&method==="POST")return SETUP_OWNER(request,env);

  if(p==="/api/admin/telegram-start"&&(method==="POST"||method==="GET"))
   return TELEGRAM_START(request,env);

  if(p==="/api/admin/telegram-status"&&method==="GET")
   return TELEGRAM_STATUS(request,env);

  if(p==="/api/admin/status"&&method==="GET")
   return ADMIN_STATUS(request,env);

  if(p==="/api/admin/auth"&&method==="GET")
   return AUTH(request,env);

  if(p==="/api/admin/players"&&method==="GET")
   return ADMIN_PLAYERS(request,env);

  if(p.startsWith("/api/admin/player/")){
   const id=p.split("/").pop();

   if(method==="GET")
    return ADMIN_PLAYER(request,env,id);

   if(method==="POST")
    return ADMIN_PLAYER_MONEY(request,env,id);
  }

  if(p==="/api/admin/money/adjust"&&method==="POST"){
   const b=await B(request);
   return ADMIN_ADJUST_MONEY(
    new Request(request.url,{
     method:"POST",
     headers:request.headers,
     body:JSON.stringify(b)
    }),
    env,
    b.player_id
   );
  }

  if(p==="/api/admin/admins"&&method==="GET")
   return ADMIN_ADMINS(request,env);

  if(p==="/api/admin/admins"&&method==="POST")
   return ADMIN_CREATE_ADMIN(request,env);

  if(p.startsWith("/api/admin/admins/")&&method==="DELETE")
   return ADMIN_REMOVE_ADMIN(
    request,
    env,
    decodeURIComponent(p.split("/").pop())
   );

  if(p==="/api/admin/news"&&method==="GET")
   return ADMIN_NEWS(request,env);

  if(p==="/api/admin/news"&&method==="POST")
   return ADMIN_CREATE_NEWS(request,env);

  if(p.startsWith("/api/admin/news/")&&method==="DELETE")
   return ADMIN_DELETE_NEWS(
    request,
    env,
    p.split("/").pop()
   );

  if(p==="/api/admin/missions"&&method==="GET")
   return ADMIN_MISSIONS(request,env);

  if(p==="/api/admin/logs"&&method==="GET")
   return ADMIN_LOGS(request,env);

  return J({
   success:false,
   error:"Admin endpoint not found",
   path:p
  },404);

 }catch(e){
  return J({
   success:false,
   error:"Admin internal error",
   message:String(e)
  },500);
 }
}

export async function adminTelegramWebhook(request,env){
 return TELEGRAM_WEBHOOK(request,env);
}
export{getAuthContext,REQUIRE,ADMIN_LOG};
