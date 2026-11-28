const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

function room()
{
    const script = vm.createContext({});
    for (const file of ["arena.js", "room.js"])
    {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets", file), "utf8"), script);
    }
    return script;
}

test("Bomb contact includes every crossed row and preserves simultaneous corner hits", () =>
{
    const r = room();
    const width = 51;
    const bombs = Array.from({length: 90}, (_, i) => ({i: 31 * width + i}));
    const g = {config: {width}, bombs};
    for (const sign of [-1, 1])
    {
        const p = {x: 9, y: 9};
        const right = {i: (9 + sign) * width + 9 + 2 * sign};
        const below = {i: (9 + 2 * sign) * width + 9 + sign};
        g.bombs = [...bombs, right, below];
        const diagonal = r.bomberBombContact(g, p, sign, sign, 4);
        assert.equal(diagonal.distance, 1.125);
        assert.equal(diagonal.bomb, below);
        g.bombs = [...bombs, below, right];
        assert.equal(r.bomberBombContact(g, p, sign, sign, 4).bomb, right);
        const vertical = {i: (9 + 2 * sign) * width + 9};
        g.bombs = [...bombs, vertical];
        const edge = 1.125 - 0.5 * r.collisionEpsilon;
        assert.equal(r.bomberBombContact(g, p, 0, sign, edge).bomb, vertical);
        assert.equal(r.bomberBombContact(g, p, 0, sign, edge - r.collisionEpsilon), null);
    }
});

test("Rooms through 64 seats give every bomber a different open starting tile and escape corner", () =>
{
    const r = room();
    for (const layout of r.layouts)
    {
        const perimeter = layout === "Center cache" || layout === "Racetrack";
        for (const [w, h] of [[9, 9], [10, 12], [13, 9], [19, 19], [9, 51], [51, 9]])
        {
            for (const seats of [16, 17, 32, 63, 64])
            {
                const config = r.settings({width: w, height: h, layout, seats, density: 100, stones: 75});
                const {width, height} = config;
                assert.ok(width >= w && height >= h && width <= 51 && height <= 51);
                if (seats <= 16 || Math.max(w, h) === 51)
                {
                    assert.deepEqual([width, height], [w, h]);
                }
                if (seats === 64 && w === 9 && h === 9)
                {
                    assert.equal(width, perimeter ? 19 : 17);
                    assert.equal(height, width);
                }
                const seatsById = Array.from({length: seats}, (_, i) => i);
                const g = r.makeArena(config, seatsById, 997);
                const tiles = new Set();
                for (const player of g.players)
                {
                    const {x, y} = player;
                    assert.ok(x >= 1 && x < width - 1 && y >= 1 && y < height - 1);
                    if (perimeter)
                    {
                        assert.ok(x === 1 || y === 1 || x === width - 2 || y === height - 2);
                    }
                    const tile = r.indexOfActor(g, player);
                    const dx = x <= (width - 1) / 2 ? 1 : -1;
                    const dy = y <= (height - 1) / 2 ? 1 : -1;
                    for (const step of [0, dx, 2 * dx, 2 * dx + dy * width])
                    {
                        assert.equal(g.cells[tile + step], 0);
                    }
                    tiles.add(tile);
                }
                assert.equal(tiles.size, seats);
            }
        }
    }
});

test("Editing either map dimension reserves that dimension when 64 starting sites need more space", () =>
{
    const r = room();
    const change = changes => r.command(1, false, JSON.stringify({type: "settings", changes}));
    const shape = () => [r.config.width, r.config.height];
    r.enterRoom(1, "admin", "Mira");
    change({width: 9, height: 9, seats: 90});
    assert.equal(r.config.seats, 64);
    assert.deepEqual(shape(), [17, 17]);
    change({width: 9});
    assert.deepEqual(shape(), [9, 33]);
    change({height: 9});
    assert.deepEqual(shape(), [33, 9]);
    change({width: 19, height: 19, layout: "Center cache"});
    change({width: 9});
    assert.deepEqual(shape(), [9, 29]);
    change({height: 9});
    assert.deepEqual(shape(), [29, 9]);
    r.enterRoom(2, "guest", "Robin");
    r.command(2, false, JSON.stringify({type: "settings", changes: {seats: 2, width: 9}}));
    assert.deepEqual(shape(), [29, 9]);
    assert.equal(r.config.seats, 64);
});

test("A full room preserves suit conflicts, spectators, high-seat input and reconnect reservations", () =>
{
    const r = room();
    const send = (id, message) => r.command(id, false, JSON.stringify(message));
    r.enterRoom(1, "key1", "Player 1");
    send(1, {type: "settings", changes: {seats: 64, balloons: 0, ghosts: 0}});
    send(1, {type: "color", color: 63});
    for (let id = 2; id <= 65; id++)
    {
        r.enterRoom(id, "key" + id, "Player " + id);
    }
    send(2, {type: "color", color: 63});
    send(2, {type: "color", color: 64});
    const snap = JSON.parse(r.snapshot(true));
    assert.equal(snap.players.length, 64);
    assert.equal(snap.members.length, 65);
    assert.equal(snap.members[64][1], -1);
    assert.equal(new Set(snap.players.map(p => p[14])).size, 64);
    assert.equal(snap.players[0][14], 63);
    assert.equal(snap.players[1][14], 0);
    send(1, {type: "start"});
    for (let tick = 0; tick < 60; tick++)
    {
        r.tick();
    }
    send(1, {type: "settings", changes: {seats: 2}});
    assert.equal(r.config.seats, 64);
    send(64, {type: "move", dir: 1, seq: 1});
    const last = r.game.players.find(p => p.id === 63);
    assert.equal(last.inputSeq, 1);
    r.leaveRoom(64);
    assert.equal(last.input, 0);
    r.enterRoom(80, "key64", "Returning");
    assert.equal(r.members.find(m => m.id === 80).seat, 63);
    assert.equal(r.members.find(m => m.id === 80).color, 62);
    send(64, {type: "move", dir: 3, seq: 8});
    send(65, {type: "move", dir: 3, seq: 9});
    assert.equal(last.inputSeq, 0);
    send(80, {type: "move", dir: 2, seq: 10});
    assert.equal(last.inputSeq, 10);
    send(1, {type: "lobby"});
    r.leaveRoom(80);
    r.clock += 90;
    r.tick();
    assert.equal(r.members.find(m => m.id === 65).seat, 63);
    assert.equal(r.members.find(m => m.id === 65).color, 62);
});
