const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

function room(configuration, count)
{
    const r = vm.createContext({});
    for (const file of ["arena.js", "room.js"])
    {
        vm.runInContext(fs.readFileSync(path.join(__dirname, "../assets", file), "utf8"), r);
    }
    r.send = (id, message) => r.command(id, false, JSON.stringify(message));
    r.state = () => JSON.parse(r.snapshot(true));
    r.enterRoom(1, "key1", "Bomber 1");
    r.send(1, {type: "settings", changes: {balloons: 0, ghosts: 0, density: 0, ...configuration}});
    for (let id = 2; id <= count; id++)
    {
        r.enterRoom(id, "key" + id, "Bomber " + id);
    }
    return r;
}

function tickUntil(r, phase, limit = 800)
{
    for (let i = 0; i < limit && r.phase !== phase; i++)
    {
        r.tick();
    }
    assert.equal(r.phase, phase);
}

test("Team colors are distinct and the fallback keeps later valid choices", () =>
{
    const r = room({teams: 99, seats: 64, teamColors: [null, 2, 2, -1, 64, 3]}, 1);
    const conf = r.state().config;
    assert.equal(conf.teams, 64);
    assert.equal(conf.teamColors.length, 64);
    assert.equal(new Set(conf.teamColors).size, 64);
    assert.equal(conf.teamColors[1], 2);
    assert.equal(conf.teamColors[5], 3);
    assert.ok(conf.teamColors.every(c => Number.isInteger(c) && c >= 0 && c < 64));
    assert.equal(r.state().canStart, false);
    r.send(1, {type: "start"});
    assert.equal(r.phase, "Lobby");
    for (const invalid of [1, -4, 1.5, "2", null])
    {
        assert.equal(r.settings({seats: 6, teams: invalid}).teams, 0);
    }
    r.send(1, {type: "settings", changes: {seats: 1}});
    assert.equal(r.state().config.teams, 0);
    assert.deepEqual(r.state().config.teamColors, []);
    assert.equal(r.state().members[0].length, 5);
    assert.equal(r.state().players[0][30], undefined);
    assert.equal(r.state().canStart, undefined);
});

test("Team previews balance the connected roster across seat gaps and restrict changes to setup", () =>
{
    const r = room({seats: 8, teams: 3, teamColors: [11, 9, 8]}, 6);
    r.leaveRoom(2);
    let s = r.state();
    assert.equal(s.canStart, true);
    assert.deepEqual(s.members.map(m => m[5]), [0, -1, 1, 2, 0, 1]);
    assert.deepEqual(s.players.map(p => p[14]), [11, 1, 9, 8, 11, 9]);
    const individual = s.members.map(m => m[3]);
    r.send(3, {type: "settings", changes: {teams: 0, teamColors: []}});
    r.send(3, {type: "color", color: 63});
    assert.deepEqual(r.state().config.teamColors, [11, 9, 8]);
    assert.deepEqual(r.state().members.map(m => m[3]), individual);
    r.send(1, {type: "start"});
    r.send(1, {type: "settings", changes: {seats: 2, teams: 2, teamColors: [1, 2]}});
    s = r.state();
    assert.deepEqual(s.config.teamColors, [11, 9, 8]);
    assert.deepEqual(s.lineup.map(row => row[1]), ["Bomber 1", "Bomber 3", "Bomber 4", "Bomber 5", "Bomber 6"]);
    assert.equal(JSON.parse(r.snapshot(false)).lineup, undefined);
    assert.deepEqual(s.players.map(p => p[30]), [0, 1, 2, 0, 1]);
    assert.ok(s.match.scores.every(score => score.name === "" && score.color === s.config.teamColors[score.team]));
    r.leaveRoom(3);
    r.enterRoom(12, "key3", "Rejoined");
    r.enterRoom(13, "viewer", "Watching");
    s = r.state();
    assert.equal(s.members.find(m => m[0] === 12)[5], 1);
    assert.equal(s.members.find(m => m[0] === 13)[5], -1);
    assert.equal(s.players.length, 5);
    r.send(1, {type: "lobby"});
    r.send(1, {type: "settings", changes: {teams: 0}});
    s = r.state();
    assert.ok(s.players.every(p => p[14] === s.members.find(m => m[1] === p[0])[3]));
});

test("One planted bomb ends the round with two surviving teammates and a shared trophy", () =>
{
    const r = room({teams: 2, seats: 4, rounds: 2, fuse: 500, range: 2}, 4);
    r.send(1, {type: "start"});
    tickUntil(r, "Playing");
    const bombers = r.game.players;
    const positions = [[9, 9], [1, 1], [13, 13], [3, 1]];
    for (const p of bombers)
    {
        [p.x, p.y] = positions[p.id];
    }
    r.send(2, {type: "bomb", seq: 1, generation: r.generation});
    assert.equal(r.game.bombs.length, 1);
    tickUntil(r, "Finished", 20);
    let s = r.state();
    assert.equal(s.result, "Team 1 wins");
    assert.equal(s.roundWinner, -1);
    assert.equal(s.roundWinnerTeam, 0);
    assert.deepEqual(s.players.filter(p => p[5]).map(p => p[0]), [0, 2]);
    assert.deepEqual(s.players.map(p => p[16]), [1, 0, 1, 0]);
    assert.deepEqual(s.lineup.map(row => row[2]), [0, 1, 0, 1]);
    assert.deepEqual(s.match.teamScores, [{team: 0, color: 2, trophies: 1}, {team: 1, color: 3, trophies: 0}]);
    assert.equal(s.match.championTeams, undefined);
    tickUntil(r, "Playing");
    assert.deepEqual(r.state().players.map(p => p[30]), [0, 1, 0, 1]);
    for (const p of r.game.players)
    {
        if (p.team === 0)
        {
            p.alive = false;
        }
    }
    r.tick();
    s = r.state();
    assert.equal(s.roundWinnerTeam, 1);
    assert.deepEqual(s.match.championTeams, [0, 1]);
    assert.ok(s.match.scores.every(p => p.trophies === 1));
    r.leaveRoom(4);
    r.enterRoom(10, "key4", "Reconnect");
    assert.deepEqual(r.state().match.championTeams, [0, 1]);
    tickUntil(r, "Lobby");
    r.send(1, {type: "start"});
    assert.equal(r.state().round, 1);
    assert.ok(r.state().match.teamScores.every(t => t.trophies === 0));
});

test("Only teams that played appear in a tied championship", () =>
{
    const r = room({teams: 8, seats: 12, rounds: 1}, 2);
    r.send(1, {type: "start"});
    tickUntil(r, "Playing");
    for (const p of r.game.players)
    {
        p.alive = false;
    }
    r.tick();
    const s = r.state();
    assert.equal(s.result, "Draw");
    assert.equal(s.roundWinnerTeam, -1);
    assert.deepEqual(s.match.teamScores.map(t => t.trophies), [0, 0]);
    assert.deepEqual(s.match.championTeams, [0, 1]);
});

test("Reused seats keep team trophies with the original roster and new teammates balance the field", () =>
{
    const r = room({teams: 2, seats: 4, rounds: 3}, 4);
    r.send(1, {type: "start"});
    tickUntil(r, "Playing");
    r.enterRoom(5, "viewer", "Newcomer");
    r.leaveRoom(2);
    r.members.find(m => m.id === 2).expires = r.clock;
    r.game.players[3].alive = false;
    r.tick();
    assert.equal(r.phase, "Finished");
    assert.equal(r.state().roundWinnerTeam, 0);
    tickUntil(r, "Countdown");
    const s = r.state();
    assert.equal(s.members.find(m => m[0] === 5)[1], 1);
    assert.equal(s.members.find(m => m[0] === 5)[5], 1);
    assert.equal(s.players.find(p => p[0] === 1)[16], 0);
    assert.equal(s.match.scores.length, 5);
    r.send(1, {type: "lobby"});
    const names = r.state().match.scores;
    assert.deepEqual(names.filter(p => p.team === 0).map(p => p.name), ["Bomber 1", "Bomber 3"]);
    assert.ok(names.some(p => p.name === "Bomber 2" && p.team === 1));
    r.send(1, {type: "settings", changes: {teamColors: [9, 11]}});
    assert.equal(r.state().match.completed, 1);
    assert.deepEqual(r.state().match.teamScores[0], {team: 0, color: 9, trophies: 1});
    assert.ok(r.state().match.scores.filter(p => p.team === 0).every(p => p.color === 9 && p.trophies === 1));
    r.send(1, {type: "settings", changes: {teams: 3}});
    assert.equal(r.state().match, undefined);
    r.send(1, {type: "start"});
    assert.equal(r.state().round, 1);
    assert.ok(r.state().match.teamScores.every(t => t.trophies === 0));
});

test("A team cannot collect another round while its opponents are absent", () =>
{
    const r = room({teams: 2, seats: 4, rounds: 2}, 4);
    r.send(1, {type: "start"});
    tickUntil(r, "Playing");
    for (const p of r.game.players)
    {
        if (p.team === 1)
        {
            p.alive = false;
        }
    }
    r.tick();
    r.leaveRoom(2);
    r.leaveRoom(4);
    tickUntil(r, "Lobby");
    assert.equal(r.state().canStart, false);
    r.send(1, {type: "start"});
    assert.equal(r.phase, "Lobby");
    assert.equal(r.state().match.completed, 1);
    r.enterRoom(10, "key4", "Back");
    assert.equal(r.state().canStart, true);
    r.send(1, {type: "start"});
    const s = r.state();
    assert.equal(s.round, 2);
    assert.deepEqual(s.players.map(p => p[30]), [0, 0, 1]);
});

test("A full room balances uneven teams and can award the sixty-fourth team's trophy", () =>
{
    const r = room({teams: 3, seats: 64, rounds: 1}, 64);
    let s = r.state();
    assert.deepEqual([0, 1, 2].map(t => s.members.filter(m => m[5] === t).length), [22, 21, 21]);
    r.send(1, {type: "settings", changes: {teams: 64}});
    r.send(1, {type: "start"});
    tickUntil(r, "Playing");
    s = r.state();
    assert.equal(s.match.teamScores.length, 64);
    assert.equal(new Set(s.players.map(p => p[14])).size, 64);
    for (const p of r.game.players)
    {
        p.alive = p.team === 63;
    }
    r.tick();
    s = r.state();
    assert.equal(s.roundWinnerTeam, 63);
    assert.deepEqual(s.match.championTeams, [63]);
    assert.deepEqual(s.match.teamScores[0], {team: 63, color: s.config.teamColors[63], trophies: 1});
});
