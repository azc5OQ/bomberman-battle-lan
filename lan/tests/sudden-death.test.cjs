const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function room()
{
    const r = vm.createContext({});
    for (const name of ["arena.js", "room.js"])
    {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets", name), "utf8"), r);
    }
    return r;
}

function arena(r, options = {})
{
    const config = r.settings({roundTime: 10, width: 9, height: 9, seats: 2, density: 0,
        balloons: 0, ghosts: 0, ...options});
    return r.makeArena(config, Array.from({length: config.seats}, (_, i) => i), 12);
}

test("Every warning matches exactly the tiles about to fall, down to the final corridor", () =>
{
    const r = room();
    for (const [width, height] of [[9,9], [10,10], [51,9], [9,50], [20,51]])
    {
        const g = arena(r, {width, height});
        const occupied = new Set();
        assert.equal(r.closingWarning(g.config, 9), null);
        let step = 0;
        while (true)
        {
            const deadline = g.config.roundTime + step * r.closingInterval;
            const warning = r.closingWarning(g.config, deadline - 0.5);
            if (!warning)
            {
                break;
            }
            assert.equal(warning.remaining, 0.5);
            const before = Array.from(g.cells);
            g.time = deadline;
            r.closeArena(g);
            assert.equal(g.revision, step + 1);
            for (let y = 0; y < height; y++)
            {
                for (let x = 0; x < width; x++)
                {
                    const tile = y * width + x;
                    const inside = x >= warning.left && x <= warning.right && y >= warning.top && y <= warning.bottom;
                    const falls = inside && ((warning.sidesX && (x === warning.left || x === warning.right))
                        || (warning.sidesY && (y === warning.top || y === warning.bottom)));
                    assert.equal(g.cells[tile] !== before[tile], falls);
                    if (falls)
                    {
                        assert.equal(g.cells[tile], 3);
                        assert.ok(!occupied.has(tile));
                        occupied.add(tile);
                    }
                }
            }
            assert.equal(g.events.at(-1)[1], "closingRing");
            assert.equal(g.events.at(-1)[2], step);
            assert.equal(r.closingWarning(g.config, deadline), null);
            step++;
        }
        assert.equal(occupied.size, (width - 2) * (height - 2));
        assert.equal(step, Math.ceil((Math.max(width, height) - 2) / 2));
    }
});

test("A wall crush clears the tile, cancels rolling bombs and blocks flame and wall-pass movement", () =>
{
    const r = room();
    const g = arena(r);
    const row = 3 * g.config.width;
    const tile = row + 1;
    const [victim, survivor] = g.players;
    Object.assign(victim, {x:1, y:3, guard:90, vest:90, hearts:3, heartUntil:90, wallPass:true, bombPass:true});
    Object.assign(survivor, {x:3, y:5, powerBombReady:false});
    g.items[tile] = 13;
    g.cells[tile] = 2;
    g.fire[tile] = {until:999, shape:"explosionFlame", range:1};
    g.fireJSON = {source:g.fire, text:"stale"};
    g.burningItems = [[tile,9,10], [tile+2,4,10]];
    g.debris = [[tile,10], [tile+2,10]];
    g.bombs = [{owner:1, i:tile, due:10, powered:true}, {owner:1, i:tile+1, from:tile, nextRoll:12},
        {owner:0, i:row+3, due:null}];
    const specter = r.monsterTypes.findIndex(m => m.pillarPass);
    const struck = r.makeMonster(9, specter, 1, 5);
    const approaching = r.makeMonster(10, specter, 2, 5);
    Object.assign(approaching, {x:1.75, destX:1, progress:.25, face:3});
    g.monsters = [struck, approaching];
    g.time = 10;
    r.closeArena(g);
    assert.equal(victim.alive, false);
    assert.equal(victim.hearts, 3);
    assert.equal(g.items[tile], undefined);
    assert.equal(g.fire[tile], undefined);
    assert.equal(g.fireJSON, null);
    assert.equal(g.burningItems.length, 1);
    assert.equal(g.debris.length, 1);
    assert.equal(g.bombs.length, 1);
    assert.equal(g.bombs[0].due, 12);
    assert.equal(survivor.powerBombReady, true);
    assert.equal(struck.alive, false);
    assert.equal(approaching.alive, true);
    assert.equal(approaching.destX, 2);
    assert.equal(r.canEnter(g, approaching, 1, 5), false);
    assert.equal(r.canCrossTerrain(3, true, true), false);
    Object.assign(survivor, {x:2, y:5, input:3, bombPass:true, wallPass:true});
    r.movePlayer(g, survivor, 0.4);
    assert.equal(survivor.x, 2);
    g.bombs[0].range = 1000;
    g.bombs[0].due = 10;
    r.explode(g);
    assert.equal(g.fire[tile], undefined);
    assert.ok(g.fire[tile+1]);
});

test("The server sends closing tiles to new and existing clients and resolves simultaneous survivors", () =>
{
    const r = room();
    r.enterRoom(1, "first", "Robin");
    r.enterRoom(2, "second", "Mira");
    r.command(1, false, JSON.stringify({type:"settings", changes:{seats:2, width:9, height:9, roundTime:1, rounds:3, density:0, balloons:0, ghosts:0}}));
    r.startRound();
    r.readyTicks = 1;
    Object.assign(r.game.players[0], {x:3, y:3});
    Object.assign(r.game.players[1], {x:1, y:3});
    for (let i = 0; i < 29; i++)
    {
        r.tick();
    }
    const before = r.publish();
    assert.equal(r.phase, "Playing");
    r.tick();
    assert.notEqual(r.publish(), before);
    assert.equal(r.phase, "Finished");
    const full = JSON.parse(r.snapshot(true));
    assert.equal(full.config.roundTime, 1);
    assert.equal(full.cells[28], "3");
    assert.equal(full.result, "Robin wins");
    assert.ok(JSON.parse(r.snapshot(false)).events.some(e => e[1] === "closingRing" && e[2] === 0));

    const sameTile = arena(r, {teams:2});
    for (const p of sameTile.players)
    {
        Object.assign(p, {x:4, y:4, guard:999, heartUntil:999});
    }
    sameTile.time = 14.5 - 1 / 30;
    r.advance(sameTile, 1 / 30);
    assert.ok(sameTile.players.every(p => !p.alive));
    assert.equal(sameTile.result, "Draw");

    const teams = arena(r, {seats:3, teams:2});
    Object.assign(teams.players[0], {x:3,y:3});
    Object.assign(teams.players[1], {x:1,y:3});
    Object.assign(teams.players[2], {x:5,y:5});
    teams.time = 10 - 1 / 30;
    r.advance(teams, 1 / 30);
    assert.equal(teams.result, "Team 1 wins");
    assert.equal(teams.players.filter(p => p.alive).length, 2);
});

test("Untimed multiplayer and the solo campaign retain their existing clocks", () =>
{
    const r = room();
    assert.equal(r.settings().roundTime, 0);
    for (const g of [arena(r, {roundTime:0}), arena(r, {seats:1, balloons:1, soloTime:12})])
    {
        g.time = 11.99;
        r.advance(g, 1 / 30);
        assert.equal(r.closingWarning(g.config, 9.5), null);
        assert.ok(!g.cells.includes(3));
        if (g.config.seats === 1)
        {
            assert.equal(g.soloDeadline, 12);
            assert.equal(g.coinWaveDone, true);
        }
    }
});

test("The press animation marks only doomed tiles and gives way to the cached walls", () =>
{
    const r = room();
    r.window = {closingWarning:r.closingWarning};
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets/web/render.js"), "utf8"), r);
    const view = vm.runInContext("Object.create(ArenaView.prototype)", r);
    const g = arena(r, {width:15, height:9});
    const draws = [];
    view.config = g.config;
    view.state = {phase:"Playing"};
    view.board = {cells:g.cells};
    view.closingBlock = {};
    view.closingMarker = {};
    view.floor = {getContext:() => view.ctx};
    view.canvas = {style:{}};
    view.fit = () =>
    {
    };
    view.ctx = {drawImage(...args)
    {
        draws.push(args);
    }};
    view.cacheGround(g.cells.join(""));
    draws.length = 0;
    view.drawClosingWalls(9.6);
    assert.ok(draws.every(d => d[0] === view.closingMarker));
    const warningCells = new Set(draws.map(d => d[2] / 16 * g.config.width + d[1] / 16));
    assert.equal(warningCells.size, 36);

    draws.length = 0;
    view.drawClosingWalls(9.92);
    const falling = draws.filter(d => d[0] === view.closingBlock);
    assert.equal(falling.length, warningCells.size);
    for (const [, sourceX, sourceY, , height, x, y, , drawnHeight] of falling)
    {
        assert.equal(sourceX, 0);
        assert.equal(sourceY + height, 16);
        assert.equal(drawnHeight, height);
        assert.ok(height > 0 && height < 16);
        assert.ok(warningCells.has(y / 16 * g.config.width + x / 16));
    }
    view.reducedMotion = {matches:true};
    draws.length = 0;
    view.drawClosingWalls(9.99);
    assert.ok(draws.every(d => d[0] === view.closingMarker));
    assert.equal(view.ctx.globalAlpha, 1);

    g.time = 10;
    r.closeArena(g);
    draws.length = 0;
    view.cacheGround(g.cells.join(""));
    assert.equal(draws.length, warningCells.size);
    assert.ok(draws.every(d => d[0] === view.closingBlock && warningCells.has(d[2] / 16 * g.config.width + d[1] / 16)));
    draws.length = 0;
    view.drawClosingWalls(10.03);
    view.cacheGround(g.cells.join(""));
    assert.equal(draws.length, 0);
});
