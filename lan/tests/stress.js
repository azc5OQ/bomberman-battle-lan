"use strict";

// Run this fixture inside the host's Rhino interpreter.
var tickCosts = [];
var simulationCosts = [];
var broadcastCosts = [];
var peakBombs = 0;
var peakFlames = 0;
var peakChained = 0;
var peakMonsters = 0;
var peakMoving = 0;
var snapshotBytes = 0;
var scenes = 3;
var sampleTicks = 180;
var monsterCount = Number(arguments[0] || 96);
var playerCount = Number(arguments[1] || 32);
var clock = java.lang.System;

if (!Number.isInteger(monsterCount) || monsterCount < 1 || monsterCount > monsterTypes.length * 32)
{
    throw new Error("Choose a monster count from 1 through " + monsterTypes.length * 32);
}
if (playerCount !== 32 && playerCount !== 64)
{
    throw new Error("Choose 32 or 64 players");
}

function prepareScene(seed)
{
    config = settings({seats: playerCount, width: 51, height: 51, layout: "Random blocks", density: 18, stones: 8,
        capacity: 8, range: 5, speed: 4, fuse: 1800});
    for (var species = 0; species < monsterTypes.length; species++)
    {
        config[monsterTypes[species].key] = Math.floor(monsterCount / monsterTypes.length)
            + (species < monsterCount % monsterTypes.length ? 1 : 0);
    }
    var seats = [];
    members = [];
    for (var id = 0; id < playerCount; id++)
    {
        seats.push(id);
        members.push({id: id + 1, seat: id, name: "Test " + id, key: "test" + id, color: id, online: true});
    }
    game = makeArena(config, seats, seed);
    phase = "Playing";
    for (var n = 0; n < game.players.length; n++)
    {
        var player = game.players[n];
        var group = Math.floor(n / 4);
        var x = 2 + (group % 4) * 12 + (n % 4) * 2;
        var y = 7 + Math.floor(group / 4) * (playerCount === 32 ? 22 : 11);
        for (var row = y - 1; row <= y + 1; row++)
        {
            for (var col = x - 1; col <= x + 2; col++)
            {
                game.cells[row * config.width + col] = 0;
            }
        }
        player.x = x;
        player.y = y;
        player.color = n;
    }
}

function runScene(measure)
{
    var revision = -1;
    for (var step = 0; step < sampleTicks; step++)
    {
        var start = clock.nanoTime();
        for (var n = 0; n < game.players.length; n++)
        {
            var player = game.players[n];
            // Rejoin the workload immediately after a death.
            player.alive = true;
            player.input = 1 + (Math.floor(step / 16) + n) % 4;
            if (step % 28 === (n % 4) * 4)
            {
                plant(game, player);
            }
        }
        advance(game, 1 / 30);
        var afterSimulation = clock.nanoTime();
        if (step % 2 === 0)
        {
            var packet = snapshot(revision !== game.revision);
            revision = game.revision;
            if (measure)
            {
                snapshotBytes += packet.length;
            }
        }
        var end = clock.nanoTime();
        if (measure)
        {
            tickCosts.push((end - start) / 1000000);
            simulationCosts.push((afterSimulation - start) / 1000000);
            if (step % 2 === 0)
            {
                broadcastCosts.push((end - afterSimulation) / 1000000);
            }
            peakBombs = Math.max(peakBombs, game.bombs.length);
            peakFlames = Math.max(peakFlames, Object.keys(game.fire).length);
            peakChained = Math.max(peakChained, game.bombs.filter(function (b)
            {
                return b.chained;
            }).length);
            peakMonsters = Math.max(peakMonsters, game.monsters.filter(function (m)
            {
                return m.alive;
            }).length);
            peakMoving = Math.max(peakMoving, game.players.filter(function (p)
            {
                return p.walking;
            }).length);
        }
    }
}

for (var scene = 0; scene <= scenes; scene++)
{
    prepareScene(9300 + scene);
    runScene(scene > 0);
}
function timing(samples)
{
    samples.sort(function (a, b)
    {
        return a - b;
    });
    function percentile(fraction)
    {
        return Number(samples[Math.ceil(samples.length * fraction) - 1].toFixed(2));
    }
    return {median: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), slowest: percentile(1)};
}
if (peakMoving !== playerCount || !peakFlames || !peakChained || peakMonsters !== monsterCount)
{
    throw new Error("The stress fixture did not exercise the requested entities");
}
print(JSON.stringify({activeBombers: playerCount, peakMoving: peakMoving, peakMonsters: peakMonsters,
    peakBombs: peakBombs, peakChained: peakChained, peakFlameTiles: peakFlames, samples: tickCosts.length,
    tickMs: timing(tickCosts), simulationMs: timing(simulationCosts), snapshotMs: timing(broadcastCosts),
    overBudget: tickCosts.filter(function (cost)
    {
        return cost > 1000 / 30;
    }).length, snapshotBytes: snapshotBytes}));
