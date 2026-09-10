const ROLES={LEADER:"LEADER",OFFICER:"OFFICER",MEMBER:"MEMBER"};
const STATUS={ACTIVE:"ACTIVE",DISBANDED:"DISBANDED"};
const REQUEST={PENDING:"PENDING",ACCEPTED:"ACCEPTED",REJECTED:"REJECTED",CANCELLED:"CANCELLED"};

const J=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{"content-type":"application/json;charset=UTF-8","cache-control":"no-store"}});
const B=async r=>{try{return r.headers.get("content-type")?.includes("application/json")?await r.json():{}}catch{return{}}};
const ID=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?n:0};
const TOKEN=r=>(r.headers.get("authorization")||r.headers.get("x-auth-token")||r.headers.get("x-token")||"").replace(/^Bearer\s+/i,"").trim();

async function player(request,env){
    const url=new URL(request.url);
    const headerId=request.headers.get("x-player-id");
    const telegram=url.searchParams.get("telegram_id")||url.searchParams.get("telegramId");
    if(headerId){
        const p=await env.DB.prepare("SELECT id,username,country_id FROM players WHERE id=? LIMIT 1").bind(ID(headerId)).first();
        if(p)return p;
    }
    if(telegram){
        const p=await env.DB.prepare("SELECT id,username,country_id FROM players WHERE telegram_id=? LIMIT 1").bind(telegram).first();
        if(p)return p;
    }
    const t=TOKEN(request);
    if(t){
        const s=await env.DB.prepare("SELECT player_id FROM player_sessions WHERE token=? LIMIT 1").bind(t).first().catch(()=>null);
        if(s){
            const p=await env.DB.prepare("SELECT id,username,country_id FROM players WHERE id=? LIMIT 1").bind(ID(s.player_id)).first();
            if(p)return p;
        }
        if(ID(t)){
            const p=await env.DB.prepare("SELECT id,username,country_id FROM players WHERE id=? LIMIT 1").bind(ID(t)).first().catch(()=>null);
            if(p)return p;
        }
    }
    return null;
}

async function getAlliance(env,id){
    return await env.DB.prepare("SELECT * FROM tw_alliances WHERE id=? LIMIT 1").bind(ID(id)).first();
}

async function getMember(env,allianceId,playerId){
    return await env.DB.prepare("SELECT * FROM tw_alliance_members WHERE alliance_id=? AND player_id=? LIMIT 1").bind(ID(allianceId),ID(playerId)).first();
}

async function getMembers(env,allianceId){
    const q=await env.DB.prepare(`
        SELECT
        m.id,
        m.alliance_id,
        m.player_id,
        m.role,
        m.joined_at,
        p.username,
        p.country_id,
        c.name AS country_name,
        c.code AS country_code,
        c.flag AS country_flag
        FROM tw_alliance_members m
        LEFT JOIN players p ON p.id=m.player_id
        LEFT JOIN countries c ON c.id=p.country_id
        WHERE m.alliance_id=?
        ORDER BY
        CASE m.role
        WHEN 'LEADER' THEN 1
        WHEN 'OFFICER' THEN 2
        ELSE 3
        END,
        m.id
    `).bind(ID(allianceId)).all();
    return q.results||[];
}

async function getAllianceFull(env,alliance){
    if(!alliance)return null;
    const members=await getMembers(env,alliance.id);
    const leader=members.find(x=>Number(x.player_id)===Number(alliance.leader_player_id))||null;
    return {
        ...alliance,
        member_count:members.length,
        members,
        leader:leader?{
            id:leader.player_id,
            username:leader.username,
            country_id:leader.country_id,
            country_name:leader.country_name,
            country_code:leader.country_code,
            country_flag:leader.country_flag
        }:null
    };
}

async function getRole(env,allianceId,playerId){
    const m=await getMember(env,allianceId,playerId);
    return m?.role||null;
}

function canManage(role){
    return role===ROLES.LEADER||role===ROLES.OFFICER;
}

async function createNews(env,title,content,countryId=null){
    try{
        await env.DB.prepare(
            "INSERT INTO news(title,content,type,country_id) VALUES(?,?,?,?)"
        ).bind(title,content,"alliance",countryId).run();
    }catch{}
}

async function listAlliances(request,env){
    const url=new URL(request.url);
    const requested=ID(url.searchParams.get("limit"))||30;
    const limit=Math.min(Math.max(requested,1),100);

    const q=await env.DB.prepare(`
        SELECT
        a.*,
        COUNT(m.id) AS member_count
        FROM tw_alliances a
        LEFT JOIN tw_alliance_members m ON m.alliance_id=a.id
        WHERE a.status='ACTIVE'
        GROUP BY a.id
        ORDER BY member_count DESC,a.id DESC
        LIMIT ?
    `).bind(limit).all();

    return J({
        success:true,
        alliances:q.results||[]
    });
}

async function createAlliance(request,env){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
    if(!p.country_id)return J({success:false,error:"COUNTRY_REQUIRED"},400);

    const current=await env.DB.prepare(`
        SELECT a.*
        FROM tw_alliances a
        JOIN tw_alliance_members m ON m.alliance_id=a.id
        WHERE m.player_id=? AND a.status='ACTIVE'
        LIMIT 1
    `).bind(p.id).first();

    if(current)return J({success:false,error:"ALREADY_IN_ALLIANCE"},409);

    const data=await B(request);

    const name=String(data.name||"").trim();
    const tag=String(data.tag||"").trim().toUpperCase();
    const description=String(data.description||"").trim();
    const maxMembers=ID(data.max_members)||25;

    if(name.length<3)return J({success:false,error:"INVALID_NAME"},400);
    if(tag.length<2||tag.length>8)return J({success:false,error:"INVALID_TAG"},400);
    if(maxMembers<2||maxMembers>100)return J({success:false,error:"INVALID_MAX_MEMBERS"},400);

    const duplicate=await env.DB.prepare(`
        SELECT id
        FROM tw_alliances
        WHERE lower(name)=lower(?) OR upper(tag)=upper(?)
        LIMIT 1
    `).bind(name,tag).first();

    if(duplicate)return J({success:false,error:"NAME_OR_TAG_EXISTS"},409);

    const alliance=await env.DB.prepare(`
        INSERT INTO tw_alliances
        (name,tag,description,leader_player_id,max_members,status)
        VALUES(?,?,?,?,?,'ACTIVE')
        RETURNING *
    `).bind(
        name,
        tag,
        description,
        p.id,
        maxMembers
    ).first();

    await env.DB.prepare(`
        INSERT INTO tw_alliance_members
        (alliance_id,player_id,role)
        VALUES(?,?,?)
    `).bind(
        alliance.id,
        p.id,
        ROLES.LEADER
    ).run();

    await createNews(
        env,
        "اتحاد جدید تشکیل شد",
        `اتحاد ${name} [${tag}] توسط ${p.username||"فرمانده"} تشکیل شد.`,
        p.country_id
    );

    return J({
        success:true,
        alliance:await getAllianceFull(env,alliance)
    });
}

async function myAlliance(request,env){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);

    const alliance=await env.DB.prepare(`
        SELECT a.*
        FROM tw_alliances a
        JOIN tw_alliance_members m ON m.alliance_id=a.id
        WHERE m.player_id=? AND a.status='ACTIVE'
        LIMIT 1
    `).bind(p.id).first();

    if(!alliance){
        return J({
            success:true,
            in_alliance:false,
            alliance:null,
            role:null
        });
    }

    return J({
        success:true,
        in_alliance:true,
        role:await getRole(env,alliance.id,p.id),
        alliance:await getAllianceFull(env,alliance)
    });
}

async function allianceInvites(request,env){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);

    const q=await env.DB.prepare(`
        SELECT
        i.*,
        a.name AS alliance_name,
        a.tag AS alliance_tag,
        p.username AS invited_by_username
        FROM tw_alliance_invites i
        LEFT JOIN tw_alliances a ON a.id=i.alliance_id
        LEFT JOIN players p ON p.id=i.invited_by
        WHERE i.player_id=?
        AND i.status='PENDING'
        AND (i.expires_at IS NULL OR i.expires_at>datetime('now'))
        ORDER BY i.id DESC
    `).bind(p.id).all();

    return J({
        success:true,
        invites:q.results||[]
    });
}

async function allianceDetail(request,env,id){
    const alliance=await getAlliance(env,id);

    if(!alliance)return J({success:false,error:"ALLIANCE_NOT_FOUND"},404);

    return J({
        success:true,
        alliance:await getAllianceFull(env,alliance)
    });
}

async function joinAlliance(request,env,id){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);
    if(!p.country_id)return J({success:false,error:"COUNTRY_REQUIRED"},400);

    const alliance=await getAlliance(env,id);

    if(!alliance||alliance.status!==STATUS.ACTIVE){
        return J({success:false,error:"ALLIANCE_NOT_FOUND"},404);
    }

    const current=await env.DB.prepare(`
        SELECT a.id
        FROM tw_alliances a
        JOIN tw_alliance_members m ON m.alliance_id=a.id
        WHERE m.player_id=? AND a.status='ACTIVE'
        LIMIT 1
    `).bind(p.id).first();

    if(current)return J({success:false,error:"ALREADY_IN_ALLIANCE"},409);

    const count=await env.DB.prepare(
        "SELECT COUNT(*) AS total FROM tw_alliance_members WHERE alliance_id=?"
    ).bind(alliance.id).first();

    if(Number(count?.total||0)>=Number(alliance.max_members||25)){
        return J({success:false,error:"ALLIANCE_FULL"},409);
    }

    const existing=await env.DB.prepare(`
        SELECT id
        FROM tw_alliance_requests
        WHERE alliance_id=? AND player_id=? AND status='PENDING'
        LIMIT 1
    `).bind(alliance.id,p.id).first();

    if(existing)return J({success:false,error:"REQUEST_ALREADY_SENT"},409);

    const requestRow=await env.DB.prepare(`
        INSERT INTO tw_alliance_requests
        (alliance_id,player_id,status,expires_at)
        VALUES(?,?,?,datetime('now','+7 days'))
        RETURNING *
    `).bind(
        alliance.id,
        p.id,
        REQUEST.PENDING
    ).first();

    await createNews(
        env,
        "درخواست عضویت در اتحاد",
        `${p.username||"فرمانده"} برای پیوستن به ${alliance.name} درخواست ارسال کرد.`,
        p.country_id
    );

    return J({
        success:true,
        request:requestRow
    });
}

async function leaveAlliance(request,env,id){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);

    const alliance=await getAlliance(env,id);

    if(!alliance)return J({success:false,error:"ALLIANCE_NOT_FOUND"},404);

    const member=await getMember(env,id,p.id);

    if(!member)return J({success:false,error:"NOT_MEMBER"},403);

    if(member.role===ROLES.LEADER){
        const next=await env.DB.prepare(`
            SELECT *
            FROM tw_alliance_members
            WHERE alliance_id=? AND player_id<>?
            ORDER BY
            CASE role
            WHEN 'OFFICER' THEN 1
            ELSE 2
            END,
            id
            LIMIT 1
        `).bind(id,p.id).first();

        if(next){
            await env.DB.prepare(
                "UPDATE tw_alliance_members SET role=? WHERE alliance_id=? AND player_id=?"
            ).bind(
                ROLES.LEADER,
                id,
                next.player_id
            ).run();

            await env.DB.prepare(
                "UPDATE tw_alliances SET leader_player_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
            ).bind(
                next.player_id,
                id
            ).run();
        }else{
            await env.DB.prepare(
                "UPDATE tw_alliances SET status='DISBANDED',updated_at=CURRENT_TIMESTAMP WHERE id=?"
            ).bind(id).run();
        }
    }

    await env.DB.prepare(
        "DELETE FROM tw_alliance_members WHERE alliance_id=? AND player_id=?"
    ).bind(id,p.id).run();

    await createNews(
        env,
        "خروج از اتحاد",
        `${p.username||"فرمانده"} از اتحاد ${alliance.name} خارج شد.`,
        p.country_id
    );

    return J({success:true});
}

async function invitePlayer(request,env,id){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);

    const alliance=await getAlliance(env,id);

    if(!alliance||alliance.status!==STATUS.ACTIVE){
        return J({success:false,error:"ALLIANCE_NOT_FOUND"},404);
    }

    const role=await getRole(env,id,p.id);

    if(!canManage(role)){
        return J({success:false,error:"PERMISSION_DENIED"},403);
    }

    const data=await B(request);
    const targetId=ID(data.player_id);

    if(!targetId)return J({success:false,error:"PLAYER_ID_REQUIRED"},400);
    if(targetId===Number(p.id))return J({success:false,error:"CANNOT_INVITE_SELF"},400);

    const target=await env.DB.prepare(
        "SELECT id,username,country_id FROM players WHERE id=? LIMIT 1"
    ).bind(targetId).first();

    if(!target)return J({success:false,error:"PLAYER_NOT_FOUND"},404);

    const member=await getMember(env,id,targetId);

    if(member)return J({success:false,error:"ALREADY_MEMBER"},409);

    const targetAlliance=await env.DB.prepare(`
        SELECT a.id
        FROM tw_alliances a
        JOIN tw_alliance_members m ON m.alliance_id=a.id
        WHERE m.player_id=? AND a.status='ACTIVE'
        LIMIT 1
    `).bind(targetId).first();

    if(targetAlliance){
        return J({
            success:false,
            error:"TARGET_ALREADY_IN_ALLIANCE"
        },409);
    }

    const count=await env.DB.prepare(
        "SELECT COUNT(*) AS total FROM tw_alliance_members WHERE alliance_id=?"
    ).bind(id).first();

    if(Number(count?.total||0)>=Number(alliance.max_members||25)){
        return J({success:false,error:"ALLIANCE_FULL"},409);
    }

    const old=await env.DB.prepare(`
        SELECT id
        FROM tw_alliance_invites
        WHERE alliance_id=? AND player_id=? AND status='PENDING'
        LIMIT 1
    `).bind(id,targetId).first();

    if(old)return J({success:false,error:"INVITE_ALREADY_SENT"},409);

    const invite=await env.DB.prepare(`
        INSERT INTO tw_alliance_invites
        (alliance_id,player_id,invited_by,status,expires_at)
        VALUES(?,?,?,?,datetime('now','+7 days'))
        RETURNING *
    `).bind(
        id,
        targetId,
        p.id,
        REQUEST.PENDING
    ).first();

    await createNews(
        env,
        "دعوت‌نامه اتحاد",
        `${target.username||"فرمانده"} به اتحاد ${alliance.name} دعوت شد.`,
        "alliance",
        target.country_id
    );

    return J({
        success:true,
        invite
    });
}

async function acceptInvite(request,env,allianceId,inviteId){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);

    const alliance=await getAlliance(env,allianceId);

    if(!alliance||alliance.status!==STATUS.ACTIVE){
        return J({success:false,error:"ALLIANCE_NOT_FOUND"},404);
    }

    const invite=await env.DB.prepare(`
        SELECT *
        FROM tw_alliance_invites
        WHERE id=? AND alliance_id=? AND player_id=? AND status='PENDING'
        LIMIT 1
    `).bind(
        ID(inviteId),
        ID(allianceId),
        p.id
    ).first();

    if(!invite)return J({success:false,error:"INVITE_NOT_FOUND"},404);

    const current=await env.DB.prepare(`
        SELECT a.id
        FROM tw_alliances a
        JOIN tw_alliance_members m ON m.alliance_id=a.id
        WHERE m.player_id=? AND a.status='ACTIVE'
        LIMIT 1
    `).bind(p.id).first();

    if(current)return J({success:false,error:"ALREADY_IN_ALLIANCE"},409);

    const count=await env.DB.prepare(
        "SELECT COUNT(*) AS total FROM tw_alliance_members WHERE alliance_id=?"
    ).bind(allianceId).first();

    if(Number(count?.total||0)>=Number(alliance.max_members||25)){
        return J({success:false,error:"ALLIANCE_FULL"},409);
    }

    await env.DB.prepare(`
        INSERT INTO tw_alliance_members
        (alliance_id,player_id,role)
        VALUES(?,?,?)
    `).bind(
        allianceId,
        p.id,
        ROLES.MEMBER
    ).run();

    await env.DB.prepare(
        "UPDATE tw_alliance_invites SET status=? WHERE id=?"
    ).bind(
        REQUEST.ACCEPTED,
        invite.id
    ).run();

    await createNews(
        env,
        "عضو جدید به اتحاد پیوست",
        `${p.username||"فرمانده"} به اتحاد ${alliance.name} پیوست.`,
        "alliance",
        p.country_id
    );

    return J({
        success:true,
        alliance:await getAllianceFull(env,alliance)
    });
}

async function listRequests(request,env,id){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);

    const alliance=await getAlliance(env,id);

    if(!alliance)return J({success:false,error:"ALLIANCE_NOT_FOUND"},404);

    const role=await getRole(env,id,p.id);

    if(!canManage(role)){
        return J({success:false,error:"PERMISSION_DENIED"},403);
    }

    const q=await env.DB.prepare(`
        SELECT
        r.*,
        p.username,
        p.country_id,
        c.name AS country_name,
        c.code AS country_code,
        c.flag AS country_flag
        FROM tw_alliance_requests r
        LEFT JOIN players p ON p.id=r.player_id
        LEFT JOIN countries c ON c.id=p.country_id
        WHERE r.alliance_id=? AND r.status='PENDING'
        ORDER BY r.id DESC
    `).bind(id).all();

    return J({
        success:true,
        requests:q.results||[]
    });
}

async function respondRequest(request,env,allianceId,requestId,accepted){
    const p=await player(request,env);

    if(!p)return J({success:false,error:"AUTH_REQUIRED"},401);

    const alliance=await getAlliance(env,allianceId);

    if(!alliance||alliance.status!==STATUS.ACTIVE){
        return J({success:false,error:"ALLIANCE_NOT_FOUND"},404);
    }

    const role=await getRole(env,allianceId,p.id);

    if(!canManage(role)){
        return J({success:false,error:"PERMISSION_DENIED"},403);
    }

    const req=await env.DB.prepare(`
        SELECT *
        FROM tw_alliance_requests
        WHERE id=? AND alliance_id=? AND status='PENDING'
        LIMIT 1
    `).bind(
        ID(requestId),
        ID(allianceId)
    ).first();

    if(!req)return J({success:false,error:"REQUEST_NOT_FOUND"},404);

    if(!accepted){
        await env.DB.prepare(
            "UPDATE tw_alliance_requests SET status=? WHERE id=?"
        ).bind(
            REQUEST.REJECTED,
            req.id
        ).run();

        return J({
            success:true,
            accepted:false
        });
    }

    const current=await env.DB.prepare(`
        SELECT a.id
        FROM tw_alliances a
        JOIN tw_alliance_members m ON m.alliance_id=a.id
        WHERE m.player_id=? AND a.status='ACTIVE'
        LIMIT 1
    `).bind(req.player_id).first();

    if(current){
        return J({
            success:false,
            error:"TARGET_ALREADY_IN_ALLIANCE"
        },409);
    }

    const count=await env.DB.prepare(
        "SELECT COUNT(*) AS total FROM tw_alliance_members WHERE alliance_id=?"
    ).bind(allianceId).first();

    if(Number(count?.total||0)>=Number(alliance.max_members||25)){
        return J({success:false,error:"ALLIANCE_FULL"},409);
    }

    await env.DB.prepare(`
        INSERT INTO tw_alliance_members
        (alliance_id,player_id,role)
        VALUES(?,?,?)
    `).bind(
        allianceId,
        req.player_id,
        ROLES.MEMBER
    ).run();

    await env.DB.prepare(
        "UPDATE tw_alliance_requests SET status=? WHERE id=?"
    ).bind(
        REQUEST.ACCEPTED,
        req.id
    ).run();

    const target=await env.DB.prepare(
        "SELECT username,country_id FROM players WHERE id=? LIMIT 1"
    ).bind(req.player_id).first();

        await createNews(
        env,
        "درخواست اتحاد پذیرفته شد",
        `${target?.username||"فرمانده"} به اتحاد ${alliance.name} پیوست.`,
        "alliance",
        target?.country_id||null
    );

    return J({
        success:true,
        accepted:true,
        alliance:await getAllianceFull(env,alliance)
    });
}

async function removeMember(request,env,allianceId,targetId){
    const p=await player(request,env);

    if(!p)return J({
        success:false,
        error:"AUTH_REQUIRED"
    },401);

    const alliance=await getAlliance(env,allianceId);

    if(!alliance)return J({
        success:false,
        error:"ALLIANCE_NOT_FOUND"
    },404);

    const role=await getRole(env,allianceId,p.id);

    if(!canManage(role)){
        return J({
            success:false,
            error:"PERMISSION_DENIED"
        },403);
    }

    const target=await getMember(env,allianceId,targetId);

    if(!target){
        return J({
            success:false,
            error:"MEMBER_NOT_FOUND"
        },404);
    }

    if(target.role===ROLES.LEADER){
        return J({
            success:false,
            error:"CANNOT_REMOVE_LEADER"
        },400);
    }

    await env.DB.prepare(
        "DELETE FROM tw_alliance_members WHERE alliance_id=? AND player_id=?"
    ).bind(
        allianceId,
        ID(targetId)
    ).run();

    const targetPlayer=await env.DB.prepare(
        "SELECT username,country_id FROM players WHERE id=? LIMIT 1"
    ).bind(
        ID(targetId)
    ).first();

    await createNews(
        env,
        "عضو از اتحاد حذف شد",
        `${targetPlayer?.username||"فرمانده"} از اتحاد ${alliance.name} حذف شد.`,
        "alliance",
        targetPlayer?.country_id||null
    );

    return J({
        success:true,
        alliance:await getAllianceFull(env,alliance)
    });
}

async function changeRole(request,env,allianceId,targetId,newRole){
    const p=await player(request,env);

    if(!p)return J({
        success:false,
        error:"AUTH_REQUIRED"
    },401);

    const alliance=await getAlliance(env,allianceId);

    if(!alliance)return J({
        success:false,
        error:"ALLIANCE_NOT_FOUND"
    },404);

    const role=await getRole(env,allianceId,p.id);

    if(role!==ROLES.LEADER){
        return J({
            success:false,
            error:"LEADER_ONLY"
        },403);
    }

    const target=await getMember(env,allianceId,targetId);

    if(!target){
        return J({
            success:false,
            error:"MEMBER_NOT_FOUND"
        },404);
    }

    if(target.role===ROLES.LEADER){
        return J({
            success:false,
            error:"INVALID_TARGET"
        },400);
    }

    await env.DB.prepare(
        "UPDATE tw_alliance_members SET role=? WHERE alliance_id=? AND player_id=?"
    ).bind(
        newRole,
        allianceId,
        ID(targetId)
    ).run();

    return J({
        success:true,
        alliance:await getAllianceFull(env,alliance)
    });
}

async function transferLeadership(request,env,allianceId){
    const p=await player(request,env);

    if(!p)return J({
        success:false,
        error:"AUTH_REQUIRED"
    },401);

    const alliance=await getAlliance(env,allianceId);

    if(!alliance)return J({
        success:false,
        error:"ALLIANCE_NOT_FOUND"
    },404);

    if(Number(alliance.leader_player_id)!==Number(p.id)){
        return J({
            success:false,
            error:"LEADER_ONLY"
        },403);
    }

    const data=await B(request);
    const targetId=ID(data.player_id);

    if(!targetId){
        return J({
            success:false,
            error:"PLAYER_ID_REQUIRED"
        },400);
    }

    const target=await getMember(env,allianceId,targetId);

    if(!target){
        return J({
            success:false,
            error:"MEMBER_NOT_FOUND"
        },404);
    }

    if(Number(targetId)===Number(p.id)){
        return J({
            success:false,
            error:"ALREADY_LEADER"
        },400);
    }

    await env.DB.prepare(
        "UPDATE tw_alliance_members SET role=? WHERE alliance_id=? AND player_id=?"
    ).bind(
        ROLES.OFFICER,
        allianceId,
        p.id
    ).run();

    await env.DB.prepare(
        "UPDATE tw_alliance_members SET role=? WHERE alliance_id=? AND player_id=?"
    ).bind(
        ROLES.LEADER,
        allianceId,
        targetId
    ).run();

    await env.DB.prepare(
        "UPDATE tw_alliances SET leader_player_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(
        targetId,
        allianceId
    ).run();

    const targetPlayer=await env.DB.prepare(
        "SELECT username,country_id FROM players WHERE id=? LIMIT 1"
    ).bind(
        targetId
    ).first();

    await createNews(
        env,
        "رهبری اتحاد منتقل شد",
        `${targetPlayer?.username||"فرمانده"} رهبر جدید اتحاد ${alliance.name} شد.`,
        "alliance",
        targetPlayer?.country_id||null
    );

    return J({
        success:true,
        alliance:await getAllianceFull(env,alliance)
    });
}

async function disbandAlliance(request,env,allianceId){
    const p=await player(request,env);

    if(!p)return J({
        success:false,
        error:"AUTH_REQUIRED"
    },401);

    const alliance=await getAlliance(env,allianceId);

    if(!alliance)return J({
        success:false,
        error:"ALLIANCE_NOT_FOUND"
    },404);

    if(Number(alliance.leader_player_id)!==Number(p.id)){
        return J({
            success:false,
            error:"LEADER_ONLY"
        },403);
    }

    await env.DB.prepare(
        "UPDATE tw_alliances SET status='DISBANDED',updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(
        allianceId
    ).run();

    await env.DB.prepare(
        "DELETE FROM tw_alliance_members WHERE alliance_id=?"
    ).bind(
        allianceId
    ).run();

    await env.DB.prepare(
        "UPDATE tw_alliance_requests SET status=? WHERE alliance_id=? AND status='PENDING'"
    ).bind(
        REQUEST.CANCELLED,
        allianceId
    ).run();

    await env.DB.prepare(
        "UPDATE tw_alliance_invites SET status=? WHERE alliance_id=? AND status='PENDING'"
    ).bind(
        REQUEST.CANCELLED,
        allianceId
    ).run();

    await createNews(
        env,
        "اتحاد منحل شد",
        `اتحاد ${alliance.name} [${alliance.tag}] منحل شد.`,
        "alliance",
        p.country_id
    );

    return J({
        success:true
    });
}

export async function alliance(request,env){
    const url=new URL(request.url);
    const path=url.pathname;
    const parts=path.split("/").filter(Boolean);

    if(parts[0]!=="api"||parts[1]!=="alliances"){
        return null;
    }

    const method=request.method;
    const a=parts[2]||"";
    const b=parts[3]||"";
    const c=parts[4]||"";
    const d=parts[5]||"";

    if(method==="GET"&&parts.length===2){
        return listAlliances(request,env);
    }

    if(method==="POST"&&a==="create"&&parts.length===3){
        return createAlliance(request,env);
    }

    if(method==="GET"&&a==="me"&&parts.length===3){
        return myAlliance(request,env);
    }

    if(method==="GET"&&a==="invites"&&parts.length===3){
        return allianceInvites(request,env);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="invites"&&
        ID(c)&&
        d==="accept"&&
        parts.length===6
    ){
        return acceptInvite(request,env,a,c);
    }

    if(
        method==="GET"&&
        ID(a)&&
        parts.length===3
    ){
        return allianceDetail(request,env,a);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="join"&&
        parts.length===4
    ){
        return joinAlliance(request,env,a);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="leave"&&
        parts.length===4
    ){
        return leaveAlliance(request,env,a);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="invite"&&
        parts.length===4
    ){
        return invitePlayer(request,env,a);
    }

    if(
        method==="GET"&&
        ID(a)&&
        b==="requests"&&
        parts.length===4
    ){
        return listRequests(request,env,a);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="requests"&&
        ID(c)&&
        d==="accept"&&
        parts.length===6
    ){
        return respondRequest(request,env,a,c,true);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="requests"&&
        ID(c)&&
        d==="reject"&&
        parts.length===6
    ){
        return respondRequest(request,env,a,c,false);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="members"&&
        ID(c)&&
        d==="remove"&&
        parts.length===6
    ){
        return removeMember(request,env,a,c);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="members"&&
        ID(c)&&
        d==="promote"&&
        parts.length===6
    ){
        return changeRole(
            request,
            env,
            a,
            c,
            ROLES.OFFICER
        );
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="members"&&
        ID(c)&&
        d==="demote"&&
        parts.length===6
    ){
        return changeRole(
            request,
            env,
            a,
            c,
            ROLES.MEMBER
        );
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="transfer-leadership"&&
        parts.length===4
    ){
        return transferLeadership(request,env,a);
    }

    if(
        method==="POST"&&
        ID(a)&&
        b==="disband"&&
        parts.length===4
    ){
        return disbandAlliance(request,env,a);
    }

    return J({
        success:false,
        error:"ALLIANCE_ROUTE_NOT_FOUND",
        path
    },404);
}

export default alliance;
