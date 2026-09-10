// ============================================
// DELTA WORLD WAR
// equipment.js
// Military Equipment API
// ============================================


// ============================================
// JSON RESPONSE
// ============================================

function J(data, status = 200) {

    return new Response(
        JSON.stringify(data),
        {
            status,
            headers: {
                "Content-Type": "application/json; charset=utf-8"
            }
        }
    );

}


// ============================================
// READ JSON
// ============================================

async function readJson(request) {

    try {

        return await request.json();

    } catch (e) {

        return {};

    }

}


// ============================================
// GET BEARER TOKEN
// ============================================

function getToken(request) {

    const header =
        request.headers.get("Authorization");

    if (!header) {
        return null;
    }

    if (!header.startsWith("Bearer ")) {
        return null;
    }

    return header.substring(7).trim();

}


// ============================================
// GET PLAYER FROM SESSION
// ============================================

async function getPlayer(request, env) {

    const token = getToken(request);

    if (!token) {
        return null;
    }

    const result =
        await env.DB.prepare(`
            SELECT
                p.id,
                p.username,
                p.country_id,
                ps.token
            FROM player_sessions ps
            JOIN players p
                ON p.id = ps.player_id
            WHERE ps.token = ?
            LIMIT 1
        `)
        .bind(token)
        .first();

    return result || null;

}


// ============================================
// GET EQUIPMENT
// ============================================

async function getEquipment(env, equipmentId) {

    return await env.DB.prepare(`
        SELECT
            id,
            category_id,
            name,
            description,
            damage,
            defense,
            accuracy,
            range_value,
            recon,
            mobility,
            tech_level,
            price,
            stock,
            active
        FROM tw_store_items
        WHERE id = ?
          AND active = 1
        LIMIT 1
    `)
    .bind(equipmentId)
    .first();

}


// ============================================
// LIST ALL ACTIVE EQUIPMENT
// GET /api/equipment
// ============================================

async function listEquipment(request, env) {

    const result =
        await env.DB.prepare(`
            SELECT
                id,
                category_id,
                name,
                description,
                damage,
                defense,
                accuracy,
                range_value,
                recon,
                mobility,
                tech_level,
                price,
                stock,
                active
            FROM tw_store_items
            WHERE active = 1
            ORDER BY id ASC
        `)
        .all();

    return J({
        success: true,
        total: result.results.length,
        equipment: result.results
    });

}


// ============================================
// MY EQUIPMENT
// GET /api/equipment/my
// ============================================

async function myEquipment(request, env) {

    const player =
        await getPlayer(request, env);

    if (!player) {

        return J({
            success: false,
            error: "unauthorized"
        }, 401);

    }


    const result =
        await env.DB.prepare(`
            SELECT

                e.id,

                e.category_id,

                e.name,

                e.description,

                e.damage,

                e.defense,

                e.accuracy,

                e.range_value,

                e.recon,

                e.mobility,

                e.tech_level,

                e.price,

                e.stock,

                COALESCE(i.amount, 0) AS amount

            FROM tw_store_items e

            LEFT JOIN tw_inventory i
                ON i.item_id = e.id
                AND i.player_id = ?

            WHERE e.active = 1

            ORDER BY e.id ASC
        `)
        .bind(player.id)
        .all();


    return J({

        success: true,

        player_id: player.id,

        username: player.username,

        total: result.results.length,

        equipment: result.results

    });

}


// ============================================
// GET SINGLE EQUIPMENT
// GET /api/equipment/:id
// ============================================

async function equipmentDetails(request, env, equipmentId) {

    const player =
        await getPlayer(request, env);

    if (!player) {

        return J({
            success: false,
            error: "unauthorized"
        }, 401);

    }


    const equipment =
        await getEquipment(
            env,
            equipmentId
        );


    if (!equipment) {

        return J({
            success: false,
            error: "equipment_not_found"
        }, 404);

    }


    const inventory =
        await env.DB.prepare(`
            SELECT
                amount
            FROM tw_inventory
            WHERE player_id = ?
              AND item_id = ?
            LIMIT 1
        `)
        .bind(
            player.id,
            equipment.id
        )
        .first();


    return J({

        success: true,

        equipment: {

            ...equipment,

            amount:
                inventory
                    ? Number(inventory.amount || 0)
                    : 0

        }

    });

}


// ============================================
// USE EQUIPMENT
// POST /api/equipment/use
//
// Body:
//
// {
//     "item_id": 101,
//     "amount": 1
// }
//
// This endpoint safely removes equipment
// from the player's inventory.
//
// Later war.js can use the same logic.
// ============================================

async function useEquipment(request, env) {

    const player =
        await getPlayer(request, env);

    if (!player) {

        return J({
            success: false,
            error: "unauthorized"
        }, 401);

    }


    const body =
        await readJson(request);


    const itemId =
        Number(body.item_id || 0);


    const amount =
        Number(body.amount || 1);


    if (!Number.isInteger(itemId) || itemId <= 0) {

        return J({
            success: false,
            error: "invalid_item_id"
        }, 400);

    }


    if (!Number.isInteger(amount) || amount <= 0) {

        return J({
            success: false,
            error: "invalid_amount"
        }, 400);

    }


    const equipment =
        await getEquipment(
            env,
            itemId
        );


    if (!equipment) {

        return J({
            success: false,
            error: "equipment_not_found"
        }, 404);

    }


    const inventory =
        await env.DB.prepare(`
            SELECT
                id,
                amount
            FROM tw_inventory
            WHERE player_id = ?
              AND item_id = ?
            LIMIT 1
        `)
        .bind(
            player.id,
            itemId
        )
        .first();


    const currentAmount =
        inventory
            ? Number(inventory.amount || 0)
            : 0;


    if (currentAmount < amount) {

        return J({

            success: false,

            error: "insufficient_equipment",

            message:
                "موجودی این تجهیزات کافی نیست.",

            item_id: itemId,

            requested: amount,

            available: currentAmount

        }, 400);

    }


    const newAmount =
        currentAmount - amount;


    if (inventory) {

        await env.DB.prepare(`
            UPDATE tw_inventory
            SET amount = ?
            WHERE id = ?
        `)
        .bind(
            newAmount,
            inventory.id
        )
        .run();

    } else {

        return J({

            success: false,

            error: "inventory_not_found"

        }, 404);

    }


    return J({

        success: true,

        message:
            "تجهیزات با موفقیت مصرف شد.",

        equipment: {

            id: equipment.id,

            name: equipment.name,

            category_id:
                equipment.category_id,

            damage:
                equipment.damage,

            defense:
                equipment.defense,

            accuracy:
                equipment.accuracy,

            range_value:
                equipment.range_value,

            recon:
                equipment.recon,

            mobility:
                equipment.mobility,

            tech_level:
                equipment.tech_level

        },

        used_amount: amount,

        remaining_amount: newAmount

    });

}


// ============================================
// CHECK EQUIPMENT
// POST /api/equipment/check
//
// Used by Android before starting a battle.
// Does NOT consume anything.
// ============================================

async function checkEquipment(request, env) {

    const player =
        await getPlayer(request, env);

    if (!player) {

        return J({
            success: false,
            error: "unauthorized"
        }, 401);

    }


    const body =
        await readJson(request);


    const itemId =
        Number(body.item_id || 0);


    const amount =
        Number(body.amount || 1);


    if (!Number.isInteger(itemId) || itemId <= 0) {

        return J({
            success: false,
            error: "invalid_item_id"
        }, 400);

    }


    if (!Number.isInteger(amount) || amount <= 0) {

        return J({
            success: false,
            error: "invalid_amount"
        }, 400);

    }


    const equipment =
        await getEquipment(
            env,
            itemId
        );


    if (!equipment) {

        return J({
            success: false,
            error: "equipment_not_found"
        }, 404);

    }


    const inventory =
        await env.DB.prepare(`
            SELECT
                amount
            FROM tw_inventory
            WHERE player_id = ?
              AND item_id = ?
            LIMIT 1
        `)
        .bind(
            player.id,
            itemId
        )
        .first();


    const available =
        inventory
            ? Number(inventory.amount || 0)
            : 0;


    return J({

        success: true,

        available:
            available >= amount,

        item_id:
            itemId,

        requested:
            amount,

        amount:
            available,

        equipment: {

            id: equipment.id,

            name: equipment.name,

            damage:
                equipment.damage,

            defense:
                equipment.defense,

            accuracy:
                equipment.accuracy,

            range_value:
                equipment.range_value,

            recon:
                equipment.recon,

            mobility:
                equipment.mobility,

            tech_level:
                equipment.tech_level

        }

    });

}


// ============================================
// MAIN EQUIPMENT ROUTER
// ============================================

export async function equipment(request, env) {

    try {

        const url =
            new URL(request.url);

        const path =
            url.pathname;

        const method =
            request.method;


        // ====================================
        // GET ALL EQUIPMENT
        // ====================================

        if (
            method === "GET" &&
            path === "/api/equipment"
        ) {

            return await listEquipment(
                request,
                env
            );

        }


        // ====================================
        // GET MY EQUIPMENT
        // ====================================

        if (
            method === "GET" &&
            path === "/api/equipment/my"
        ) {

            return await myEquipment(
                request,
                env
            );

        }


        // ====================================
        // GET SINGLE EQUIPMENT
        // /api/equipment/101
        // ====================================

        const detailsMatch =
            path.match(
                /^\/api\/equipment\/(\d+)$/
            );


        if (
            method === "GET" &&
            detailsMatch
        ) {

            const equipmentId =
                Number(detailsMatch[1]);


            return await equipmentDetails(
                request,
                env,
                equipmentId
            );

        }


        // ====================================
        // CHECK EQUIPMENT
        // ====================================

        if (
            method === "POST" &&
            path === "/api/equipment/check"
        ) {

            return await checkEquipment(
                request,
                env
            );

        }


        // ====================================
        // USE EQUIPMENT
        // ====================================

        if (
            method === "POST" &&
            path === "/api/equipment/use"
        ) {

            return await useEquipment(
                request,
                env
            );

        }


        // ====================================
        // NOT FOUND
        // ====================================

        return J({

            success: false,

            error:
                "equipment_endpoint_not_found"

        }, 404);


    } catch (e) {

        console.log(
            "EQUIPMENT API ERROR",
            String(e)
        );


        return J({

            success: false,

            error:
                String(e)

        }, 500);

    }

}
