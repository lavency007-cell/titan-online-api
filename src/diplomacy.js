const RELATIONS = {
  NEUTRAL: "NEUTRAL",
  FRIENDLY: "FRIENDLY",
  NON_AGGRESSION: "NON_AGGRESSION",
  ALLIANCE: "ALLIANCE",
  HOSTILE: "HOSTILE"
};

const RELATION_NAMES = {
  NEUTRAL: "Neutral",
  FRIENDLY: "Friendly",
  NON_AGGRESSION: "Non-Aggression",
  ALLIANCE: "Alliance",
  HOSTILE: "Hostile"
};

function J(data, status = 200) {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "content-type": "application/json; charset=UTF-8"
      }
    }
  );
}

function bearer(request) {
  const h = request.headers.get("authorization") || "";

  if (!h.toLowerCase().startsWith("bearer ")) {
    return null;
  }

  return h.slice(7).trim() || null;
}

async function getPlayer(request, env) {
  const token = bearer(request);

  if (!token) {
    return null;
  }

  return await env.DB.prepare(`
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
}

async function getCountry(env, countryId) {
  if (!countryId) {
    return null;
  }

  return await env.DB.prepare(`
    SELECT
      id,
      name,
      code,
      flag
    FROM countries
    WHERE id = ?
    LIMIT 1
  `)
    .bind(countryId)
    .first();
}

function normalizePair(a, b) {
  const x = Number(a);
  const y = Number(b);

  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    return null;
  }

  if (x <= 0 || y <= 0 || x === y) {
    return null;
  }

  if (x < y) {
    return {
      country_a_id: x,
      country_b_id: y
    };
  }

  return {
    country_a_id: y,
    country_b_id: x
  };
}

async function getRelation(env, countryA, countryB) {
  const pair = normalizePair(countryA, countryB);

  if (!pair) {
    return null;
  }

  return await env.DB.prepare(`
    SELECT
      id,
      country_a_id,
      country_b_id,
      relation,
      tension,
      created_at,
      updated_at
    FROM tw_diplomacy
    WHERE country_a_id = ?
      AND country_b_id = ?
    LIMIT 1
  `)
    .bind(
      pair.country_a_id,
      pair.country_b_id
    )
    .first();
}

async function ensureRelation(env, countryA, countryB) {
  const pair = normalizePair(countryA, countryB);

  if (!pair) {
    return null;
  }

  let relation = await getRelation(
    env,
    pair.country_a_id,
    pair.country_b_id
  );

  if (relation) {
    return relation;
  }

  await env.DB.prepare(`
    INSERT INTO tw_diplomacy (
      country_a_id,
      country_b_id,
      relation,
      tension
    )
    VALUES (?, ?, 'NEUTRAL', 0)
  `)
    .bind(
      pair.country_a_id,
      pair.country_b_id
    )
    .run();

  return await getRelation(
    env,
    pair.country_a_id,
    pair.country_b_id
  );
}

function clamp(value, min, max) {
  return Math.max(
    min,
    Math.min(max, value)
  );
}

function relationName(relation) {
  return RELATION_NAMES[relation] || relation;
}

function tensionLevel(tension) {
  if (tension >= 90) {
    return "CRITICAL";
  }

  if (tension >= 70) {
    return "HIGH";
  }

  if (tension >= 40) {
    return "MEDIUM";
  }

  return "LOW";
}

async function createNews(
  env,
  title,
  content,
  category = "DIPLOMACY"
) {
  try {
    await env.DB.prepare(`
      INSERT INTO tw_news (
        title,
        content,
        category,
        active
      )
      VALUES (?, ?, ?, 1)
    `)
      .bind(
        title,
        content,
        category
      )
      .run();

    return true;
  } catch (e) {
    console.log(
      "NEWS INSERT ERROR:",
      String(e)
    );

    return false;
  }
}

async function createDiplomacyNews(
  env,
  countryA,
  countryB,
  oldRelation,
  newRelation,
  oldTension,
  newTension
) {
  const nameA = countryA.name;
  const nameB = countryB.name;

  if (oldRelation !== newRelation) {
    const title =
      `روابط ${nameA} و ${nameB} تغییر کرد`;

    const content =
      `روابط دیپلماتیک میان ${nameA} و ${nameB} از ` +
      `${relationName(oldRelation)} به ` +
      `${relationName(newRelation)} تغییر یافت. ` +
      `سطح تنش اکنون ${newTension} از 100 است.`;

    await createNews(
      env,
      title,
      content,
      "DIPLOMACY"
    );
  }

  if (oldTension !== newTension) {
    const difference =
      newTension - oldTension;

    let direction = "";

    if (difference > 0) {
      direction = "افزایش یافت";
    } else {
      direction = "کاهش یافت";
    }

    const title =
      `تنش میان ${nameA} و ${nameB} ${direction}`;

    const content =
      `سطح تنش میان ${nameA} و ${nameB} ` +
      `${Math.abs(difference)} واحد ` +
      `${direction}. ` +
      `سطح فعلی تنش: ${newTension} از 100.`;

    await createNews(
      env,
      title,
      content,
      "DIPLOMACY"
    );
  }

  if (
    oldTension < 70 &&
    newTension >= 70
  ) {
    await createNews(
      env,
      `تنش میان ${nameA} و ${nameB} شدید شد`,
      `تنش میان ${nameA} و ${nameB} ` +
      `به ${newTension} از 100 رسید. ` +
      `وضعیت روابط دو کشور اکنون خطرناک است.`,
      "DIPLOMACY"
    );
  }

  if (
    oldTension < 90 &&
    newTension >= 90
  ) {
    await createNews(
      env,
      `بحران دیپلماتیک میان ${nameA} و ${nameB}`,
      `تنش میان ${nameA} و ${nameB} ` +
      `به سطح بحرانی ${newTension} از 100 رسیده است.`,
      "DIPLOMACY"
    );
  }
}

function validRelation(value) {
  return Object.values(
    RELATIONS
  ).includes(value);
}

async function listDiplomacy(
  request,
  env
) {
  const player =
    await getPlayer(request, env);

  if (!player) {
    return J(
      {
        success: false,
        error: "Unauthorized"
      },
      401
    );
  }

  if (!player.country_id) {
    return J(
      {
        success: false,
        error: "Country not selected"
      },
      400
    );
  }

  const rows =
    await env.DB.prepare(`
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

      WHERE
        d.country_a_id = ?
        OR
        d.country_b_id = ?

      ORDER BY d.tension DESC, d.updated_at DESC
    `)
      .bind(
        player.country_id,
        player.country_id
      )
      .all();

  return J({
    success: true,
    country_id: player.country_id,
    relations: rows.results || []
  });
}

async function getDiplomacy(
  request,
  env,
  countryId
) {
  const player =
    await getPlayer(request, env);

  if (!player) {
    return J(
      {
        success: false,
        error: "Unauthorized"
      },
      401
    );
  }

  const targetId =
    Number(countryId);

  if (
    !Number.isInteger(targetId) ||
    targetId <= 0
  ) {
    return J(
      {
        success: false,
        error: "Invalid country_id"
      },
      400
    );
  }

  if (!player.country_id) {
    return J(
      {
        success: false,
        error: "Country not selected"
      },
      400
    );
  }

  if (
    targetId ===
    Number(player.country_id)
  ) {
    return J(
      {
        success: false,
        error: "Cannot create diplomacy with your own country"
      },
      400
    );
  }

  const target =
    await getCountry(
      env,
      targetId
    );

  if (!target) {
    return J(
      {
        success: false,
        error: "Country not found"
      },
      404
    );
  }

  const relation =
    await ensureRelation(
      env,
      player.country_id,
      targetId
    );

  return J({
    success: true,

    your_country:
      await getCountry(
        env,
        player.country_id
      ),

    target_country:
      target,

    diplomacy:
      relation
  });
}

async function propose(
  request,
  env
) {
  const player =
    await getPlayer(request, env);

  if (!player) {
    return J(
      {
        success: false,
        error: "Unauthorized"
      },
      401
    );
  }

  if (!player.country_id) {
    return J(
      {
        success: false,
        error: "Country not selected"
      },
      400
    );
  }

  let body;

  try {
    body =
      await request.json();
  } catch {
    return J(
      {
        success: false,
        error: "Invalid JSON"
      },
      400
    );
  }

  const targetId =
    Number(
      body.country_id ??
      body.target_country_id
    );

  const requestedRelation =
    String(
      body.relation || ""
    )
      .trim()
      .toUpperCase();

  if (
    !Number.isInteger(targetId) ||
    targetId <= 0
  ) {
    return J(
      {
        success: false,
        error: "Invalid country_id"
      },
      400
    );
  }

  if (
    targetId ===
    Number(player.country_id)
  ) {
    return J(
      {
        success: false,
        error: "Cannot propose diplomacy to your own country"
      },
      400
    );
  }

  if (
    !validRelation(
      requestedRelation
    )
  ) {
    return J(
      {
        success: false,
        error: "Invalid relation",
        allowed: Object.values(
          RELATIONS
        )
      },
      400
    );
  }

  const target =
    await getCountry(
      env,
      targetId
    );

  if (!target) {
    return J(
      {
        success: false,
        error: "Country not found"
      },
      404
    );
  }

  const current =
    await ensureRelation(
      env,
      player.country_id,
      targetId
    );

  return J({
    success: true,
    pending: true,

    message:
      `Diplomatic proposal sent to ${target.name}`,

    from_country:
      await getCountry(
        env,
        player.country_id
      ),

    to_country:
      target,

    current_relation:
      current.relation,

    proposed_relation:
      requestedRelation,

    proposed_relation_name:
      relationName(
        requestedRelation
      )
  });
}

async function respond(
  request,
  env
) {
  const player =
    await getPlayer(request, env);

  if (!player) {
    return J(
      {
        success: false,
        error: "Unauthorized"
      },
      401
    );
  }

  if (!player.country_id) {
    return J(
      {
        success: false,
        error: "Country not selected"
      },
      400
    );
  }

  let body;

  try {
    body =
      await request.json();
  } catch {
    return J(
      {
        success: false,
        error: "Invalid JSON"
      },
      400
    );
  }

  const targetId =
    Number(
      body.country_id ??
      body.target_country_id
    );

  const accept =
    body.accept === true ||
    body.accept === 1 ||
    body.accept === "true";

  const requestedRelation =
    String(
      body.relation || ""
    )
      .trim()
      .toUpperCase();

  if (
    !Number.isInteger(targetId) ||
    targetId <= 0
  ) {
    return J(
      {
        success: false,
        error: "Invalid country_id"
      },
      400
    );
  }

  if (
    targetId ===
    Number(player.country_id)
  ) {
    return J(
      {
        success: false,
        error: "Invalid target country"
      },
      400
    );
  }

  const target =
    await getCountry(
      env,
      targetId
    );

  if (!target) {
    return J(
      {
        success: false,
        error: "Country not found"
      },
      404
    );
  }

  if (!accept) {
    await createNews(
      env,
      `پیشنهاد دیپلماتیک ${target.name} رد شد`,
      `کشور ${target.name} پیشنهاد دیپلماتیک ارائه‌شده را رد کرد.`,
      "DIPLOMACY"
    );

    return J({
      success: true,
      accepted: false,
      message: "Diplomatic proposal rejected"
    });
  }

  if (
    !validRelation(
      requestedRelation
    )
  ) {
    return J(
      {
        success: false,
        error: "Invalid relation",
        allowed: Object.values(
          RELATIONS
        )
      },
      400
    );
  }

  return await updateRelation(
    env,
    player.country_id,
    targetId,
    requestedRelation,
    null
  );
}

async function updateRelation(
  env,
  countryAId,
  countryBId,
  newRelation,
  requestedTension
) {
  const countryA =
    await getCountry(
      env,
      countryAId
    );

  const countryB =
    await getCountry(
      env,
      countryBId
    );

  if (!countryA || !countryB) {
    return J(
      {
        success: false,
        error: "Country not found"
      },
      404
    );
  }

  const current =
    await ensureRelation(
      env,
      countryAId,
      countryBId
    );

  const oldRelation =
    current.relation;

  const oldTension =
    Number(current.tension || 0);

  let newTension =
    oldTension;

  if (
    requestedTension !== null &&
    requestedTension !== undefined
  ) {
    newTension =
      clamp(
        Number(requestedTension),
        0,
        100
      );
  } else {
    if (
      newRelation ===
      RELATIONS.HOSTILE
    ) {
      newTension =
        clamp(
          oldTension + 30,
          0,
          100
        );
    }

    if (
      newRelation ===
      RELATIONS.FRIENDLY
    ) {
      newTension =
        clamp(
          oldTension - 20,
          0,
          100
        );
    }

    if (
      newRelation ===
      RELATIONS.NON_AGGRESSION
    ) {
      newTension =
        clamp(
          oldTension - 30,
          0,
          100
        );
    }

    if (
      newRelation ===
      RELATIONS.ALLIANCE
    ) {
      newTension =
        clamp(
          oldTension - 40,
          0,
          100
        );
    }

    if (
      newRelation ===
      RELATIONS.NEUTRAL
    ) {
      newTension =
        clamp(
          oldTension - 5,
          0,
          100
        );
    }
  }

  const pair =
    normalizePair(
      countryAId,
      countryBId
    );

  await env.DB.prepare(`
    UPDATE tw_diplomacy
    SET
      relation = ?,
      tension = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE country_a_id = ?
      AND country_b_id = ?
  `)
    .bind(
      newRelation,
      newTension,
      pair.country_a_id,
      pair.country_b_id
    )
    .run();

  await createDiplomacyNews(
    env,
    countryA,
    countryB,
    oldRelation,
    newRelation,
    oldTension,
    newTension
  );

  const updated =
    await getRelation(
      env,
      countryAId,
      countryBId
    );

  return J({
    success: true,

    message:
      "Diplomatic relation updated",

    country_a:
      countryA,

    country_b:
      countryB,

    previous: {
      relation: oldRelation,
      tension: oldTension
    },

    current: {
      relation: newRelation,
      relation_name:
        relationName(newRelation),
      tension: newTension,
      tension_level:
        tensionLevel(newTension)
    },

    diplomacy:
      updated
  });
}

async function setRelation(
  request,
  env
) {
  const player =
    await getPlayer(request, env);

  if (!player) {
    return J(
      {
        success: false,
        error: "Unauthorized"
      },
      401
    );
  }

  if (!player.country_id) {
    return J(
      {
        success: false,
        error: "Country not selected"
      },
      400
    );
  }

  let body;

  try {
    body =
      await request.json();
  } catch {
    return J(
      {
        success: false,
        error: "Invalid JSON"
      },
      400
    );
  }

  const targetId =
    Number(
      body.country_id ??
      body.target_country_id
    );

  const newRelation =
    String(
      body.relation || ""
    )
      .trim()
      .toUpperCase();

  let requestedTension =
    body.tension;

  if (
    requestedTension ===
    undefined ||
    requestedTension ===
    null ||
    requestedTension === ""
  ) {
    requestedTension = null;
  }

  if (
    !Number.isInteger(targetId) ||
    targetId <= 0
  ) {
    return J(
      {
        success: false,
        error: "Invalid country_id"
      },
      400
    );
  }

  if (
    targetId ===
    Number(player.country_id)
  ) {
    return J(
      {
        success: false,
        error: "Cannot set diplomacy with your own country"
      },
      400
    );
  }

  if (
    !validRelation(
      newRelation
    )
  ) {
    return J(
      {
        success: false,
        error: "Invalid relation",
        allowed: Object.values(
          RELATIONS
        )
      },
      400
    );
  }

  if (
    requestedTension !== null &&
    (
      !Number.isFinite(
        Number(requestedTension)
      )
    )
  ) {
    return J(
      {
        success: false,
        error: "Invalid tension"
      },
      400
    );
  }

  return await updateRelation(
    env,
    player.country_id,
    targetId,
    newRelation,
    requestedTension
  );
}

export async function diplomacy(
  request,
  env
) {
  try {
    const url =
      new URL(request.url);

    const path =
      url.pathname;

    if (
      !path.startsWith(
        "/api/diplomacy"
      )
    ) {
      return J(
        {
          success: false,
          error: "Invalid diplomacy route"
        },
        404
      );
    }

    if (
      request.method === "GET" &&
      path === "/api/diplomacy"
    ) {
      return await listDiplomacy(
        request,
        env
      );
    }

    if (
      request.method === "GET" &&
      path.startsWith(
        "/api/diplomacy/"
      )
    ) {
      const parts =
        path.split("/")
          .filter(Boolean);

      const countryId =
        parts[2];

      if (countryId) {
        return await getDiplomacy(
          request,
          env,
          countryId
        );
      }
    }

    if (
      request.method === "POST" &&
      path ===
        "/api/diplomacy/propose"
    ) {
      return await propose(
        request,
        env
      );
    }

    if (
      request.method === "POST" &&
      path ===
        "/api/diplomacy/respond"
    ) {
      return await respond(
        request,
        env
      );
    }

    if (
      request.method === "POST" &&
      path ===
        "/api/diplomacy/set-relation"
    ) {
      return await setRelation(
        request,
        env
      );
    }

    return J(
      {
        success: false,
        error: "Diplomacy endpoint not found"
      },
      404
    );
  } catch (e) {
    console.log(
      "DIPLOMACY ERROR:",
      String(e)
    );

    return J(
      {
        success: false,
        error: String(e)
      },
      500
    );
  }
    }
