const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
function room()
{
    const ctx = vm.createContext({});
    for (const file of ["arena.js", "room.js"])
    {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets", file), "utf8"), ctx);
    }
    return ctx;
}

test("Guests and later arrivals follow the admin's identified setup control", () =>
{
    const r = room();
    const send = (id, message) => r.command(id, false, JSON.stringify(message));
    const read = full => JSON.parse(r.snapshot(full)).setupFocus;
    r.enterRoom(1, "host", "Luna");
    send(1, {type: "page", page: 4});
    send(1, {type: "setupFocus", page: 4, target: "drawer-pickups", expanded: true});
    r.enterRoom(2, "guest", "Robin");
    assert.deepEqual(read(true), {target: "drawer-pickups", revision: 1, expanded: true});
    send(2, {type: "setupFocus", page: 4, target: "loot-weight4"});
    send(1, {type: "setupFocus", page: 1, target: "layout-0"});
    assert.equal(read(false).revision, 1);
    send(1, {type: "settings", page: 4, target: "field-weight9", changes: {weight9: 37}});
    assert.deepEqual(read(false), {target: "field-weight9", revision: 2});
    send(1, {type: "settings", page: 4, target: "field-weight9", changes: {weight9: 38}});
    assert.equal(read(true).revision, 3);
    send(1, {type: "page", page: 0});
    assert.equal(read(false), undefined);
    send(1, {type: "color", color: 11});
    assert.equal(read(false), undefined);
    send(1, {type: "start"});
    send(1, {type: "setupFocus", page: 0, target: "team-mode"});
    assert.equal(read(true), undefined);
});

test("Every terrain accepts narrow, tall and square maps with sixteen unique spawns", () =>
{
    const r = room();
    for (const environment of r.environments)
    {
        for (const [width, height] of [[9, 9], [51, 10], [10, 51], [19, 19]])
        {
            const config = r.settings({environment, width, height, seats: 16, density: 100});
            const g = r.makeArena(config, Array.from({length: 16}, (_, i) => i));
            assert.equal(g.cells.length, width * height);
            assert.equal(new Set(g.players.map(p => p.x + "," + p.y)).size, 16);
            for (const p of g.players)
            {
                assert.equal(g.cells[r.indexOfActor(g, p)], 0);
                assert.ok(r.directions.slice(1).filter(d => r.canEnter(g, p, p.x + d[0], p.y + d[1])).length >= 2);
            }
        }
    }
});

test("Timed solo rounds reserve coins for overtime while untimed rounds and battle rooms keep their starting coins", () =>
{
    const r = room();
    const coin = r.monsterTypes.findIndex(species => species.key === "coins");
    const setup = {seats: 1, coins: 3, balloons: 1, ghosts: 0, density: 0};
    const defaults = r.settings(setup);
    assert.equal(defaults.soloTime, 240);
    assert.equal(defaults.soloCoins, 4);
    for (const [changes, startingCoins, deadline] of [
        [{}, 0, 240], [{soloTime: 0}, 3, 0], [{seats: 2}, 3, 0],
        [{balloons: 0}, 0, 0], [{soloCoins: 0}, 0, 240]
    ])
    {
        const config = r.settings({...setup, ...changes});
        r.game = r.makeArena(config, [0], 105);
        assert.equal(r.game.monsters.filter(m => m.type === coin).length, startingCoins);
        assert.equal(r.game.soloDeadline, deadline);
        for (const full of [true, false])
        {
            assert.equal(JSON.parse(r.snapshot(full)).soloDeadline, deadline || undefined);
        }
        if (changes.balloons === 0 || changes.soloCoins === 0)
        {
            r.game.time = 240;
            r.advance(r.game, 1 / 30);
            assert.equal(r.game.monsters.filter(m => m.type === coin).length, 0);
            assert.equal(r.game.result, "");
        }
    }
});

test("A solo wave spawns once when the clock expires and must be cleared with the other enemies", () =>
{
    const r = room();
    const coin = r.monsterTypes.findIndex(species => species.key === "coins");
    const config = r.settings({seats: 1, soloTime: 2, soloCoins: 6, balloons: 2, ghosts: 0, density: 0});
    const g = r.makeArena(config, [0], 201);
    g.monsters.pop();
    g.time = 2 - 2 / 30;
    r.advance(g, 1 / 30);
    assert.equal(g.monsters.length, 1);
    r.advance(g, 1 / 30);
    const coins = g.monsters.filter(m => m.type === coin);
    assert.equal(coins.length, 6);
    assert.equal(new Set(coins.map(m => m.id)).size, 6);
    assert.ok(coins.every(m => m.id >= 2 && m.flying && m.alive));
    assert.ok(g.players[0].alive);
    r.advance(g, 1 / 30);
    assert.equal(g.monsters.length, 7);
    g.monsters[0].alive = false;
    r.advance(g, 1 / 30);
    assert.equal(g.result, "");
    coins.forEach(m =>
    {
        m.alive = false;
    });
    r.advance(g, 1 / 30);
    assert.equal(g.result, "Arena cleared");
    const won = r.makeArena(config, [0], 202);
    won.time = 2;
    won.monsters.forEach(m =>
    {
        m.alive = false;
    });
    r.advance(won, 1 / 30);
    assert.equal(won.monsters.length, 2);
    assert.equal(won.result, "Arena cleared");
});

test("Overtime coins use only distinct safe floor tiles on a crowded small board", () =>
{
    const r = room();
    const config = r.settings({width: 9, height: 9, seats: 1, soloCoins: 32, balloons: 1, ghosts: 0, density: 0});
    const g = r.makeArena(config, [0], 102);
    const tile = (x, y) => y * config.width + x;
    g.cells.fill(1);
    for (const [x, y] of [[1, 1], [3, 2], [5, 1], [6, 1], [6, 2], [1, 5], [1, 6], [1, 7], [7, 6], [7, 7]])
    {
        g.cells[tile(x, y)] = 0;
    }
    g.fire[tile(5, 1)] = {until: 2};
    g.bombs = [{i: tile(6, 1), from: tile(6, 2), nextRoll: 1}];
    g.items[tile(1, 5)] = 0;
    Object.assign(g.monsters[0], {x: 1, y: 6.1, fromX: 1, fromY: 6, destX: 1, destY: 7, progress: 0.1});
    r.spawnOvertimeCoins(g);
    const positions = g.monsters.slice(1).map(m => r.indexOfActor(g, m));
    assert.deepEqual(Array.from(positions).sort(), [tile(7, 6), tile(7, 7)].sort());
});

test("The last reserved seat expiring gives waiting spectators a fresh setup", () =>
{
    const r = room();
    r.config = r.settings({seats: 1, balloons: 0, ghosts: 0});
    r.enterRoom(1, "host", "Host");
    r.startRound();
    r.enterRoom(2, "viewer", "Viewer");
    r.leaveRoom(1);
    r.clock = 89;
    r.tick();
    assert.equal(r.members[1].seat, -1);
    r.clock = 91;
    r.tick();
    assert.equal(r.phase, "Lobby");
    assert.equal(r.setupPage, 0);
    assert.equal(r.adminKey, "viewer");
    assert.equal(r.members[0].seat, 0);
    assert.equal(r.game.match, null);
});

test("The room owns settings, colors, capacity, spectators and reconnects", () =>
{
    const r = room();
    const send = (id, owner, body) => r.command(id, owner, JSON.stringify(body));
    send(0, true, {type: "settings", config: {seats: 16}});
    for (let i = 1; i <= 17; i++)
    {
        r.enterRoom(i, "browser" + i);
    }
    assert.equal(r.activeSeats().length, 16);
    assert.equal(r.members[16].seat, -1);
    assert.equal(new Set(r.members.slice(0,16).map(m => m.color)).size, 16);
    send(1, false, {type: "color", color: 1});
    assert.equal(r.members[0].color, 0);
    send(2, false, {type: "start"});
    assert.equal(r.phase, "Lobby");
    send(1, true, {type: "start"});
    assert.equal(r.phase, "Countdown");
    for (let i = 0; i < 60; i++)
    {
        r.tick();
    }
    r.enterRoom(18, "late");
    assert.equal(r.members[17].seat, -1);
    r.leaveRoom(1);
    r.enterRoom(19, "browser1");
    assert.equal(r.members.find(m => m.id === 19).seat, 0);
    assert.equal(r.game.players.length, 16);
});

test("Old icon nickname commands leave the room and player names alone", () =>
{
    const r = room();
    r.enterRoom(1, "first", "Alex");
    r.enterRoom(2, "second", "Robin");
    const before = r.snapshot(true);
    r.publish();
    for (const [group, key] of [["monsters", "bats"], ["items", 8], ["arenas", "Classic"], ["suits", 0]])
    {
        for (const id of [1, 2])
        {
            r.command(id, false, JSON.stringify({type: "label", group, key, text: "Unused"}));
        }
    }
    assert.equal(r.publish(), "");
    assert.equal(r.snapshot(true), before);
    const lobby = JSON.parse(before);
    assert.equal(Object.hasOwn(lobby, "labels"), false);
    assert.equal(Object.hasOwn(r.status(), "arenaName"), false);
    assert.deepEqual(lobby.members.map(member => member[4]), ["Alex", "Robin"]);
    r.command(2, false, JSON.stringify({type: "color", color: 12}));
    assert.equal(JSON.parse(r.snapshot(true)).members[1][3], 12);
});

test("Species counts select distinct original sprites and every monster spawns on open floor away from bombers", () =>
{
    const r = room();
    const catalog = JSON.parse(r.snapshot(true)).monsterTypes;
    assert.ok(catalog.length >= 19);
    assert.deepEqual(catalog.slice(0, 5).map(type => type.key), ["balloons", "ghosts", "hoppers", "bats", "spinners"]);
    const legacy = r.settings({balloons: 1, ghosts: 2});
    assert.ok(catalog.slice(2).every(type => legacy[type.key] === 0));
    const expected = catalog.map((type, index) => index % 5 + 1);
    const amounts = Object.fromEntries(catalog.map((type, index) => [type.key, expected[index]]));
    const cfg = r.settings({width: 25, height: 17, density: 100, ...amounts});
    const game = r.makeArena(cfg, [0, 1], 106);
    const counts = Array(catalog.length).fill(0);
    for (const m of game.monsters)
    {
        counts[m.type]++;
        assert.equal(game.cells[r.indexOfActor(game, m)], 0);
        assert.ok(game.players.every(p => Math.abs(p.x - m.x) + Math.abs(p.y - m.y) >= 3));
    }
    assert.deepEqual(counts, expected);
    assert.equal(new Set(game.monsters.map(m => r.indexOfActor(game, m))).size, game.monsters.length);
    assert.equal(new Set(catalog.map(type => type.frames[0].join(","))).size, catalog.length);
    for (const type of catalog)
    {
        assert.equal(r.settings({[type.key]: 150})[type.key], 32);
        assert.equal(r.settings({[type.key]: -2})[type.key], 0);
        assert.ok(type.frames.length >= 3 && type.deathFrames.length >= 2);
        const live = new Set(type.frames.map(frame => frame.join(",")));
        assert.ok(type.deathFrames.every(frame => !live.has(frame.join(","))));
        for (const [x, y, w, h] of type.frames.concat(type.deathFrames))
        {
            assert.ok(x >= 0 && x + w <= 1009 && y >= 0 && y + h <= 1047);
            assert.equal(w, 16);
            assert.equal(h, 18);
        }
    }
});

test("Only the white cloak passes pillars while flyers pass crates and all monsters stop at bombs and borders", () =>
{
    const r = room();
    const flyers = new Set(["bats", "spinners", "coins", "antennae", "redOrbs", "whiteCloaks"]);
    const roster = Object.fromEntries(Array.from(r.monsterTypes, species => [species.key, 1]));
    const cfg = r.settings({width: 19, height: 13, density: 0, ...roster});
    r.config = cfg;
    r.enterRoom(1, "player", "Jade");
    const game = r.game;
    const row = 3 * cfg.width;
    assert.equal(game.monsters.length, r.monsterTypes.length);
    game.cells[row + 3] = 2;
    game.cells[row + 4] = 1;
    game.cells[row + 5] = 0;
    game.bombs = [{i: row + 5, due: null}];
    for (const m of game.monsters)
    {
        const species = r.monsterTypes[m.type];
        const flies = flyers.has(species.key);
        const white = species.key === "whiteCloaks";
        if (white)
        {
            assert.deepEqual(Array.from(species.frames[0]), [586, 323, 16, 18]);
        }
        assert.equal(r.canEnter(game, m, 3, 3), flies, species.key);
        assert.equal(r.canEnter(game, m, 4, 3), white, species.key);
        assert.equal(r.canEnter(game, m, 5, 3), false);
        assert.equal(r.canEnter(game, m, 0, 3), false);
        assert.equal(r.canEnter(game, m, cfg.width - 1, 3), false);
        Object.assign(m, {x: 2, y: 3, destX: 2, destY: 3, progress: 1, face: 2});
        r.move(game, m, () => 2, 3 / (m.speed * r.movementScale(cfg)));
        const stop = white ? 4 : flies ? 3 : 2;
        assert.ok(Math.abs(m.x - stop) < 0.000001, species.key);
    }
    game.bombs = [];
    for (const m of game.monsters)
    {
        Object.assign(m, {x: 5, y: 3, fromX: 5, fromY: 3, destX: 5, destY: 3, progress: 1});
    }
    game.fire[row + 5] = {until: 1, shape: "horizontalFlame"};
    r.advance(game, 1 / 30);
    assert.ok(game.monsters.every(m => !m.alive));
});

test("Every monster starts with a legal first step on dense random boards", () =>
{
    const r = room();
    const roster = Object.fromEntries(Array.from(r.monsterTypes, species => [species.key, 1]));
    for (const [width, height] of [[9, 9], [13, 23]])
    {
        const config = r.settings({width, height, layout: "Random blocks", density: 100, stones: 75, ...roster});
        for (let seed = 1; seed <= 40; seed++)
        {
            const g = r.makeArena(config, [0, 1], seed);
            for (const m of g.monsters)
            {
                assert.equal(g.cells[r.indexOfActor(g, m)], 0);
                assert.ok(r.directions.slice(1).some(([dx, dy]) => r.canEnter(g, m, m.x + dx, m.y + dy)),
                    r.monsterTypes[m.type].key + " has no exit on seed " + seed);
            }
        }
    }
});

test("The default grounded monsters have a first step even in dense arenas", () =>
{
    const r = room();
    for (const density of [65, 100])
    {
        for (let seed = 1; seed <= 100; seed++)
        {
            const game = r.makeArena(r.settings({density}), [0, 1], seed);
            assert.equal(game.monsters.length, 4);
            for (const m of game.monsters)
            {
                assert.ok(r.directions.slice(1).some(([dx, dy]) => r.canEnter(game, m, m.x + dx, m.y + dy)));
            }
        }
    }
});

test("The default ghost reverses away from a dead end to follow a bomber around cover", () =>
{
    const r = room();
    const game = r.makeArena(r.settings({width: 9, height: 9, balloons: 1, ghosts: 1}), [0], 302);
    const [balloon, ghost] = game.monsters;
    game.cells.fill(1);
    for (const [x, y] of [[1, 4], [1, 5], [1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [5, 5], [5, 4], [4, 4], [3, 4]])
    {
        game.cells[y * 9 + x] = 0;
    }
    Object.assign(game.players[0], {x: 1, y: 4});
    for (const m of game.monsters)
    {
        Object.assign(m, {x: 4, y: 4, destX: 4, destY: 4, fromX: 4, fromY: 4, progress: 1, face: 3});
    }
    assert.equal(r.monsterDirection(game, balloon), 3);
    assert.equal(r.monsterDirection(game, ghost), 2);
    r.advance(game, 0.25);
    assert.ok(ghost.x - 4 > 2 * (4 - balloon.x));
    const route = new Set();
    for (let tick = 0; tick < 350 && game.players[0].alive; tick++)
    {
        r.advance(game, 1 / 30);
        route.add(Math.round(ghost.x) + "," + Math.round(ghost.y));
    }
    assert.ok(route.has("5,6") && route.has("1,5"));
    assert.equal(game.players[0].alive, false);
});

test("The purple mask walks steadily along the lane", () =>
{
    const r = room();
    const cfg = r.settings({width: 51, height: 9, density: 0, balloons: 0, ghosts: 0, masks: 1});
    const game = r.makeArena(cfg, [0], 13);
    const mask = game.monsters[0];
    const species = r.monsterTypes[mask.type];
    assert.deepEqual(Array.from(species.frames[0]), [522, 251, 16, 18]);
    assert.equal(species.speed, 4.6875);
    assert.equal(species.poseMs, 345);
    assert.ok(!species.tracks && !species.chases);
    const y = 4;
    game.cells.fill(1);
    for (let x = 1; x < cfg.width - 1; x++)
    {
        game.cells[y * cfg.width + x] = 0;
    }
    Object.assign(mask, {x: 2, y, fromX: 2, fromY: y, destX: 2, destY: y, progress: 1, face: 2});
    Object.assign(game.players[0], {x: 48, y});
    let walked = 0;
    const step = species.speed * r.movementScale(cfg) / 30;
    assert.ok(step > 0 && step * 30 < cfg.speed);
    for (let tick = 0; tick < 240; tick++)
    {
        const x = mask.x;
        r.advance(game, 1 / 30);
        const distance = Math.abs(mask.x - x);
        assert.ok(distance <= step + 0.000001);
        assert.equal(mask.y, y);
        walked += distance;
    }
    assert.ok(walked >= 230 * step);
});

test("The red pig dashes, coasts and doubles back on seeded paths", () =>
{
    const r = room();
    const cfg = r.settings({width: 31, height: 31, layout: "Random blocks", stones: 0, density: 0,
        balloons: 0, ghosts: 0, fireballs: 1, antennae: 1});
    function trace(seed)
    {
        const game = r.makeArena(cfg, [0], seed);
        const [pig, broom] = game.monsters;
        assert.deepEqual(Array.from(r.monsterTypes[pig.type].frames[0]), [394, 233, 16, 18]);
        assert.equal(r.monsterTypes[pig.type].speed, 2 * 4.25);
        assert.equal(r.monsterTypes[pig.type].dashSpeed, 17);
        assert.equal(r.monsterTypes[pig.type].poseMs, 360);
        assert.deepEqual(Array.from(r.monsterTypes[broom.type].frames[0]), [426, 287, 16, 18]);
        for (const m of game.monsters)
        {
            Object.assign(m, {x: 15, y: 15, destX: 15, destY: 15, fromX: 15, fromY: 15});
        }
        const path = [];
        const directions = new Set();
        let reversed = false;
        let previousHeading = 0;
        let restingSteps = 0;
        let sprintSteps = 0;
        let broomCruiseSteps = 0;
        const cruiseStep = r.monsterTypes[pig.type].speed * r.movementScale(cfg) / 30;
        const dashStep = r.monsterTypes[pig.type].dashSpeed * r.movementScale(cfg) / 30;
        const broomStep = r.monsterTypes[broom.type].speed * r.movementScale(cfg) / 30;
        for (let tick = 0; tick < 1800; tick++)
        {
            const x = pig.x;
            const y = pig.y;
            const bx = broom.x;
            const by = broom.y;
            r.advance(game, 1 / 30);
            const distance = Math.abs(pig.x - x) + Math.abs(pig.y - y);
            const broomDistance = Math.abs(broom.x - bx) + Math.abs(broom.y - by);
            assert.ok(broomDistance <= broomStep + 0.000001);
            if (Math.abs(broomDistance - broomStep) < 0.000001)
            {
                broomCruiseSteps++;
            }
            if (Math.abs(distance - dashStep) < 0.000001)
            {
                sprintSteps++;
            }
            if (!pig.dashing && Math.abs(distance - cruiseStep) < 0.000001)
            {
                restingSteps++;
            }
            if (pig.face !== previousHeading)
            {
                directions.add(pig.face);
                const open = pig.fromX > 1 && pig.fromX < 29 && pig.fromY > 1 && pig.fromY < 29;
                reversed ||= open && [0, 4, 3, 2, 1][pig.face] === previousHeading;
                previousHeading = pig.face;
            }
            if (tick % 15 === 0)
            {
                path.push([pig.x, pig.y, broom.x, broom.y]);
            }
        }
        assert.equal(directions.size, 4);
        assert.ok(reversed);
        assert.ok(sprintSteps > 30 && restingSteps > 30);
        assert.ok(broomCruiseSteps > 1700);
        return path;
    }
    const original = trace(506);
    assert.deepEqual(trace(506), original);
    assert.notDeepEqual(trace(507), original);
});

test("Ghosts share a bounded route search on a large map and reuse it until targets change", () =>
{
    const r = room();
    const game = r.makeArena(r.settings({width: 51, height: 51, layout: "Random blocks", stones: 0, density: 0}), [0], 9);
    const far = 48 * 51 + 48;
    r.bomberDistances(game, far);
    assert.ok(r.tracking.head <= 48);
    const first = r.tracking.head;
    for (let i = 0; i < 32; i++)
    {
        r.expandTracking(game);
        r.bomberDistances(game, far);
    }
    assert.equal(r.tracking.head, first);
    while (r.tracking.queue)
    {
        game.time += 1 / 30;
        const last = r.tracking.head;
        r.expandTracking(game);
        assert.ok(r.tracking.head > last && r.tracking.head <= last + 48);
    }
    const field = r.bomberDistances(game, far);
    assert.ok(field[far] > 0);
    game.time += 1;
    assert.equal(r.bomberDistances(game, far), field);
    game.players[0].x += 1;
    game.time += 1;
    assert.equal(r.bomberDistances(game, far), field);
    assert.notEqual(r.tracking.distances, field);
    assert.equal(r.tracking.distances[r.indexOfActor(game, game.players[0])], 0);
});

test("The pig sprints after a living bomber through a winding lane", () =>
{
    const r = room();
    const cfg = r.settings({width: 9, height: 9, balloons: 0, ghosts: 0, fireballs: 1});
    const game = r.makeArena(cfg, [0, 1], 24);
    const [pig] = game.monsters;
    game.cells.fill(1);
    for (const [x, y] of [[3, 2], [4, 2], [5, 2], [5, 3], [5, 4], [4, 4], [3, 4], [2, 4]])
    {
        game.cells[y * 9 + x] = 0;
    }
    Object.assign(pig, {x: 4, y: 2, destX: 4, destY: 2, fromX: 4, fromY: 2, face: 3});
    Object.assign(game.players[0], {x: 3, y: 2, alive: false});
    Object.assign(game.players[1], {x: 2, y: 4});
    r.advance(game, 1 / 30);
    assert.equal(pig.face, 2);
    assert.ok(pig.speed * r.movementScale(cfg) > cfg.speed);
    let turned = false;
    for (let tick = 0; tick < 48 && game.players[1].alive; tick++)
    {
        r.advance(game, 1 / 30);
        turned ||= pig.x === 5 && pig.y > 3;
        assert.equal(game.cells[r.indexOfActor(game, pig)], 0);
    }
    assert.equal(turned, true);
    assert.equal(game.players[1].alive, false);
});

test("Flying coins alternate pursuit and free flight through crates and yield to pillars and bombs", () =>
{
    const r = room();
    const cfg = r.settings({width: 11, height: 9, balloons: 0, ghosts: 0, coins: 1});
    const game = r.makeArena(cfg, [0, 1], 107);
    const [coin] = game.monsters;
    assert.deepEqual(Array.from(r.monsterTypes[coin.type].frames[0]), [506, 215, 16, 18]);
    assert.ok(coin.speed * r.movementScale(cfg) > cfg.speed * 0.75);
    assert.ok(coin.speed * r.movementScale(cfg) < cfg.speed);
    const row = 4 * cfg.width;
    game.cells[row + 4] = 2;
    game.cells[row + 5] = 2;
    Object.assign(coin, {x: 3, y: 4, destX: 3, destY: 4, fromX: 3, fromY: 4, face: 2});
    Object.assign(game.players[0], {x: 2, y: 4, alive: false});
    Object.assign(game.players[1], {x: 7, y: 4});
    const choices = [];
    for (let choice = 0; choice < 40; choice++)
    {
        const dir = r.monsterDirection(game, coin);
        if (coin.hunting)
        {
            assert.equal(dir, 2);
        }
        choices.push(coin.hunting ? "H" : dir === 2 ? "S" : "W");
    }
    assert.match(choices.join(""), /HH/);
    assert.match(choices.join(""), /W/);
    coin.hunting = true;
    coin.huntSteps = 3;
    r.move(game, coin, r.monsterDirection, 2 / (coin.speed * r.movementScale(cfg)));
    assert.equal(coin.x, 5);
    game.cells[row + 6] = 1;
    assert.equal(r.canEnter(game, coin, 6, 4), false);
    game.cells[row + 6] = 0;
    const bomb = {i: row + 6, from: row + 7, nextRoll: 1};
    game.bombs.push(bomb);
    assert.equal(r.canEnter(game, coin, 6, 4), false);
    assert.equal(r.canEnter(game, coin, 7, 4), false);
    assert.equal(r.canEnter(game, coin, 0, 4), false);
    assert.equal(r.canEnter(game, coin, 5, cfg.height - 1), false);
});

test("A flying broom stops at pillars, crosses crates, and turns back from a kicked bomb", () =>
{
    const r = room();
    const cfg = r.settings({width: 15, height: 11, pace: 100, density: 0, balloons: 0, ghosts: 0, fireballs: 1, antennae: 1});
    const game = r.makeArena(cfg, [0], 15);
    const [pig, broom] = game.monsters;
    const row = 3 * cfg.width;
    game.cells[row + 3] = 1;
    game.cells[row + 4] = 2;
    assert.ok(r.monsterTypes.find(type => type.key === "fireballs").speed >= 2 * broom.speed);
    for (const m of [pig, broom])
    {
        Object.assign(m, {x: 2, y: 3, fromX: 2, fromY: 3, destX: 2, destY: 3, progress: 1});
        assert.equal(r.canEnter(game, m, 0, 3), false);
        assert.equal(r.canEnter(game, m, 3, 3), false);
        assert.equal(r.canEnter(game, m, 4, 3), m === broom);
    }
    game.cells[row + 3] = 0;
    const bomb = {i: row + 6, due: null};
    game.bombs.push(bomb);
    r.move(game, broom, () => 2, 2.5 / broom.speed);
    assert.equal(broom.x, 4.5);
    assert.equal(broom.destX, 5);
    assert.ok(r.rollBomb(game, bomb, 3));
    assert.equal(broom.x, 4.5);
    assert.equal(broom.destX, 4);
    assert.equal(r.canEnter(game, broom, 5, 3), false);
    assert.equal(r.canEnter(game, broom, 6, 3), false);
    r.move(game, broom, () => 2, 2 / broom.speed);
    assert.equal(broom.x, 4);
    game.time = bomb.nextRoll;
    assert.equal(r.canEnter(game, broom, 6, 3), true);
    assert.equal(r.canEnter(game, broom, 5, 3), false);
});

test("Ground trackers and flying hunters lose a cloaked bomber immediately and reacquire them at expiry", () =>
{
    const r = room();
    const cfg = r.settings({width: 51, height: 51, layout: "Random blocks", density: 0, stones: 0,
        balloons: 0, ghosts: 0, fireballs: 1, coins: 1});
    const game = r.makeArena(cfg, [0, 1], 35);
    const [coin, pig] = game.monsters;
    const [near, far] = game.players;
    Object.assign(near, {x: 4, y: 5});
    Object.assign(far, {x: 9, y: 5});
    for (const m of game.monsters)
    {
        Object.assign(m, {x: 5, y: 5, destX: 5, destY: 5, fromX: 5, fromY: 5, face: 3});
    }
    coin.hunting = true;
    coin.huntSteps = 10;
    assert.equal(r.monsterDirection(game, pig), 3);
    assert.equal(r.monsterDirection(game, coin), 3);
    assert.ok(r.tracking.queue);
    const first = r.tracking.distances;
    near.cloakUntil = game.time + 3;
    assert.equal(r.monsterDirection(game, pig), 2);
    assert.equal(r.monsterDirection(game, coin), 2);
    assert.notEqual(r.tracking.distances, first);
    assert.equal(r.tracking.prior, null);
    far.cloakUntil = near.cloakUntil + 1;
    r.monsterDirection(game, pig);
    assert.equal(r.tracking.targets.length, 0);
    game.time = near.cloakUntil;
    assert.equal(r.monsterDirection(game, pig), 3);
    assert.equal(r.monsterDirection(game, coin), 3);
    assert.equal(r.tracking.targets.length, 1);
});

test("Only a living detonator owner can trigger remote bombs, and flames still cause chain reactions", () =>
{
    const r = room();
    r.config = r.settings({seats: 2, balloons: 0, ghosts: 0, density: 0, capacity: 4, range: 1, fuse: 500});
    r.enterRoom(11, "first", "Alex");
    r.enterRoom(22, "second", "Robin");
    r.phase = "Playing";
    r.enterRoom(33, "watch", "Viewer");
    const game = r.game;
    const [first, second] = game.players;
    function command(id, type)
    {
        r.command(id, false, JSON.stringify({type}));
    }
    function collect(player)
    {
        const cell = r.indexOfActor(game, player);
        game.items[cell] = 8;
        r.pickup(game, player, cell);
    }
    command(11, "bomb");
    command(11, "detonate");
    assert.equal(game.bombs[0].due, 0.5);
    collect(first);
    assert.equal(JSON.parse(r.snapshot(true)).players[0][20], true);
    assert.equal(game.bombs[0].due, 0.5);
    game.time = 1;
    r.explode(game);
    assert.equal(game.bombs.length, 0);
    first.x = 5;
    command(11, "bomb");
    first.x = 11;
    command(11, "bomb");
    collect(second);
    second.x = 6;
    second.y = 1;
    command(22, "bomb");
    second.x = 15;
    command(22, "bomb");
    command(33, "detonate");
    first.alive = false;
    command(11, "detonate");
    assert.ok(game.bombs.every(bomb => bomb.due === null));
    game.time = 10;
    r.explode(game);
    assert.equal(game.bombs.length, 4);
    first.alive = true;
    command(11, "detonate");
    r.explode(game);
    assert.equal(game.bombs.length, 2);
    assert.equal(game.bombs[0].i, game.config.width + 6);
    assert.equal(game.bombs[0].due, 10 + r.chainDelay);
    game.time += r.chainDelay;
    r.explode(game);
    assert.equal(game.bombs.length, 1);
    assert.equal(game.bombs[0].owner, second.id);
    assert.equal(game.bombs[0].i, game.config.width + 15);
    assert.equal(game.bombs[0].due, null);
});

test("Power Bomb is a rare default pickup and Full Fire only enters the pool when enabled", () =>
{
    const r = room();
    const legacy = r.settings({weight0: 3, weight1: 0});
    assert.equal(legacy.weight0, 3);
    assert.equal(legacy.weight1, 0);
    assert.equal(legacy.weight10, 1);
    assert.equal(legacy.weight11, 0);
    for (const key of [10, 11])
    {
        const weights = Object.fromEntries(r.itemNames.map((_, i) => ["weight" + i, Number(i === key)]));
        for (const layout of ["Even grid", "Center cache"])
        {
            const cfg = r.settings({...weights, layout, density: 100, drops: 100});
            const g = r.makeArena(cfg, [0, 1], 31);
            const items = Object.values(g.items);
            assert.ok(items.length);
            assert.ok(items.every(i => i === key));
            r.config = cfg;
            r.game = g;
            const snapshot = JSON.parse(r.snapshot(true));
            assert.equal(Object.keys(snapshot.items).length, layout === "Center cache" ? items.length : 0);
        }
    }
});

test("One powered bomb per owner can be kicked, chained and rearmed after its blast", () =>
{
    const r = room();
    const cfg = r.settings({range: 3, capacity: 3, density: 0, width: 19, height: 19, ghosts: 0, balloons: 0});
    const g = r.makeArena(cfg, [0, 1], 4);
    r.game = g;
    r.config = cfg;
    const [owner, other] = g.players;
    const row = 5 * cfg.width;
    Object.assign(owner, {x: 5, y: 5, detonator: true});
    Object.assign(other, {x: 1, y: 5, range: 12, detonator: true});
    const state = () => JSON.parse(r.snapshot(false));
    assert.equal(state().players[0][26], undefined);
    g.items[row + 5] = 10;
    r.pickup(g, owner, row + 5);
    r.pickup(g, other, row + 5);
    assert.equal(state().players[0][26], 1);
    assert.equal(state().players[1][26], undefined);

    r.plant(g, owner);
    const powered = g.bombs[0];
    assert.equal(powered.range, 1000);
    assert.equal(powered.due, null);
    assert.deepEqual(state().poweredBombs, [row + 5]);
    g.items[row + 5] = 10;
    r.pickup(g, owner, row + 5);
    r.plant(g, owner);
    assert.equal(g.bombs.length, 1);
    owner.y = 3;
    r.plant(g, owner);
    assert.equal(g.bombs[1].range, 3);
    assert.equal(state().players[0][26], 0);
    assert.ok(r.rollBomb(g, powered, 2));
    g.time = powered.nextRoll;
    assert.ok(r.rollBomb(g, powered, 2));
    assert.deepEqual(state().poweredBombs, [row + 7]);

    g.cells[row + 10] = 2;
    g.cells[12 * cfg.width + 7] = 1;
    r.plant(g, other);
    r.armOwnedBombs(g, other.id, 0);
    r.explode(g);
    assert.equal(powered.due, g.time + r.chainDelay);
    assert.equal(state().players[0][26], 0);
    g.time = powered.due;
    r.explode(g);
    assert.equal(state().players[0][26], 1);
    assert.equal(state().poweredBombs, undefined);
    assert.ok(g.fire[row + 9]);
    assert.equal(g.cells[row + 10], 0);
    assert.equal(g.fire[row + 11], undefined);
    assert.ok(g.fire[11 * cfg.width + 7]);
    assert.equal(g.fire[12 * cfg.width + 7], undefined);
    assert.equal(g.fire[13 * cfg.width + 7], undefined);
    owner.x = 9;
    r.plant(g, owner);
    assert.deepEqual(state().poweredBombs, [3 * cfg.width + 9]);
});

test("A round restored with a planted Power Bomb rearms its original owner's next bomb", () =>
{
    const r = room();
    const g = r.makeArena(r.settings({seats: 8, density: 0}), [3, 6], 102);
    const p = g.players[1];
    const i = r.indexOfActor(g, p);
    g.items[i] = 10;
    r.pickup(g, p, i);
    p.detonator = true;
    r.plant(g, p);
    const restored = room();
    restored.game = JSON.parse(JSON.stringify(g));
    restored.config = restored.settings(g.config);
    assert.deepEqual(JSON.parse(restored.snapshot(false)).poweredBombs, [i]);
    restored.armOwnedBombs(restored.game, p.id, 0);
    restored.explode(restored.game);
    const after = JSON.parse(restored.snapshot(false));
    assert.equal(after.players[0][26], undefined);
    assert.equal(after.players[1][26], 1);
    assert.equal(after.poweredBombs, undefined);
    assert.equal(restored.nextBombRange(1270, true, false, 2000, 3000), 3000);
});

test("Full Fire keeps subsequent upgrades and weak flame temporarily suppresses both powers", () =>
{
    const r = room();
    const cfg = r.settings({range: 4, capacity: 8, density: 0});
    const g = r.makeArena(cfg, [0, 1], 93);
    r.game = g;
    r.config = cfg;
    const [p, other] = g.players;
    Object.assign(p, {x: 1, y: 1, curse: r.weakFlame, curseUntil: 2, detonator: true});
    function take(player, id)
    {
        const tile = r.indexOfActor(g, player);
        g.items[tile] = id;
        r.pickup(g, player, tile);
    }
    take(p, 10);
    take(p, 11);
    assert.equal(p.range, 1000);
    take(p, 1);
    assert.equal(p.range, 1001);
    assert.equal(JSON.parse(r.snapshot(false)).players[0][26], 0);
    r.plant(g, p);
    assert.equal(g.bombs[0].range, 1);
    assert.equal(JSON.parse(r.snapshot(false)).poweredBombs, undefined);
    g.time = 2;
    assert.equal(JSON.parse(r.snapshot(false)).players[0][26], 1);
    r.plant(g, p);
    assert.equal(JSON.parse(r.snapshot(false)).players[0][26], 1);
    p.x = 3;
    r.plant(g, p);
    p.x = 5;
    r.plant(g, p);
    assert.deepEqual(Array.from(g.bombs, b => b.range), [1, 1001, 1001]);
    assert.deepEqual(JSON.parse(r.snapshot(false)).poweredBombs, [cfg.width + 3]);
    other.range = 5000;
    take(other, 11);
    take(other, 1);
    assert.equal(other.range, 5001);
    take(other, 10);
    r.plant(g, other);
    assert.equal(g.bombs[3].range, 5001);
    r.armOwnedBombs(g, p.id, 0);
    r.explode(g);
    assert.equal(JSON.parse(r.snapshot(false)).players[0][26], 1);
    assert.equal(JSON.parse(r.snapshot(false)).players[1][26], 0);
    const fresh = r.makeArena(cfg, [0, 1], 94);
    assert.equal(fresh.players[0].range, 4);
    assert.equal(fresh.players[0].powerBombReady, undefined);
});

test("Bomb and flame pickups keep growing, speed stops at the configured ceiling", () =>
{
    const r = room();
    r.config = r.settings({range: 80, capacity: 100, speedCap: 6, speed: 4});
    r.enterRoom(1, "one");
    const p = r.game.players[0];
    const cell = r.indexOfActor(r.game, p);
    for (let i = 0; i < 120; i++)
    {
        for (const item of [0, 1, 2])
        {
            r.game.items[cell] = item;
            r.pickup(r.game, p, cell);
        }
    }
    assert.equal(p.range, 200);
    assert.equal(p.capacity, 220);
    assert.equal(p.speed, 6);
});

test("Skulls respect drop weights in crates and the center cache", () =>
{
    const r = room();
    assert.equal(r.settings().weight9, 1);
    const options = {width: 15, height: 15, seats: 2, density: 100, drops: 100, balloons: 0, ghosts: 0};
    for (let i = 0; i < r.itemNames.length; i++)
    {
        options["weight" + i] = 0;
    }
    for (const layout of ["Even grid", "Center cache"])
    {
        const disabled = r.makeArena(r.settings({...options, layout}), [0, 1], 803);
        assert.equal(Object.keys(disabled.items).length, 0);
        const enabled = r.makeArena(r.settings({...options, layout, weight9: 1}), [0, 1], 803);
        const drops = Object.entries(enabled.items);
        assert.ok(drops.length > 0);
        assert.ok(drops.every(([i, item]) => item === 9 && enabled.cells[i] === (layout === "Even grid" ? 2 : 0)));
    }
});

test("A skull picks one ailment and restores the player's accumulated upgrades at expiry", () =>
{
    const r = room();
    for (const [seed, curse] of [[0, 1], [512, 2], [1536, 3]])
    {
        const g = r.makeArena(r.settings({density: 0, balloons: 0, ghosts: 0, speed: 4, range: 5, capacity: 6}), [0], 52);
        r.game = g;
        const p = g.players[0];
        Object.assign(p, {x: 3, y: 1, input: 2, detonator: true});
        r.plant(g, p);
        p.x = 5;
        const tile = r.indexOfActor(g, p);
        g.skullSeed = seed;
        g.time = 2;
        g.items[tile] = 9;
        r.pickup(g, p, tile);
        assert.deepEqual(JSON.parse(r.snapshot(true)).players[0].slice(23), [1, curse, 12]);
        assert.equal(g.items[tile], undefined);
        r.plant(g, p);
        assert.deepEqual(Array.from(g.bombs, bomb => bomb.range), curse === 3 ? [5] : [5, curse === 2 ? 1 : 5]);
        for (const item of [0, 1, 2])
        {
            g.items[tile] = item;
            r.pickup(g, p, tile);
        }
        g.bombs = [];
        r.advance(g, 0.1);
        assert.ok(Math.abs(p.x - (5 + (curse === 1 ? 0.225 : 0.45))) < 0.00001);
        g.time = 12;
        assert.equal(JSON.parse(r.snapshot(false)).players[0].length, 24);
        r.plant(g, p);
        assert.deepEqual(Array.from(g.bombs, bomb => bomb.range), [6]);
        assert.equal(p.speed, 4.5);
        assert.equal(p.capacity, 7);
        assert.ok(p.detonator);
        const previousX = p.x;
        r.advance(g, 0.1);
        assert.ok(Math.abs(p.x - previousX - 0.45) < 0.00001);
    }
});

test("Contact passes the remaining skull time, including across a fast crossing, without extending it", () =>
{
    const r = room();
    const g = r.makeArena(r.settings({density: 0, balloons: 0, ghosts: 0, speed: 16, speedCap: 16}), [0, 1, 2, 3], 11);
    r.game = g;
    g.cells.fill(0);
    g.time = 4;
    const [carrier, crossing, distant, dead] = g.players;
    Object.assign(carrier, {x: 3.4, y: 3, input: 2, curse: 2, curseUntil: 10});
    Object.assign(crossing, {x: 4.3, y: 3.5, input: 1});
    Object.assign(distant, {x: 8, y: 8});
    Object.assign(dead, {alive: false, x: 3.5, y: 3});
    r.advance(g, 1 / 30);
    assert.ok(crossing.y - carrier.y > 2 * r.bomberRadius);
    assert.deepEqual(JSON.parse(r.snapshot(false)).players[1].slice(24), [2, 10]);
    assert.equal(distant.curse, undefined);
    assert.equal(dead.curse, undefined);
    carrier.input = 0;
    crossing.input = 0;
    Object.assign(distant, {x: crossing.x, y: crossing.y});
    g.time = 9.9;
    r.advance(g, 1 / 30);
    assert.equal(distant.curseUntil, 10);
    r.advance(g, 0.1);
    assert.ok(JSON.parse(r.snapshot(false)).players.every(p => p.length < 25));
    assert.equal(r.makeArena(g.config, [0, 1], 30).players[0].curse, undefined);
});

test("A pickup identifies its collector once the visible item is taken", () =>
{
    const r = room();
    r.enterRoom(11, "first", "First");
    r.enterRoom(27, "second", "Second");
    const game = r.game;
    const player = game.players[1];
    const tile = r.indexOfActor(game, player);
    game.cells[tile] = 2;
    game.items[tile] = 1;
    r.pickup(game, player, tile);
    assert.equal(game.events.length, 0);
    game.cells[tile] = 0;
    r.pickup(game, player, tile);
    r.pickup(game, game.players[0], tile);
    assert.equal(game.events.length, 1);
    assert.deepEqual(Array.from(game.events[0]), [1, "pickup", tile, game.time, 1]);
});

test("A cloak renews its configured duration and does not protect against a lethal hit", () =>
{
    const r = room();
    assert.equal(r.settings().cloakTime, 5);
    assert.equal(r.settings().weight13, 1);
    const cfg = r.settings({cloakTime: 7, density: 0, balloons: 0, ghosts: 0});
    for (const hazard of ["flame", "monster", "shield"])
    {
        const g = r.makeArena(cfg, [0, 1], 82);
        r.game = g;
        const [wearer, opponent] = g.players;
        const tile = r.indexOfActor(g, wearer);
        for (const now of [1, 3])
        {
            g.time = now;
            g.items[tile] = 13;
            r.pickup(g, wearer, tile);
            assert.equal(g.items[tile], undefined);
            for (const full of [true, false])
            {
                assert.equal(JSON.parse(r.snapshot(full)).players[0][29], now + 7);
            }
        }
        g.time = 10;
        assert.equal(JSON.parse(r.snapshot(false)).players[0][29], undefined);
        g.items[tile] = 13;
        r.pickup(g, wearer, tile);
        if (hazard === "flame")
        {
            g.bombs.push({i: tile, owner: opponent.id, due: g.time, range: 1});
        }
        else if (hazard === "monster")
        {
            g.monsters.push(r.makeMonster(0, 0, wearer.x, wearer.y));
        }
        else
        {
            Object.assign(opponent, {x: wearer.x, y: wearer.y, guard: g.time + 3});
        }
        r.advance(g, 1 / 30);
        assert.equal(wearer.alive, false, hazard);
        assert.equal(JSON.parse(r.snapshot(false)).players[0][29], undefined);
    }
});

test("Trackers and flying hunters switch targets when their nearest bomber cloaks or reappears", () =>
{
    const r = room();
    const cfg = r.settings({width: 11, height: 11, layout: "Random blocks", stones: 0, density: 0, balloons: 0, ghosts: 0});
    for (const key of ["ghosts", "spinners"])
    {
        const g = r.makeArena(cfg, [0, 1], 83);
        const [near, far] = g.players;
        Object.assign(near, {x: 3, y: 5});
        Object.assign(far, {x: 8, y: 5});
        const type = r.monsterTypes.findIndex(species => species.key === key);
        const monster = r.makeMonster(0, type, 4, 5);
        monster.face = 1;
        g.time = 1;
        assert.equal(r.monsterDirection(g, monster), 3, key);
        const tile = r.indexOfActor(g, near);
        g.items[tile] = 13;
        r.pickup(g, near, tile);
        g.time += 1 / 30;
        assert.equal(r.monsterDirection(g, monster), 2, key);
        g.time = 1 + cfg.cloakTime - 0.01;
        assert.equal(r.monsterDirection(g, monster), 2, key);
        g.time = 1 + cfg.cloakTime;
        assert.equal(r.monsterDirection(g, monster), 3, key);
    }
});

test("A heart absorbs a fatal blast, monster or opposing shield once, including simultaneous hits", () =>
{
    const r = room();
    assert.equal(r.settings().weight12, 1);
    for (const hazard of ["blast", "monster", "shield", "all"])
    {
        const g = r.makeArena(r.settings({density: 0, balloons: 0, ghosts: 0, seats: 2}), [0, 1], 93);
        r.game = g;
        const [p, other] = g.players;
        p.x = 3.55;
        p.y = 3;
        const tile = r.indexOfActor(g, p);
        g.items[tile] = 12;
        r.pickup(g, p, tile);
        assert.equal(JSON.parse(r.snapshot(false)).players[0][27], 1);
        if (hazard === "blast" || hazard === "all")
        {
            g.bombs.push({i: tile + 1, range: 1, due: 0, owner: p.id});
        }
        if (hazard === "monster" || hazard === "all")
        {
            g.monsters.push({id: 0, type: 0, speed: 0, x: 3.15, y: 3, alive: true});
        }
        if (hazard === "shield" || hazard === "all")
        {
            Object.assign(other, {x: p.x, y: p.y, guard: 10});
        }
        r.advance(g, 1 / 30);
        const deadline = g.time + 2;
        assert.equal(p.heartUntil, deadline);
        assert.equal(p.hearts, 0);
        assert.ok(p.alive);
        const status = JSON.parse(r.snapshot(false)).players[0];
        assert.equal(status[27], null);
        assert.equal(status[28], deadline);
        assert.ok(g.events.every(event => event[1] !== "death"));
        r.advance(g, 1 / 30);
        assert.equal(p.heartUntil, deadline);
        assert.equal(g.result, "");
    }
});

test("Stacked hearts yield to existing protection and survive a reconnect until their exact expiry", () =>
{
    const r = room();
    r.config = r.settings({density: 0, balloons: 0, ghosts: 0, seats: 2});
    r.enterRoom(1, "red", "Red");
    r.enterRoom(2, "blue", "Blue");
    r.phase = "Playing";
    const g = r.game;
    const [p, other] = g.players;
    const tile = r.indexOfActor(g, p);
    for (let i = 0; i < 2; i++)
    {
        g.items[tile] = 12;
        r.pickup(g, p, tile);
    }
    g.bombs.push({i: tile, range: 1, due: 0, owner: other.id});
    p.vest = 1;
    r.advance(g, 0.125);
    assert.equal(p.hearts, 2);
    Object.assign(other, {x: p.x, y: p.y, guard: 6});
    r.advance(g, 0.125);
    assert.equal(p.hearts, 2);
    assert.ok(other.alive);
    r.advance(g, 0.75);
    assert.equal(p.hearts, 1);
    assert.equal(p.heartUntil, 3);
    r.leaveRoom(1);
    r.enterRoom(3, "red", "Red");
    let state = JSON.parse(r.snapshot(true)).players[0];
    assert.deepEqual(state.slice(27), [1, 3]);
    r.advance(g, 1.875);
    assert.equal(p.hearts, 1);
    r.advance(g, 0.125);
    assert.equal(p.hearts, 0);
    assert.equal(p.heartUntil, 5);
    other.x = 5;
    p.detonator = true;
    p.x = 11;
    r.plant(g, p);
    p.x = 1;
    r.advance(g, 1.875);
    assert.ok(p.alive);
    assert.equal(g.bombs[0].due, null);
    g.bombs.push({i: tile, range: 1, due: 5, owner: other.id});
    r.advance(g, 0.125);
    assert.equal(p.alive, false);
    assert.equal(g.events.filter(e => e[1] === "death").length, 1);
    assert.ok(g.bombs[0].due > g.time);
    state = JSON.parse(r.snapshot(true)).players[0];
    assert.equal(state[27], undefined);
    assert.equal(state[28], undefined);
    assert.equal(r.makeArena(g.config, [0, 1], 94).players[0].hearts, undefined);
});

function audioClient(seat, extra = {})
{
    const sounds = [];
    const noop = () =>
    {
    };
    const element = {setAttribute: noop, classList: {add: noop}, style: {setProperty: noop}};
    const storage = {getItem: () => "remembered", setItem: noop};
    const client = vm.createContext({
        viewSeat: seat, window: {addEventListener: noop, innerHeight: 640},
        document: {documentElement: element, getElementById: () => element, addEventListener: noop, dispatchEvent: noop},
        localStorage: storage, sessionStorage: storage, URL, AbortController, Event, location: {href: "http://localhost/"},
        recordPickup: () => sounds.push("pickup"), recordBlast: () => sounds.push("blast"),
        setTimeout: noop, clearTimeout: noop,
        WebSocket: function ()
        {
        },
        ResizeObserver: function ()
        {
            this.observe = noop;
        },
        ArenaView: function ()
        {
            this.ready = new Promise(noop);
        },
        ...extra
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/web/client.js"), "utf8"), client);
    vm.runInContext('seat = viewSeat; config = {width: 51}; context = {state: "running"}; playPickup = recordPickup; playBlast = recordBlast; connect();', client);
    const socket = vm.runInContext("socket", client);
    return {
        sounds, receive: client.playRoomSounds, run: script => vm.runInContext(script, client),
        hello: () => socket.onmessage({data: '{"type":"hello","id":1}'})
    };
}

test("The phone room follows the visible height when the keyboard opens and preserves pinch zoom", () =>
{
    let resize;
    const viewport =
    {
        height: 640.75,
        scale: 1,
        addEventListener(type, listener)
        {
            if (type === "resize")
            {
                resize = listener;
            }
        }
    };
    const window =
    {
        innerHeight: 740,
        visualViewport: viewport,
        addEventListener()
        {
        }
    };
    const client = audioClient(-1, {window});
    const measured = [];
    client.run("document.documentElement.style").setProperty = (key, value) =>
    {
        assert.equal(key, "--room-height");
        measured.push(value);
    };
    resize();
    viewport.height = 291.6;
    resize();
    viewport.scale = 2;
    viewport.height = 146;
    resize();
    viewport.scale = 1;
    viewport.height = 740;
    resize();
    assert.deepEqual(measured, ["640px", "291px", "740px"]);
});

test("Held arrows only drive a living bomber in a visible, playable arena", () =>
{
    const handlers = {};
    const sent = [];
    class Socket
    {
        static OPEN = 1;
        readyState = 1;

        send(data)
        {
            sent.push(JSON.parse(data));
        }
    }
    const client = audioClient(0, {
        WebSocket: Socket, performance: {now: () => 100},
        window: {addEventListener: (type, action) => handlers[type] = action}
    });
    client.run('view.local = {input: () => 1}; state = {phase: "Countdown", players: [[0,1,1,1,false,true]]};');
    function arrow(type, key, extra = {})
    {
        let prevented = false;
        handlers[type]({key, target: {tagName: "BODY"}, preventDefault: () => prevented = true, ...extra});
        return prevented;
    }
    assert.ok(arrow("keydown", "ArrowRight", {code: "Numpad6"}));
    assert.equal(sent.length, 0);
    arrow("keyup", "ArrowRight", {code: "Numpad6"});
    client.run('state.phase = "Playing"; move()');
    assert.equal(sent.length, 0);
    client.run('state.phase = "Countdown"');
    arrow("keydown", "ArrowDown");
    client.run('state.phase = "Playing"; move()');
    arrow("keydown", "ArrowDown", {repeat: true});
    assert.deepEqual(sent.map(packet => packet.dir), [1]);
    arrow("keyup", "ArrowDown");
    assert.deepEqual(sent.map(packet => packet.dir), [1, 0]);
    client.run('byId("battle").hidden = true');
    assert.equal(arrow("keydown", "ArrowRight"), false);
    client.run('byId("battle").hidden = false; seat = -1');
    assert.equal(arrow("keydown", "ArrowUp"), false);
    client.run('seat = 0; state.players[0][5] = false');
    assert.equal(arrow("keydown", "ArrowRight"), false);
    client.run('state.players[0][5] = true; byId("matchMenu").open = true');
    assert.equal(arrow("keydown", "ArrowRight"), false);
    client.run('byId("matchMenu").open = false');
    assert.equal(arrow("keydown", "ArrowLeft", {altKey: true}), false);
    assert.equal(arrow("keydown", "ArrowLeft", {target: {tagName: "INPUT"}}), false);
    assert.deepEqual(sent.map(packet => packet.dir), [1, 0]);
});

function roundAudioClient(extra = {})
{
    const nodes = [];
    const fades = [];
    const audio = {
        state: "running", currentTime: 0,
        createBufferSource()
        {
            const node = {
                start(when, offset, duration)
                {
                    this.when = when;
                    this.offset = offset;
                    this.duration = duration;
                },
                stop()
                {
                    this.stopped = true;
                },
                connect()
                {
                },
                disconnect()
                {
                }
            };
            nodes.push(node);
            return node;
        },
        createGain()
        {
            return {
                gain: {
                    setValueAtTime(value, at)
                    {
                        fades.push([value, at]);
                    },
                    linearRampToValueAtTime(value, at)
                    {
                        fades.push([value, at]);
                    }
                },
                connect()
                {
                },
                disconnect()
                {
                }
            };
        }
    };
    const client = audioClient(-1, {audio, performance: {now: () => audio.currentTime * 1000}, ...extra});
    client.run('sound = true; context = audio; opening.buffer = {duration: openingSeconds}; score.buffer = {duration: 160};');
    const state = (phase, time, generation = 1, details = {}) =>
    {
        const next = {phase, time, generation, introTicks: Math.round(-time * 30), ...details};
        client.run("acceptRoundAudio(" + JSON.stringify(next) + ")");
    };
    return {audio, nodes, fades, state, run: client.run};
}

test("Each round plays the opening once and starts the first bar when controls unlock", () =>
{
    const c = roundAudioClient();
    c.state("Lobby", 0);
    c.state("Countdown", -2);
    c.audio.currentTime = 1;
    c.state("Countdown", -1);
    assert.equal(c.nodes.length, 2);
    assert.equal(c.nodes[1].when, 2);
    assert.equal(c.nodes[0].offset, 0);
    c.audio.currentTime = 2;
    c.state("Playing", 0);
    assert.equal(c.nodes.length, 2);
    assert.equal(c.nodes[0].stopped, undefined);
    assert.equal(c.nodes[1].loop, true);
    assert.equal(c.nodes[1].when, c.run("countdownSeconds"));
    assert.equal(c.nodes[1].offset, 0);
    c.nodes[0].onended();
    c.audio.currentTime = 5;
    c.state("Playing", 3);
    assert.equal(c.nodes.length, 2);
    c.state("Finished", 3);
    assert.equal(c.nodes[1].stopped, true);
    c.state("Countdown", -1.5, 2);
    assert.equal(c.nodes[2].offset, 0.5);
    c.run("acceptRoundAudio(null)");
    c.state("Countdown", -1.2, 2);
    assert.equal(c.nodes.length, 5);
    assert.equal(c.nodes[3].stopped, true);
    assert.ok(c.nodes[4].loop);
});

test("The soundtrack runs on the device through a late start packet and an unsteady match clock", () =>
{
    const c = roundAudioClient();
    c.state("Countdown", -2);
    const music = c.nodes[1];
    assert.equal(music.when, 2);
    c.audio.currentTime = 8;
    c.run("syncRoundAudio()");
    c.state("Playing", 0.1);
    c.audio.currentTime = 30;
    c.state("Playing", 35);
    c.audio.currentTime = 60;
    c.state("Playing", 40);
    assert.equal(c.nodes.length, 2);
    assert.equal(music.stopped, undefined);
    c.state("Finished", 40);
    assert.equal(music.stopped, true);
});

test("Late listeners, unmuted clients and reconnects enter the current bar without replaying the opening", () =>
{
    const c = roundAudioClient();
    c.state("Playing", 23);
    assert.equal(c.nodes[0].offset, 23);
    c.run("sound = false; syncRoundAudio()");
    assert.equal(c.nodes[0].stopped, true);
    c.audio.currentTime = 14;
    c.state("Playing", 37);
    c.run("sound = true; syncRoundAudio()");
    assert.equal(c.nodes[1].offset, 37);
    c.run("document.hidden = true; acceptRoundAudio(null)");
    c.state("Playing", 38);
    assert.equal(c.nodes[1].stopped, true);
    c.run("document.hidden = false; syncRoundAudio()");
    assert.equal(c.nodes.length, 2);
    c.state("Playing", 42.5);
    assert.equal(c.nodes[2].offset, 42.5);
    c.run("context.state = 'suspended'; syncRoundAudio()");
    c.audio.currentTime = 15;
    c.state("Playing", 43);
    c.run("context.state = 'running'; syncRoundAudio()");
    assert.equal(c.nodes[3].offset, 43);
    c.run("acceptRoundAudio(null)");
    c.state("Playing", 58);
    assert.equal(c.nodes[4].offset, 58);
    c.audio.currentTime += 2;
    c.state("Playing", 60);
    assert.equal(c.nodes.length, 5);
    c.state("Lobby", 0);
    assert.equal(c.nodes[4].stopped, true);
});

test("A witnessed opening survives a late decode while failed music loads consult the current phase", async () =>
{
    const requests = [];
    const c = roundAudioClient({fetch: file => new Promise(resolve => requests.push({file, resolve}))});
    c.audio.decodeAudioData = async bytes => bytes;
    c.run("opening.buffer = null; score.buffer = null");
    c.state("Countdown", -2);
    c.state("Countdown", -1);
    assert.equal(requests.length, 2);
    c.state("Playing", 0);
    assert.equal(requests.length, 2);
    requests[0].resolve({ok: true, arrayBuffer: async () => ({duration: 4})});
    requests[1].resolve({ok: false});
    await new Promise(resolve => setImmediate(resolve));
    c.state("Playing", 1);
    assert.equal(c.nodes.length, 1);
    assert.equal(c.nodes[0].offset, 2);
    assert.equal(c.nodes[0].loop, false);
    assert.equal(requests.length, 2);
    c.audio.currentTime = 5.5;
    c.state("Playing", 5.5);
    assert.equal(requests.length, 3);
    c.state("Finished", 5.5);
    requests[2].resolve({ok: true, arrayBuffer: async () => ({duration: 160})});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(c.nodes.length, 1);
    c.state("Playing", 11, 2);
    assert.equal(c.nodes[1].offset, 11);
});

test("Finishing a local decode starts the song even when no more game packets arrive", async () =>
{
    let finishDownload;
    const c = roundAudioClient({fetch: () => new Promise(resolve =>
    {
        finishDownload = resolve;
    })});
    c.audio.decodeAudioData = async () => ({duration: 160});
    c.run("score.buffer = null");
    c.state("Playing", 7);
    c.audio.currentTime = 4;
    finishDownload({ok: true, arrayBuffer: async () => new ArrayBuffer(1)});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(c.nodes.length, 1);
    assert.equal(c.nodes[0].when, 4);
    assert.equal(c.nodes[0].offset, 11);
});

test("Everyone watching a finish hears its correct cue once, including an intermediate win and final draw", () =>
{
    for (const [result, track] of [["Alex wins", "victory"], ["Draw", "draw"], ["Time up", "draw"], ["Arena cleared", "clear"], ["Game over", "out"]])
    {
        for (const listenerSeat of [0, 1, -1])
        {
            const c = roundAudioClient();
            c.run("seat = " + listenerSeat + "; roundEndings." + track + ".buffer = {duration: 3.2, key: '" + track + "'}");
            c.state("Playing", 14);
            const ticks = track === "victory" ? 120 : 180;
            const match = {completed: 1, limit: ticks === 120 ? 2 : 1};
            c.state("Finished", 14.1, 1, {result, match, resultTicks: ticks - 3});
            const ending = c.nodes[1];
            assert.equal(ending.buffer.key, track);
            assert.equal(ending.loop, false);
            assert.equal(ending.offset, 0.1);
            assert.equal(c.nodes[0].stopped, true);
            c.state("Finished", 14.1, 1, {result, match, resultTicks: ticks - 11});
            ending.onended();
            c.state("Finished", 14.1, 1, {result, match, resultTicks: 5});
            c.run("acceptRoundAudio(null)");
            c.state("Finished", 14.1, 1, {result, match, resultTicks: 2});
            c.state("Lobby", 0);
            assert.equal(c.nodes.length, 2);
        }
    }
});

test("A fresh or returning listener at the result cannot replay its fanfare", () =>
{
    const c = roundAudioClient();
    c.run("roundEndings.victory.buffer = {duration: 3.2}");
    const finish = {result: "Alex wins", match: {completed: 1, limit: 1}, resultTicks: 180};
    c.state("Finished", 3, 1, finish);
    c.state("Finished", 3, 1, {...finish, resultTicks: 150});
    c.run("acceptRoundAudio(null)");
    c.state("Finished", 3, 1, finish);
    assert.equal(c.nodes.length, 0);
    c.state("Playing", 8, 2);
    c.state("Finished", 8.1, 2, {...finish, resultTicks: 29});
    assert.equal(c.nodes.length, 1);
    assert.equal(c.nodes[0].stopped, true);
});

test("The digitized victory accent starts at the result reveal and never repeats on a draw or reconnect", () =>
{
    const c = roundAudioClient();
    c.run("victoryAccent.buffer = {duration: 1.2907, key: 'accent'}; roundEndings.victory.buffer = {duration: 6.9, key: 'music'}");
    const match = {completed: 1, limit: 2};
    c.state("Playing", 4);
    c.state("Finished", 4, 1, {result: "Blue wins", match, resultTicks: 117});
    assert.equal(c.nodes[1].buffer.key, "music");
    assert.equal(c.nodes[2].buffer.key, "accent");
    assert.ok(Math.abs(c.nodes[2].when - 0.55) < 0.00001);
    assert.equal(c.nodes[2].loop, false);
    c.state("Finished", 4, 1, {result: "Blue wins", match, resultTicks: 80});
    assert.equal(c.nodes.length, 3);
    c.run("acceptRoundAudio(null)");
    assert.equal(c.nodes[2].stopped, true);
    c.state("Finished", 4, 1, {result: "Blue wins", match, resultTicks: 72});
    assert.equal(c.nodes.length, 3);
    c.state("Playing", 1, 2);
    c.run("roundEndings.draw.buffer = {duration: 4}");
    c.state("Finished", 1, 2, {result: "Draw", match, resultTicks: 120});
    assert.equal(c.nodes.filter(voice => voice.buffer?.key === "accent").length, 1);
});

test("Only the winning seat hears the personal fanfare at the trophy reveal each round", () =>
{
    for (const seat of [0, 1, -1])
    {
        const c = roundAudioClient();
        c.run("seat = " + seat);
        c.run("roundEndings.clear.buffer = {duration: 5, key: 'personal'}; roundEndings.victory.buffer = {duration: 7, key: 'shared'}; victoryAccent.buffer = {duration: 1.29, key: 'accent'}");
        for (const winner of [1, 0])
        {
            const generation = winner === 1 ? 7 : 8;
            c.audio.currentTime = 10 * generation;
            c.state("Playing", 1, generation);
            const firstNode = c.nodes.length;
            const details = {result:"Alex wins", roundWinner:winner, resultRevealTicks:120, resultTotalTicks:240, resultTicks:225};
            c.state("Finished", 1, generation, details);
            const results = c.nodes.slice(firstNode);
            assert.deepEqual(results.map(n => n.buffer.key), [seat === winner ? "personal" : "shared", "accent"]);
            assert.equal(results[0].when - c.audio.currentTime, seat === winner ? 3.5 : 0);
            assert.equal(results[1].when - c.audio.currentTime, 3.5);
            c.state("Finished", 1, generation, {...details, resultTicks:120});
            c.run("acceptRoundAudio(" + JSON.stringify({phase:"Finished", time:1, generation, ...details}) + ", true)");
            assert.equal(c.nodes.length, firstNode + 2);
        }
    }
});

test("An offline or muted winner skips a missed result and an unavailable personal fanfare falls back once", () =>
{
    const finish = {phase:"Finished", time:2, generation:1, result:"Alex wins", roundWinner:0, resultTicks:180};
    for (const mode of ["reconnect", "new listener", "muted", "fallback"])
    {
        const c = roundAudioClient();
        c.run("seat = 0; roundEndings.victory.buffer = {duration: 7, key: 'shared'}; victoryAccent.buffer = {duration: 1.29, key: 'accent'}");
        if (mode !== "fallback")
        {
            c.run("roundEndings.clear.buffer = {duration: 5, key: 'personal'}");
        }
        if (mode !== "new listener")
        {
            c.state("Playing", 1);
        }
        if (mode === "muted")
        {
            c.run("sound = false; syncRoundAudio()");
        }
        const before = c.nodes.length;
        const firstPacket = mode === "reconnect" || mode === "new listener";
        c.run("acceptRoundAudio(" + JSON.stringify(finish) + ", " + firstPacket + ")");
        c.run("sound = true; syncRoundAudio()");
        c.state("Finished", 2, 1, finish);
        assert.deepEqual(c.nodes.slice(before).map(node => node.buffer.key), mode === "fallback" ? ["shared", "accent"] : []);
    }
});

test("Real multiplayer eliminations sound once even when crowded events roll out of the snapshot", () =>
{
    for (const seat of [0, 2, -1])
    {
        const c = roundAudioClient();
        c.run("seat = " + seat + "; deathEffect.buffer = {duration: .79945, key: 'death'}");
        const roles = [[0, 1, 1, 1, false, true], [1, 3, 3, 1, false, true], [2, 5, 5, 1, false, true]];
        const send = () => c.run("playRoomSounds(" + JSON.stringify({players: roles, events: []}) + ")");
        send();
        roles[0][5] = false;
        send();
        assert.equal(c.nodes.length, 0);
        roles[1][5] = false;
        roles[1][22] = 1.5;
        roles[2][5] = false;
        roles[2][22] = 1.5;
        send();
        send();
        assert.equal(c.nodes.length, 1);
        assert.equal(c.nodes[0].buffer.key, "death");
        c.run("lastEvent = null");
        send();
        assert.equal(c.nodes.length, 1);
        c.run("playRoomSounds({players: [[0, 1, 1, 1, false, true]], events: []})");
        roles.splice(0, 2);
        send();
        assert.equal(c.nodes.length, 1);
    }
});

test("Seats 31 and 63 have independent elimination cues", () =>
{
    const c = roundAudioClient();
    c.run("deathEffect.buffer = {duration: .8, key: 'death'}");
    const roles = [[31, 1, 1, 1, false, true], [63, 3, 3, 1, false, true]];
    const send = () => c.run("playRoomSounds(" + JSON.stringify({players: roles, events: []}) + ")");
    send();
    for (const player of roles)
    {
        player[5] = false;
        player[22] = 1;
        send();
        send();
    }
    assert.equal(c.nodes.length, 2);
});

test("A spectator arriving after the soundtrack repeats skips the introduction on every loop", () =>
{
    const c = roundAudioClient();
    const loopStart = 763788 / 44100;
    const loopEnd = 3048905 / 44100;
    c.run("score.buffer = {duration: 3048905 / 44100}");
    c.state("Playing", 0.5);
    assert.equal(c.nodes[0].when, 0);
    assert.equal(c.nodes[0].offset, 0.5);
    c.run("acceptRoundAudio(null)");
    c.state("Playing", loopEnd + (loopEnd - loopStart) + 5);
    assert.equal(c.nodes[1].loopStart, loopStart);
    assert.equal(c.nodes[1].loopEnd, loopEnd);
    assert.ok(Math.abs(c.nodes[1].offset - (loopStart + 5)) < 0.000001);
    assert.equal(c.nodes[0].stopped, true);
});

test("Automatic multiplayer music uses PC Stage 1 in every arena and respects an explicit soundtrack", () =>
{
    const c = roundAudioClient();
    const environments = Array.from(room().environments);
    c.run("worlds = " + JSON.stringify(environments));
    const automatic = environments.map(environment => c.run("matchMusicId(0, " + JSON.stringify({seats: 1, environment}) + ")"));
    assert.deepEqual(automatic, [2, 2, 2, 3, 2, 4, 3, 4, 1]);
    for (const environment of environments)
    {
        const options = JSON.stringify({seats: 2, environment});
        assert.equal(c.run("matchMusicId(0, " + options + ")"), 5);
        for (const override of [1, 2, 3, 4, 5, 6, 7])
        {
            assert.equal(c.run("matchMusicId(" + override + ", " + options + ")"), override);
        }
    }
});

test("Changing the setup while a music track decodes only loads the latest choice next", async () =>
{
    const requests = [];
    const decodes = [];
    const turn = () => new Promise(resolve => setImmediate(resolve));
    const c = roundAudioClient({fetch: (file, options) => new Promise(resolve => requests.push({file, signal: options.signal, resolve}))});
    c.audio.decodeAudioData = bytes => new Promise(resolve => decodes.push({bytes, resolve}));
    c.run('state = {phase: "Lobby"}; config.music = 1');
    c.state("Lobby", 0);
    assert.equal(requests[0].file, "pc-battle.flac?audio=1");
    requests[0].resolve({ok: true, arrayBuffer: async () => "battle"});
    await turn();
    assert.equal(decodes.length, 1);
    for (const id of [2, 3, 4])
    {
        c.run("config.music = " + id);
        c.state("Lobby", 0);
    }
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(requests.length, 1);
    decodes[0].resolve({duration: 40});
    await turn();
    assert.equal(requests.length, 2);
    assert.equal(requests[1].file, "level-music-3.flac?audio=1");
    requests[1].resolve({ok: true, arrayBuffer: async () => "stage 3"});
    await turn();
    decodes[1].resolve({duration: 50});
    await turn();
    assert.equal(c.nodes.length, 0);
    assert.equal(c.run("musicTracks.filter(t => t?.buffer).length"), 1);
    c.state("Playing", 133);
    assert.equal(c.nodes.length, 1);
    assert.equal(c.nodes[0].loopStart, 14355 / 44100);
    assert.equal(c.nodes[0].loopEnd, 2009929 / 44100);
    const elapsed = 133;
    const {loopStart, loopEnd} = c.nodes[0];
    assert.ok(Math.abs(c.nodes[0].offset - (loopStart + (elapsed - loopStart) % (loopEnd - loopStart))) < 0.000001);
});

test("The phone and browser share a soundtrack without restarting the round or overwriting another setting", () =>
{
    const r = room();
    r.enterRoom(1, "first", "Alex");
    r.enterRoom(2, "second", "Robin");
    const send = (id, data) => r.command(id, id === 0, JSON.stringify(data));
    send(0, {type: "music", music: 6});
    send(1, {type: "settings", changes: {range: 4}});
    assert.equal(r.config.music, 6);
    assert.equal(r.config.range, 4);
    send(1, {type: "music", music: 2});
    assert.equal(JSON.parse(r.hostStatus()).config.music, 2);
    send(1, {type: "start"});
    for (let i = 0; i < 70; i++)
    {
        r.tick();
    }
    const sameRound = r.generation;
    const sameTime = r.game.time;
    const before = r.game.revision;
    send(0, {type: "music", music: 5});
    for (const id of [2, 1234])
    {
        send(id, {type: "music", music: 1});
    }
    for (const value of [5, -1, 8, "2", 2.5])
    {
        send(0, {type: "music", music: value});
    }
    const packet = JSON.parse(r.snapshot(true));
    assert.equal(packet.config.music, 5);
    assert.equal(packet.musicChoices[5], "PC · Stage 1");
    assert.equal(packet.revision, before + 1);
    assert.equal(packet.generation, sameRound);
    assert.equal(packet.time, sameTime);
    assert.equal(packet.phase, "Playing");
});

test("A local preview lasts eight seconds, survives lobby updates, and stops before the round cue", () =>
{
    const c = roundAudioClient();
    c.run('state = {phase: "Lobby"}; config.music = 3; musicTracks[3].buffer = {duration: 45}');
    c.state("Lobby", 0);
    assert.equal(c.run("previewMatchMusic(3)"), true);
    assert.equal(c.run("musicPreviewId"), 3);
    assert.equal(c.nodes[0].duration, 8);
    c.state("Lobby", 0);
    assert.equal(c.nodes[0].stopped, undefined);
    assert.equal(c.nodes.length, 1);
    c.nodes[0].onended();
    assert.equal(c.run("musicPreviewId"), null);
    assert.equal(c.run("previewMatchMusic(3)"), true);
    assert.equal(c.run("previewMatchMusic(3)"), false);
    assert.equal(c.nodes[1].stopped, true);
    c.run("previewMatchMusic(3)");
    c.state("Countdown", -2);
    assert.equal(c.nodes[2].stopped, true);
    assert.equal(c.run("musicPreviewId"), null);
    assert.equal(c.nodes[3].loop, false);
});

test("A collector hears their pickup once even when 41 same-tick explosions push it out of history", () =>
{
    const r = room();
    r.config = r.settings({width: 51, height: 9, seats: 16, density: 0, balloons: 0, ghosts: 0});
    for (let id = 1; id <= 16; id++)
    {
        r.enterRoom(id, "id" + id, "Player " + id);
    }
    const before = JSON.parse(r.snapshot(true));
    const collector = audioClient(7);
    const friend = audioClient(2);
    const spectator = audioClient(-1);
    const listeners = [collector, friend, spectator];
    for (const client of listeners)
    {
        client.hello();
        client.receive(before);
    }
    const g = r.game;
    const player = g.players[7];
    const tile = r.indexOfActor(g, player);
    g.items[tile] = 1;
    r.pickup(g, player, tile);
    for (let x = 2; x < 43; x++)
    {
        const i = g.config.width + x;
        g.cells[i] = 0;
        g.bombs.push({i, owner: 0, range: 1, due: 0});
    }
    r.explode(g);
    const after = JSON.parse(r.snapshot(false));
    assert.equal(g.bombs.length, 0);
    assert.equal(after.events.length, 32);
    assert.ok(after.events.every(event => event[1] === "blast"));
    for (const client of listeners)
    {
        client.receive(after);
        client.receive(after);
    }
    assert.deepEqual(collector.sounds, ["pickup", "blast"]);
    assert.deepEqual(friend.sounds, ["blast"]);
    assert.deepEqual(spectator.sounds, ["blast"]);

    g.items[tile] = 2;
    r.pickup(g, player, tile);
    const full = JSON.parse(r.snapshot(true));
    const late = audioClient(7);
    late.hello();
    collector.hello();
    late.receive(full);
    collector.receive(full);
    assert.deepEqual(late.sounds, []);
    assert.deepEqual(collector.sounds, ["pickup", "blast"]);

    g.items[tile] = 6;
    r.pickup(g, player, tile);
    const next = JSON.parse(r.snapshot(true));
    late.receive(next);
    late.receive(next);
    collector.receive(next);
    collector.receive(next);
    assert.deepEqual(late.sounds, ["pickup"]);
    assert.deepEqual(collector.sounds, ["pickup", "blast", "pickup"]);

    const legacy = audioClient(7);
    legacy.receive(full);
    next.players[7].length = 22;
    legacy.receive(next);
    legacy.receive(next);
    assert.deepEqual(legacy.sounds, ["pickup"]);
});

test("Kick moves the bomb without changing its fuse, walls stop blasts, shield expires", () =>
{
    const r = room();
    r.config = r.settings({width: 13, height: 9, density: 0, balloons: 0, ghosts: 0, range: 80, shield: 2});
    r.enterRoom(1, "one");
    const g = r.game;
    const p = g.players[0];
    const i = r.indexOfActor(g, p);
    g.items[i] = 7;
    r.pickup(g, p, i);
    assert.equal(p.guard, 2);
    r.plant(g, p);
    const bomb = g.bombs[0];
    const due = bomb.due;
    p.x = p.destX = p.fromX = 3;
    g.items[i + 2] = 3;
    r.pickup(g, p, i + 2);
    bomb.i = i + 3;
    p.input = 2;
    r.advance(g, 1 / 30);
    assert.equal(bomb.i, i + 4);
    assert.equal(bomb.due, due);
    p.input = 0;
    bomb.dir = 0;
    g.cells[i + 5] = 2;
    bomb.due = 0;
    r.advance(g, 1 / 30);
    assert.ok(g.fire[i + 4]);
    assert.equal(g.cells[i + 5], 0);
    assert.equal(g.fire[i + 6], undefined);
    assert.equal(p.alive, true);
    g.time = 2;
    g.bombs.push({i: r.indexOfActor(g, p), range: 1, due: g.time, owner: p.id});
    r.advance(g, 1 / 30);
    assert.equal(p.alive, false);
});

test("A field spares a vest wearer and clashes with another field without spending hearts or vests", () =>
{
    const r = room();
    const cfg = r.settings({seats: 5, density: 0, balloons: 0, ghosts: 0, shield: 2});
    const g = r.makeArena(cfg, [0, 1, 2, 3, 4], 18);
    const [victim, wearer, secondShield, vested, bystander] = g.players;
    const positions = [[4.25, 5], [5, 5], [7, 5], [5, 5.7], [5, 6]];
    for (const [i, player] of g.players.entries())
    {
        [player.x, player.y] = positions[i];
    }
    const pickupTile = r.indexOfActor(g, wearer);
    g.items[pickupTile] = 7;
    secondShield.guard = 1;
    secondShield.hearts = 1;
    secondShield.vest = 8;
    vested.vest = 8;
    vested.hearts = 1;
    victim.detonator = true;
    r.plant(g, victim);
    r.advance(g, 1 / 30);
    assert.deepEqual(Array.from(g.players, p => p.alive), [false, true, true, true, true]);
    assert.ok(wearer.guard > 2);
    assert.ok(g.bombs[0].due > g.time);
    assert.equal(vested.hearts, 1);
    assert.equal(vested.vest, 8);
    secondShield.x = wearer.x;
    r.advance(g, 1 / 30);
    assert.equal(wearer.guard, 0);
    assert.equal(secondShield.guard, 0);
    assert.equal(secondShield.hearts, 1);
    assert.equal(secondShield.vest, 8);
    assert.ok(wearer.alive && secondShield.alive);
    bystander.x = wearer.x;
    bystander.y = wearer.y;
    r.advance(g, 1 / 30);
    assert.ok(bystander.alive);
    assert.deepEqual(Array.from(g.events.filter(e => e[1] === "death"), e => e[2]), [victim.id]);
    assert.deepEqual(Array.from(g.events.filter(e => e[1] === "fieldBreak"), e => e[2]), [pickupTile]);
});

test("Two fast bombers can brush past a shield between host ticks", () =>
{
    const r = room();
    const cfg = r.settings({seats: 2, density: 0, balloons: 0, ghosts: 0, speed: 16, speedCap: 16});
    for (const justCollected of [false, true])
    {
        const g = r.makeArena(cfg, [0, 1], 5);
        g.cells.fill(0);
        const [wearer, target] = g.players;
        Object.assign(wearer, {x: 3.4, y: 3, input: 2, guard: justCollected ? 0 : 2});
        Object.assign(target, {x: 4.3, y: 3.5, input: 1});
        if (justCollected)
        {
            g.items[3 * cfg.width + 4] = 7;
        }
        r.advance(g, 1 / 30);
        assert.ok(wearer.guard > g.time);
        assert.ok(target.y - wearer.y > 2 * r.bomberRadius);
        assert.equal(target.alive, justCollected);
    }
});

test("A chain reaction reaches the next bomb first and the crate on the following blast", () =>
{
    const r = room();
    r.config = r.settings({density: 0, balloons: 0, ghosts: 0});
    r.enterRoom(1, "one");
    const g = r.game;
    const i = 20;
    g.bombs = [{i, due: 0, range: 4}, {i: i + 2, due: 100, range: 5}];
    g.cells[i + 3] = 2;
    r.explode(g);
    assert.equal(g.bombs.length, 1);
    assert.equal(g.cells[i + 3], 2);
    assert.equal(g.fire[i + 2].shape, "flameEndRight");
    g.time = r.chainDelay;
    r.explode(g);
    assert.equal(g.bombs.length, 0);
    assert.equal(g.cells[i + 3], 0);
    assert.equal(g.fire[i + 4], undefined);
    assert.equal(g.events.filter(e => e[1] === "blast").length, 2);
});

test("Successive bombs relay their own blasts four ticks apart even while standing in fire", () =>
{
    const r = room();
    const cfg = r.settings({width: 19, height: 13, layout: "Random blocks", density: 0, stones: 0, balloons: 0, ghosts: 0});
    const g = r.makeArena(cfg, [0, 1], 19);
    const row = 3 * cfg.width;
    g.bombs = [
        {i: row + 2, due: 0, range: 9},
        {i: row + 4, due: null, range: 3},
        {i: row + 7, due: 100, range: 2, dir: 2, nextRoll: 99}
    ];
    for (let step = 0; step <= 8; step++)
    {
        g.time = step / 30;
        r.explode(g);
        if (step === 0)
        {
            assert.equal(g.bombs[0].due, 4 / 30);
            assert.equal(g.bombs[1].due, 100);
            assert.equal(g.fire[row + 5], undefined);
        }
        if (step === 4)
        {
            assert.equal(g.bombs.length, 1);
            assert.equal(g.bombs[0].due, 8 / 30);
            assert.equal(g.bombs[0].dir, 0);
            assert.equal(r.rollBomb(g, g.bombs[0], 2), false);
        }
    }
    assert.deepEqual(Array.from(g.events, e => [e[2] - row, e[3]]), [[2, 0], [4, 4 / 30], [7, 8 / 30]]);
    assert.ok(g.fire[row + 9]);
    assert.equal(g.bombs.length, 0);
});

test("An earlier natural fuse wins and a delayed return blast can turn a win into a draw", () =>
{
    const r = room();
    const cfg = r.settings({width: 19, height: 13, density: 0, balloons: 0, ghosts: 0});
    const g = r.makeArena(cfg, [0, 1], 19);
    const row = 3 * cfg.width;
    Object.assign(g.players[0], {x: 2, y: 3});
    Object.assign(g.players[1], {x: 6, y: 3});
    g.bombs = [{i: row + 2, due: 0, range: 8}, {i: row + 4, due: 3 / 30, range: 2}];
    r.advance(g, 1 / 30);
    assert.equal(g.players[0].alive, false);
    assert.equal(g.players[1].alive, true);
    assert.equal(g.result, "");
    assert.equal(g.bombs[0].due, 3 / 30);
    r.advance(g, 1 / 30);
    assert.equal(g.result, "");
    r.advance(g, 1 / 30);
    assert.equal(g.players[1].alive, false);
    assert.equal(g.result, "Draw");
});

test("Walking into a bomb kicks it once in any direction and the last kick or pass pickup wins", () =>
{
    const r = room();
    const cfg = r.settings({width: 19, height: 13, layout: "Random blocks", stones: 0, density: 0, balloons: 0, ghosts: 0});
    for (let dir = 1; dir <= 4; dir++)
    {
        const g = r.makeArena(cfg, [0], dir);
        const p = g.players[0];
        const origin = 5 * cfg.width + 5;
        const [dx, dy] = r.directions[dir];
        const step = dx + dy * cfg.width;
        Object.assign(p, {x: 5, y: 5, speed: 16, input: dir, bombPass: true});
        g.items[origin] = 3;
        r.pickup(g, p, origin);
        assert.equal(p.kick, true);
        assert.equal(p.bombPass, false);
        const bomb = {i: origin + step, range: 3, owner: p.id, due: 17};
        g.bombs.push(bomb);
        r.movePlayer(g, p, 0.18);
        assert.equal(bomb.i, origin + 2 * step);
        assert.equal(bomb.dir, dir);
        assert.equal(bomb.due, 17);
        g.items[r.indexOfActor(g, p)] = 4;
        r.pickup(g, p, r.indexOfActor(g, p));
        assert.equal(p.bombPass, true);
        assert.equal(p.kick, false);
        r.movePlayer(g, p, 0.12);
        assert.ok((p.x - 5) * dx + (p.y - 5) * dy > 2);
        assert.equal(bomb.i, origin + 2 * step);
        p.kick = true;
        r.movePlayer(g, p, 0);
        assert.equal(p.kick, false);
        assert.equal(p.bombPass, true);
    }
});

test("A rolling bomb stops at solid terrain, crates, another rolling bomb or a living player's footprint", () =>
{
    const r = room();
    const cfg = r.settings({width: 19, height: 13, layout: "Random blocks", stones: 0, density: 0, balloons: 0, ghosts: 0});
    const g = r.makeArena(cfg, [0, 1], 73);
    const source = 3 * cfg.width + 4;
    const next = source + 1;
    const bomb = {i: source, due: null};
    g.bombs = [bomb];
    for (const terrain of [1, 2])
    {
        g.cells[next] = terrain;
        assert.equal(r.rollBomb(g, bomb, 2), false);
    }
    g.cells[next] = 0;
    g.bombs.push({i: next});
    assert.equal(r.rollBomb(g, bomb, 2), false);
    g.bombs[1] = {from: next, i: next + cfg.width, nextRoll: 1};
    assert.equal(r.rollBomb(g, bomb, 2), false);
    g.time = 1;
    Object.assign(g.players[1], {x: 5.85, y: 3, bombPass: true});
    assert.equal(r.rollBomb(g, bomb, 2), false);
    g.players[1].alive = false;
    assert.equal(r.rollBomb(g, bomb, 2), true);
    assert.equal(bomb.due, null);
    bomb.due = g.time;
    assert.equal(r.rollBomb(g, bomb, 2), false);
    assert.equal(bomb.i, next);
});

test("Kick prediction matches the authority when a monster yields or a bomb is already moving or burning", () =>
{
    for (const mode of ["kick", "pass", "moving", "burning"])
    {
        const fixture = rendererFixture();
        const r = fixture.room;
        const g = r.game;
        const p = g.players[0];
        g.time = 1;
        Object.assign(p, {x: 2, y: 3, speed: 16, kick: mode !== "pass", bombPass: mode === "pass"});
        const tile = 3 * g.config.width + 3;
        const bomb = {i: tile, due: 20, range: 2, owner: p.id};
        g.bombs.push(bomb);
        g.monsters.push({id: 0, type: 0, alive: true, x: 4.4, y: 3, fromX: 5, fromY: 3, destX: 4, destY: 3, progress: 0.6, face: 3});
        if (mode === "moving")
        {
            Object.assign(bomb, {from: tile - g.config.width, dir: 1, rollAt: 0.9, nextRoll: 1.2});
        }
        if (mode === "burning")
        {
            g.fire[tile] = {shape: "horizontalFlame", until: 1.4};
            r.igniteBomb(g, bomb);
        }
        fixture.receive(100, JSON.parse(r.snapshot(true)), 0);
        fixture.view.local.input(2, 100);
        const predicted = fixture.view.local.pose(200);
        p.input = 2;
        r.movePlayer(g, p, 0.1);
        assert.equal(predicted.x, p.x, mode);
        assert.equal(fixture.view.local.game.bombs[0].i, bomb.i, mode);
        assert.equal(bomb.i, mode === "kick" ? tile + 1 : tile);
    }
});

test("Moving bombs turn approaching monsters back and reserve both tiles until the roll finishes", () =>
{
    const r = room();
    const cfg = r.settings({width: 19, height: 13, density: 0, balloons: 1, bats: 1, ghosts: 0});
    const g = r.makeArena(cfg, [0], 19);
    const row = 3 * cfg.width;
    for (const m of g.monsters)
    {
        Object.assign(m, {x: 5.75, y: 3, fromX: 6, fromY: 3, destX: 5, destY: 3, progress: 0.25, face: 3});
    }
    const kicked = {i: row + 4, due: 30, range: 2};
    g.bombs.push(kicked);
    assert.equal(r.rollBomb(g, kicked, 2), true);
    assert.equal(kicked.i, row + 5);
    for (const m of g.monsters)
    {
        assert.equal(m.x, 5.75);
        assert.equal(m.destX, 6);
        r.move(g, m, () => 3, 1 / (m.speed * r.movementScale(cfg)));
        assert.equal(m.x, 6);
    }
    for (const m of g.monsters)
    {
        assert.equal(r.canEnter(g, m, 4, 3), false);
        assert.equal(r.canEnter(g, m, 5, 3), false);
    }
    g.time = kicked.nextRoll;
    assert.ok(g.monsters.every(m => r.canEnter(g, m, 4, 3)));

    g.bombs = [];
    for (const m of g.monsters)
    {
        Object.assign(m, {x: 5.75, fromX: 6, destX: 5, progress: 0.25, face: 3});
    }
    Object.assign(g.players[0], {x: 6, y: 3, capacity: 2});
    r.plant(g, g.players[0]);
    g.players[0].x = 5;
    r.plant(g, g.players[0]);
    for (const m of g.monsters)
    {
        r.move(g, m, () => 3, 1);
        assert.equal(m.x, 5.75);
    }
    g.bombs.shift();
    for (const m of g.monsters)
    {
        r.move(g, m, () => 3, 1 / (m.speed * r.movementScale(cfg)));
        assert.equal(m.x, 6);
    }
});

test("Releasing input stops position and distance traveled at the next simulation step", () =>
{
    const r = room();
    r.config = r.settings({density: 0, balloons: 0, ghosts: 0});
    r.enterRoom(1, "one", "Violet");
    const p = r.game.players[0];
    p.input = 2;
    r.advance(r.game, 1 / 30);
    assert.ok(p.x > 1 && p.x < 2);
    const position = [p.x, p.y, p.walk];
    p.input = 0;
    for (let i = 0; i < 20; i++)
    {
        r.advance(r.game, 1 / 30);
    }
    assert.deepEqual([p.x, p.y, p.walk], position);
    assert.equal(p.walking, false);
    p.input = 3;
    r.advance(r.game, 1 / 30);
    assert.ok(p.x < position[0]);
});

test("Bombers keep their lateral position while running, stopping and reversing between open lanes", () =>
{
    const r = room();
    const config = r.settings({width: 15, height: 15, layout: "Random blocks", stones: 0, density: 0, balloons: 0, ghosts: 0});
    const g = r.makeArena(config, [0], 157);
    const p = g.players[0];
    p.speed = 3;
    for (const dir of [1, 2, 3, 4])
    {
        const [dx, dy] = r.directions[dir];
        for (const offset of [-0.5, -0.26, 0.16, 0.5])
        {
            const x = 7 + (dx ? 0 : offset);
            const y = 7 + (dy ? 0 : offset);
            Object.assign(p, {x, y, input: dir});
            r.movePlayer(g, p, 0.45);
            assert.ok(Math.abs(p.x - x - dx * 1.35) < 0.000001);
            assert.ok(Math.abs(p.y - y - dy * 1.35) < 0.000001);
            const stopped = [p.x, p.y];
            p.input = 0;
            r.movePlayer(g, p, 0.06);
            assert.deepEqual([p.x, p.y], stopped);
            p.input = [0, 4, 3, 2, 1][dir];
            r.movePlayer(g, p, 0.45);
            assert.ok(Math.abs(p.x - x) < 0.000001 && Math.abs(p.y - y) < 0.000001);
        }
    }
});

test("Pressing either shoulder into the walls of a one-tile passage leaves the bomber in place", () =>
{
    const r = room();
    const cfg = r.settings({width: 15, height: 15, stones: 0, density: 0, layout: "Random blocks"});
    for (const forward of [1, 2, 3, 4])
    {
        const g = r.makeArena(cfg, [0], 157);
        const p = g.players[0];
        const [dx, dy] = r.directions[forward];
        const cell = (along, side) => (7 + along * dy + side * dx) * cfg.width + 7 + along * dx - side * dy;
        for (let along = -3; along <= 3; along++)
        {
            g.cells[cell(along, -1)] = 1;
            g.cells[cell(along, 1)] = 2;
        }
        g.cells[cell(-1, 0)] = 2;
        Object.assign(p, {x: 7, y: 7, speed: 4, walk: 0, face: forward});
        const [left, right] = dx ? [4, 1] : [3, 2];
        for (const input of [left, right, 0, right, left])
        {
            p.input = input;
            for (let frame = 0; frame < 18; frame++)
            {
                r.movePlayer(g, p, 1 / 120);
                assert.deepEqual([p.x, p.y, p.walk, p.walking], [7, 7, 0, false]);
                if (input)
                {
                    assert.equal(p.face, input);
                }
            }
        }
        p.input = forward;
        r.movePlayer(g, p, 0.25);
        assert.deepEqual([p.x, p.y], [7 + dx, 7 + dy]);
        p.input = r.directions.findIndex(([sx, sy]) => sx === -dy && sy === dx);
        p.wallPass = true;
        r.movePlayer(g, p, 0.25);
        assert.deepEqual([p.x, p.y], [7 + dx - dy, 7 + dy + dx]);
    }
});

test("An early turn into a one-tile elbow clears either shoulder on consecutive server and browser frames", () =>
{
    const r = room();
    const cfg = r.settings({width: 15, height: 15, stones: 0, density: 0, layout: "Random blocks"});
    for (const dir of [1, 2, 3, 4])
    {
        const [dx, dy] = r.directions[dir];
        for (const bend of [-1, 1])
        {
            const sx = -dy * bend;
            const sy = dx * bend;
            const g = r.makeArena(cfg, [0], 157);
            g.cells.fill(1);
            for (let i = 0; i <= 4; i++)
            {
                g.cells[(7 + sy * i) * cfg.width + 7 + sx * i] = 0;
                g.cells[(7 + dy * i) * cfg.width + 7 + dx * i] = 0;
            }
            const p = g.players[0];
            const run = (rate, offset) =>
            {
                Object.assign(p, {x: 7 + sx * offset, y: 7 + sy * offset, input: dir, speed: 4, walk: 0});
                // DOS starts the diagonal one pixel later when the correction decreases a coordinate.
                const diagonal = sx + sy > 0 ? 7 / 16 : 8 / 16;
                for (let tick = 0; tick < rate / 2; tick++)
                {
                    const x = p.x;
                    const y = p.y;
                    r.movePlayer(g, p, 1 / rate);
                    assert.ok(Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= p.speed / rate + 0.000001);
                    const side = (p.x - 7) * sx + (p.y - 7) * sy;
                    if (side > 0.000001)
                    {
                        const previousSide = (x - 7) * sx + (y - 7) * sy;
                        const expected = Math.max(0, Math.min(offset, diagonal) - side);
                        const traveled = (p.x - 7) * dx + (p.y - 7) * dy;
                        assert.ok(Math.abs(previousSide - side - p.speed / rate) < 0.000001);
                        assert.ok(Math.abs(traveled - expected) < 0.000001);
                    }
                    assert.equal(p.face, dir);
                }
                assert.ok((p.x - 7) * dx + (p.y - 7) * dy > 1);
                assert.ok(Math.abs((p.x - 7) * sx + (p.y - 7) * sy) < 0.000001);
                return [p.x, p.y, p.walk];
            };
            for (const offset of [6 / 16, 14 / 16])
            {
                const host = run(30, offset);
                const browser = run(120, offset);
                for (let i = 0; i < host.length; i++)
                {
                    assert.ok(Math.abs(host[i] - browser[i]) < 0.000001);
                }
            }
        }
    }
});

test("Turning beside a wall keeps the requested facing and steering stops on the floor tile center", () =>
{
    const r = room();
    const config = r.settings({width: 15, height: 15, layout: "Random blocks", stones: 0, density: 0, balloons: 0, ghosts: 0});
    for (const dir of [1, 2, 3, 4])
    {
        const g = r.makeArena(config, [0], 157);
        const p = g.players[0];
        const [dx, dy] = r.directions[dir];
        const along = dx ? "x" : "y";
        const side = dx ? "y" : "x";
        const sign = dx || dy;
        const cell = (forward, lateral) => (7 + forward * dy + (dx ? lateral : 0)) * config.width + 7 + forward * dx + (dy ? lateral : 0);
        const reset = offset =>
        {
            Object.assign(p, {x: 7, y: 7, input: dir, speed: 16, kick: false, bombPass: false, wallPass: false});
            p[side] += offset;
            g.bombs = [];
        };
        for (const sideSign of [-1, 1])
        {
            g.cells[cell(1, sideSign)] = 1;
            reset(sideSign * 0.3125);
            p.speed = 3.75;
            r.movePlayer(g, p, 1 / 30);
            assert.ok(sign * (p[along] - 7) > 0);
            assert.ok(sideSign * (p[side] - 7) < 0.3125);
            assert.equal(p.face, dir);
            const held = [p.x, p.y];
            p.input = 0;
            r.movePlayer(g, p, 0.3);
            assert.deepEqual([p.x, p.y], held);
            assert.equal(p.face, dir);
            p.input = dir;
            r.movePlayer(g, p, 0.35);
            assert.ok(sign * (p[along] - 7) > 0.9);
            assert.equal(p[side], 7);
            assert.equal(p.face, dir);
            reset(sideSign);
            r.movePlayer(g, p, 0.25);
            assert.equal(p[along], 7);
            assert.equal(p[side], 7 + sideSign);
            for (let u = 1; u <= 4; u++)
            {
                g.cells[cell(u, sideSign)] = 1;
            }
            reset(sideSign * 0.3125);
            r.movePlayer(g, p, 0.004);
            assert.ok(sideSign * (p[side] - 7) < 0.3125);
            assert.ok(sign * (p[along] - 7) > 0);
            assert.equal(p.face, dir);
            r.movePlayer(g, p, 0.125);
            assert.equal(p[side], 7);
            assert.ok(sign * (p[along] - 7) > 1.5);
            for (let u = 1; u <= 4; u++)
            {
                g.cells[cell(u, sideSign)] = 0;
            }
        }
        for (const obstruction of ["stone", "crate", "bomb"])
        {
            reset(0);
            const tile = cell(3, 0);
            g.cells[tile] = obstruction === "stone" ? 1 : obstruction === "crate" ? 2 : 0;
            if (obstruction === "bomb")
            {
                g.bombs.push({i: tile, owner: 25});
            }
            r.movePlayer(g, p, 0.5);
            const stopped = obstruction === "bomb" ? 2.125 : 2;
            assert.equal(sign * (p[along] - 7), stopped);
            assert.equal(p[side], 7);
            p.wallPass = obstruction === "crate";
            p.bombPass = obstruction === "bomb";
            r.movePlayer(g, p, 0.0625);
            assert.equal(sign * (p[along] - 7), stopped + (obstruction === "stone" ? 0 : 1));
            g.cells[tile] = 0;
        }
        reset(0);
        r.plant(g, p);
        r.movePlayer(g, p, 0.094);
        p.input = [0, 4, 3, 2, 1][dir];
        r.movePlayer(g, p, 0.5);
        assert.equal(sign * (p[along] - 7), 0.875);
        p.kick = true;
        const blocker = {alive: true, x: 7 - dx, y: 7 - dy};
        blocker[side] += 0.65;
        g.players.push(blocker);
        r.movePlayer(g, p, 0.02);
        assert.equal(g.bombs[0].i, cell(0, 0));
        g.players.pop();
        r.movePlayer(g, p, 0.02);
        assert.equal(g.bombs[0].i, cell(-1, 0));
        assert.ok(sign * (p[along] - 7) < 0.875);
    }
});

test("A bomber keeps its line across open lanes and guides both shoulders only next to solid corners", () =>
{
    const r = room();
    const g = r.makeArena(r.settings({width: 15, height: 15, stones: 0, density: 0, layout: "Random blocks"}), [0], 157);
    const p = g.players[0];
    for (const dir of [1, 2, 3, 4])
    {
        const [dx, dy] = r.directions[dir];
        const along = dx ? "x" : "y";
        const side = dx ? "y" : "x";
        const sign = dx || dy;
        for (const sideSign of [-1, 1])
        {
            const x = 7 + dx + (dy ? sideSign : 0);
            const y = 7 + dy + (dx ? sideSign : 0);
            const tile = y * g.config.width + x;
            Object.assign(p, {x: 7, y: 7, input: dir, speed: 4});
            p[side] += sideSign * 0.43;
            p[along] -= sign;
            const freeLine = p[side];
            g.cells[tile] = 2;
            r.movePlayer(g, p, 0.125);
            assert.equal(p[side], freeLine);
            p.wallPass = true;
            r.movePlayer(g, p, 0.5);
            assert.equal(p[side], freeLine);
            p.wallPass = false;
            for (const overlap of [0.13, 0.27, 0.49, 0.72])
            {
                const split = parts =>
                {
                    Object.assign(p, {x: 7, y: 7, input: dir, walk: 0});
                    p[side] += sideSign * overlap;
                    p[along] -= sign * 0.45;
                    for (const seconds of parts)
                    {
                        r.movePlayer(g, p, seconds);
                        assert.equal(g.cells[r.indexOfActor(g, p)], 0);
                    }
                    return [p.x, p.y, p.walk];
                };
                const large = split([0.4]);
                const server = split(Array(12).fill(1 / 30));
                const browser = split(Array(48).fill(1 / 120));
                for (let i = 0; i < large.length; i++)
                {
                    assert.ok(Math.abs(large[i] - server[i]) < 0.000001);
                    assert.ok(Math.abs(large[i] - browser[i]) < 0.000001);
                }
            }
            g.cells[tile] = 0;
        }
    }
});

test("Local corner prediction follows the host path between snapshots and release stops mid turn", () =>
{
    const f = rendererFixture();
    const r = f.room;
    const g = r.game;
    const p = g.players[0];
    g.cells.fill(0);
    g.cells[4 * g.config.width + 4] = 1;
    Object.assign(p, {x: 2.90, y: 3.32, speed: 4});
    f.receive(1000, JSON.parse(r.snapshot(true)), 0);
    const local = f.view.local;
    local.input(2, 1000);
    p.input = 2;
    for (let tick = 1; tick <= 2; tick++)
    {
        r.movePlayer(g, p, 1 / 30);
        for (let frame = 3; frame > 0; frame--)
        {
            local.pose(1000 + (tick - frame / 4) * 1000 / 30);
        }
        const predicted = local.pose(1000 + tick * 1000 / 30);
        assert.ok(Math.abs(predicted.x - p.x) < 0.000001);
        assert.ok(Math.abs(predicted.y - p.y) < 0.000001);
    }
    assert.ok(p.y < 3.32 && p.y > 3.125);
    local.input(0, 1000 + 2000 / 30);
    p.input = 0;
    r.movePlayer(g, p, 1 / 30);
    const stopped = local.pose(1300);
    assert.ok(Math.abs(stopped.x - p.x) < 0.000001);
    assert.ok(Math.abs(stopped.y - p.y) < 0.000001);
    assert.equal(stopped.moving, false);
});

test("Looking ahead for a corner never kicks a bomb before the footprint touches it", () =>
{
    const r = room();
    const g = r.makeArena(r.settings({width: 15, height: 15, stones: 0, density: 0, layout: "Random blocks"}), [0], 157);
    const p = g.players[0];
    Object.assign(p, {x: 3.9, y: 5.1, input: 2, speed: 4, kick: true});
    const tile = 5 * g.config.width + 5;
    const bomb = {i: tile, owner: 1, due: 15};
    g.bombs.push(bomb);
    r.movePlayer(g, p, 0.05);
    assert.equal(bomb.i, tile);
    assert.ok(Math.abs(p.x - 4.1) < 0.000001);
    assert.equal(p.y, 5.1);
    r.movePlayer(g, p, 0.025 / 4);
    assert.equal(bomb.i, tile + 1);
    assert.ok(Math.abs(p.x - 4.125) < 0.000001);
});

test("The default bomber can wait half a second and still reach cover after planting in a corner", () =>
{
    const r = room();
    for (const layout of r.layouts)
    {
        const cfg = r.settings({seats: 2, density: 100, stones: 75, balloons: 0, ghosts: 0, layout});
        assert.equal(r.settings(cfg).speed, 3.75);
        const g = r.makeArena(cfg, [0, 1], 1048);
        const bomber = g.players[0];
        r.plant(g, bomber);
        for (let tick = 0; tick < 80; tick++)
        {
            if (tick >= 15 && bomber.x < 3)
            {
                bomber.input = 2;
            }
            else if (bomber.x >= 3 && bomber.y < 2)
            {
                bomber.input = 1;
            }
            else
            {
                bomber.input = 0;
            }
            r.advance(g, 1 / 30);
        }
        assert.ok(bomber.x >= 3 && bomber.y >= 2, layout);
        assert.equal(bomber.alive, true, layout);
        assert.equal(g.bombs.length, 0, layout);
    }
});

test("A crowded group of monsters respects both ends of a rolling bomb until its starting tile clears", () =>
{
    const r = room();
    const options = r.settings({width: 19, height: 19, layout: "Random blocks", stones: 0,
        density: 0, ghosts: 0, balloons: 8});
    const g = r.makeArena(options, [0], 23);
    const row = options.width * 3;
    const [left, right] = g.monsters;
    for (const [actor, x] of [[left, 3], [right, 6]])
    {
        Object.assign(actor, {x, destX: x, fromX: x, y: 3, destY: 3, fromY: 3, progress: 1});
    }
    r.monsterDirection = (_game, actor) =>
    {
        if (actor === left)
        {
            return 2;
        }
        if (actor === right)
        {
            return 3;
        }
        return 0;
    };
    g.bombs = [5, 11, 13, 15].map(x => ({i: row + x, due: null, range: 1}));
    Object.assign(g.bombs[0], {from: row + 4, nextRoll: 0.15});
    for (let step = 0; step < 4; step++)
    {
        r.advance(g, 1 / 30);
    }
    assert.equal(left.x, 3);
    assert.equal(right.x, 6);
    r.advance(g, 1 / 30);
    assert.ok(left.x > 3);
    assert.equal(right.x, 6);
});

test("A blast hits the players on its tiles when it arrives and a later blast can hit there again", () =>
{
    const r = room();
    const cfg = r.settings({width: 13, height: 13, seats: 4, density: 0, stones: 0, layout: "Random blocks", balloons: 0, ghosts: 0});
    const g = r.makeArena(cfg, [0, 1, 2, 3], 275);
    const tile = 5 * cfg.width + 5;
    const [standing, arriving, enteringLater, escaping] = g.players;
    Object.assign(standing, {x: 5, y: 5});
    Object.assign(arriving, {x: 6, y: 4.49, input: 1, speed: 4});
    Object.assign(enteringLater, {x: 5, y: 4.30, input: 1, speed: 4});
    Object.assign(escaping, {x: 4, y: 5.49, input: 1, speed: 4});
    g.bombs.push({i: tile - 2, range: 3, due: 0, owner: 0});
    r.advance(g, 1 / 30);
    assert.equal(standing.alive, false);
    assert.equal(arriving.alive, false);
    assert.ok(enteringLater.alive && escaping.alive);
    r.advance(g, 1 / 30);
    assert.equal(r.indexOfActor(g, enteringLater), tile);
    assert.ok(g.fire[tile].until > g.time);
    enteringLater.input = 0;
    r.advance(g, 1 / 30);
    assert.ok(enteringLater.alive);
    g.bombs.push({i: tile + 2, range: 2, due: g.time, owner: 1});
    r.advance(g, 1 / 30);
    assert.equal(enteringLater.alive, false);
    assert.ok(escaping.alive);
});

test("Protection expiring in a fading flame costs a heart only if a fresh blast reaches the player", () =>
{
    const r = room();
    const cfg = r.settings({density: 0, stones: 0, layout: "Random blocks", balloons: 0, ghosts: 0});
    for (const protection of ["vest", "guard", "heartUntil"])
    {
        const g = r.makeArena(cfg, [0, 1], 276);
        const p = g.players[0];
        const tile = r.indexOfActor(g, p);
        p[protection] = 2 / 30;
        p.hearts = 1;
        g.bombs.push({i: tile + 1, range: 1, due: 0, owner: 1});
        r.advance(g, 1 / 30);
        assert.equal(p.hearts, 1, protection);
        r.advance(g, 2 / 30);
        assert.ok(g.fire[tile].until > g.time);
        assert.equal(p.hearts, 1, protection);
        g.bombs.push({i: tile + cfg.width, range: 1, due: g.time, owner: 1});
        r.advance(g, 1 / 30);
        assert.equal(p.hearts, 0, protection);
        assert.equal(p.heartUntil, g.time + 2, protection);
        assert.ok(p.alive);
    }
});

test("A snapshot updates a renewed flame and removes only the tiles whose time has expired", () =>
{
    const r = room();
    r.config = r.settings({density: 0, balloons: 0, ghosts: 0});
    r.enterRoom(1, "first", "Alex");
    const g = r.game;
    const tile = 3 * g.config.width + 3;
    const flames = full => JSON.parse(r.snapshot(full)).fire;
    r.lightFlame(g, tile, "flameEndRight", 2);
    r.lightFlame(g, tile + 1, "horizontalFlame", 2);
    const first = flames(true);
    assert.deepEqual(flames(false), first);
    r.advance(g, 0.2);
    r.lightFlame(g, tile, "verticalFlame", 5);
    const renewed = flames(false)[tile];
    assert.equal(renewed.shape, "explosionFlame");
    assert.equal(renewed.range, 5);
    assert.ok(renewed.until > first[tile].until);
    r.advance(g, 0.3);
    assert.deepEqual(flames(true), {[tile]: renewed});
    r.advance(g, 0.2);
    assert.deepEqual(flames(false), {});
});

test("Flames meet stone and crates with a straight face and expire after the blast", () =>
{
    const r = room();
    r.config = r.settings({density: 0, balloons: 0, ghosts: 0, range: 70});
    r.enterRoom(1, "one", "Jade");
    const g = r.game;
    const origin = g.config.width * 3 + 3;
    g.cells[origin + 3] = 2;
    g.cells[origin - 2] = 1;
    g.bombs = [{i: origin, due: 0, range: 70}];
    r.advance(g, 1 / 30);
    assert.equal(g.fire[origin + 2].shape, "horizontalFlame");
    assert.equal(g.fire[origin - 1].shape, "horizontalFlame");
    assert.equal(g.fire[origin + 2].range, 70);
    assert.equal(g.fire[origin + 3], undefined);
    for (let i = 0; i < 16; i++)
    {
        r.advance(g, 1 / 30);
    }
    assert.equal(Object.keys(g.fire).length, 0);
});

test("Two flame tips meeting along a corridor form a straight flame until a perpendicular arm reaches it", () =>
{
    const r = room();
    r.config = r.settings({density: 0, balloons: 0, ghosts: 0});
    r.enterRoom(1, "one", "Jade");
    const g = r.game;
    const w = g.config.width;
    const center = 5 * w + 5;
    g.bombs = [{i: center - 2, due: 0, range: 2}, {i: center + 2, due: 0, range: 2}];
    r.explode(g);
    assert.equal(g.fire[center].shape, "horizontalFlame");
    g.bombs = [{i: center - 2 * w, due: 0, range: 2}];
    r.explode(g);
    assert.equal(g.fire[center].shape, "explosionFlame");
});

test("Admin authority, selected setup screen and player identity survive reopening the tab", () =>
{
    const r = room();
    r.enterRoom(1, "first", "Alex");
    r.enterRoom(2, "second", "Robin");
    r.command(2, true, JSON.stringify({type: "settings", config: {seats: 1}}));
    assert.equal(r.config.seats, 4);
    r.command(1, false, JSON.stringify({type: "page", page: 3}));
    assert.equal(JSON.parse(r.snapshot(false)).page, 3);
    r.command(1, false, JSON.stringify({type: "color", color: 11}));
    r.leaveRoom(1);
    r.enterRoom(3, "first", "Alex");
    const restored = JSON.parse(r.snapshot(true));
    assert.equal(restored.admin, 3);
    assert.deepEqual(restored.members.find(m => m[0] === 3), [3, 0, true, 11, "Alex"]);
    r.leaveRoom(3);
    for (let i = 0; i < 2710; i++)
    {
        r.tick();
    }
    assert.equal(JSON.parse(r.snapshot(false)).admin, 2);
});

test("A completed solo game starts a fresh playable rematch with the same suit", () =>
{
    const r = room();
    r.config = r.settings({fuse: 500, density: 0, balloons: 0, ghosts: 0});
    r.enterRoom(1, "first", "Alex");
    r.command(1, false, '{"type":"color","color":12}');
    r.command(1, false, '{"type":"start"}');
    assert.equal(r.phase, "Countdown");
    for (let i = 0; i < 60; i++)
    {
        r.tick();
    }
    r.command(1, false, '{"type":"bomb"}');
    for (let i = 0; i < 20; i++)
    {
        r.tick();
    }
    assert.equal(r.phase, "Finished");
    assert.equal(r.game.events.some(e => e[1] === "death"), true);
    r.command(1, false, '{"type":"rematch"}');
    assert.equal(r.phase, "Countdown");
    assert.equal(r.roundNumber, 2);
    assert.equal(r.game.players[0].color, 12);
    assert.equal(r.game.players[0].alive, true);
    assert.equal(r.game.bombs.length, 0);
});


test("Unfinished matches advance directly, retain trophies and return to setup only at the end", () =>
{
    const r = room();
    r.config = r.settings({rounds: 2, balloons: 0, ghosts: 0});
    r.enterRoom(1, "first", "Alex");
    r.enterRoom(2, "second", "Robin");
    const send = (msg) => r.command(1, false, JSON.stringify(msg));
    function ticks(count)
    {
        for (let i = 0; i < count; i++)
        {
            r.tick();
        }
    }
    send({type: "start"});
    const countdown = JSON.parse(r.snapshot(true));
    assert.ok(countdown.members.every(member => member[4] === ""));
    assert.equal(countdown.lineup, undefined);
    ticks(60);
    const active = JSON.parse(r.snapshot(true));
    assert.ok(active.match.scores.every(score => score.name === ""));
    assert.ok(!JSON.stringify(active).includes("Robin"));
    r.game.players[1].alive = false;
    r.tick();
    const result = JSON.parse(r.snapshot(true));
    assert.equal(result.resultRevealTicks, 20);
    assert.equal(result.resultTotalTicks, 248);
    assert.equal(result.championTicks, undefined);
    assert.equal(result.roundWinner, 0);
    assert.equal(result.match.completed, 1);
    assert.equal(result.match.scores[0].name, "Alex");
    assert.equal(result.match.scores[0].trophies, 1);
    r.leaveRoom(1);
    r.enterRoom(7, "first", "Alex");
    r.enterRoom(3, "viewer", "Viewer");
    ticks(result.resultTotalTicks - 1);
    assert.equal(r.phase, "Finished");
    ticks(1);
    assert.equal(r.phase, "Countdown");
    assert.equal(r.roundNumber, 2);
    assert.equal(r.members.find(m => m.id === 7).seat, 0);
    r.command(7, false, JSON.stringify({type: "settings", config: {rounds: 1}}));
    assert.equal(r.config.rounds, 2);
    r.command(7, false, '{"type":"start"}');
    ticks(60);
    r.game.players.forEach(p =>
    {
        p.alive = false;
    });
    r.tick();
    const final = JSON.parse(r.snapshot(false));
    assert.equal(final.round, 2);
    assert.equal(final.result, "Draw");
    assert.equal(final.roundWinner, -1);
    assert.equal(final.match.completed, 2);
    assert.deepEqual(final.match.scores.map(s => s.trophies), [1, 0, 0]);
    assert.equal(final.championTicks, 240);
    ticks(final.resultRevealTicks);
    assert.equal(JSON.parse(r.snapshot(false)).resultTicks, final.championTicks + 180);
    ticks(179);
    assert.equal(JSON.parse(r.snapshot(false)).resultTicks, final.championTicks + 1);
    r.publish();
    ticks(1);
    assert.ok(r.publish());
    const championship = JSON.parse(r.snapshot(false));
    assert.equal(championship.resultTicks, championship.championTicks);
    assert.equal(championship.match.scores[0].name, "Alex");
    ticks(239);
    assert.equal(r.phase, "Finished");
    ticks(1);
    assert.equal(r.phase, "Lobby");
    assert.equal(JSON.parse(r.snapshot(true)).championTicks, undefined);
    assert.equal(JSON.parse(r.snapshot(true)).match.scores[0].trophies, 1);
    r.command(7, false, '{"type":"start"}');
    const fresh = JSON.parse(r.snapshot(true));
    assert.equal(fresh.round, 1);
    assert.equal(fresh.match.completed, 0);
    assert.ok(fresh.match.scores.every(s => s.trophies === 0));
});

test("A championship tie survives reconnects and expiring seats for the full ceremony", () =>
{
    const r = room();
    r.config = r.settings({seats: 2, rounds: 2, balloons: 0, ghosts: 0});
    r.enterRoom(1, "a", "Alex");
    r.enterRoom(2, "b", "Robin");
    r.startRound();
    for (const loser of [0, 1])
    {
        while (r.phase === "Countdown")
        {
            r.tick();
        }
        r.game.players[loser].alive = false;
        r.tick();
        if (loser === 0)
        {
            while (r.phase === "Finished")
            {
                r.tick();
            }
        }
    }
    while (r.readyTicks > 180)
    {
        r.tick();
    }
    r.leaveRoom(2);
    r.enterRoom(3, "b", "Robin");
    r.enterRoom(4, "s", "Watcher");
    const rejoined = JSON.parse(r.snapshot(true));
    assert.equal(rejoined.championTicks, 240);
    assert.equal(rejoined.resultTicks, 180);
    assert.deepEqual(rejoined.match.scores.map(score => [score.name, score.trophies]), [["Alex", 1], ["Robin", 1]]);
    assert.ok(rejoined.members.some(m => m[0] === 4 && m[1] === -1));
    r.leaveRoom(1);
    r.leaveRoom(3);
    for (const m of r.members)
    {
        if (!m.online)
        {
            m.expires = r.clock;
        }
    }
    r.tick();
    const watching = JSON.parse(r.snapshot(true));
    assert.equal(watching.phase, "Finished");
    assert.equal(watching.resultTicks, 179);
    assert.deepEqual(watching.match.scores, rejoined.match.scores);
    for (let tick = 0; tick < 179; tick++)
    {
        r.tick();
    }
    assert.equal(r.phase, "Lobby");
    assert.equal(r.members[0].seat, 0);
});

test("A one-round solo ceremony awards a trophy only for clearing the arena", () =>
{
    for (const cleared of [false, true])
    {
        const r = room();
        r.config = r.settings({seats: 1, rounds: 1, balloons: 1, ghosts: 0});
        r.enterRoom(1, "solo", "Solo");
        r.startRound();
        while (r.phase === "Countdown")
        {
            r.tick();
        }
        if (cleared)
        {
            r.game.monsters[0].alive = false;
        }
        else
        {
            r.game.players[0].alive = false;
        }
        r.tick();
        const final = JSON.parse(r.snapshot(true));
        assert.equal(final.phase, "Finished");
        assert.equal(final.result, cleared ? "Arena cleared" : "Game over");
        assert.equal(final.roundWinner, cleared ? 0 : -1);
        assert.equal(final.match.scores[0].trophies, cleared ? 1 : 0);
        assert.equal(final.championTicks, 240);
        assert.equal(final.resultTotalTicks, final.resultRevealTicks + 180 + final.championTicks);
    }
});


test("The inter-round fade waits for all four seconds of the last bomber's death", () =>
{
    const r = room();
    r.config = r.settings({seats: 2, rounds: 2, balloons: 0, ghosts: 0});
    r.enterRoom(1, "first", "Alex");
    r.enterRoom(2, "second", "Robin");
    r.startRound();
    for (let tick = 0; tick < 60; tick++)
    {
        r.tick();
    }
    const bomber = r.game.players[1];
    const tile = r.indexOfActor(r.game, bomber);
    r.game.bombs.push({i: tile, range: 1, due: r.game.time, owner: bomber.id});
    r.tick();
    const result = JSON.parse(r.snapshot(true));
    assert.equal(result.phase, "Finished");
    assert.equal(result.playerDeathSeconds, 4);
    assert.equal(result.roundWinner, r.game.players[0].id);
    assert.equal(result.resultRevealTicks, 120);
    assert.equal(result.resultTotalTicks, 348);
    for (let tick = 0; tick < 120; tick++)
    {
        r.tick();
    }
    assert.equal(JSON.parse(r.snapshot(false)).resultTicks, 228);
    for (let tick = 0; tick < 180; tick++)
    {
        r.tick();
    }
    assert.equal(JSON.parse(r.snapshot(false)).resultTicks, 48);
    for (let tick = 0; tick < 48; tick++)
    {
        r.tick();
    }
    assert.equal(r.phase, "Countdown");
    assert.equal(r.roundNumber, 2);
});

test("The intro holds every player for exactly two seconds", () =>
{
    const r = room();
    r.enterRoom(1, "one", "Alex");
    r.command(1, false, '{"type":"start"}');
    assert.equal(JSON.parse(r.snapshot(false)).introTicks, 60);
    for (let i = 0; i < 59; i++)
    {
        r.command(1, false, '{"type":"move","dir":2}');
        r.command(1, false, '{"type":"bomb"}');
        r.tick();
    }
    assert.equal(r.phase, "Countdown");
    assert.equal(r.game.players[0].x, 1);
    assert.equal(r.game.bombs.length, 0);
    r.tick();
    assert.equal(r.phase, "Playing");
    r.command(1, false, '{"type":"bomb"}');
    assert.equal(r.game.bombs.length, 1);
});

test("Every random floor and breakable cell is reachable once crates are cleared", () =>
{
    const r = room();
    for (const [w,h] of [[9,9],[10,24],[29,10],[51,51]])
    {
        for (const stones of [0,24,75])
        {
            for (const seed of [0,1,19,101])
            {
                const cfg = r.settings({width:w, height:h, seats:16, layout:"Random blocks", stones, density:100, balloons:0, ghosts:0});
                const g = r.makeArena(cfg, Array.from({length:16},(_,i) => i), seed);
                const first = r.indexOfActor(g,g.players[0]);
                const seen = new Set([first]);
                const todo = [first];
                while (todo.length)
                {
                    const at = todo.pop();
                    for (const next of [at-1,at+1,at-w,at+w])
                    {
                        if (g.cells[next] !== 1 && !seen.has(next))
                        {
                            seen.add(next);
                            todo.push(next);
                        }
                    }
                }
                assert.equal(seen.size,g.cells.filter(c => c !== 1).length);
                for (const p of g.players)
                {
                    const origin = r.indexOfActor(g,p);
                    assert.equal(g.cells[origin],0);
                    assert.ok([1,-1,w,-w].filter(d => g.cells[origin+d] === 0).length >= 2);
                    const dx = p.x <= (w-1)/2 ? 1 : -1;
                    const dy = p.y <= (h-1)/2 ? 1 : -1;
                    assert.equal(g.cells[origin+2*dx+dy*w],0);
                }
            }
        }
    }
});

test("Scenery and its palette do not affect layout, outside spawns or central loot", () =>
{
    const r = room();
    const ids = Array.from({length:16},(_,i) => i);
    const options = {width:10,height:11,seats:16,drops:80,balloons:0,ghosts:0,layout:"Center cache"};
    for (let i = 0; i < r.itemNames.length; i++)
    {
        options["weight"+i] = i === 7 ? 1 : 0;
    }
    const reference = r.makeArena(r.settings(options),ids,133);
    for (const world of r.environments)
    {
        for (const appearance of r.appearances[world] || ["Original"])
        {
            const g = r.makeArena(r.settings({...options,environment:world,appearance}),ids,133);
            assert.deepEqual(g.cells,reference.cells);
            assert.deepEqual(g.items,reference.items);
            assert.ok(g.players.every(p => p.x===1 || p.y===1 || p.x===8 || p.y===9));
            assert.equal(new Set(g.players.map(p=>p.y*10+p.x)).size,16);
            const visible = Object.keys(g.items).filter(i => g.cells[i]===0);
            assert.ok(visible.length>0);
            assert.ok(visible.every(i => g.items[i]===7 && i%10>1 && i%10<8));
        }
    }
    const even = r.makeArena(r.settings({...options,layout:"Even grid"}),ids,133);
    const scatter = r.makeArena(r.settings({...options,layout:"Random blocks"}),ids,133);
    assert.notDeepEqual(reference.cells,even.cells);
    assert.notDeepEqual(even.cells,scatter.cells);
});


test("Prediction responds before a server tick, reconciles releases, and respects bombs and walls", () =>
{
    const r = room();
    r.window = {stepBomber: r.movePlayer};
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/web/render.js"), "utf8"), r);
    const motion = vm.runInContext("new LocalMotion()", r);
    r.config = r.settings({width: 9, height: 9, density: 0, balloons: 0, ghosts: 0});
    r.enterRoom(1, "one", "Alex");
    r.phase = "Playing";
    const board = {config: r.config, cells: r.game.cells.slice()};
    const snapshot = () => JSON.parse(r.snapshot(false));
    motion.accept(snapshot(), 0, board, 1000);
    const seq = motion.input(2, 1000);
    assert.ok(Math.abs(motion.pose(1040).x - (1 + r.config.speed * .04)) < 0.000001);
    assert.equal(r.game.players[0].x, 1);
    r.command(1, false, JSON.stringify({type: "move", dir: 2, seq}));
    r.tick();
    r.tick();
    motion.accept(snapshot(), 0, board, 1070);
    const stop = motion.input(0, 1080);
    const x = motion.pose(1080).x;
    assert.equal(motion.pose(1110).x, x);
    r.command(1, false, JSON.stringify({type: "move", dir: 0, seq: stop}));
    assert.equal(snapshot().players[0][17], stop);
    motion.accept(snapshot(), 0, board, 1120);
    assert.ok(Math.abs(motion.pose(1200).x - x) < 0.00001);
    const blocked = vm.runInContext("new LocalMotion()", r);
    const origin = snapshot();
    origin.players[0][1] = 1;
    origin.bombs = [11];
    blocked.accept(origin, 0, board, 2000);
    blocked.input(2, 2000);
    assert.equal(blocked.pose(2100).x, 1.125);
    origin.bombs = [];
    board.cells[11] = 1;
    const wall = vm.runInContext("new LocalMotion()", r);
    wall.accept(origin, 0, board, 2200);
    wall.input(2, 2200);
    assert.equal(wall.pose(2270).x, 1);
    origin.players[0][5] = false;
    wall.accept(origin, 0, board, 2300);
    const death = wall.pose(2310);
    assert.equal(death.x, 1);
    assert.equal(death.moving, false);
    assert.equal(wall.active, false);
});

test("The local bomber keeps moving through missing snapshots until release or a known wall", () =>
{
    const f = rendererFixture();
    const initial = JSON.parse(f.room.snapshot(true));
    f.receive(1000, initial, 0);
    const local = f.view.local;
    const speed = initial.players[0][10];
    local.input(2, 1000);
    assert.equal(local.pose(1300).x, 1 + speed * 0.3);
    const released = local.input(0, 1370);
    const end = local.pose(1370).x;
    assert.ok(Math.abs(end - (1 + speed * 0.37)) < 0.000001);
    assert.equal(local.pose(1490).x, end);
    const confirmed = JSON.parse(f.room.snapshot(false));
    Object.assign(confirmed.players[0], {1: end, 17: released, 18: 0.37, 19: 0});
    confirmed.time = 0.49;
    f.receive(1495, confirmed, 0);
    assert.equal(local.pose(1500).x, end);
    local.input(2, 1500);
    const limit = local.pose(1995).x;
    assert.ok(Math.abs(limit - (end + speed * 0.495)) < 0.000001);
    assert.ok(local.pose(2700).x > limit);
    assert.equal(local.pose(4500).x, 7);
});

test("A blocked turn holds the displayed position through a network correction", () =>
{
    const f = rendererFixture();
    const bomber = f.room.game.players[0];
    bomber.x = 1;
    bomber.y = 2.08;
    f.receive(0, JSON.parse(f.room.snapshot(true)), 0);
    bomber.y = 2;
    f.receive(50, JSON.parse(f.room.snapshot(false)), 0);
    const local = f.view.local;
    const before = local.pose(50);
    assert.equal(before.y, 2.08);
    for (const [at, dir] of [[60, 2], [100, 3], [150, 0]])
    {
        local.input(dir, at);
        const held = local.pose(at + 25);
        assert.equal(held.x, before.x);
        assert.equal(held.y, before.y);
        assert.equal(held.moving, false);
    }
    local.input(4, 220);
    const resumed = local.pose(300);
    assert.ok(resumed.moving);
    assert.ok(Math.abs(resumed.y - (2 - bomber.speed * .08)) < 0.000001);
});

test("Unacknowledged movement survives old snapshots and a reversal responds on the next frame", () =>
{
    const f = rendererFixture();
    const s = JSON.parse(f.room.snapshot(true));
    const localSpeed = s.players[0][10];
    f.receive(1000, s, 0);
    const local = f.view.local;
    local.input(2, 1000);
    for (const at of [1090, 1139, 1210, 1380, 1550, 1650])
    {
        s.time = (at - 1000) / 1000;
        f.receive(at, s, 0);
        const expected = 1 + localSpeed * s.time;
        assert.ok(Math.abs(local.player.x - expected) < 0.000001);
        assert.ok(Math.abs(local.pose(at).x - expected) < 0.000001);
    }
    local.input(3, 1650);
    assert.ok(Math.abs(local.pose(1670).x - (1 + localSpeed * 0.63)) < 0.000001);
});

test("A large local correction stays continuous through packets, bomb placement and death", () =>
{
    for (const terminal of [false, true])
    {
        const f = rendererFixture();
        const s = JSON.parse(f.room.snapshot(true));
        const actor = s.players[0];
        actor[1] = 2;
        actor[2] = 3;
        f.receive(1000, s, 0);
        const local = f.view.local;
        const before = local.pose(1050);
        actor[1] = 6;
        actor[2] = 5;
        actor[5] = !terminal;
        f.receive(1050, s, 0);
        assert.deepEqual(local.pose(1050), before);
        assert.equal(local.player.x, 6);
        if (!terminal)
        {
            f.view.predictBomb(0, 1050);
            assert.equal(f.view.pendingBombs[0].i, 5 * f.room.config.width + 6);
        }
        let pose = before;
        for (let at = 1066; at <= 2650; at += 16)
        {
            const previous = pose;
            pose = local.pose(at);
            assert.ok(Math.hypot(pose.x - previous.x, pose.y - previous.y) <= 8 * 0.016 + 0.000001);
            assert.ok(pose.x >= previous.x && pose.y >= previous.y);
            f.receive(at, s, 0);
            assert.deepEqual(local.pose(at), pose);
        }
        assert.equal(pose.x, 6);
        assert.equal(pose.y, 5);
        actor[1] = 1;
        f.receive(2700, s, 0);
        const wake = local.pose(5700);
        assert.ok(wake.x < 6 && wake.x >= 6 - 8 * 0.032 - 0.000001);
    }
});

test("Releasing across an open tile boundary holds the nearest point inside the host tile", () =>
{
    const f = rendererFixture();
    const bomber = f.room.game.players[0];
    bomber.x = 3.46;
    bomber.y = 3;
    bomber.speed = 2;
    f.receive(1000, JSON.parse(f.room.snapshot(true)), 0);
    const local = f.view.local;
    local.input(2, 1000);
    const stopped = local.input(0, 1030);
    const before = local.pose(1030);
    assert.equal(before.x, 3.52);
    const update = JSON.parse(f.room.snapshot(false));
    update.players[0][17] = stopped;
    f.receive(1100, update, 0);
    const corrected = local.pose(1200).x;
    assert.equal(Math.round(corrected), Math.round(bomber.x));
    assert.ok(Math.abs(corrected - 3.5) < 0.00001);
    assert.equal(local.pose(1400).x, corrected);
});

test("A stopped bomber finishes its current walking cycle in place and stands facing the same direction", () =>
{
    const r = room();
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/web/render.js"), "utf8"), r);
    const gait = vm.runInContext("new WalkCycle()", r);
    assert.equal(gait.frame(0, true, 100), 0);
    assert.equal(gait.frame(0, true, 200), 0);
    assert.equal(gait.frame(0, true, 266), 0);
    assert.equal(gait.frame(0, true, 267), 1);
    assert.equal(gait.frame(0, true, 433), 1);
    assert.equal(gait.frame(0, true, 434), 0);
    assert.equal(gait.frame(0, true, 601), 2);
    assert.equal(gait.frame(0, false, 621), 2);
    assert.equal(gait.frame(0, false, 768), 0);
    assert.equal(gait.frame(0, false, 3300), 0);
    assert.equal(gait.frame(1, false, 3300), 0);
});

function rendererFixture()
{
    const r = room();
    let now = 0;
    r.performance = {now: () => now};
    r.window = {stepBomber: r.movePlayer, bombSite: r.bombSite, skullMoveSeconds: r.skullMoveSeconds, canCrossTerrain: r.canCrossTerrain};
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/web/render.js"), "utf8"), r);
    r.config = r.settings({width: 9, height: 9, density: 0, balloons: 0, ghosts: 0});
    r.enterRoom(1, "local", "Alex");
    r.enterRoom(2, "remote", "Robin");
    r.phase = "Playing";
    const view = vm.runInContext("Object.create(ArenaView.prototype)", r);
    const drawn = [];
    view.players = {};
    view.atlas = JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/web/sprites.json"), "utf8"));
    view.canvas = {width: 144};
    view.scale = 1;
    view.cacheGround = () =>
    {
    };
    view.ctx = {
        drawImage(image, sx, sy, sw, sh, dx, dy)
        {
            if (image === view.players)
            {
                const frame = sx / 24;
                drawn.push({frame, color: sy / 26, x: dx + 4, y: dy + 10});
            }
        },
        measureText: () => ({width: 5}),
        fillRect()
        {
        },
        fillText()
        {
        }
    };
    return {
        room: r,
        view,
        receive(t, packet, seat)
        {
            now = t;
            view.accept(packet, seat);
        },
        draw(t, seat)
        {
            now = t;
            drawn.length = 0;
            view.draw(t, seat, false);
            return drawn.slice();
        }
    };
}

test("Both cached pickup borders follow collection, replacement and display scaling", () =>
{
    const {room, view, receive} = rendererFixture();
    const packet = JSON.parse(room.snapshot(true));
    const items = {};
    for (let y = 1; y <= 3; y++)
    {
        for (let x = 1; x <= 5; x++)
        {
            items[y * packet.config.width + x] = ((y - 1) * 5 + x - 1) % room.itemNames.length;
        }
    }
    const paints = [];
    const borders = [];
    const noop = () =>
    {
    };
    const layer =
    {
        setTransform: noop,
        clearRect: noop,
        fillRect(x, y, width)
        {
            if (width === packet.config.itemSize)
            {
                borders.push(this.fillStyle);
            }
        },
        drawImage(...args)
        {
            paints.push(args);
        }
    };
    room.document = {createElement: () => ({getContext: () => layer})};
    receive(0, {...packet, items}, 0);
    const original = view.pickups;
    view.drawPickups(view.ctx, 0);
    view.drawPickups(view.ctx, 100);
    view.drawPickups(view.ctx, 350);
    assert.equal(paints.length, 30);
    assert.deepEqual(borders, [...Array(15).fill("#0000ff"), ...Array(15).fill("#9df3f7")]);
    receive(400, {...packet, items: {...items}}, 0);
    view.drawPickups(view.ctx, 700);
    assert.equal(view.pickups, original);
    assert.equal(paints.length, 30);

    const changed = {...items};
    delete changed[packet.config.width + 1];
    changed[packet.config.width + 2] = 3;
    receive(710, {...packet, items: changed}, 0);
    view.drawPickups(view.ctx, 710);
    view.drawPickups(view.ctx, 1050);
    assert.equal(paints.length, 58);
    assert.equal(view.pickups.tiles.length, 14);
    view.scale = 2;
    view.drawPickups(view.ctx, 1051);
    assert.equal(paints.length, 72);
    const replacement = {...changed, [packet.config.width + 2]: 7};
    receive(1060, {...packet, items: replacement}, 0);
    view.drawPickups(view.ctx, 1060);
    assert.equal(paints.length, 86);
    assert.equal(view.pickups.items[packet.config.width + 2], 7);
});

test("Bombs swell over 1.2 seconds and the seven flame poses expand and recede once", () =>
{
    const {room, view, draw, receive} = rendererFixture();
    const packet = JSON.parse(room.snapshot(true));
    packet.bombs = [10];
    packet.fire = {
        11: {shape: "explosionFlame", until: 14 / 30},
        12: {shape: "horizontalFlame", until: 14 / 30}
    };
    receive(0, packet, 0);
    const tiles = new Map();
    view.drawTile = (rect, x, y) => tiles.set(x / 16 + y / 16 * packet.config.width, rect);
    const centers = [5, 4, 2, 1, 2, 4, 5];
    const arms = [4, 3, 2, 1, 2, 3, 4];
    for (let step = 0; step < centers.length; step++)
    {
        tiles.clear();
        draw((step + 0.5) * 1000 / 15, 0);
        assert.equal(tiles.get(11), view.atlas["explosionFlameSprite" + centers[step]]);
        assert.equal(tiles.get(12), view.atlas["horizontalFlameSprite" + arms[step]]);
    }
    for (const [time, frame] of [[467, 2], [599, 2], [600, 3], [899, 3], [900, 2], [1199, 2], [1200, 1]])
    {
        tiles.clear();
        draw(time, 0);
        assert.equal(tiles.size, 1);
        assert.equal(tiles.get(10), view.atlas["bombSprite" + frame]);
    }
});

test("A vest flashes the same bomber pose in white and keeps its own timer beside the force field", () =>
{
    const {room, view, receive, draw} = rendererFixture();
    const bomber = room.game.players[1];
    bomber.color = 8;
    bomber.vest = room.config.shield;
    bomber.guard = room.config.shield / 2;
    const packet = JSON.parse(room.snapshot(true));
    view.vestSprites = {};
    const bodies = [];
    const rings = [];
    view.ctx.drawImage = (image, ...args) =>
    {
        if ((image === view.players || image === view.vestSprites) && args[1] === 8 * 26)
        {
            bodies.push({white: image === view.vestSprites, pose: args});
        }
    };
    view.drawTile = rect => rings.push(rect);
    receive(0, packet, -1);
    draw(0, -1);
    draw(210, -1);
    draw(410, -1);
    assert.deepEqual(bodies.map(frame => frame.white), [true, false, true]);
    assert.deepEqual(bodies[0].pose, bodies[1].pose);
    assert.equal(rings.length, 3);
    receive(4500, {...packet, time: room.config.shield / 2 + 0.01}, -1);
    draw(4500, -1);
    assert.equal(bodies.at(-1).white, true);
    assert.equal(rings.length, 3);
    receive(8500, {...packet, time: room.config.shield}, -1);
    draw(8500, -1);
    assert.equal(bodies.at(-1).white, false);
});

test("Monster defeat plays every frame once over 1.32 seconds, including the last monster in a round", () =>
{
    for (const solo of [false, true])
    {
        const {room, view, receive, draw} = rendererFixture();
        const game = room.game;
        const counts = [2, 4, 6];
        const types = counts.map(count => room.monsterTypes.findIndex(type => type.deathFrames.length === count));
        game.monsters = types.map((type, index) =>
        {
            const x = 3 + index;
            return {id: 45 + index, x, y: 3, fromX: x, fromY: 3, destX: x, destY: 3, progress: 1,
                speed: 0, face: 0, type, alive: true};
        });
        if (solo)
        {
            game.players = game.players.slice(0, 1);
            game.soloTargets = game.monsters.length;
        }
        receive(-40, JSON.parse(room.snapshot(true)), -1);
        draw(-40, -1);
        assert.equal(view.remotePoses.monsters.size, 3);
        for (const monster of game.monsters)
        {
            game.fire[room.indexOfActor(game, monster)] = {shape: "explosionFlame", until: 0.8};
        }
        room.tick();
        const first = JSON.parse(room.snapshot(true));
        assert.equal(first.phase, solo ? "Finished" : "Playing");
        assert.equal(first.monsters.length, 0);
        assert.equal(first.defeated.length, 3);
        assert.ok(game.monsters.every(monster => !monster.alive && monster.diedAt === first.time));
        receive(0, first, -1);
        assert.equal(view.remotePoses.monsters.size, 0);
        let atOneSecond;
        for (let tick = 1; tick <= 40; tick++)
        {
            room.tick();
            if (tick === 30)
            {
                atOneSecond = JSON.parse(room.snapshot(true));
            }
            if (tick === 39)
            {
                assert.deepEqual(JSON.parse(room.snapshot(false)).defeated, first.defeated);
            }
        }
        assert.equal(game.monsters.length, 0);
        assert.equal(JSON.parse(room.snapshot(false)).defeated, undefined);
        const painted = [];
        view.drawTile = rect =>
        {
            for (const type of types)
            {
                const frame = view.monsterTypes[type].deathFrames.indexOf(rect);
                if (frame >= 0)
                {
                    painted.push(frame);
                }
            }
        };
        for (let ms = 2; ms < 1600; ms += 10)
        {
            if (solo && ms === 1002)
            {
                receive(1000, atOneSecond, -1);
            }
            painted.length = 0;
            draw(ms, -1);
            const expected = ms < 1320 ? counts.map(count => Math.floor(ms * count / 1320)) : [];
            assert.deepEqual(painted, expected, first.phase + " at " + ms + " ms");
        }
        const late = rendererFixture();
        const ages = [];
        late.view.drawMonsterDeath = (actor, x, y, age) => ages.push(age);
        late.receive(4000, atOneSecond, -1);
        late.draw(4100, -1);
        assert.equal(ages.length, 3);
        assert.ok(ages.every(age => Math.abs(age - 1.1 / 1.32) < 0.001));
        late.draw(4400, -1);
        assert.equal(ages.length, 3);
    }
});

test("Each protection warns for its own final two seconds and clears at its own expiry", () =>
{
    const {room, view, receive, draw} = rendererFixture();
    const bomber = room.game.players[1];
    bomber.guard = 6;
    bomber.vest = 7.1;
    const packet = JSON.parse(room.snapshot(true));
    view.ctx.globalAlpha = 1;
    const rings = [];
    const amber = [];
    view.drawTile = rect =>
    {
        if (rect[1] === 517)
        {
            rings.push(view.ctx.globalAlpha);
        }
    };
    view.ctx.fillRect = (...bounds) =>
    {
        if (view.ctx.fillStyle === "#ffbf42")
        {
            amber.push(bounds);
        }
    };
    for (const [time, ring, vest] of [[2, "full", false], [4.333, "fading", false],
        [5.6, "fading", true], [6.01, "gone", true], [7.101, "gone", false]])
    {
        rings.length = 0;
        amber.length = 0;
        view.ctx.fillStyle = "";
        receive(time * 1000, {...packet, time}, -1);
        draw(time * 1000, -1);
        assert.equal(rings.length, ring === "gone" ? 0 : 1);
        if (ring === "full")
        {
            assert.equal(rings[0], 1);
        }
        if (ring === "fading")
        {
            assert.ok(rings[0] >= 0.35 && rings[0] < 0.9);
        }
        assert.equal(amber.length, vest ? 4 : 0);
        assert.equal(view.ctx.globalAlpha, 1);
    }
});

test("The black bomber's three shield frames follow its tile and disappear at expiry", () =>
{
    const fixture = rendererFixture();
    const {room, view, receive, draw} = fixture;
    const player = room.game.players[1];
    player.color = 4;
    room.game.items[room.indexOfActor(room.game, player)] = 7;
    room.pickup(room.game, player, room.indexOfActor(room.game, player));
    const packet = JSON.parse(room.snapshot(true));
    receive(1000, packet, -1);
    const painted = [];
    view.drawTile = (rect, x, y, w, h) => painted.push([...rect, x, y, w, h]);
    for (const [ms, sx] of [[0, 707], [39, 707], [41, 739], [79, 739], [81, 771], [119, 771], [121, 707]])
    {
        painted.length = 0;
        draw(1000 + ms, -1);
        assert.deepEqual(painted, [[sx, 517, 32, 32, 16 * player.x - 8, 16 * player.y - 9, 32, 32]]);
    }
    receive(9000, {...packet, time: player.guard}, -1);
    painted.length = 0;
    draw(9000, -1);
    assert.equal(painted.length, 0);
});

test("A browser predicts skull movement and sealed bombs through expiry between updates", () =>
{
    const {room, view, receive} = rendererFixture();
    const g = room.game;
    const [local, remote] = g.players;
    Object.assign(local, {x: 2, y: 1, curse: 1, curseUntil: 10});
    Object.assign(remote, {x: 4, y: 1, walking: true, input: 2, curse: 1, curseUntil: 10});
    g.time = 9.9;
    receive(1000, JSON.parse(room.snapshot(true)), 0);
    view.local.input(2, 1000);
    assert.ok(Math.abs(view.local.pose(1200).x - (2 + local.speed * 0.15)) < 0.00001);
    const reading = view.motionSamples.at(-1);
    const remotePose = view.remoteTarget("players", reading.players[1], {from: reading, to: reading, fraction: 0, ahead: 0.15});
    assert.ok(Math.abs(remotePose.x - (4 + remote.speed * 0.1)) < 0.00001);
    local.curse = 3;
    receive(1400, JSON.parse(room.snapshot(true)), 0);
    view.predictBomb(0, 1450);
    assert.equal(view.pendingBombs.length, 0);
    view.predictBomb(0, 1520);
    assert.equal(view.pendingBombs.length, 1);
});

test("Local bomb previews reconcile on acknowledgement, rejection, expiry and round change", () =>
{
    const {room, view, draw, receive} = rendererFixture();
    const g = room.game;
    const tile = room.indexOfActor(g, g.players[0]);
    const snapshot = () => JSON.parse(room.snapshot(true));
    receive(0, snapshot(), 0);
    const drops = [];
    view.drawTile = (_rect, x, y) => drops.push([x, y]);
    const painted = t =>
    {
        drops.length = 0;
        draw(t, 0);
        return drops.length;
    };
    const drop = t => view.predictBomb(0, t);
    const first = drop(3);
    assert.equal(painted(4), 1);
    assert.equal(g.bombs.length, 0);
    drop(6);
    assert.equal(view.pendingBombs.length, 1);
    receive(100, snapshot(), 0);
    assert.equal(painted(101), 1);
    const send = seq => room.command(1, false, JSON.stringify({type: "bomb", generation: room.generation, seq}));
    send(first);
    receive(260, snapshot(), 0);
    assert.equal(view.pendingBombs.length, 0);
    assert.equal(g.bombs[0].i, tile);
    assert.equal(painted(280), 1);
    drop(285);
    assert.equal(view.pendingBombs.length, 0);
    g.bombs.length = 0;
    send(first);
    assert.equal(g.bombs.length, 0);
    receive(300, snapshot(), 0);
    const rejected = drop(301);
    g.players[0].capacity = 0;
    send(rejected);
    assert.equal(painted(475), 1);
    receive(500, snapshot(), 0);
    assert.equal(painted(505), 0);
    g.players[0].capacity = 1;
    receive(520, snapshot(), 0);
    drop(525);
    assert.equal(painted(1126), 0);
    receive(1140, snapshot(), 0);
    drop(1141);
    receive(1142, {...snapshot(), generation: 900}, 0);
    assert.equal(view.pendingBombs.length, 0);
});

test("Bomb acknowledgements follow the player across a tab transfer and reject an old round's drop", () =>
{
    const r = room();
    r.config = r.settings({seats: 2, balloons: 0, ghosts: 0, density: 0, capacity: 2});
    r.enterRoom(11, "first", "Alex");
    r.enterRoom(22, "second", "Robin");
    r.startRound();
    for (let tick = 0; tick < 60; tick++)
    {
        r.tick();
    }
    const generation = r.generation;
    const drop = (id, seq, round) => r.command(id, false, JSON.stringify({type: "bomb", seq, generation: round}));
    drop(11, 1, generation);
    drop(22, 1, generation);
    const initial = JSON.parse(r.snapshot(false));
    assert.deepEqual(initial.bombOwners, [0, 1]);
    assert.deepEqual(initial.players.map(p => p[21]), [1, 1]);
    r.enterRoom(33, "first", "Alex");
    const bomber = r.game.players[0];
    bomber.x += 1;
    drop(11, 2, generation);
    drop(33, 1, generation);
    assert.equal(r.game.bombs.length, 2);
    drop(33, 2, generation);
    assert.equal(r.game.bombs.length, 3);
    r.returnToSetup();
    r.startRound();
    for (let tick = 0; tick < 60; tick++)
    {
        r.tick();
    }
    drop(33, 3, generation);
    assert.equal(r.game.bombs.length, 0);
    drop(33, 1, r.generation);
    assert.equal(r.game.bombs.length, 1);
});

test("A kicked remote bomb moves visibly between tiles until it stops or the host detonates it", () =>
{
    const {room, view, draw, receive} = rendererFixture();
    const g = room.game;
    const p = g.players[0];
    p.detonator = true;
    room.plant(g, p);
    const bomb = g.bombs[0];
    bomb.i++;
    const from = bomb.i;
    p.kick = true;
    p.input = 2;
    room.advance(g, 1 / 30);
    p.input = 0;
    assert.equal(bomb.i, from + 1);
    const full = JSON.parse(room.snapshot(true));
    const [src, start, end] = full.rolls[bomb.i];
    assert.equal(src, from);
    receive(100, full, -1);
    const positions = [];
    view.drawTile = (_rect, x) => positions.push(x);
    draw(100, -1);
    draw(100 + (end - start) * 500, -1);
    draw(101 + (end - start) * 1000, -1);
    const x = from % g.config.width * 16;
    assert.deepEqual(positions, [x, x + 8, x + 16]);
    for (let n = 0; n < Math.ceil((end - start) * 30); n++)
    {
        room.advance(g, 1 / 30);
    }
    assert.equal(bomb.i, from + 2);
    assert.equal(bomb.due, null);
    g.cells[bomb.i + 1] = 1;
    for (let n = 0; n < Math.ceil((end - start) * 30); n++)
    {
        room.advance(g, 1 / 30);
    }
    assert.equal(bomb.i, from + 2);
    assert.equal(bomb.dir, 0);
    room.armOwnedBombs(g, p.id, 0);
    room.advance(g, 1 / 30);
    assert.equal(g.bombs.length, 0);
    assert.ok(g.fire[from + 2]);
});

test("Arena backing fits the physical display and preserves fractional motion on a magnified board", () =>
{
    const fixture = rendererFixture();
    const {room, view} = fixture;
    room.game.players[0].speed = 3;
    const packet = JSON.parse(room.snapshot(true));
    fixture.receive(0, packet, 0);
    const transforms = [];
    view.ctx.setTransform = (...args) => transforms.push(args);
    view.fit(288, 2);
    assert.equal(view.scale, 4);
    assert.deepEqual(transforms[0], [4, 0, 0, 4, 0, 0]);
    assert.equal(view.canvas.width, packet.config.width * 16 * 4);
    assert.equal(view.canvas.height, packet.config.height * 16 * 4);
    view.fit(301, 2);
    assert.equal(transforms.length, 1);
    view.local.input(2, 0);
    const xs = [];
    for (let i = 0; i <= 10; i++)
    {
        xs.push(fixture.draw(i * 1000 / 60, 0).find(p => p.color === 0).x);
    }
    assert.equal(new Set(xs).size, xs.length);
    assert.ok(xs.every(x => Number.isInteger(x * 4)));
    assert.ok(xs.some(x => !Number.isInteger(x)));
    view.fit(120, 1);
    assert.equal(view.scale, 1);
    assert.equal(view.ctx.imageSmoothingEnabled, false);
    view.config = {...view.config, width: 51, height: 39};
    view.fit(1900, 3);
    assert.ok(view.canvas.width * view.canvas.height <= 2000000);
    assert.equal(view.canvas.width / view.canvas.height, 51 / 39);
});

test("Crowded effects preserve the death frame and a spectator arriving at the result sees the correct pose", () =>
{
    const fixture = rendererFixture();
    const r = fixture.room;
    const p = r.game.players[0];
    r.game.bombs.push({i: r.indexOfActor(r.game, p), range: 1, due: 0, owner: p.id});
    r.advance(r.game, 1 / 30);
    for (let i = 0; i < 40; i++)
    {
        r.effect(r.game, "blast", i);
    }
    assert.ok(!r.game.events.some(e => e[1] === "death"));
    const packet = JSON.parse(r.snapshot(true));
    assert.equal(packet.players[0][22], r.game.time);
    fixture.receive(1000, packet, -1);
    assert.equal(fixture.draw(1100, -1).find(actor => actor.color === p.color).frame, 12);
    assert.equal(fixture.draw(1499, -1).find(actor => actor.color === p.color).frame, 12);
    assert.equal(fixture.draw(1501, -1).find(actor => actor.color === p.color).frame, 13);
    const late = rendererFixture();
    packet.phase = "Finished";
    packet.match = {limit: 3, completed: 3};
    packet.resultTicks = 120;
    late.receive(2000, packet, -1);
    assert.equal(late.draw(2000, -1).find(actor => actor.color === p.color).frame, 16);
    packet.resultTicks = 60;
    late.receive(4000, packet, -1);
    assert.equal(late.draw(4000, -1).some(actor => actor.color === p.color), false);
});

test("Finished countdown packets do not replay the death after its eight frames", () =>
{
    const fixture = rendererFixture();
    const r = fixture.room;
    const s = JSON.parse(r.snapshot(true));
    s.phase = "Finished";
    s.time = 5;
    s.players[0][5] = false;
    s.events = [[7, "death", s.players[0][0], 5]];
    fixture.receive(1000, s, -1);
    for (let i = 0; i < 8; i++)
    {
        const draws = fixture.draw(1000 + (i + 0.25) * 500, -1);
        assert.equal(draws.find(p => p.color === s.players[0][14]).frame, 12 + i);
    }
    assert.equal(fixture.draw(4999, -1).find(actor => actor.color === s.players[0][14]).frame, 19);
    for (let elapsed = 4000; elapsed <= 6000; elapsed += 300)
    {
        fixture.receive(1000 + elapsed, {...s, countdown: 6 - elapsed / 1000}, -1);
        const draws = fixture.draw(1000 + elapsed, -1);
        assert.equal(draws.some(p => p.color === s.players[0][14]), false);
        assert.equal(draws.some(p => p.color === s.players[1][14]), true);
    }
});

test("A browser keeps the pig's dash on pace through a corner between updates", () =>
{
    const f = rendererFixture();
    const pig = f.room.monsterTypes.findIndex(species => species.key === "fireballs");
    const speed = f.room.monsterTypes[pig].dashSpeed * f.room.movementScale(f.room.config);
    const at = time =>
    {
        const distance = speed * time;
        return [1 + Math.min(4, distance), 3 + Math.max(0, distance - 4)];
    };
    let drawn;
    let pose;
    f.view.drawMonster = (ctx, type, frame, drawX, drawY) =>
    {
        assert.equal(type, pig);
        drawn = [drawX / 16, (drawY + 2) / 16];
        pose = frame;
    };
    const lastFrame = Math.ceil((7 / speed + 0.16) * 60);
    for (let frame = 0; frame <= lastFrame; frame++)
    {
        const time = frame / 60;
        if (frame % 4 === 0)
        {
            const packet = JSON.parse(f.room.snapshot(frame === 0));
            packet.time = time;
            packet.monsters = [[0, ...at(time), pig]];
            f.receive(time * 1000, packet, -1);
        }
        f.draw(time * 1000, -1);
        assert.equal(pose, Math.floor(time * 1000 / 360));
        const [x, y] = at(f.view.motionTime);
        if (frame >= 8)
        {
            assert.ok(Math.abs(drawn[0] - x) + Math.abs(drawn[1] - y) < 0.3,
                "Frame " + frame + " drew " + drawn.join(",") + " for " + x + "," + y);
        }
    }
    assert.ok(drawn[0] === 5 && drawn[1] > 5);
});

test("Uneven packets interpolate a remote runner forward while a local player starts and stops immediately", () =>
{
    const fixture = rendererFixture();
    const r = fixture.room;
    const packetsAt = [0, 90, 102, 211, 270, 412, 420, 551, 615, 632, 728, 805];
    let packet = 0;
    let stop;
    let remoteX;
    let interpolated = false;
    let latestRemoteX = 0;
    for (let t = 0; t <= 1200; t += 8)
    {
        while (packet < packetsAt.length && packetsAt[packet] <= t)
        {
            const s = JSON.parse(r.snapshot(packet === 0));
            s.time = packet / 15;
            s.players[1][1] = 2 + packet * 0.4;
            s.players[1][2] = 3;
            s.players[1][4] = true;
            latestRemoteX = Math.round(s.players[1][1] * 16);
            if (packet >= 2)
            {
                s.players[0][1] = 1 + r.config.speed * .04;
                s.players[0][17] = 2;
                s.players[0][18] = 0.04;
            }
            fixture.receive(packetsAt[packet], s, 0);
            packet++;
        }
        if (t === 0)
        {
            fixture.view.local.input(2, t);
        }
        if (t === 40)
        {
            fixture.view.local.input(0, t);
        }
        const actors = fixture.draw(t, 0);
        const local = actors.find(p => p.color === 0);
        const remote = actors.find(p => p.color === 1);
        if (t === 32)
        {
            assert.ok(local.x > 16);
            assert.equal(packet, 1);
        }
        if (t === 40)
        {
            stop = local.x;
        }
        if (t >= 40)
        {
            assert.equal(local.x, stop);
            assert.equal(local.y, 16);
        }
        assert.ok(remoteX === undefined || remote.x >= remoteX);
        assert.ok(remote.x <= latestRemoteX);
        interpolated ||= remoteX !== undefined && remote.x > remoteX && remote.x < latestRemoteX;
        remoteX = remote.x;
    }
    assert.ok(interpolated);
    assert.equal(remoteX, latestRemoteX);
});

test("Missing remote updates allow a short run, hold at the limit and ease back to a confirmed stop", () =>
{
    const f = rendererFixture();
    function packet(at, x, moving)
    {
        const p = JSON.parse(f.room.snapshot(at === 0));
        p.time = at / 1000;
        Object.assign(p.players[1], {1: x, 2: 3, 3: 2, 4: moving, 10: 3.75, 19: moving ? 2 : 0});
        return p;
    }
    f.receive(0, packet(0, 2, true), 0);
    let previous = 2;
    let held;
    const positions = [];
    for (let t = 0; t <= 800; t += 16)
    {
        if (t === 64)
        {
            f.receive(t, packet(64, 2.24, true), 0);
        }
        if (t === 432)
        {
            f.receive(t, packet(432, 2.24, false), 0);
        }
        f.draw(t, 0);
        const x = f.view.remotePoses.players.get(1).x;
        assert.ok(Math.abs(x - previous) <= 3.75 * 1.65 * 0.016 + 0.00001);
        assert.ok(x < 2.24 + 3.75 * 0.18 + 0.00001);
        if (t === 336)
        {
            held = x;
            assert.ok(held > 2.84);
        }
        if (t > 336 && t < 432)
        {
            assert.equal(x, held);
        }
        positions.push(x);
        previous = x;
    }
    assert.equal(positions.at(-1), 2.24);
});

test("After a long interruption the displayed bomber can regain a confirmed position around a solid wall", () =>
{
    const f = rendererFixture();
    const start = JSON.parse(f.room.snapshot(true));
    const width = start.config.width;
    const wall = new Set([2 * width + 4, 3 * width + 4, 4 * width + 4]);
    const cells = Array.from(start.cells, (_, i) =>
    {
        const x = i % width;
        const y = Math.floor(i / width);
        return wall.has(i) || x === 0 || y === 0 || x === width - 1 || y === start.config.height - 1 ? "1" : "0";
    });
    start.cells = cells.join("");
    Object.assign(start.players[1], {1: 3, 2: 3, 4: false, 19: 0});
    f.receive(0, start, 0);
    for (let t = 0; t <= 4000; t += 16)
    {
        if (t > 400 && t < 1200)
        {
            continue;
        }
        if (t === 1200)
        {
            const returned = JSON.parse(f.room.snapshot(false));
            returned.time = 1.2;
            Object.assign(returned.players[1], {1: 5, 2: 3, 4: false, 19: 0});
            f.receive(t, returned, 0);
        }
        f.draw(t, 0);
        const {x, y} = f.view.remotePoses.players.get(1);
        if (t === 1200)
        {
            assert.ok(x < 4);
        }
        for (let row = Math.floor(y + 0.125001); row <= Math.floor(y + 0.874999); row++)
        {
            for (let col = Math.floor(x + 0.125001); col <= Math.floor(x + 0.874999); col++)
            {
                assert.equal(wall.has(row * width + col), false);
            }
        }
    }
    const end = f.view.remotePoses.players.get(1);
    assert.deepEqual([end.x, end.y], [5, 3]);
});

test("Remote prediction stops bombers at walls and bombs, and monsters stop by their next decision tile", () =>
{
    for (const obstacle of ["pillar", "crate", "bomb"])
    {
        const f = rendererFixture();
        const stop = obstacle === "bomb" ? 3.125 : 3;
        const bat = f.room.monsterTypes.findIndex(species => species.key === "bats");
        const cloak = f.room.monsterTypes.findIndex(species => species.key === "whiteCloaks");
        const seen = [];
        f.view.drawMonster = () =>
        {
        };
        for (let t = 0; t <= 464; t += 16)
        {
            if (t === 0 || t === 64)
            {
                const p = JSON.parse(f.room.snapshot(t === 0));
                p.time = t / 1000;
                if (p.cells)
                {
                    const cells = Array.from(p.cells);
                    cells[3 * p.config.width + 4] = obstacle === "bomb" ? "0" : obstacle === "crate" ? "2" : "1";
                    p.cells = cells.join("");
                }
                p.bombs = obstacle === "bomb" ? [3 * 9 + 4] : [];
                Object.assign(p.players[1], {1: Math.min(stop, 2.96 + t / 1000 * 2), 2: 3, 3: 2, 4: true, 10: 3.75, 19: 2});
                const x = 3.75 + t / 1000;
                p.monsters = [[70, x, 3, 0], [71, x, 3, bat], [72, x, 1, 0], [73, x, 3, cloak]];
                f.receive(t, p, 0);
            }
            f.draw(t, 0);
            const pose = f.view.remotePoses.players.get(1);
            assert.ok(pose.x <= stop + 0.000001);
            seen.push(pose.x);
        }
        const monsters = f.view.remotePoses.monsters;
        assert.ok(Math.abs(seen.at(-1) - stop) < 0.000001);
        assert.ok(monsters.get(70).x <= 3.815);
        const batX = monsters.get(71).x;
        const cloakX = monsters.get(73).x;
        assert.ok(obstacle === "crate" ? batX > 3.94 && batX <= 4 : batX <= 3.815, obstacle);
        assert.ok(obstacle === "bomb" ? cloakX <= 3.815 : cloakX > 3.94 && cloakX <= 4, obstacle);
        assert.ok(monsters.get(72).x > 3.94 && monsters.get(72).x <= 4);
    }
});

test("A fast pig takes the missing turn when two snapshots line up across a pillar", () =>
{
    const f = rendererFixture();
    const start = JSON.parse(f.room.snapshot(true));
    start.config.pace = 150;
    const {width, height} = start.config;
    const pillar = 3 * width + 4;
    start.cells = Array.from(start.cells, (_, i) =>
    {
        const x = i % width;
        const y = Math.floor(i / width);
        return i === pillar || !x || !y || x === width - 1 || y === height - 1 ? "1" : "0";
    }).join("");
    const pig = f.room.monsterTypes.findIndex(species => species.key === "fireballs");
    start.monsters = [[0, 3, 3, pig]];
    f.receive(0, start, -1);
    f.draw(0, -1);
    const moved = JSON.parse(f.room.snapshot(false));
    moved.time = 0.24;
    moved.monsters = [[0, 5, 3, pig]];
    f.receive(48, moved, -1);
    let turned = false;
    for (let t = 80; t <= 2000; t += 80)
    {
        f.draw(t, -1);
        const pose = f.view.remotePoses.monsters.get(0);
        assert.notEqual(Math.round(pose.y) * width + Math.round(pose.x), pillar);
        turned ||= Math.abs(pose.y - 3) >= 0.5;
    }
    const final = f.view.remotePoses.monsters.get(0);
    assert.ok(turned);
    assert.deepEqual([final.x, final.y], [5, 3]);
});

test("A late monster correction takes ordinary flyers around pillars while the white cloak crosses them", () =>
{
    const f = rendererFixture();
    const start = JSON.parse(f.room.snapshot(true));
    const width = start.config.width;
    const pillars = new Set([2 * width + 4, 3 * width + 4, 4 * width + 4]);
    start.cells = Array.from(start.cells, (_, i) =>
    {
        const x = i % width;
        const y = Math.floor(i / width);
        return pillars.has(i) || x === 0 || y === 0 || x === width - 1 || y === start.config.height - 1 ? "1" : "0";
    }).join("");
    const bat = f.room.monsterTypes.findIndex(species => species.key === "bats");
    const cloak = f.room.monsterTypes.findIndex(species => species.key === "whiteCloaks");
    start.monsters = [[0, 3, 3, bat], [1, 3, 3, cloak]];
    f.receive(0, start, -1);
    f.view.drawMonster = () =>
    {
    };
    let throughPillar = false;
    let aroundPillar = false;
    for (let t = 0; t <= 8000; t += 16)
    {
        if (t === 1200)
        {
            const returned = JSON.parse(f.room.snapshot(false));
            returned.time = 1.2;
            returned.monsters = [[0, 5, 3, bat], [1, 5, 3, cloak]];
            f.receive(t, returned, -1);
        }
        f.draw(t, -1);
        const flying = f.view.remotePoses.monsters.get(0);
        const white = f.view.remotePoses.monsters.get(1);
        assert.equal(pillars.has(Math.round(flying.y) * width + Math.round(flying.x)), false);
        aroundPillar ||= Math.abs(flying.y - 3) >= 1.5;
        throughPillar ||= pillars.has(Math.round(white.y) * width + Math.round(white.x));
    }
    assert.ok(aroundPillar && throughPillar);
    for (const pose of f.view.remotePoses.monsters.values())
    {
        assert.deepEqual([pose.x, pose.y], [5, 3]);
    }
});

test("Monsters and kicks have a separate pace from the bomber, fuse and stopwatch", () =>
{
    const r = room();
    assert.equal(r.settings({}).pace, 33);
    assert.equal(r.settings({pace: 4}).pace, 20);
    assert.equal(r.settings({pace: 240}).pace, 150);
    for (const pace of [20,33,100,150])
    {
        const cfg = r.settings({width: 33, height: 9, density: 0, balloons: 0, ghosts: 0, pace, fuse: 1600});
        r.config = cfg;
        r.enterRoom(1, "first", "Alex");
        const g = r.game;
        const p = g.players[0];
        p.input = 2;
        const monster = {x:12, y:1, destX:12, destY:1, progress:1, speed:1.5};
        r.movePlayer(g,p,0.1);
        r.move(g, monster, () => 2, 0.1);
        assert.ok(Math.abs(p.x - (1 + cfg.speed * 0.1)) < 0.000001);
        assert.ok(Math.abs(monster.x - (12 + 0.15 * pace / 100)) < 0.000001);
        p.x = 2;
        p.kick = true;
        r.plant(g,p);
        const b = g.bombs[0];
        b.i += 1;
        r.advance(g, 1 / 30);
        p.input = 0;
        assert.equal(b.due, 1.6);
        assert.ok(Math.abs(b.nextRoll - (g.time + .06 * 100 / pace)) < .000001);
        const first = b.i;
        while (g.time + 1 / 30 < b.nextRoll)
        {
            r.advance(g,1 / 30);
        }
        assert.equal(b.i, first);
        r.advance(g,1 / 30);
        assert.equal(b.i, first + 1);
        while (g.time < 1.59)
        {
            r.advance(g,1 / 30);
        }
        assert.equal(g.bombs.length,0);
        assert.ok(Math.abs(g.time - 1.6) < .000001);
    }
});

test("Center cache packs enabled pickups inside one open lane and never hides a pickup in a wall", () =>
{
    const r = room();
    const ids = Array.from({length: 16}, (_, id) => id);
    for (const [width, height] of [[9,9], [10,26], [19,19], [51,9], [9,51]])
    {
        for (const density of [0,65,100])
        {
            const cfg = r.settings({width, height, seats: 16, layout: "Center cache", density, drops: density === 0 ? 0 : 100});
            for (let type = 0; type < r.itemNames.length; type++)
            {
                cfg["weight" + type] = type === 8 ? 5 : 0;
            }
            const g = r.makeArena(cfg, ids, 81);
            assert.equal(new Set(g.players.map(p => p.y * width + p.x)).size, 16);
            const xMargin = Math.max(3, Math.floor(width / 3));
            const yMargin = Math.max(3, Math.floor(height / 3));
            for (let i = 0; i < g.cells.length; i++)
            {
                const x = i % width;
                const y = Math.floor(i / width);
                const dx = Math.min(x, width - 1 - x);
                const dy = Math.min(y, height - 1 - y);
                assert.equal(g.cells[i] === 1, dx === 0 || dy === 0);
                const ring = Math.max(xMargin - dx, yMargin - dy);
                assert.equal(g.items[i], ring <= 0 ? 8 : undefined);
                if (ring <= 1)
                {
                    assert.equal(g.cells[i], 0);
                }
            }
            cfg.weight8 = 0;
            assert.equal(Object.keys(r.makeArena(cfg, ids, 81).items).length, 0);
        }
    }
});

test("New layouts have distinct routes with sixteen reachable starting positions", () =>
{
    const r = room();
    const ids = Array.from({length: 16}, (_, id) => id);
    for (const [width, height] of [[9,9], [10,26], [51,10], [19,19]])
    {
        const maps = new Set();
        for (const layout of ["Crossroads", "Racetrack", "Switchbacks"])
        {
            const cfg = r.settings({width, height, seats: 16, density: 100, layout});
            assert.equal(cfg.layout, layout);
            const game = r.makeArena(cfg, ids, 12);
            const open = new Set();
            const queue = [game.starts[0].y * width + game.starts[0].x];
            open.add(queue[0]);
            for (let n = 0; n < queue.length; n++)
            {
                for (const step of [1, -1, width, -width])
                {
                    const i = queue[n] + step;
                    if (game.cells[i] !== 1 && !open.has(i))
                    {
                        open.add(i);
                        queue.push(i);
                    }
                }
            }
            assert.equal(game.cells.filter(c => c !== 1).length, open.size, layout);
            for (const spawn of game.starts)
            {
                const i = spawn.y * width + spawn.x;
                assert.ok(open.has(i));
                assert.ok([1, -1, width, -width].filter(step => game.cells[i + step] === 0).length >= 2);
            }
            maps.add(game.cells.join(""));
        }
        assert.equal(maps.size, 3);
    }
});

test("Flames consume exposed pickups once and reveal the contents of a freshly broken crate", () =>
{
    const r = room();
    const cfg = r.settings({width: 11,height: 11,layout: "Center cache",density: 0,balloons: 0,ghosts: 0});
    const g = r.makeArena(cfg, [0,1], 73);
    r.game = g;
    const origin = 5 * cfg.width + 4;
    const visible = origin + 1;
    const crate = origin + 2;
    g.items = {[origin]: 3, [visible]: 7, [crate]: 8};
    g.cells[crate] = 2;
    Object.assign(g.players[0], {x: 5, y: 5});
    g.bombs = [{i: origin, owner: 1, range: 5, due: 0}];
    r.advance(g, 1 / 30);
    assert.equal(g.items[origin], undefined);
    assert.equal(g.items[visible], undefined);
    assert.equal(g.items[crate], 8);
    assert.equal(g.cells[crate], 0);
    assert.equal(g.players[0].guard, 0);
    assert.equal(g.events.filter(e => e[1] === "pickup").length, 0);
    assert.deepEqual(JSON.parse(r.snapshot(false)).burningItems.map(b => b.slice(0,2)), [[origin,3],[visible,7]]);
    g.bombs.push({i: origin, owner: 1, range: 5, due: g.time});
    r.explode(g);
    assert.equal(g.items[crate], undefined);
    assert.equal(g.burningItems.length, 3);
    for (let tick = 0; tick < 21; tick++)
    {
        r.advance(g, 1 / 30);
    }
    assert.equal(JSON.parse(r.snapshot(false)).burningItems, undefined);
});

test("An exposed pickup burns through the seven original poses and disappears", () =>
{
    const {room, view, draw, receive} = rendererFixture();
    const packet = JSON.parse(room.snapshot(true));
    packet.burningItems = [[40, 8, 0]];
    receive(0, packet, -1);
    const frames = [];
    view.drawTile = rect =>
    {
        if (rect[1] === 367)
        {
            frames.push(rect[0] / 32);
        }
    };
    for (let frame = 0; frame < 7; frame++)
    {
        draw((frame + 0.5) * 650 / 7, -1);
    }
    draw(700, -1);
    assert.deepEqual(frames, [0,1,2,3,4,5,6]);
});
