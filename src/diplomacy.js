const RELATIONS = {
  NEUTRAL: "NEUTRAL",
  FRIENDLY: "FRIENDLY",
  NON_AGGRESSION: "NON_AGGRESSION",
  ALLIANCE: "ALLIANCE",
  HOSTILE: "HOSTILE"
};

const RELATION_LEVEL = {
  NEUTRAL: 0,
  FRIENDLY: 1,
  NON_AGGRESSION: 2,
  ALLIANCE: 3,
  HOSTILE: 4
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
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
  const header =
    request.headers.get("Authorization") || "";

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
    const player = await env.DB.prepare(`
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

    return player || null;
  } catch {
    return null;
  }
}


/*
=========================================================
COUNTRY
=========================================================
*/

async function getCountry(env, countryId) {
  return await env.DB.prepare(`
    SELECT
      id,
      name,
      code,
      flag,
      treasury,
      population
    FROM countries
    WHERE id = ?
    LIMIT 1
  `)
    .bind(countryId)
    .first();
}


/*
=========================================================
RELATION HELPERS
=========================================================
*/

function normalizePair(a, b) {
  const x = Number(a);
  const y = Number(b);

  if (x < y) {
    return {
      countryA: x,
      countryB: y
    };
  }

  return {
    countryA: y,
    countryB: x
  };
}


async function getRelation(
  env,
  countryAId,
  countryBId
) {
  const pair =
    normalizePair(
      countryAId,
      countryBId
    );

  return await env.DB.prepare(`
    SELECT
      d.id,
      d.country_a_id,
      d.country_b_id,
      d.relation,
      d.tension,
      d.created_at,
      d.updated_at,

      ca.name AS country_a_name,
      ca.code AS country_a_code,
      ca.flag AS country_a_flag,

      cb.name AS country_b_name,
      cb.code AS country_b_code,
      cb.flag AS country_b_flag

    FROM tw_diplomacy d

    JOIN countries ca
      ON ca.id = d.country_a_id

    JOIN countries cb
      ON cb.id = d.country_b_id

    WHERE d.country_a_id = ?
      AND d.country_b_id = ?

    LIMIT 1
  `)
    .bind(
      pair.countryA,
      pair.countryB
    )
    .first();
}


async function ensureRelation(
  env,
  countryAId,
  countryBId
) {
  const pair =
    normalizePair(
      countryAId,
      countryBId
    );

  let relation =
    await getRelation(
      env,
      pair.countryA,
      pair.countryB
    );

  if (relation) {
    return relation;
  }

  await env.DB.prepare(`
    INSERT OR IGNORE INTO tw_diplomacy (
      country_a_id,
      country_b_id,
      relation,
      tension
    )
    VALUES (?, ?, 'NEUTRAL', 0)
  `)
    .bind(
      pair.countryA,
      pair.countryB
    )
    .run();

  relation =
    await getRelation(
      env,
      pair.countryA,
      pair.countryB
    );

  return relation;
}


/*
=========================================================
NEWS
=========================================================
*/

async function createNews(
  env,
  title,
  content
) {
  try {
    await env.DB.prepare(`
      INSERT INTO tw_news (
        title,
        content,
        image_url,
        active
      )
      VALUES (?, ?, '', 1)
    `)
      .bind(
        title,
        content
      )
      .run();
  } catch (e) {
    console.log(
      JSON.stringify({
        type: "DIPLOMACY_NEWS_ERROR",
        error: String(e)
      })
    );
  }
}


/*
=========================================================
RELATION DISPLAY
=========================================================
*/

function relationName(relation) {
  switch (relation) {
    case RELATIONS.FRIENDLY:
      return "دوستانه";

    case RELATIONS.NON_AGGRESSION:
      return "پیمان عدم تجاوز";

    case RELATIONS.ALLIANCE:
      return "اتحاد";

    case RELATIONS.HOSTILE:
      return "خصمانه";

    default:
      return "خنثی";
  }
}


/*
=========================================================
LIST DIPLOMACY
=========================================================
GET /api/diplomacy
=========================================================
*/

async function listDiplomacy(
  request,
  env,
  player
) {
  if (!player.country_id) {
    return json({
      success: true,
      has_country: false,
      relations: []
    });
  }

  const result =
    await env.DB.prepare(`
      SELECT
        d.id,
        d.country_a_id,
        d.country_b_id,
        d.relation,
        d.tension,
        d.created_at,
        d.updated_at,

        CASE
          WHEN d.country_a_id = ?
          THEN d.country_b_id
          ELSE d.country_a_id
        END AS other_country_id,

        CASE
          WHEN d.country_a_id = ?
          THEN cb.name
          ELSE ca.name
        END AS other_country_name,

        CASE
          WHEN d.country_a_id = ?
          THEN cb.code
          ELSE ca.code
        END AS other_country_code,

        CASE
          WHEN d.country_a_id = ?
          THEN cb.flag
          ELSE ca.flag
        END AS other_country_flag

      FROM tw_diplomacy d

      JOIN countries ca
        ON ca.id = d.country_a_id

      JOIN countries cb
        ON cb.id = d.country_b_id

      WHERE
        d.country_a_id = ?
        OR
        d.country_b_id = ?

      ORDER BY
        d.tension DESC,
        d.updated_at DESC
    `)
      .bind(
        player.country_id,
        player.country_id,
        player.country_id,
        player.country_id,
        player.country_id,
        player.country_id
      )
      .all();

  return json({
    success: true,
    has_country: true,
    country_id: player.country_id,
    relations: result.results || []
  });
}


/*
=========================================================
GET COUNTRY RELATION
=========================================================
GET /api/diplomacy/:country_id
=========================================================
*/

async function countryDiplomacy(
  request,
  env,
  player,
  targetCountryId
) {
  const target =
    Number(targetCountryId);

  if (!target) {
    return json({
      success: false,
      error: "country_id_required"
    }, 400);
  }

  if (!player.country_id) {
    return json({
      success: false,
      error: "player_country_required"
    }, 400);
  }

  if (
    Number(player.country_id) === target
  ) {
    return json({
      success: false,
      error: "cannot_have_diplomacy_with_self"
    }, 400);
  }

  const country =
    await getCountry(
      env,
      target
    );

  if (!country) {
    return json({
      success: false,
      error: "country_not_found"
    }, 404);
  }

  const relation =
    await ensureRelation(
      env,
      player.country_id,
      target
    );

  return json({
    success: true,
    country,
    relation
  });
}


/*
=========================================================
SET RELATION
=========================================================
POST /api/diplomacy/set-relation
=========================================================
*/

async function setRelation(
  request,
  env,
  player
) {
  if (!player.country_id) {
    return json({
      success: false,
      error: "player_country_required"
    }, 400);
  }

  const body =
    await readJson(request);

  const targetCountryId =
    Number(body.country_id || 0);

  const relation =
    String(
      body.relation || ""
    )
      .trim()
      .toUpperCase();

  if (!targetCountryId) {
    return json({
      success: false,
      error: "country_id_required"
    }, 400);
  }

  if (
    Number(player.country_id) ===
    targetCountryId
  ) {
    return json({
      success: false,
      error: "cannot_change_relation_with_self"
    }, 400);
  }

  if (!RELATIONS[relation]) {
    return json({
      success: false,
      error: "invalid_relation",
      allowed_relations: Object.values(RELATIONS)
    }, 400);
  }

  const target =
    await getCountry(
      env,
      targetCountryId
    );

  if (!target) {
    return json({
      success: false,
      error: "country_not_found"
    }, 404);
  }

  const pair =
    normalizePair(
      player.country_id,
      targetCountryId
    );

  const oldRelation =
    await getRelation(
      env,
      pair.countryA,
      pair.countryB
    );

  const previous =
    oldRelation
      ? oldRelation.relation
      : RELATIONS.NEUTRAL;

  /*
    WAR is NOT created here.

    Hostile is the highest diplomatic
    relation before actual war.
  */

  if (
    previous === relation
  ) {
    return json({
      success: true,
      changed: false,
      relation: oldRelation
    });
  }

  let oldTension =
    Number(
      oldRelation?.tension || 0
    );

  let newTension =
    oldTension;

  if (relation === RELATIONS.NEUTRAL) {
    newTension = Math.max(
      0,
      oldTension - 20
    );
  }

  if (relation === RELATIONS.FRIENDLY) {
    newTension = Math.max(
      0,
      oldTension - 10
    );
  }

  if (relation === RELATIONS.NON_AGGRESSION) {
    newTension = Math.max(
      0,
      oldTension - 5
    );
  }

  if (relation === RELATIONS.ALLIANCE) {
    newTension = Math.max(
      0,
      oldTension - 15
    );
  }

  if (relation === RELATIONS.HOSTILE) {
    newTension = Math.min(
      100,
      oldTension + 30
    );
  }

  await env.DB.prepare(`
    INSERT INTO tw_diplomacy (
      country_a_id,
      country_b_id,
      relation,
      tension
    )
    VALUES (?, ?, ?, ?)

    ON CONFLICT(country_a_id, country_b_id)
    DO UPDATE SET
      relation = excluded.relation,
      tension = excluded.tension,
      updated_at = CURRENT_TIMESTAMP
  `)
    .bind(
      pair.countryA,
      pair.countryB,
      relation,
      newTension
    )
    .run();

  const updated =
    await getRelation(
      env,
      pair.countryA,
      pair.countryB
    );

  const playerCountry =
    await getCountry(
      env,
      player.country_id
    );

  if (playerCountry) {
    const title =
      `روابط دیپلماتیک ${playerCountry.name} و ${target.name}`;

    const content =
      `${playerCountry.flag || ""} ${playerCountry.name} و ${target.flag || ""} ${target.name} اکنون در وضعیت ${relationName(relation)} قرار دارند.`;

    await createNews(
      env,
      title,
      content
    );
  }

  return json({
    success: true,
    changed: true,
    previous_relation: previous,
    relation: updated
  });
}


/*
=========================================================
PROPOSE RELATION
=========================================================
POST /api/diplomacy/propose
=========================================================
*/

async function proposeRelation(
  request,
  env,
  player
) {
  if (!player.country_id) {
    return json({
      success: false,
      error: "player_country_required"
    }, 400);
  }

  const body =
    await readJson(request);

  const targetCountryId =
    Number(body.country_id || 0);

  const relation =
    String(
      body.relation || ""
    )
      .trim()
      .toUpperCase();

  if (!targetCountryId) {
    return json({
      success: false,
      error: "country_id_required"
    }, 400);
  }

  if (
    Number(player.country_id) ===
    targetCountryId
  ) {
    return json({
      success: false,
      error: "cannot_propose_to_self"
    }, 400);
  }

  if (!RELATIONS[relation]) {
    return json({
      success: false,
      error: "invalid_relation",
      allowed_relations: Object.values(RELATIONS)
    }, 400);
  }

  const target =
    await getCountry(
      env,
      targetCountryId
    );

  if (!target) {
    return json({
      success: false,
      error: "country_not_found"
    }, 404);
  }

  const current =
    await getRelation(
      env,
      player.country_id,
      targetCountryId
    );

  return json({
    success: true,
    proposal: {
      from_country_id: player.country_id,
      to_country_id: targetCountryId,
      requested_relation: relation,
      current_relation:
        current?.relation ||
        RELATIONS.NEUTRAL,
      status: "PENDING"
    }
  }, 201);
}


/*
=========================================================
RESPOND TO PROPOSAL
=========================================================
POST /api/diplomacy/respond
=========================================================
*/

async function respondToProposal(
  request,
  env,
  player
) {
  if (!player.country_id) {
    return json({
      success: false,
      error: "player_country_required"
    }, 400);
  }

  const body =
    await readJson(request);

  const sourceCountryId =
    Number(
      body.country_id || 0
    );

  const requestedRelation =
    String(
      body.relation || ""
    )
      .trim()
      .toUpperCase();

  const accepted =
    body.accepted === true ||
    body.accepted === 1 ||
    body.accepted === "true";

  if (!sourceCountryId) {
    return json({
      success: false,
      error: "country_id_required"
    }, 400);
  }

  if (!RELATIONS[requestedRelation]) {
    return json({
      success: false,
      error: "invalid_relation"
    }, 400);
  }

  if (
    Number(sourceCountryId) ===
    Number(player.country_id)
  ) {
    return json({
      success: false,
      error: "invalid_source_country"
    }, 400);
  }

  const sourceCountry =
    await getCountry(
      env,
      sourceCountryId
    );

  if (!sourceCountry) {
    return json({
      success: false,
      error: "country_not_found"
    }, 404);
  }

  if (!accepted) {
    return json({
      success: true,
      accepted: false,
      status: "REJECTED"
    });
  }

  const pair =
    normalizePair(
      sourceCountryId,
      player.country_id
    );

  let tension = 0;

  if (
    requestedRelation ===
    RELATIONS.HOSTILE
  ) {
    tension = 80;
  }

  await env.DB.prepare(`
    INSERT INTO tw_diplomacy (
      country_a_id,
      country_b_id,
      relation,
      tension
    )
    VALUES (?, ?, ?, ?)

    ON CONFLICT(country_a_id, country_b_id)
    DO UPDATE SET
      relation = excluded.relation,
      tension = excluded.tension,
      updated_at = CURRENT_TIMESTAMP
  `)
    .bind(
      pair.countryA,
      pair.countryB,
      requestedRelation,
      tension
    )
    .run();

  const relation =
    await getRelation(
      env,
      pair.countryA,
      pair.countryB
    );

  const myCountry =
    await getCountry(
      env,
      player.country_id
    );

  await createNews(
    env,
    `توافق دیپلماتیک جدید`,
    `${sourceCountry.flag || ""} ${sourceCountry.name} و ${myCountry?.flag || ""} ${myCountry?.name || "کشور"} اکنون در وضعیت ${relationName(requestedRelation)} قرار دارند.`
  );

  return json({
    success: true,
    accepted: true,
    relation
  });
}


/*
=========================================================
MAIN HANDLER
=========================================================
*/

export async function diplomacy(
  request,
  env
) {
  const url =
    new URL(request.url);

  const path =
    url.pathname.replace(
      /\/+$/,
      ""
    ) || "/";

  const method =
    request.method.toUpperCase();

  /*
  PUBLIC:
  GET /api/diplomacy
  هنوز اطلاعات خصوصی نیست؛
  ولی برای لیست کشورها نیاز به لاگین داریم.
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
  GET /api/diplomacy
  */

  if (
    method === "GET" &&
    path === "/api/diplomacy"
  ) {
    return await listDiplomacy(
      request,
      env,
      player
    );
  }

  /*
  GET /api/diplomacy/:country_id
  */

  let match =
    path.match(
      /^\/api\/diplomacy\/(\d+)$/
    );

  if (
    method === "GET" &&
    match
  ) {
    return await countryDiplomacy(
      request,
      env,
      player,
      Number(match[1])
    );
  }

  /*
  POST /api/diplomacy/propose
  */

  if (
    method === "POST" &&
    path === "/api/diplomacy/propose"
  ) {
    return await proposeRelation(
      request,
      env,
      player
    );
  }

  /*
  POST /api/diplomacy/respond
  */

  if (
    method === "POST" &&
    path === "/api/diplomacy/respond"
  ) {
    return await respondToProposal(
      request,
      env,
      player
    );
  }

  /*
  POST /api/diplomacy/set-relation
  */

  if (
    method === "POST" &&
    path === "/api/diplomacy/set-relation"
  ) {
    return await setRelation(
      request,
      env,
      player
    );
  }

  return json({
    success: false,
    error: "diplomacy_endpoint_not_found"
  }, 404);
                              }
