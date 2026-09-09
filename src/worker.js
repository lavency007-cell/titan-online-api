import { economy } from "./economy.js";
import { admin, adminTelegramWebhook } from "./admin.js";
import { handleMessenger } from "./messenger.js";

const GAME_NAME = "Titan World War";
const SERVICE_NAME = "Titan Online";

function J(data, status = 200) {
    return new Response(
        JSON.stringify(data),
        {
            status,
            headers: {
                "content-type": "application/json; charset=UTF-8",
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type, Authorization"
            }
        }
    );
}

function W(error, status = 400) {
    return J(
        {
            success: false,
            error
        },
        status
    );
}

function M(message, status = 200) {
    return J(
        {
            success: true,
            message
        },
        status
    );
}

function C(value) {
    if (
        value === undefined ||
        value === null ||
        value === ""
    ) {
        return null;
    }

    return String(value).trim();
}

async function P(db, telegramId) {

    if (!db || !telegramId) {
        return null;
    }

    return await db
        .prepare(
            "SELECT * FROM players WHERE telegram_id=? LIMIT 1"
        )
        .bind(String(telegramId))
        .first();
}


/* =========================================================
   DATABASE INIT
========================================================= */

async function INIT(env) {

    if (!env.DB) {
        throw new Error(
            "D1 binding DB is not configured"
        );
    }

    await env.DB.batch([

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS players(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "telegram_id TEXT UNIQUE NOT NULL," +
            "username TEXT DEFAULT ''," +
            "country_id INTEGER," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP," +
            "last_login DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS countries(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "name TEXT NOT NULL," +
            "code TEXT DEFAULT ''," +
            "flag TEXT DEFAULT ''," +
            "treasury INTEGER DEFAULT 1000000," +
            "population INTEGER DEFAULT 1000000," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS tw_army(" +
            "player_id INTEGER PRIMARY KEY," +
            "soldiers INTEGER DEFAULT 0," +
            "morale INTEGER DEFAULT 100" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS tw_buildings(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "player_id INTEGER NOT NULL," +
            "building_type TEXT NOT NULL," +
            "level INTEGER DEFAULT 1," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS tw_equipment(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "player_id INTEGER NOT NULL," +
            "name TEXT NOT NULL," +
            "amount INTEGER DEFAULT 0," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS tw_technology(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "player_id INTEGER NOT NULL," +
            "technology TEXT NOT NULL," +
            "level INTEGER DEFAULT 0," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS tw_medical(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "player_id INTEGER NOT NULL," +
            "health INTEGER DEFAULT 100," +
            "wounded INTEGER DEFAULT 0," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS tw_news(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "title TEXT NOT NULL," +
            "content TEXT DEFAULT ''," +
            "image_url TEXT DEFAULT ''," +
            "active INTEGER DEFAULT 1," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        ),

        env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS tw_missions(" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "title TEXT NOT NULL," +
            "description TEXT DEFAULT ''," +
            "reward INTEGER DEFAULT 0," +
            "active INTEGER DEFAULT 1," +
            "created_at DATETIME DEFAULT CURRENT_TIMESTAMP" +
            ")"
        )

    ]);
}


/* =========================================================
   AUTH STATUS
========================================================= */

async function AUTH_STATUS(request, env) {

    const url = new URL(request.url);

    const token =
        url.searchParams.get("token") ||
        request.headers
            .get("Authorization")
            ?.replace(/^Bearer\s+/i, "");

    if (!token) {

        return J({
            success: true,
            authenticated: false
        });

    }

    if (!env.AUTH_KV) {

        return W(
            "AUTH_KV is not configured",
            500
        );

    }

    const session = await env.AUTH_KV.get(
        "session:" + token,
        "json"
    );

    if (!session) {

        return J({
            success: true,
            authenticated: false
        });

    }

    return J({
        success: true,
        authenticated: true,
        session
    });
}


/* =========================================================
   AUTH START
========================================================= */

async function AUTH_START(request, env) {

    const data = await request
        .json()
        .catch(() => ({}));

    const telegramId = C(
        data.telegram_id
    );

    if (!telegramId) {

        return W(
            "telegram_id is required"
        );

    }

    if (!env.AUTH_KV) {

        return W(
            "AUTH_KV is not configured",
            500
        );

    }

    const challenge = crypto.randomUUID();

    await env.AUTH_KV.put(
        "challenge:" + challenge,
        JSON.stringify({
            telegram_id: telegramId,
            created_at: Date.now()
        }),
        {
            expirationTtl: 600
        }
    );

    return J({
        success: true,
        challenge
    });
}


/* =========================================================
   AUTH VERIFY
========================================================= */

async function AUTH_VERIFY(request, env) {

    const data = await request
        .json()
        .catch(() => ({}));

    const challenge = C(
        data.challenge
    );

    if (!challenge) {

        return W(
            "challenge is required"
        );

    }

    if (!env.AUTH_KV) {

        return W(
            "AUTH_KV is not configured",
            500
        );

    }

    const challengeData =
        await env.AUTH_KV.get(
            "challenge:" + challenge,
            "json"
        );

    if (!challengeData) {

        return W(
            "challenge is invalid or expired",
            401
        );

    }

    const telegramId = C(
        challengeData.telegram_id
    );

    if (!telegramId) {

        return W(
            "invalid challenge data",
            401
        );

    }

    if (!env.DB) {

        return W(
            "D1 binding DB is not configured",
            500
        );

    }

    let player = await P(
        env.DB,
        telegramId
    );

    if (!player) {

        const username =
            C(data.username) || "";

        await env.DB
            .prepare(
                "INSERT INTO players(" +
                "telegram_id," +
                "username," +
                "last_login" +
                ") VALUES(?,?,CURRENT_TIMESTAMP)"
            )
            .bind(
                telegramId,
                username
            )
            .run();

        player = await P(
            env.DB,
            telegramId
        );

    } else {

        await env.DB
            .prepare(
                "UPDATE players " +
                "SET last_login=CURRENT_TIMESTAMP " +
                "WHERE id=?"
            )
            .bind(player.id)
            .run();

        player = await P(
            env.DB,
            telegramId
        );

    }

    const token =
        crypto.randomUUID();

    await env.AUTH_KV.put(
        "session:" + token,
        JSON.stringify({
            telegram_id: telegramId,
            player_id: player.id,
            created_at: Date.now()
        }),
        {
            expirationTtl: 2592000
        }
    );

    await env.AUTH_KV.delete(
        "challenge:" + challenge
    );

    return J({
        success: true,
        authenticated: true,
        token,
        player
    });
}


/* =========================================================
   COUNTRIES
========================================================= */

async function COUNTRIES(env) {

    if (!env.DB) {

        return W(
            "D1 binding DB is not configured",
            500
        );

    }

    const result = await env.DB
        .prepare(
            "SELECT " +
            "id," +
            "name," +
            "code," +
            "flag," +
            "treasury," +
            "population," +
            "created_at " +
            "FROM countries " +
            "ORDER BY id ASC"
        )
        .all();

    return J({
        success: true,
        countries: result.results || []
    });
}


/* =========================================================
   PLAYER ME
========================================================= */

async function PLAYER_ME(request, env) {

    const url =
        new URL(request.url);

    const telegramId = C(
        url.searchParams.get(
            "telegram_id"
        )
    );

    if (!telegramId) {

        return W(
            "telegram_id is required"
        );

    }

    const player = await P(
        env.DB,
        telegramId
    );

    if (!player) {

        return W(
            "بازیکن پیدا نشد",
            404
        );

    }

    let country = null;

    if (player.country_id) {

        country = await env.DB
            .prepare(
                "SELECT * FROM countries " +
                "WHERE id=? LIMIT 1"
            )
            .bind(
                player.country_id
            )
            .first();

    }

    return J({
        success: true,
        player,
        country
    });
}


/* =========================================================
   PLAYER SELECT COUNTRY
========================================================= */

async function PLAYER_SELECT_COUNTRY(
    request,
    env
) {

    const data = await request
        .json()
        .catch(() => ({}));

    const telegramId = C(
        data.telegram_id
    );

    const countryId =
        Number(data.country_id);

    if (!telegramId) {

        return W(
            "telegram_id is required"
        );

    }

    if (
        !Number.isInteger(countryId) ||
        countryId <= 0
    ) {

        return W(
            "country_id is required"
        );

    }

    const player = await P(
        env.DB,
        telegramId
    );

    if (!player) {

        return W(
            "بازیکن پیدا نشد",
            404
        );

    }

    const country =
        await env.DB
            .prepare(
                "SELECT * FROM countries " +
                "WHERE id=? LIMIT 1"
            )
            .bind(countryId)
            .first();

    if (!country) {

        return W(
            "کشور پیدا نشد",
            404
        );

    }

    await env.DB
        .prepare(
            "UPDATE players " +
            "SET country_id=?," +
            "last_login=CURRENT_TIMESTAMP " +
            "WHERE id=?"
        )
        .bind(
            countryId,
            player.id
        )
        .run();

    const updatedPlayer =
        await P(
            env.DB,
            telegramId
        );

    return J({
        success: true,
        player_id: player.id,
        player: updatedPlayer,
        country
    });
}


/* =========================================================
   GAME STATE
========================================================= */

async function GAME_STATE(
    request,
    env
) {

    const url =
        new URL(request.url);

    const telegramId = C(
        url.searchParams.get(
            "telegram_id"
        )
    );

    if (!telegramId) {

        return W(
            "telegram_id is required"
        );

    }

    const player = await P(
        env.DB,
        telegramId
    );

    if (!player) {

        return W(
            "بازیکن پیدا نشد",
            404
        );

    }

    let country = null;

    if (player.country_id) {

        country =
            await env.DB
                .prepare(
                    "SELECT * FROM countries " +
                    "WHERE id=? LIMIT 1"
                )
                .bind(
                    player.country_id
                )
                .first();

    }

    let army =
        await env.DB
            .prepare(
                "SELECT * FROM tw_army " +
                "WHERE player_id=? LIMIT 1"
            )
            .bind(player.id)
            .first();

    if (!army) {

        army = {
            player_id: player.id,
            soldiers: 0,
            morale: 100
        };

    }

    return J({
        success: true,
        player,
        country,
        army
    });
}


/* =========================================================
   SIMPLE GAME ROUTES
========================================================= */

async function SIMPLE_GAME_ROUTE(
    path,
    request,
    env
) {

    const url =
        new URL(request.url);

    const telegramId = C(
        url.searchParams.get(
            "telegram_id"
        )
    );

    if (!telegramId) {

        return W(
            "telegram_id is required"
        );

    }

    const player = await P(
        env.DB,
        telegramId
    );

    if (!player) {

        return W(
            "بازیکن پیدا نشد",
            404
        );

    }

    const map = {

        "/api/game/buildings": [
            "tw_buildings",
            "buildings"
        ],

        "/api/game/equipment": [
            "tw_equipment",
            "equipment"
        ],

        "/api/game/technology": [
            "tw_technology",
            "technology"
        ],

        "/api/game/medical": [
            "tw_medical",
            "medical"
        ]

    };

    const q = map[path];

    if (!q) {

        return W(
            "route not found",
            404
        );

    }

    const result =
        await env.DB
            .prepare(
                "SELECT * FROM " +
                q[0] +
                " WHERE player_id=? " +
                "ORDER BY id ASC"
            )
            .bind(player.id)
            .all();

    return J({
        success: true,
        [q[1]]: result.results || []
    });
}


/* =========================================================
   NEWS
========================================================= */

async function NEWS(env) {

    if (!env.DB) {

        return W(
            "D1 binding DB is not configured",
            500
        );

    }

    const result =
        await env.DB
            .prepare(
                "SELECT " +
                "id," +
                "title," +
                "content," +
                "image_url," +
                "active," +
                "created_at " +
                "FROM tw_news " +
                "WHERE active=1 " +
                "ORDER BY id DESC " +
                "LIMIT 50"
            )
            .all();

    return J({
        success: true,
        news: result.results || []
    });
}


/* =========================================================
   MISSIONS
========================================================= */

async function MISSIONS(env) {

    if (!env.DB) {

        return W(
            "D1 binding DB is not configured",
            500
        );

    }

    const result =
        await env.DB
            .prepare(
                "SELECT * FROM tw_missions " +
                "WHERE active=1 " +
                "ORDER BY id ASC"
            )
            .all();

    return J({
        success: true,
        missions: result.results || []
    });
}


/* =========================================================
   HEALTH
========================================================= */

async function HEALTH(env) {

    let database = false;

    try {

        if (env.DB) {

            await env.DB
                .prepare(
                    "SELECT 1 AS ok"
                )
                .first();

            database = true;

        }

    } catch {}

    return J({
        success: true,
        game: GAME_NAME,
        service: SERVICE_NAME,
        status: "online",
        database
    });
}


/* =========================================================
   TEST BINDINGS
========================================================= */

async function TEST_BINDINGS(env) {

    let db = false;
    let kv = false;

    try {

        if (env.DB) {

            await env.DB
                .prepare(
                    "SELECT 1"
                )
                .first();

            db = true;

        }

    } catch {}

    try {

        if (env.AUTH_KV) {

            await env.AUTH_KV.get(
                "binding_test"
            );

            kv = true;

        }

    } catch {}

    return J({
        success: true,
        bindings: {
            DB: db,
            AUTH_KV: kv,
            TELEGRAM_BOT_TOKEN:
                !!env.TELEGRAM_BOT_TOKEN
        }
    });
}


/* =========================================================
   WORKER
========================================================= */

export default {

    async fetch(request, env) {

        try {

            const url =
                new URL(request.url);

            const p =
                url.pathname;

            const method =
                request.method;


            /* -----------------------------------------
               CORS
            ----------------------------------------- */

            if (method === "OPTIONS") {

                return new Response(
                    null,
                    {
                        status: 204,
                        headers: {
                            "Access-Control-Allow-Origin": "*",
                            "Access-Control-Allow-Methods":
                                "GET,POST,PUT,DELETE,OPTIONS",
                            "Access-Control-Allow-Headers":
                                "Content-Type, Authorization"
                        }
                    }
                );

            }


            /* -----------------------------------------
               ROOT
            ----------------------------------------- */

            if (
                method === "GET" &&
                p === "/"
            ) {

                return J({
                    success: true,
                    game: GAME_NAME,
                    service: SERVICE_NAME,
                    status: "online"
                });

            }


            /*            /* =================================================
               HEALTH
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/health"
            ) {

                const response =
                    await HEALTH(env);

                Object.entries(cors)
                    .forEach(
                        ([key, value]) =>
                            response.headers.set(
                                key,
                                value
                            )
                    );

                return response;
            }


            /* =================================================
               TEST BINDINGS
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/test-bindings"
            ) {

                const response =
                    await TEST_BINDINGS(env);

                Object.entries(cors)
                    .forEach(
                        ([key, value]) =>
                            response.headers.set(
                                key,
                                value
                            )
                    );

                return response;
            }


            /* =================================================
               INIT
            ================================================= */

            if (
                method === "POST" &&
                p === "/api/init"
            ) {

                return INIT(env);
            }


            /* =================================================
               AUTH START
            ================================================= */

            if (
                method === "POST" &&
                p === "/api/auth/start"
            ) {

                return AUTH_START(
                    request,
                    env
                );
            }


            /* =================================================
               AUTH VERIFY
            ================================================= */

            if (
                method === "POST" &&
                p === "/api/auth/verify"
            ) {

                return AUTH_VERIFY(
                    request,
                    env
                );
            }


            /* =================================================
               AUTH STATUS
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/auth/status"
            ) {

                return AUTH_STATUS(
                    request,
                    env
                );
            }


            /* =================================================
               TELEGRAM WEBHOOK
            ================================================= */

            if (
                method === "POST" &&
                p === "/api/telegram/webhook"
            ) {

                if (
                    typeof adminTelegramWebhook ===
                    "function"
                ) {

                    return adminTelegramWebhook(
                        request,
                        env
                    );
                }

                return W(
                    "Telegram webhook handler is not available",
                    500
                );
            }


            /* =================================================
               ADMIN TELEGRAM WEBHOOK
            ================================================= */

            if (
                method === "POST" &&
                p === "/api/admin/telegram/webhook"
            ) {

                if (
                    typeof adminTelegramWebhook ===
                    "function"
                ) {

                    return adminTelegramWebhook(
                        request,
                        env
                    );
                }

                return W(
                    "Admin Telegram webhook handler is not available",
                    500
                );
            }


            /* =================================================
               ADMIN MODULE
            ================================================= */

            if (
                p === "/api/admin" ||
                p.startsWith("/api/admin/")
            ) {

                return admin(
                    request,
                    env
                );
            }


            /* =================================================
               ECONOMY MODULE
            ================================================= */

            if (
                p === "/api/economy" ||
                p.startsWith("/api/economy/")
            ) {

                return economy(
                    request,
                    env
                );
            }


            /* =================================================
               GAME ARMY
               → ECONOMY MODULE
            ================================================= */

            if (
                p === "/api/game/army"
            ) {

                return economy(
                    request,
                    env
                );
            }


            /* =================================================
               MESSENGER MODULE
            ================================================= */

            if (
                p === "/api/messenger" ||
                p.startsWith("/api/messenger/") ||

                p === "/api/chat" ||
                p.startsWith("/api/chat/") ||

                p === "/api/public-chat" ||
                p.startsWith("/api/public-chat/") ||

                p === "/api/private-chat" ||
                p.startsWith("/api/private-chat/")
            ) {

                return handleMessenger(
                    request,
                    env
                );
            }


            /* =================================================
               COUNTRIES
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/countries"
            ) {

                return COUNTRIES(env);
            }


            /* =================================================
               PLAYER ME
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/player/me"
            ) {

                return PLAYER_ME(
                    request,
                    env
                );
            }


            /* =================================================
               PLAYER SELECT COUNTRY
            ================================================= */

            if (
                method === "POST" &&
                p === "/api/player/select-country"
            ) {

                return PLAYER_SELECT_COUNTRY(
                    request,
                    env
                );
            }


            /* =================================================
               GAME STATE
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/game/state"
            ) {

                return GAME_STATE(
                    request,
                    env
                );
            }


            /* =================================================
               GAME BUILDINGS
            ================================================= */

            if (
                p === "/api/game/buildings"
            ) {

                return SIMPLE_GAME_ROUTE(
                    request,
                    env,
                    "buildings"
                );
            }


            /* =================================================
               GAME EQUIPMENT
            ================================================= */

            if (
                p === "/api/game/equipment"
            ) {

                return SIMPLE_GAME_ROUTE(
                    request,
                    env,
                    "equipment"
                );
            }


            /* =================================================
               GAME TECHNOLOGY
            ================================================= */

            if (
                p === "/api/game/technology"
            ) {

                return SIMPLE_GAME_ROUTE(
                    request,
                    env,
                    "technology"
                );
            }


            /* =================================================
               GAME MEDICAL
            ================================================= */

            if (
                p === "/api/game/medical"
            ) {

                return SIMPLE_GAME_ROUTE(
                    request,
                    env,
                    "medical"
                );
            }


            /* =================================================
               NEWS
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/news"
            ) {

                return NEWS(env);
            }


            /* =================================================
               MISSIONS
            ================================================= */

            if (
                method === "GET" &&
                p === "/api/missions"
            ) {

                return MISSIONS(env);
            }


            /* =================================================
               API 404
            ================================================= */

            return W(
                "API endpoint not found",
                404,
                {
                    path: p,
                    method: method
                }
            );


        } catch (error) {

            console.error(
                "Titan Online Worker Error:",
                error
            );

            return W(
                "Internal server error",
                500,
                {
                    message:
                        error?.message ||
                        String(error)
                }
            );
        }
    }
};
