const H={
  "Content-Type":"application/json; charset=utf-8",
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"Content-Type, Authorization",
  "Access-Control-Allow-Methods":"GET, POST, PUT, PATCH, DELETE, OPTIONS"
};

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:H});

const P=async(db,tg)=>{
  if(!tg)return null;
  return await db.prepare(`
    SELECT * FROM players
    WHERE telegram_id=?
    LIMIT 1
  `).bind(String(tg)).first();
};

const INIT=async db=>{
  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_user_profiles(
        player_id INTEGER PRIMARY KEY,
        display_name TEXT DEFAULT '',
        bio TEXT DEFAULT '',
        avatar TEXT DEFAULT '',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_conversations(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        name TEXT DEFAULT '',
        description TEXT DEFAULT '',
        owner_id INTEGER,
        alliance_id INTEGER,
        is_public INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_conversation_members(
        conversation_id INTEGER NOT NULL,
        player_id INTEGER NOT NULL,
        role TEXT DEFAULT 'MEMBER',
        joined_at TEXT DEFAULT CURRENT_TIMESTAMP,
        last_read_id INTEGER DEFAULT 0,
        PRIMARY KEY(conversation_id,player_id)
      )
    `),

    db.prepare(`
      CREATE TABLE IF NOT EXISTS tw_messages(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        sender_id INTEGER NOT NULL,
        body TEXT NOT NULL,
        edited INTEGER DEFAULT 0,
        deleted INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `)
  ]);

  const global=await db.prepare(`
    SELECT id FROM tw_conversations
    WHERE type='GLOBAL'
    LIMIT 1
  `).first();

  if(!global){
    await db.prepare(`
      INSERT INTO tw_conversations
      (type,name,description,is_public)
      VALUES('GLOBAL','Titan Online','چت عمومی جهان',1)
    `).run();
  }

  return{success:true,message:"Messenger initialized"};
};

const PROFILE=async(db,p)=>{
  let x=await db.prepare(`
    SELECT * FROM tw_user_profiles
    WHERE player_id=?
    LIMIT 1
  `).bind(p.id).first();

  if(!x){
    await db.prepare(`
      INSERT OR IGNORE INTO tw_user_profiles
      (player_id,display_name)
      VALUES(?,?)
    `).bind(
      p.id,
      p.username||`Player_${p.id}`
    ).run();

    x=await db.prepare(`
      SELECT * FROM tw_user_profiles
      WHERE player_id=?
      LIMIT 1
    `).bind(p.id).first();
  }

  return x;
};

const IS_MEMBER=async(db,cid,pid)=>{
  return await db.prepare(`
    SELECT * FROM tw_conversation_members
    WHERE conversation_id=? AND player_id=?
    LIMIT 1
  `).bind(cid,pid).first();
};

const CONV=async(db,cid)=>{
  return await db.prepare(`
    SELECT * FROM tw_conversations
    WHERE id=?
    LIMIT 1
  `).bind(cid).first();
};

const ADD_MEMBER=async(db,cid,pid,role="MEMBER")=>{
  await db.prepare(`
    INSERT OR IGNORE INTO tw_conversation_members
    (conversation_id,player_id,role)
    VALUES(?,?,?)
  `).bind(cid,pid,role).run();
};

const CHATS=async(db,p)=>{
  const global=await db.prepare(`
    SELECT id FROM tw_conversations
    WHERE type='GLOBAL'
    LIMIT 1
  `).first();

  if(global)await ADD_MEMBER(db,global.id,p.id,"MEMBER");

  const r=await db.prepare(`
    SELECT
      c.*,
      cm.role,
      cm.last_read_id
    FROM tw_conversations c
    INNER JOIN tw_conversation_members cm
      ON cm.conversation_id=c.id
    WHERE cm.player_id=?
    ORDER BY c.id DESC
  `).bind(p.id).all();

  return{
    success:true,
    chats:r.results||[]
  };
};

const MESSAGES=async(db,p,url)=>{
  const cid=Number(url.searchParams.get("conversation_id"));

  if(!cid)return{success:false,error:"conversation_id لازم است"};

  const member=await IS_MEMBER(db,cid,p.id);

  if(!member){
    const c=await CONV(db,cid);

    if(!c||!c.is_public){
      return{success:false,error:"دسترسی ندارید"};
    }
  }

  const limit=Math.min(
    100,
    Math.max(
      1,
      Number(url.searchParams.get("limit")||50)
    )
  );

  const r=await db.prepare(`
    SELECT
      m.*,
      p.username,
      up.display_name,
      up.avatar
    FROM tw_messages m
    LEFT JOIN players p
      ON p.id=m.sender_id
    LEFT JOIN tw_user_profiles up
      ON up.player_id=m.sender_id
    WHERE
      m.conversation_id=?
      AND m.deleted=0
    ORDER BY m.id DESC
    LIMIT ?
  `).bind(cid,limit).all();

  return{
    success:true,
    messages:(r.results||[]).reverse()
  };
};

const SEND=async(db,p,body)=>{
  const cid=Number(body.conversation_id);
  const text=String(body.body||"").trim();

  if(!cid||!text){
    return{
      success:false,
      error:"conversation_id و body لازم است"
    };
  }

  if(text.length>2000){
    return{
      success:false,
      error:"پیام بیش از حد طولانی است"
    };
  }

  const c=await CONV(db,cid);

  if(!c){
    return{success:false,error:"چت پیدا نشد"};
  }

  const member=await IS_MEMBER(db,cid,p.id);

  if(!member&&!c.is_public){
    return{success:false,error:"عضو این چت نیستید"};
  }

  if(
    !member&&
    ["GROUP","CHANNEL","ALLIANCE"].includes(c.type)
  ){
    return{success:false,error:"ابتدا باید عضو شوید"};
  }

  const r=await db.prepare(`
    INSERT INTO tw_messages
    (conversation_id,sender_id,body)
    VALUES(?,?,?)
    RETURNING *
  `).bind(cid,p.id,text).first();

  return{
    success:true,
    message:r
  };
};

const PRIVATE=async(db,p,body)=>{
  const targetId=Number(body.player_id);

  if(!targetId){
    return{success:false,error:"player_id لازم است"};
  }

  if(targetId===p.id){
    return{success:false,error:"نمی‌توانید به خودتان پیام بدهید"};
  }

  const target=await db.prepare(`
    SELECT id FROM players
    WHERE id=?
    LIMIT 1
  `).bind(targetId).first();

  if(!target){
    return{success:false,error:"بازیکن پیدا نشد"};
  }

  let c=await db.prepare(`
    SELECT c.*
    FROM tw_conversations c
    INNER JOIN tw_conversation_members a
      ON a.conversation_id=c.id
    INNER JOIN tw_conversation_members b
      ON b.conversation_id=c.id
    WHERE
      c.type='PRIVATE'
      AND a.player_id=?
      AND b.player_id=?
    LIMIT 1
  `).bind(p.id,targetId).first();

  if(!c){
    c=await db.prepare(`
      INSERT INTO tw_conversations
      (type,name,is_public,owner_id)
      VALUES('PRIVATE','',0,?)
      RETURNING *
    `).bind(p.id).first();

    await ADD_MEMBER(db,c.id,p.id,"MEMBER");
    await ADD_MEMBER(db,c.id,targetId,"MEMBER");
  }

  return{
    success:true,
    conversation:c
  };
};

const CREATE=async(db,p,body,type)=>{
  const name=String(body.name||"").trim();

  if(!name){
    return{success:false,error:"نام لازم است"};
  }

  if(name.length>80){
    return{success:false,error:"نام بیش از حد طولانی است"};
  }

  const description=
    String(body.description||"").trim();

  const publicChat=
    body.is_public===false||
    body.is_public===0||
    body.is_public==="0"
      ?0:1;

  const c=await db.prepare(`
    INSERT INTO tw_conversations
    (
      type,
      name,
      description,
      owner_id,
      is_public
    )
    VALUES(?,?,?,?,?)
    RETURNING *
  `).bind(
    type,
    name,
    description,
    p.id,
    publicChat
  ).first();

  await ADD_MEMBER(
    db,
    c.id,
    p.id,
    "OWNER"
  );

  return{
    success:true,
    conversation:c
  };
};

const JOIN=async(db,p,body)=>{
  const cid=Number(body.conversation_id);

  const c=await CONV(db,cid);

  if(!c){
    return{success:false,error:"چت پیدا نشد"};
  }

  if(!c.is_public){
    return{
      success:false,
      error:"این چت خصوصی است"
    };
  }

  await ADD_MEMBER(
    db,
    cid,
    p.id,
    "MEMBER"
  );

  return{
    success:true,
    message:"با موفقیت عضو شدید"
  };
};

const LEAVE=async(db,p,body)=>{
  const cid=Number(body.conversation_id);

  const c=await CONV(db,cid);

  if(!c){
    return{success:false,error:"چت پیدا نشد"};
  }

  if(c.type==="GLOBAL"){
    return{
      success:false,
      error:"از چت عمومی نمی‌توانید خارج شوید"
    };
  }

  const member=await IS_MEMBER(db,cid,p.id);

  if(!member){
    return{
      success:false,
      error:"عضو این چت نیستید"
    };
  }

  await db.prepare(`
    DELETE FROM tw_conversation_members
    WHERE conversation_id=? AND player_id=?
  `).bind(cid,p.id).run();

  return{
    success:true,
    message:"از چت خارج شدید"
  };
};

const MEMBERS=async(db,p,url)=>{
  const cid=Number(url.searchParams.get("conversation_id"));

  const c=await CONV(db,cid);

  if(!c){
    return{success:false,error:"چت پیدا نشد"};
  }

  const me=await IS_MEMBER(db,cid,p.id);

  if(!me&&!c.is_public){
    return{success:false,error:"دسترسی ندارید"};
  }

  const r=await db.prepare(`
    SELECT
      cm.*,
      p.username,
      up.display_name,
      up.avatar
    FROM tw_conversation_members cm
    INNER JOIN players p
      ON p.id=cm.player_id
    LEFT JOIN tw_user_profiles up
      ON up.player_id=cm.player_id
    WHERE cm.conversation_id=?
    ORDER BY
      CASE cm.role
        WHEN 'OWNER' THEN 0
        WHEN 'ADMIN' THEN 1
        ELSE 2
      END,
      cm.joined_at
  `).bind(cid).all();

  return{
    success:true,
    members:r.results||[]
  };
};

const ADD=async(db,p,body)=>{
  const cid=Number(body.conversation_id);
  const target=Number(body.player_id);

  const c=await CONV(db,cid);

  if(!c){
    return{success:false,error:"چت پیدا نشد"};
  }

  const me=await IS_MEMBER(db,cid,p.id);

  if(
    !me||
    !["OWNER","ADMIN"].includes(me.role)
  ){
    return{success:false,error:"اجازه افزودن عضو ندارید"};
  }

  const player=await db.prepare(`
    SELECT id FROM players
    WHERE id=?
    LIMIT 1
  `).bind(target).first();

  if(!player){
    return{success:false,error:"بازیکن پیدا نشد"};
  }

  await ADD_MEMBER(db,cid,target,"MEMBER");

  return{
    success:true,
    message:"عضو اضافه شد"
  };
};

const ROLE=async(db,p,body)=>{
  const cid=Number(body.conversation_id);
  const target=Number(body.player_id);
  const role=String(body.role||"MEMBER").toUpperCase();

  if(!["MEMBER","ADMIN"].includes(role)){
    return{success:false,error:"نقش نامعتبر است"};
  }

  const c=await CONV(db,cid);

  if(!c){
    return{success:false,error:"چت پیدا نشد"};
  }

  const me=await IS_MEMBER(db,cid,p.id);

  if(!me||me.role!=="OWNER"){
    return{
      success:false,
      error:"فقط مالک می‌تواند نقش را تغییر دهد"
    };
  }

  if(target===c.owner_id){
    return{
      success:false,
      error:"نمی‌توان نقش مالک را تغییر داد"
    };
  }

  const member=await IS_MEMBER(db,cid,target);

  if(!member){
    return{
      success:false,
      error:"عضو پیدا نشد"
    };
  }

  await db.prepare(`
    UPDATE tw_conversation_members
    SET role=?
    WHERE conversation_id=? AND player_id=?
  `).bind(role,cid,target).run();

  return{
    success:true,
    message:"نقش عضو تغییر کرد"
  };
};

const REMOVE=async(db,p,body)=>{
  const cid=Number(body.conversation_id);
  const target=Number(body.player_id);

  const c=await CONV(db,cid);
  const me=await IS_MEMBER(db,cid,p.id);

  if(!c||!me){
    return{
      success:false,
      error:"دسترسی ندارید"
    };
  }

  if(
    !["OWNER","ADMIN"].includes(me.role)
  ){
    return{
      success:false,
      error:"اجازه حذف عضو ندارید"
    };
  }

  if(target===c.owner_id){
    return{
      success:false,
      error:"مالک قابل حذف نیست"
    };
  }

  await db.prepare(`
    DELETE FROM tw_conversation_members
    WHERE conversation_id=? AND player_id=?
  `).bind(cid,target).run();

  return{
    success:true,
    message:"عضو حذف شد"
  };
};

const READ=async(db,p,body)=>{
  const cid=Number(body.conversation_id);
  const messageId=Number(body.message_id||0);

  const member=await IS_MEMBER(db,cid,p.id);

  if(!member){
    return{
      success:false,
      error:"عضو نیستید"
    };
  }

  await db.prepare(`
    UPDATE tw_conversation_members
    SET last_read_id=?
    WHERE conversation_id=? AND player_id=?
  `).bind(
    messageId,
    cid,
    p.id
  ).run();

  return{
    success:true
  };
};

const EDIT=async(db,p,body)=>{
  const id=Number(body.message_id);
  const text=String(body.body||"").trim();

  if(!id||!text){
    return{
      success:false,
      error:"message_id و body لازم است"
    };
  }

  const m=await db.prepare(`
    SELECT * FROM tw_messages
    WHERE id=?
    LIMIT 1
  `).bind(id).first();

  if(!m){
    return{success:false,error:"پیام پیدا نشد"};
  }

  if(m.sender_id!==p.id){
    return{
      success:false,
      error:"فقط فرستنده می‌تواند پیام را ویرایش کند"
    };
  }

  await db.prepare(`
    UPDATE tw_messages
    SET body=?,
        edited=1,
        updated_at=CURRENT_TIMESTAMP
    WHERE id=?
  `).bind(text,id).run();

  return{
    success:true,
    message:"پیام ویرایش شد"
  };
};

const DELETE_MESSAGE=async(db,p,body)=>{
  const id=Number(body.message_id);

  const m=await db.prepare(`
    SELECT * FROM tw_messages
    WHERE id=?
    LIMIT 1
  `).bind(id).first();

  if(!m){
    return{
      success:false,
      error:"پیام پیدا نشد"
    };
  }

  let allowed=m.sender_id===p.id;

  if(!allowed){
    const member=await IS_MEMBER(
      db,
      m.conversation_id,
      p.id
    );

    allowed=
      !!member&&
      ["OWNER","ADMIN"].includes(member.role);
  }

  if(!allowed){
    return{
      success:false,
      error:"اجازه حذف پیام ندارید"
    };
  }

  await db.prepare(`
    UPDATE tw_messages
    SET deleted=1,
        body='[پیام حذف شد]',
        updated_at=CURRENT_TIMESTAMP
    WHERE id=?
  `).bind(id).run();

  return{
    success:true,
    message:"پیام حذف شد"
  };
};

const SEARCH_USERS=async(db,url)=>{
  const q=String(
    url.searchParams.get("q")||""
  ).trim();

  if(q.length<2){
    return{
      success:false,
      error:"حداقل دو کاراکتر وارد کنید"
    };
  }

  const r=await db.prepare(`
    SELECT
      p.id,
      p.username,
      up.display_name,
      up.bio,
      up.avatar
    FROM players p
    LEFT JOIN tw_user_profiles up
      ON up.player_id=p.id
    WHERE
      p.username LIKE ?
      OR up.display_name LIKE ?
    ORDER BY p.id DESC
    LIMIT 30
  `).bind(
    `%${q}%`,
    `%${q}%`
  ).all();

  return{
    success:true,
    users:r.results||[]
  };
};

const GET_PROFILE=async(db,url)=>{
  const id=Number(
    url.searchParams.get("player_id")
  );

  const p=await db.prepare(`
    SELECT
      p.id,
      p.username,
      p.country_id,
      up.display_name,
      up.bio,
      up.avatar,
      up.updated_at
    FROM players p
    LEFT JOIN tw_user_profiles up
      ON up.player_id=p.id
    WHERE p.id=?
    LIMIT 1
  `).bind(id).first();

  if(!p){
    return{
      success:false,
      error:"بازیکن پیدا نشد"
    };
  }

  return{
    success:true,
    profile:p
  };
};

const UPDATE_PROFILE=async(db,p,body)=>{
  const display=String(
    body.display_name??p.username
  ).trim();

  const bio=String(
    body.bio||""
  ).trim();

  const avatar=String(
    body.avatar||""
  ).trim();

  await db.prepare(`
    INSERT INTO tw_user_profiles
    (
      player_id,
      display_name,
      bio,
      avatar,
      updated_at
    )
    VALUES(?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(player_id)
    DO UPDATE SET
      display_name=excluded.display_name,
      bio=excluded.bio,
      avatar=excluded.avatar,
      updated_at=CURRENT_TIMESTAMP
  `).bind(
    p.id,
    display,
    bio,
    avatar
  ).run();

  return{
    success:true,
    profile:await PROFILE(db,p)
  };
};

const DELETE_CONVERSATION=async(db,p,body)=>{
  const cid=Number(body.conversation_id);
  const c=await CONV(db,cid);

  if(!c){
    return{
      success:false,
      error:"چت پیدا نشد"
    };
  }

  if(c.owner_id!==p.id){
    return{
      success:false,
      error:"فقط مالک می‌تواند چت را حذف کند"
    };
  }

  await db.batch([
    db.prepare(`
      DELETE FROM tw_messages
      WHERE conversation_id=?
    `).bind(cid),

    db.prepare(`
      DELETE FROM tw_conversation_members
      WHERE conversation_id=?
    `).bind(cid),

    db.prepare(`
      DELETE FROM tw_conversations
      WHERE id=?
    `).bind(cid)
  ]);

  return{
    success:true,
    message:"چت حذف شد"
  };
};

export async function handleMessenger(request,env){
  const db=env.DB;

  if(!db){
    return J({
      success:false,
      error:"DB binding پیدا نشد"
    },500);
  }

  if(request.method==="OPTIONS"){
    return new Response(null,{
      status:204,
      headers:H
    });
  }

  const url=new URL(request.url);
  const path=url.pathname;

  try{

    if(
      path==="/api/messenger/init"&&
      request.method==="POST"
    ){
      return J(await INIT(db));
    }

    const telegramId=
      url.searchParams.get("telegram_id");

    let body=null;

    if(
      ["POST","PUT","PATCH","DELETE"]
      .includes(request.method)
    ){
      try{
        body=await request.json();
      }catch{
        body={};
      }
    }

    const tg=
      telegramId||
      body?.telegram_id;

    const player=await P(db,tg);

    if(!player){
      return J({
        success:false,
        error:"بازیکن پیدا نشد"
      },401);
    }

    if(
      path==="/api/messenger/chats"&&
      request.method==="GET"
    ){
      return J(await CHATS(db,player));
    }

    if(
      path==="/api/messenger/messages"&&
      request.method==="GET"
    ){
      return J(
        await MESSAGES(db,player,url)
      );
    }

    if(
      path==="/api/messenger/send"&&
      request.method==="POST"
    ){
      return J(
        await SEND(db,player,body)
      );
    }

    if(
      path==="/api/messenger/private"&&
      request.method==="POST"
    ){
      return J(
        await PRIVATE(db,player,body)
      );
    }

    if(
      path==="/api/messenger/groups/create"&&
      request.method==="POST"
    ){
      return J(
        await CREATE(
          db,
          player,
          body,
          "GROUP"
        )
      );
    }

    if(
      path==="/api/messenger/channels/create"&&
      request.method==="POST"
    ){
      return J(
        await CREATE(
          db,
          player,
          body,
          "CHANNEL"
        )
      );
    }

    if(
      path==="/api/messenger/alliance/create"&&
      request.method==="POST"
    ){
      const result=await CREATE(
        db,
        player,
        body,
        "ALLIANCE"
      );

      if(result.success&&result.conversation){
        await db.prepare(`
          UPDATE tw_conversations
          SET alliance_id=?
          WHERE id=?
        `).bind(
          Number(body.alliance_id||0),
          result.conversation.id
        ).run();
      }

      return J(result);
    }

    if(
      path==="/api/messenger/join"&&
      request.method==="POST"
    ){
      return J(
        await JOIN(db,player,body)
      );
    }

    if(
      path==="/api/messenger/leave"&&
      request.method==="POST"
    ){
      return J(
        await LEAVE(db,player,body)
      );
    }

    if(
      path==="/api/messenger/members"&&
      request.method==="GET"
    ){
      return J(
        await MEMBERS(db,player,url)
      );
    }

    if(
      path==="/api/messenger/members/add"&&
      request.method==="POST"
    ){
      return J(
        await ADD(db,player,body)
      );
    }

    if(
      path==="/api/messenger/members/role"&&
      request.method==="POST"
    ){
      return J(
        await ROLE(db,player,body)
      );
    }

    if(
      path==="/api/messenger/members/remove"&&
      request.method==="POST"
    ){
      return J(
        await REMOVE(db,player,body)
      );
    }

    if(
      path==="/api/messenger/read"&&
      request.method==="POST"
    ){
      return J(
        await READ(db,player,body)
      );
      if(
      path==="/api/messenger/message/edit"&&
      request.method==="POST"
    ){
      return J(
        await EDIT(db,player,body)
      );
    }

    if(
      path==="/api/messenger/message/delete"&&
      request.method==="POST"
    ){
      return J(
        await DELETE_MESSAGE(db,player,body)
      );
    }

    if(
      path==="/api/messenger/users/search"&&
      request.method==="GET"
    ){
      return J(
        await SEARCH_USERS(db,url)
      );
    }

    if(
      path==="/api/messenger/profile"&&
      request.method==="GET"
    ){
      return J(
        await GET_PROFILE(db,url)
      );
    }

    if(
      path==="/api/messenger/profile/update"&&
      request.method==="POST"
    ){
      return J(
        await UPDATE_PROFILE(
          db,
          player,
          body
        )
      );
    }

    if(
      path==="/api/messenger/conversation/delete"&&
      request.method==="POST"
    ){
      return J(
        await DELETE_CONVERSATION(
          db,
          player,
          body
        )
      );
    }


    /* =========================
       CHAT ALIASES
    ========================= */

    if(
      path==="/api/chat/chats"&&
      request.method==="GET"
    ){
      return J(
        await CHATS(db,player)
      );
    }

    if(
      path==="/api/chat/messages"&&
      request.method==="GET"
    ){
      return J(
        await MESSAGES(
          db,
          player,
          url
        )
      );
    }

    if(
      path==="/api/chat/send"&&
      request.method==="POST"
    ){
      return J(
        await SEND(
          db,
          player,
          body
        )
      );
    }


    /* =========================
       CHAT GROUP ALIASES
    ========================= */

    if(
      path==="/api/chat/groups/create"&&
      request.method==="POST"
    ){
      return J(
        await CREATE(
          db,
          player,
          body,
          "GROUP"
        )
      );
    }

    if(
      path==="/api/chat/channels/create"&&
      request.method==="POST"
    ){
      return J(
        await CREATE(
          db,
          player,
          body,
          "CHANNEL"
        )
      );
    }

    if(
      path==="/api/chat/private"&&
      request.method==="POST"
    ){
      return J(
        await PRIVATE(
          db,
          player,
          body
        )
      );
    }

    if(
      path==="/api/chat/join"&&
      request.method==="POST"
    ){
      return J(
        await JOIN(
          db,
          player,
          body
        )
      );
    }

    if(
      path==="/api/chat/leave"&&
      request.method==="POST"
    ){
      return J(
        await LEAVE(
          db,
          player,
          body
        )
      );
    }


    /* =========================
       NOT FOUND
    ========================= */

    return J({
      success:false,
      error:"Messenger endpoint not found"
    },404);

  }catch(error){

    return J({
      success:false,
      error:
        error?.message||
        "خطای داخلی Messenger"
    },500);
  }
}
