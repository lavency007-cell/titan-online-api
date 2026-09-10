const ALLIANCE_ROLES = {
  LEADER: "LEADER",
  OFFICER: "OFFICER",
  MEMBER: "MEMBER"
};

const ALLIANCE_STATUS = {
  ACTIVE: "ACTIVE",
  DISBANDED: "DISBANDED"
};

const REQUEST_STATUS = {
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  REJECTED: "REJECTED",
  EXPIRED: "EXPIRED",
  CANCELLED: "CANCELLED"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function getToken(request) {
  const header = request.headers.get("Authorization") || "";

  if (!header.startsWith("Bearer ")) {
    return "";
  }

  return header.substring(7).trim();
}


/*
=========================================================
PLAYER AUTH
=========================================================
*/

async function getPlayer(request, env) {
  const token = getToken(request);

  if (!token) {
    return null;
  }

  try {
    const session = await env.DB.prepare(`
      SELECT
        ps.player_id,
        p.username,
        p.telegram_id,
        p.country_id
      FROM player_sessions ps
      JOIN players p
        ON p.id = ps.player_id
      WHERE ps.token = ?
      LIMIT 1
    `)
      .bind(token)
      .first();

    return session || null;
  } catch {
    return null;
  }
}


/*
=========================================================
HELPERS
=========================================================
*/

async function getAllianceMember(env, allianceId, playerId) {
  return await env.DB.prepare(`
    SELECT
      m.id,
      m.alliance_id,
      m.player_id,
      m.role,
      m.joined_at,
      p.username,
      p.country_id
    FROM tw_alliance_members m
    JOIN players p
      ON p.id = m.player_id
    WHERE m.alliance_id = ?
      AND m.player_id = ?
    LIMIT 1
  `)
    .bind(allianceId, playerId)
    .first();
}


async function getPlayerAlliance(env, playerId) {
  return await env.DB.prepare(`
    SELECT
      a.id,
      a.name,
      a.tag,
      a.description,
      a.leader_player_id,
      a.max_members,
      a.status,
      a.created_at,
      a.updated_at,
      m.role
    FROM tw_alliance_members m
    JOIN tw_alliances a
      ON a.id = m.alliance_id
    WHERE m.player_id = ?
      AND a.status = 'ACTIVE'
    LIMIT 1
  `)
    .bind(playerId)
    .first();
}


async function getAlliance(env, allianceId) {
  return await env.DB.prepare(`
    SELECT
      a.id,
      a.name,
      a.tag,
      a.description,
      a.leader_player_id,
      a.max_members,
      a.status,
      a.created_at,
      a.updated_at,
      p.username AS leader_username,
      (
        SELECT COUNT(*)
        FROM tw_alliance_members m
        WHERE m.alliance_id = a.id
      ) AS member_count
    FROM tw_alliances a
    LEFT JOIN players p
      ON p.id = a.leader_player_id
    WHERE a.id = ?
    LIMIT 1
  `)
    .bind(allianceId)
    .first();
}


async function getAllianceMembers(env, allianceId) {
  const result = await env.DB.prepare(`
    SELECT
      m.id,
      m.player_id,
      m.role,
      m.joined_at,
      p.username,
      p.country_id,
      c.name AS country_name,
      c.code AS country_code,
      c.flag AS country_flag
    FROM tw_alliance_members m
    JOIN players p
      ON p.id = m.player_id
    LEFT JOIN countries c
      ON c.id = p.country_id
    WHERE m.alliance_id = ?
    ORDER BY
      CASE m.role
        WHEN 'LEADER' THEN 1
        WHEN 'OFFICER' THEN 2
        ELSE 3
      END,
      m.joined_at ASC
  `)
    .bind(allianceId)
    .all();

  return result.results || [];
}


async function logAllianceEvent(
  env,
  eventType,
  playerId,
  data = {}
) {
  /*
    War logs are intentionally NOT used here.
    Alliance-specific logging can be added later
    without coupling alliance logic to the war engine.
  */

  console.log(JSON.stringify({
    type: "ALLIANCE_EVENT",
    event_type: eventType,
    player_id: playerId,
    data
  }));
}


/*
=========================================================
CREATE ALLIANCE
=========================================================
*/

async function createAlliance(request, env, player) {
  const body = await readJson(request);

  const name = String(body.name || "").trim();
  const tag = String(body.tag || "").trim().toUpperCase();
  const description = String(body.description || "").trim();

  if (!name || !tag) {
    return json({
      success: false,
      error: "name_and_tag_required"
    }, 400);
  }

  if (name.length < 3 || name.length > 40) {
    return json({
      success: false,
      error: "invalid_name_length"
    }, 400);
  }

  if (tag.length < 2 || tag.length > 8) {
    return json({
      success: false,
      error: "invalid_tag_length"
    }, 400);
  }

  if (!/^[A-Z0-9]+$/.test(tag)) {
    return json({
      success: false,
      error: "invalid_tag"
    }, 400);
  }

  const existingAlliance =
    await getPlayerAlliance(env, player.player_id);

  if (existingAlliance) {
    return json({
      success: false,
      error: "player_already_in_alliance",
      alliance: existingAlliance
    }, 409);
  }

  const existingName = await env.DB.prepare(`
    SELECT id
    FROM tw_alliances
    WHERE lower(name) = lower(?)
    LIMIT 1
  `)
    .bind(name)
    .first();

  if (existingName) {
    return json({
      success: false,
      error: "alliance_name_already_exists"
    }, 409);
  }

  const existingTag = await env.DB.prepare(`
    SELECT id
    FROM tw_alliances
    WHERE upper(tag) = upper(?)
    LIMIT 1
  `)
    .bind(tag)
    .first();

  if (existingTag) {
    return json({
      success: false,
      error: "alliance_tag_already_exists"
    }, 409);
  }

  const result = await env.DB.prepare(`
    INSERT INTO tw_alliances (
      name,
      tag,
      description,
      leader_player_id,
      max_members,
      status
    )
    VALUES (?, ?, ?, ?, 25, 'ACTIVE')
  `)
    .bind(
      name,
      tag,
      description,
      player.player_id
    )
    .run();

  const allianceId = result.meta.last_row_id;

  await env.DB.prepare(`
    INSERT INTO tw_alliance_members (
      alliance_id,
      player_id,
      role
    )
    VALUES (?, ?, 'LEADER')
  `)
    .bind(
      allianceId,
      player.player_id
    )
    .run();

  await logAllianceEvent(
    env,
    "ALLIANCE_CREATED",
    player.player_id,
    {
      alliance_id: allianceId,
      name,
      tag
    }
  );

  const alliance =
    await getAlliance(env, allianceId);

  return json({
    success: true,
    alliance
  }, 201);
}


/*
=========================================================
GET ALLIANCES
=========================================================
*/

async function listAlliances(request, env) {
  const url = new URL(request.url);

  const search =
    String(url.searchParams.get("search") || "").trim();

  let result;

  if (search) {
    const like = `%${search}%`;

    result = await env.DB.prepare(`
      SELECT
        a.id,
        a.name,
        a.tag,
        a.description,
        a.leader_player_id,
        a.max_members,
        a.status,
        a.created_at,
        a.updated_at,
        p.username AS leader_username,
        (
          SELECT COUNT(*)
          FROM tw_alliance_members m
          WHERE m.alliance_id = a.id
        ) AS member_count
      FROM tw_alliances a
      LEFT JOIN players p
        ON p.id = a.leader_player_id
      WHERE a.status = 'ACTIVE'
        AND (
          a.name LIKE ?
          OR a.tag LIKE ?
        )
      ORDER BY member_count DESC, a.id ASC
      LIMIT 100
    `)
      .bind(like, like)
      .all();
  } else {
    result = await env.DB.prepare(`
      SELECT
        a.id,
        a.name,
        a.tag,
        a.description,
        a.leader_player_id,
        a.max_members,
        a.status,
        a.created_at,
        a.updated_at,
        p.username AS leader_username,
        (
          SELECT COUNT(*)
          FROM tw_alliance_members m
          WHERE m.alliance_id = a.id
        ) AS member_count
      FROM tw_alliances a
      LEFT JOIN players p
        ON p.id = a.leader_player_id
      WHERE a.status = 'ACTIVE'
      ORDER BY member_count DESC, a.id ASC
      LIMIT 100
    `)
      .all();
  }

  return json({
    success: true,
    alliances: result.results || []
  });
}


/*
=========================================================
GET ALLIANCE
=========================================================
*/

async function allianceDetails(request, env, allianceId) {
  const alliance =
    await getAlliance(env, allianceId);

  if (!alliance) {
    return json({
      success: false,
      error: "alliance_not_found"
    }, 404);
  }

  const members =
    await getAllianceMembers(env, allianceId);

  return json({
    success: true,
    alliance,
    members
  });
}


/*
=========================================================
GET MY ALLIANCE
=========================================================
*/

async function myAlliance(request, env, player) {
  const alliance =
    await getPlayerAlliance(env, player.player_id);

  if (!alliance) {
    return json({
      success: true,
      has_alliance: false,
      alliance: null
    });
  }

  const members =
    await getAllianceMembers(env, alliance.id);

  return json({
    success: true,
    has_alliance: true,
    alliance,
    members
  });
}


/*
=========================================================
INVITE PLAYER
=========================================================
*/

async function invitePlayer(
  request,
  env,
  player,
  allianceId
) {
  const member =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!member) {
    return json({
      success: false,
      error: "not_alliance_member"
    }, 403);
  }

  if (
    member.role !== ALLIANCE_ROLES.LEADER &&
    member.role !== ALLIANCE_ROLES.OFFICER
  ) {
    return json({
      success: false,
      error: "insufficient_role"
    }, 403);
  }

  const body = await readJson(request);

  const targetPlayerId =
    Number(body.player_id || 0);

  if (!targetPlayerId) {
    return json({
      success: false,
      error: "player_id_required"
    }, 400);
  }

  if (targetPlayerId === player.player_id) {
    return json({
      success: false,
      error: "cannot_invite_self"
    }, 400);
  }

  const target =
    await env.DB.prepare(`
      SELECT
        id,
        username,
        country_id
      FROM players
      WHERE id = ?
      LIMIT 1
    `)
      .bind(targetPlayerId)
      .first();

  if (!target) {
    return json({
      success: false,
      error: "player_not_found"
    }, 404);
  }

  const targetAlliance =
    await getPlayerAlliance(
      env,
      targetPlayerId
    );

  if (targetAlliance) {
    return json({
      success: false,
      error: "target_already_in_alliance"
    }, 409);
  }

  const alliance =
    await getAlliance(env, allianceId);

  if (!alliance) {
    return json({
      success: false,
      error: "alliance_not_found"
    }, 404);
  }

  if (
    Number(alliance.member_count) >=
    Number(alliance.max_members)
  ) {
    return json({
      success: false,
      error: "alliance_is_full"
    }, 409);
  }

  const existing =
    await env.DB.prepare(`
      SELECT id
      FROM tw_alliance_invites
      WHERE alliance_id = ?
        AND player_id = ?
        AND status = 'PENDING'
        AND (
          expires_at IS NULL
          OR expires_at > datetime('now')
        )
      LIMIT 1
    `)
      .bind(
        allianceId,
        targetPlayerId
      )
      .first();

  if (existing) {
    return json({
      success: false,
      error: "invite_already_pending"
    }, 409);
  }

  const invite =
    await env.DB.prepare(`
      INSERT INTO tw_alliance_invites (
        alliance_id,
        player_id,
        invited_by,
        status,
        expires_at
      )
      VALUES (
        ?,
        ?,
        ?,
        'PENDING',
        datetime('now', '+24 hours')
      )
    `)
      .bind(
        allianceId,
        targetPlayerId,
        player.player_id
      )
      .run();

  await logAllianceEvent(
    env,
    "PLAYER_INVITED",
    player.player_id,
    {
      alliance_id: allianceId,
      target_player_id: targetPlayerId,
      invite_id: invite.meta.last_row_id
    }
  );

  return json({
    success: true,
    invite_id: invite.meta.last_row_id
  }, 201);
}


/*
=========================================================
JOIN REQUEST
=========================================================
*/

async function requestJoin(
  request,
  env,
  player,
  allianceId
) {
  const existingAlliance =
    await getPlayerAlliance(
      env,
      player.player_id
    );

  if (existingAlliance) {
    return json({
      success: false,
      error: "player_already_in_alliance"
    }, 409);
  }

  const alliance =
    await getAlliance(env, allianceId);

  if (!alliance) {
    return json({
      success: false,
      error: "alliance_not_found"
    }, 404);
  }

  if (alliance.status !== "ACTIVE") {
    return json({
      success: false,
      error: "alliance_not_active"
    }, 409);
  }

  if (
    Number(alliance.member_count) >=
    Number(alliance.max_members)
  ) {
    return json({
      success: false,
      error: "alliance_is_full"
    }, 409);
  }

  const existing =
    await env.DB.prepare(`
      SELECT id
      FROM tw_alliance_requests
      WHERE alliance_id = ?
        AND player_id = ?
        AND status = 'PENDING'
        AND (
          expires_at IS NULL
          OR expires_at > datetime('now')
        )
      LIMIT 1
    `)
      .bind(
        allianceId,
        player.player_id
      )
      .first();

  if (existing) {
    return json({
      success: false,
      error: "join_request_already_pending"
    }, 409);
  }

  const result =
    await env.DB.prepare(`
      INSERT INTO tw_alliance_requests (
        alliance_id,
        player_id,
        status,
        expires_at
      )
      VALUES (
        ?,
        ?,
        'PENDING',
        datetime('now', '+24 hours')
      )
    `)
      .bind(
        allianceId,
        player.player_id
      )
      .run();

  return json({
    success: true,
    request_id: result.meta.last_row_id
  }, 201);
}


/*
=========================================================
ACCEPT JOIN REQUEST
=========================================================
*/

async function acceptJoinRequest(
  request,
  env,
  player,
  allianceId,
  requestId
) {
  const member =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!member) {
    return json({
      success: false,
      error: "not_alliance_member"
    }, 403);
  }

  if (
    member.role !== ALLIANCE_ROLES.LEADER &&
    member.role !== ALLIANCE_ROLES.OFFICER
  ) {
    return json({
      success: false,
      error: "insufficient_role"
    }, 403);
  }

  const joinRequest =
    await env.DB.prepare(`
      SELECT *
      FROM tw_alliance_requests
      WHERE id = ?
        AND alliance_id = ?
        AND status = 'PENDING'
      LIMIT 1
    `)
      .bind(
        requestId,
        allianceId
      )
      .first();

  if (!joinRequest) {
    return json({
      success: false,
      error: "request_not_found"
    }, 404);
  }

  if (
    joinRequest.expires_at &&
    new Date(joinRequest.expires_at) <= new Date()
  ) {
    await env.DB.prepare(`
      UPDATE tw_alliance_requests
      SET status = 'EXPIRED'
      WHERE id = ?
    `)
      .bind(requestId)
      .run();

    return json({
      success: false,
      error: "request_expired"
    }, 409);
  }

  const targetAlliance =
    await getPlayerAlliance(
      env,
      joinRequest.player_id
    );

  if (targetAlliance) {
    await env.DB.prepare(`
      UPDATE tw_alliance_requests
      SET status = 'REJECTED'
      WHERE id = ?
    `)
      .bind(requestId)
      .run();

    return json({
      success: false,
      error: "player_already_in_alliance"
    }, 409);
  }

  const alliance =
    await getAlliance(env, allianceId);

  if (
    Number(alliance.member_count) >=
    Number(alliance.max_members)
  ) {
    return json({
      success: false,
      error: "alliance_is_full"
    }, 409);
  }

  await env.DB.prepare(`
    INSERT INTO tw_alliance_members (
      alliance_id,
      player_id,
      role
    )
    VALUES (?, ?, 'MEMBER')
  `)
    .bind(
      allianceId,
      joinRequest.player_id
    )
    .run();

  await env.DB.prepare(`
    UPDATE tw_alliance_requests
    SET status = 'ACCEPTED'
    WHERE id = ?
  `)
    .bind(requestId)
    .run();

  return json({
    success: true,
    message: "player_joined_alliance",
    player_id: joinRequest.player_id
  });
}


/*
=========================================================
REJECT JOIN REQUEST
=========================================================
*/

async function rejectJoinRequest(
  request,
  env,
  player,
  allianceId,
  requestId
) {
  const member =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!member) {
    return json({
      success: false,
      error: "not_alliance_member"
    }, 403);
  }

  if (
    member.role !== ALLIANCE_ROLES.LEADER &&
    member.role !== ALLIANCE_ROLES.OFFICER
  ) {
    return json({
      success: false,
      error: "insufficient_role"
    }, 403);
  }

  const result =
    await env.DB.prepare(`
      UPDATE tw_alliance_requests
      SET status = 'REJECTED'
      WHERE id = ?
        AND alliance_id = ?
        AND status = 'PENDING'
    `)
      .bind(
        requestId,
        allianceId
      )
      .run();

  if (!result.meta.changes) {
    return json({
      success: false,
      error: "request_not_found"
    }, 404);
  }

  return json({
    success: true
  });
}


/*
=========================================================
ACCEPT INVITE
=========================================================
*/

async function acceptInvite(
  request,
  env,
  player,
  inviteId
) {
  const invite =
    await env.DB.prepare(`
      SELECT *
      FROM tw_alliance_invites
      WHERE id = ?
        AND player_id = ?
        AND status = 'PENDING'
      LIMIT 1
    `)
      .bind(
        inviteId,
        player.player_id
      )
      .first();

  if (!invite) {
    return json({
      success: false,
      error: "invite_not_found"
    }, 404);
  }

  if (
    invite.expires_at &&
    new Date(invite.expires_at) <= new Date()
  ) {
    await env.DB.prepare(`
      UPDATE tw_alliance_invites
      SET status = 'EXPIRED'
      WHERE id = ?
    `)
      .bind(inviteId)
      .run();

    return json({
      success: false,
      error: "invite_expired"
    }, 409);
  }

  const existingAlliance =
    await getPlayerAlliance(
      env,
      player.player_id
    );

  if (existingAlliance) {
    return json({
      success: false,
      error: "player_already_in_alliance"
    }, 409);
  }

  const alliance =
    await getAlliance(env, invite.alliance_id);

  if (!alliance) {
    return json({
      success: false,
      error: "alliance_not_found"
    }, 404);
  }

  if (
    Number(alliance.member_count) >=
    Number(alliance.max_members)
  ) {
    return json({
      success: false,
      error: "alliance_is_full"
    }, 409);
  }

  await env.DB.prepare(`
    INSERT INTO tw_alliance_members (
      alliance_id,
      player_id,
      role
    )
    VALUES (?, ?, 'MEMBER')
  `)
    .bind(
      invite.alliance_id,
      player.player_id
    )
    .run();

  await env.DB.prepare(`
    UPDATE tw_alliance_invites
    SET status = 'ACCEPTED'
    WHERE id = ?
  `)
    .bind(inviteId)
    .run();

  return json({
    success: true,
    alliance: await getAlliance(
      env,
      invite.alliance_id
    )
  });
}


/*
=========================================================
LEAVE ALLIANCE
=========================================================
*/

async function leaveAlliance(
  request,
  env,
  player,
  allianceId
) {
  const member =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!member) {
    return json({
      success: false,
      error: "not_alliance_member"
    }, 403);
  }

  if (member.role === ALLIANCE_ROLES.LEADER) {
    return json({
      success: false,
      error: "leader_must_transfer_leadership_or_disband"
    }, 409);
  }

  await env.DB.prepare(`
    DELETE FROM tw_alliance_members
    WHERE alliance_id = ?
      AND player_id = ?
  `)
    .bind(
      allianceId,
      player.player_id
    )
    .run();

  return json({
    success: true
  });
}


/*
=========================================================
REMOVE MEMBER
=========================================================
*/

async function removeMember(
  request,
  env,
  player,
  allianceId,
  targetPlayerId
) {
  const actor =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!actor) {
    return json({
      success: false,
      error: "not_alliance_member"
    }, 403);
  }

  if (
    actor.role !== ALLIANCE_ROLES.LEADER &&
    actor.role !== ALLIANCE_ROLES.OFFICER
  ) {
    return json({
      success: false,
      error: "insufficient_role"
    }, 403);
  }

  const target =
    await getAllianceMember(
      env,
      allianceId,
      targetPlayerId
    );

  if (!target) {
    return json({
      success: false,
      error: "target_not_member"
    }, 404);
  }

  if (target.role === ALLIANCE_ROLES.LEADER) {
    return json({
      success: false,
      error: "cannot_remove_leader"
    }, 403);
  }

  if (
    actor.role === ALLIANCE_ROLES.OFFICER &&
    target.role === ALLIANCE_ROLES.OFFICER
  ) {
    return json({
      success: false,
      error: "officer_cannot_remove_officer"
    }, 403);
  }

  await env.DB.prepare(`
    DELETE FROM tw_alliance_members
    WHERE alliance_id = ?
      AND player_id = ?
  `)
    .bind(
      allianceId,
      targetPlayerId
    )
    .run();

  return json({
    success: true
  });
}


/*
=========================================================
PROMOTE OFFICER
=========================================================
*/

async function promoteMember(
  request,
  env,
  player,
  allianceId,
  targetPlayerId
) {
  const actor =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!actor || actor.role !== ALLIANCE_ROLES.LEADER) {
    return json({
      success: false,
      error: "leader_only"
    }, 403);
  }

  const target =
    await getAllianceMember(
      env,
      allianceId,
      targetPlayerId
    );

  if (!target) {
    return json({
      success: false,
      error: "target_not_member"
    }, 404);
  }
  if (target.role !== ALLIANCE_ROLES.MEMBER) {
    return json({
      success: false,
      error: "invalid_promotion"
    }, 409);
  }

  await env.DB.prepare(`
    UPDATE tw_alliance_members
    SET role = 'OFFICER'
    WHERE alliance_id = ?
      AND player_id = ?
  `)
    .bind(
      allianceId,
      targetPlayerId
    )
    .run();

  return json({
    success: true
  });
}


/*
=========================================================
DEMOTE OFFICER
=========================================================
*/

async function demoteMember(
  request,
  env,
  player,
  allianceId,
  targetPlayerId
) {
  const actor =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!actor || actor.role !== ALLIANCE_ROLES.LEADER) {
    return json({
      success: false,
      error: "leader_only"
    }, 403);
  }

  const target =
    await getAllianceMember(
      env,
      allianceId,
      targetPlayerId
    );

  if (!target) {
    return json({
      success: false,
      error: "target_not_member"
    }, 404);
  }

  if (target.role !== ALLIANCE_ROLES.OFFICER) {
    return json({
      success: false,
      error: "invalid_demotion"
    }, 409);
  }
  await env.DB.prepare(`
    UPDATE tw_alliance_members
    SET role = 'MEMBER'
    WHERE alliance_id = ?
      AND player_id = ?
  `)
    .bind(
      allianceId,
      targetPlayerId
    )
    .run();

  return json({
    success: true
  });
}


/*
=========================================================
TRANSFER LEADERSHIP
=========================================================
*/

async function transferLeadership(
  request,
  env,
  player,
  allianceId
) {
  const actor =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!actor || actor.role !== ALLIANCE_ROLES.LEADER) {
    return json({
      success: false,
      error: "leader_only"
    }, 403);
  }

  const body = await readJson(request);

  const targetPlayerId =
    Number(body.player_id || 0);

  if (!targetPlayerId) {
    return json({
      success: false,
      error: "player_id_required"
    }, 400);
  }

  const target =
    await getAllianceMember(
      env,
      allianceId,
      targetPlayerId
    );

  if (!target) {
    return json({
      success: false,
      error: "target_not_member"
    }, 404);
  }

  if (targetPlayerId === player.player_id) {
    return json({
      success: false,
      error: "already_leader"
    }, 409);
  }

  /*
    Transaction-like sequence.
    D1 operations are kept in a strict order so
    the leader reference and member roles stay synchronized.
  */

  await env.DB.prepare(`
    UPDATE tw_alliance_members
    SET role = 'MEMBER'
    WHERE alliance_id = ?
      AND player_id = ?
  `)
    .bind(
      allianceId,
      player.player_id
    )
    .run();

  await env.DB.prepare(`
    UPDATE tw_alliance_members
    SET role = 'LEADER'
    WHERE alliance_id = ?
      AND player_id = ?
  `)
    .bind(
      allianceId,
      targetPlayerId
    )
    .run();

  await env.DB.prepare(`
    UPDATE tw_alliances
    SET
      leader_player_id = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `)
    .bind(
      targetPlayerId,
      allianceId
    )
    .run();

  return json({
    success: true,
    new_leader_player_id: targetPlayerId
  });
}


/*
=========================================================
DISBAND ALLIANCE
=========================================================
*/

async function disbandAlliance(
  request,
  env,
  player,
  allianceId
) {
  const actor =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (!actor || actor.role !== ALLIANCE_ROLES.LEADER) {
    return json({
      success: false,
      error: "leader_only"
    }, 403);
  }

  await env.DB.prepare(`
    UPDATE tw_alliances
    SET
      status = 'DISBANDED',
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `)
    .bind(allianceId)
    .run();

  await env.DB.prepare(`
    DELETE FROM tw_alliance_members
    WHERE alliance_id = ?
  `)
    .bind(allianceId)
    .run();

  return json({
    success: true
  });
}


/*
=========================================================
GET REQUESTS
=========================================================
*/

async function getRequests(
  request,
  env,
  player,
  allianceId
) {
  const member =
    await getAllianceMember(
      env,
      allianceId,
      player.player_id
    );

  if (
    !member ||
    (
      member.role !== ALLIANCE_ROLES.LEADER &&
      member.role !== ALLIANCE_ROLES.OFFICER
    )
  ) {
    return json({
      success: false,
      error: "insufficient_role"
    }, 403);
  }

  const result =
    await env.DB.prepare(`
      SELECT
        r.id,
        r.player_id,
        r.status,
        r.created_at,
        r.expires_at,
        p.username,
        p.country_id,
        c.name AS country_name,
        c.code AS country_code,
        c.flag AS country_flag
      FROM tw_alliance_requests r
      JOIN players p
        ON p.id = r.player_id
      LEFT JOIN countries c
        ON c.id = p.country_id
      WHERE r.alliance_id = ?
        AND r.status = 'PENDING'
        AND (
          r.expires_at IS NULL
          OR r.expires_at > datetime('now')
        )
      ORDER BY r.created_at ASC
    `)
      .bind(allianceId)
      .all();

  return json({
    success: true,
    requests: result.results || []
  });
}


/*
=========================================================
GET INVITES
=========================================================
*/

async function getMyInvites(
  request,
  env,
  player
) {
  const result =
    await env.DB.prepare(`
      SELECT
        i.id,
        i.alliance_id,
        i.invited_by,
        i.status,
        i.created_at,
        i.expires_at,
        a.name AS alliance_name,
        a.tag AS alliance_tag,
        p.username AS invited_by_username
      FROM tw_alliance_invites i
      JOIN tw_alliances a
        ON a.id = i.alliance_id
      LEFT JOIN players p
        ON p.id = i.invited_by
      WHERE i.player_id = ?
        AND i.status = 'PENDING'
        AND (
          i.expires_at IS NULL
          OR i.expires_at > datetime('now')
        )
      ORDER BY i.created_at DESC
    `)
      .bind(player.player_id)
      .all();

  return json({
    success: true,
    invites: result.results || []
  });
}

/*
=========================================================
MAIN HANDLER
=========================================================
*/

export async function alliance(request, env) {
  const url = new URL(request.url);

  const path =
    url.pathname.replace(/\/+$/, "") || "/";

  const method =
    request.method.toUpperCase();


  /*
  =======================================================
  PUBLIC ROUTES
  =======================================================
  */

  if (
    method === "GET" &&
    path === "/api/alliances"
  ) {
    return await listAlliances(
      request,
      env
    );
  }


  /*
  =======================================================
  PLAYER AUTH
  Everything below requires a valid player session.
  =======================================================
  */

  const player =
    await getPlayer(
      request,
      env
    );

  if (!player) {
    return json({
      success: false,
      error: "unauthorized"
    }, 401);
  }


  /*
  =======================================================
  CREATE ALLIANCE
  POST /api/alliances/create
  =======================================================
  */

  if (
    method === "POST" &&
    path === "/api/alliances/create"
  ) {
    return await createAlliance(
      request,
      env,
      player
    );
  }


  /*
  =======================================================
  MY ALLIANCE
  GET /api/alliances/me
  =======================================================
  */

  if (
    method === "GET" &&
    path === "/api/alliances/me"
  ) {
    return await myAlliance(
      request,
      env,
      player
    );
  }


  /*
  =======================================================
  MY INVITATIONS
  GET /api/alliances/invites
  =======================================================
  */

  if (
    method === "GET" &&
    path === "/api/alliances/invites"
  ) {
    return await getMyInvites(
      request,
      env,
      player
    );
  }


  /*
  =======================================================
  ACCEPT INVITATION
  POST /api/alliances/invites/:id/accept
  =======================================================
  */

  let match =
    path.match(
      /^\/api\/alliances\/invites\/(\d+)\/accept$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await acceptInvite(
      request,
      env,
      player,
      Number(match[1])
    );
  }


  /*
  =======================================================
  ALLIANCE DETAILS
  GET /api/alliances/:id
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)$/
    );

  if (
    method === "GET" &&
    match
  ) {
    return await allianceDetails(
      request,
      env,
      Number(match[1])
    );
  }


  /*
  =======================================================
  REQUEST TO JOIN
  POST /api/alliances/:id/join
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/join$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await requestJoin(
      request,
      env,
      player,
      Number(match[1])
    );
  }


  /*
  =======================================================
  LEAVE ALLIANCE
  POST /api/alliances/:id/leave
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/leave$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await leaveAlliance(
      request,
      env,
      player,
      Number(match[1])
    );
  }


  /*
  =======================================================
  INVITE PLAYER
  POST /api/alliances/:id/invite
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/invite$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await invitePlayer(
      request,
      env,
      player,
      Number(match[1])
    );
  }


  /*
  =======================================================
  GET JOIN REQUESTS
  GET /api/alliances/:id/requests
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/requests$/
    );

  if (
    method === "GET" &&
    match
  ) {
    return await getRequests(
      request,
      env,
      player,
      Number(match[1])
    );
  }


  /*
  =======================================================
  ACCEPT JOIN REQUEST
  POST /api/alliances/:id/requests/:requestId/accept
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/requests\/(\d+)\/accept$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await acceptJoinRequest(
      request,
      env,
      player,
      Number(match[1]),
      Number(match[2])
    );
  }


  /*
  =======================================================
  REJECT JOIN REQUEST
  POST /api/alliances/:id/requests/:requestId/reject
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/requests\/(\d+)\/reject$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await rejectJoinRequest(
      request,
      env,
      player,
      Number(match[1]),
      Number(match[2])
    );
  }


  /*
  =======================================================
  REMOVE MEMBER
  POST /api/alliances/:id/members/:playerId/remove
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/members\/(\d+)\/remove$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await removeMember(
      request,
      env,
      player,
      Number(match[1]),
      Number(match[2])
    );
  }


  /*
  =======================================================
  PROMOTE MEMBER
  POST /api/alliances/:id/members/:playerId/promote
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/members\/(\d+)\/promote$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await promoteMember(
      request,
      env,
      player,
      Number(match[1]),
      Number(match[2])
    );
  }


  /*
  =======================================================
  DEMOTE OFFICER
  POST /api/alliances/:id/members/:playerId/demote
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/members\/(\d+)\/demote$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await demoteMember(
      request,
      env,
      player,
      Number(match[1]),
      Number(match[2])
    );
  }


  /*
  =======================================================
  TRANSFER LEADERSHIP
  POST /api/alliances/:id/transfer-leadership
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/transfer-leadership$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await transferLeadership(
      request,
      env,
      player,
      Number(match[1])
    );
  }


  /*
  =======================================================
  DISBAND ALLIANCE
  POST /api/alliances/:id/disband
  =======================================================
  */

  match =
    path.match(
      /^\/api\/alliances\/(\d+)\/disband$/
    );

  if (
    method === "POST" &&
    match
  ) {
    return await disbandAlliance(
      request,
      env,
      player,
      Number(match[1])
    );
  }


  /*
  =======================================================
  UNKNOWN ALLIANCE ENDPOINT
  =======================================================
  */

  return json({
    success: false,
    error: "alliance_endpoint_not_found"
  }, 404);
      }

  
