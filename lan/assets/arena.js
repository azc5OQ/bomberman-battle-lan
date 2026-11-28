"use strict";

if (typeof window !== "undefined")
{
    window.stepBomber = movePlayer;
    window.bombSite = bombSite;
    window.nextBombRange = nextBombRange;
    window.skullMoveSeconds = skullMoveSeconds;
    window.canCrossTerrain = canCrossTerrain;
    window.closingRing = closingRing;
    window.closingWarning = closingWarning;
}

var environments = ["Classic", "Rock Garden", "Water", "Forest", "Stone Cavern", "Temple", "Brick Keep", "Factory", "Night"];
var layouts = ["Even grid", "Center cache", "Random blocks", "Crossroads", "Racetrack", "Switchbacks"];
var musicChoices = ["Automatic", "PC · Battle", "Amiga · Stage 1", "Amiga · Stage 2", "Amiga · Stage 3",
    "PC · Stage 1", "PC · Stage 2", "Amiga · Battle"];
var appearances = {Water: ["Original", "Still blue"], Forest: ["Original", "Sunlit"]};
var previousWorlds = {"Ice Cavern": "Stone Cavern", "Ruins": "Temple", "Castle Walls": "Brick Keep", "Castle Interior": "Factory"};
var itemNames = ["Bomb", "Flame", "Speed", "Bomb kick", "Bomb pass", "Wall pass", "Flame vest", "Shield", "Detonator", "Skull", "Power Bomb", "Full Fire", "Heart", "Cloak"];
var defaultItemWeights = [8, 8, 8, 3, 3, 3, 3, 3, 3, 1, 1, 0, 1, 1];
var skullItem = 9;
var powerBombItem = 10;
var fullFireItem = 11;
var heartItem = 12;
var cloakItem = 13;
var fullFireRange = 1000;
var slowFeet = 1;
var weakFlame = 2;
var sealedBombs = 3;
function monsterFrames(x, y, count)
{
    var frames = [];
    for (var i = 0; i < count; i++)
    {
        frames.push([x, y, 16, 18]);
        x += 16;
        if (x === 634)
        {
            // The original monster sheet packs twenty poses per row starting at x 314.
            x = 314;
            y += 18;
        }
    }
    return frames;
}

var monsterTypes = [
    {key: "balloons", name: "Balloon", description: "Drifts through open lanes.", initial: 3, flying: false, speed: 1.5625, straightChance: 0.7,
        frames: monsterFrames(0, 341, 3), deathFrames: monsterFrames(48, 341, 6)},
    {key: "ghosts", name: "Ghost", description: "Tracks bombers through the maze.", initial: 1, flying: false, tracks: true, speed: 3.75, poseMs: 380,
        frames: monsterFrames(144, 341, 3), deathFrames: monsterFrames(192, 341, 2)},
    {key: "hoppers", name: "Hopper", description: "Follows a lane until it has to turn.", flying: false, keepsHeading: true, speed: 2.35,
        frames: monsterFrames(410, 251, 3), deathFrames: monsterFrames(458, 251, 4)},
    {key: "bats", name: "Bat", description: "Flits over crates.", flying: true, turnsBack: true, speed: 2.9, poseMs: 360,
        frames: monsterFrames(618, 233, 3), deathFrames: monsterFrames(346, 251, 4)},
    {key: "spinners", name: "Spinner", description: "Flies over cover toward the nearest bomber.", flying: true, chases: true, turnsBack: true, speed: 2.75,
        frames: monsterFrames(458, 323, 4), deathFrames: monsterFrames(522, 323, 4)},
    {key: "coins", flying: true, turnsBack: true, periodicHunt: true, straightChance: 0.65, speed: 9,
        frames: [[506,215,16,18], [522,215,16,18], [554,215,16,18], [538,215,16,18]], deathFrames: monsterFrames(570, 215, 2)},
    {key: "helmets", flying: false, keepsHeading: true, speed: 1.2, poseMs: 530,
        frames: monsterFrames(602, 215, 3), deathFrames: monsterFrames(330, 233, 4)},
    {key: "fireballs", flying: false, tracks: true, turnsBack: true, speed: 8.5, dashSpeed: 17, poseMs: 360,
        frames: monsterFrames(394, 233, 3), deathFrames: monsterFrames(442, 233, 2)},
    {key: "masks", flying: false, speed: 4.6875, turnsBack: true, straightChance: 0.75, poseMs: 345,
        frames: monsterFrames(522, 251, 3), deathFrames: monsterFrames(570, 251, 4)},
    {key: "greenJaws", flying: false, chases: true, straightChance: 0.5, speed: 2.25,
        frames: monsterFrames(442, 269, 3), deathFrames: monsterFrames(490, 269, 4)},
    {key: "droplets", flying: false, turnsBack: true, speed: 1.35, poseMs: 520,
        frames: monsterFrames(554, 269, 3), deathFrames: monsterFrames(602, 269, 2)},
    {key: "greenOrbs", flying: false, keepsHeading: true, speed: 2.85,
        frames: monsterFrames(314, 287, 3), deathFrames: monsterFrames(362, 287, 4)},
    {key: "antennae", name: "Flying broom", description: "Drifts over crates and sometimes doubles back.", flying: true,
        speed: 1.4, turnsBack: true, straightChance: 0.8, poseMs: 560,
        frames: monsterFrames(426, 287, 3), deathFrames: monsterFrames(474, 287, 4)},
    {key: "yellowOrbs", flying: false, speed: 1.5625,
        frames: monsterFrames(538, 287, 3), deathFrames: monsterFrames(586, 287, 4)},
    {key: "redOrbs", flying: true, keepsHeading: true, speed: 2.2,
        frames: monsterFrames(442, 305, 3), deathFrames: monsterFrames(490, 305, 4)},
    {key: "beaks", flying: false, keepsHeading: true, speed: 3.3, poseMs: 380,
        frames: monsterFrames(378, 323, 3), deathFrames: monsterFrames(426, 323, 2)},
    {key: "whiteCloaks", flying: true, pillarPass: true, chases: true, turnsBack: true, speed: 1.65, poseMs: 510,
        frames: [[586,323,16,18], [602,323,16,18], [426,341,16,18]], deathFrames: monsterFrames(442, 341, 4)},
    {key: "greenShells", flying: false, keepsHeading: true, speed: 1, poseMs: 580,
        frames: monsterFrames(554, 341, 3), deathFrames: monsterFrames(378, 359, 4)},
    {key: "springs", flying: false, chases: true, speed: 1.1, dashSpeed: 4.8, poseMs: 400,
        frames: monsterFrames(442, 359, 3), deathFrames: monsterFrames(490, 359, 6)}
];
var monsterDefeatSeconds = 1.32;
var playerDeathSeconds = 4;
if (typeof window !== "undefined")
{
    window.monsterTypes = monsterTypes;
    window.normalizeTeamColors = normalizeTeamColors;
}
var directions = [[0, 0], [0, 1], [1, 0], [-1, 0], [0, -1]];
var maxBombers = 64;
var fields = [
    ["width", "Map width", 9, 51, 19], ["height", "Map height", 9, 51, 19],
    ["seats", "Player limit", 1, maxBombers, 4], ["rounds", "Rounds per match", 1, 99, 3], ["density", "Breakable blocks (%)", 0, 100, 65], ["stones", "Solid blocks (%)", 0, 75, 24],
    ["drops", "Power-up chance (%)", 0, 100, 22], ["itemSize", "Pickup size (pixels)", 8, 16, 14], ["fuse", "Bomb fuse (ms)", 500, 8000, 2000],
    ["range", "Starting flame range", 1, null, 3], ["capacity", "Starting bombs", 1, null, 1],
    ["pace", "Monster and kick pace (%)", 20, 150, 33],
    ["soloTime", "Solo time (seconds)", 0, 3600, 240], ["soloCoins", "Overtime coins", 0, 32, 4],
    ["roundTime", "Round time (seconds)", 0, 3600, 0],
    ["speed", "Bomber speed (tiles/s)", 1, 16, 3.75], ["speedCap", "Top speed (tiles/s)", 1, 16, 10], ["shield", "Shield duration (s)", 1, 60, 8],
    ["cloakTime", "Cloak seconds", 1, 60, 5], ["music", "Music", 0, musicChoices.length - 1, 0]
];
monsterTypes.forEach(function (species, index)
{
    fields.push([species.key, species.name || "Monster " + (index + 1), 0, 32, species.initial || 0]);
});
itemNames.forEach(function (name, i)
{
    fields.push(["weight" + i, name + " weight", 0, 100, defaultItemWeights[i]]);
});

function startsOnPerimeter(layout)
{
    return layout === "Center cache" || layout === "Racetrack";
}

function fitSpawnSites(config, fixedDimension)
{
    var edge = startsOnPerimeter(config.layout);
    if (!fixedDimension && config.width === config.height)
    {
        var side = edge ? Math.ceil(config.seats / 4) + 3 : 2 * Math.ceil(Math.sqrt(config.seats)) + 1;
        config.width = config.height = Math.max(config.width, side);
        return;
    }
    // Keep a manually edited side. Otherwise preserve the narrow side of a rectangle.
    var fixed = fixedDimension || (config.width < config.height ? "width" : "height");
    var other = fixed === "width" ? "height" : "width";
    var size = config[fixed];
    var minimum = edge ? Math.ceil(config.seats / 2) + 6 - size
        : 2 * Math.ceil(config.seats / Math.floor((size - 1) / 2)) + 1;
    config[other] = Math.max(config[other], minimum);
}

function normalizeTeamColors(teamCount, requestedColors)
{
    var colors = [];
    var used = [];
    var defaults = [2, 3, 8, 1, 11, 9, 0, 4, 12, 10, 13, 14, 15, 5, 6, 7];
    for (var i = 0; i < teamCount; i++)
    {
        var color = Array.isArray(requestedColors) ? requestedColors[i] : null;
        if (Number.isInteger(color) && color >= 0 && color < maxBombers && !used[color])
        {
            colors[i] = color;
            used[color] = true;
        }
    }
    var next = 0;
    for (var j = 0; j < teamCount; j++)
    {
        if (colors[j] !== undefined)
        {
            continue;
        }
        do
        {
            color = next < defaults.length ? defaults[next] : next;
            next++;
        }
        while (used[color]);
        colors[j] = color;
        used[color] = true;
    }
    return colors;
}

function settings(input, fixedDimension)
{
    var result = {};
    input = input || {};
    var world = previousWorlds[input.environment] || input.environment;
    result.environment = environments.indexOf(world) < 0 ? environments[0] : world;
    var choices = appearances[result.environment] || ["Original"];
    result.appearance = choices.indexOf(input.appearance) < 0 ? choices[0] : input.appearance;
    var legacy = !input.layout && world === "Water" ? "Center cache" : layouts[0];
    result.layout = layouts.indexOf(input.layout) < 0 ? legacy : input.layout;
    fields.forEach(function (f)
    {
        var value = Number(input[f[0]]);
        var precision = f[0] === "speed" ? 4 : 1;
        result[f[0]] = isFinite(value) ? Math.max(f[2], Math.min(f[3] === null ? Number.MAX_SAFE_INTEGER : f[3], Math.round(value * precision) / precision)) : f[4];
    });
    result.teams = Number.isInteger(input.teams) && input.teams >= 2 && result.seats >= 2
        ? Math.min(result.seats, input.teams) : 0;
    result.teamColors = normalizeTeamColors(result.teams, input.teamColors);
    result.speed = Math.min(result.speed, result.speedCap);
    fitSpawnSites(result, fixedDimension);
    return result;
}

function spawnPoints(w, h, count, perimeter)
{
    var options = [];
    for (var y = 1; y < h - 1; y += perimeter ? 1 : 2)
    {
        for (var x = 1; x < w - 1; x += perimeter ? 1 : 2)
        {
            if (!perimeter || x === 1 || x === w - 2 || y === 1 || y === h - 2)
            {
                options.push({x: x, y: y, distance: Infinity});
            }
        }
    }
    var chosen = [];
    var best = options[0];
    while (chosen.length < count)
    {
        chosen.push(best);
        var last = best;
        options.forEach(function (point)
        {
            var dx = point.x - last.x;
            var dy = point.y - last.y;
            point.distance = Math.min(point.distance, dx * dx + dy * dy);
        });
        best = options.reduce(function (a, b)
        {
            return a.distance >= b.distance ? a : b;
        });
    }
    return chosen;
}

function randomItem(config, random)
{
    var total = 0;
    for (var i = 0; i < itemNames.length; i++)
    {
        total += config["weight" + i];
    }
    var value = random() * total;
    for (var j = 0; j < itemNames.length; j++)
    {
        value -= config["weight" + j];
        if (value < 0)
        {
            return j;
        }
    }
    return -1;
}

function giveSpawnsRoom(cells, spawns, w, h)
{
    spawns.forEach(function (spawn)
    {
        directions.forEach(function (dir)
        {
            var x = spawn.x + dir[0];
            var y = spawn.y + dir[1];
            if (x > 0 && y > 0 && x < w - 1 && y < h - 1)
            {
                cells[y * w + x] = 0;
            }
        });
        var dx = spawn.x <= (w - 1) / 2 ? 1 : -1;
        var dy = spawn.y <= (h - 1) / 2 ? 1 : -1;
        var turn = spawn.y * w + spawn.x + 2 * dx;
        cells[turn] = 0;
        cells[turn + dy * w] = 0;
    });
}

function connectRandomFloor(cells, w, h, start)
{
    var cost = new Array(cells.length).fill(Infinity);
    var parent = [];
    var buckets = [[start]];
    cost[start] = 0;
    for (var depth = 0; depth < buckets.length; depth++)
    {
        var queue = buckets[depth];
        while (queue.length)
        {
            var i = queue.pop();
            if (cost[i] !== depth)
            {
                continue;
            }
            for (var d = 1; d < directions.length; d++)
            {
                var x = i % w + directions[d][0];
                var y = Math.floor(i / w) + directions[d][1];
                if (x <= 0 || y <= 0 || x >= w - 1 || y >= h - 1)
                {
                    continue;
                }
                var next = y * w + x;
                var distance = depth + (cells[next] === 1 ? 1 : 0);
                if (distance < cost[next])
                {
                    cost[next] = distance;
                    parent[next] = i;
                    if (!buckets[distance])
                    {
                        buckets[distance] = [];
                    }
                    buckets[distance].push(next);
                }
            }
        }
    }
    var connected = [];
    connected[start] = true;
    cells.forEach(function (cell, i)
    {
        if (cell === 1)
        {
            return;
        }
        while (!connected[i])
        {
            connected[i] = true;
            if (cells[i] === 1)
            {
                cells[i] = 0;
            }
            i = parent[i];
        }
    });
}


function nextRandomState(state)
{
    return (1664525 * state + 1013904223) >>> 0;
}

function makeMonster(id, type, x, y)
{
    var species = monsterTypes[type];
    return {id: id, type: type, flying: species.flying, x: x, y: y, destX: x, destY: y,
        fromX: x, fromY: y, progress: 1, speed: species.speed, face: 0, alive: true};
}

function makeArena(config, seats, seed)
{
    var state = seed === undefined ? Math.floor(Math.random() * 4294967296) : seed;
    function random()
    {
        state = nextRandomState(state);
        return state / 4294967296;
    }
    var w = config.width;
    var h = config.height;
    var cache = config.layout === "Center cache";
    var scatter = config.layout === "Random blocks";
    var spawns = spawnPoints(w, h, config.seats, startsOnPerimeter(config.layout));
    var cells = [];
    var items = {};
    var insetX = Math.max(3, Math.floor(w / 3));
    var insetY = Math.max(3, Math.floor(h / 3));
    var midX = Math.floor(w / 2);
    var midY = Math.floor(h / 2);
    for (var y = 0; y < h; y++)
    {
        for (var x = 0; x < w; x++)
        {
            var edgeX = Math.min(x, w - 1 - x);
            var edgeY = Math.min(y, h - 1 - y);
            var edge = Math.min(edgeX, edgeY);
            var pillar = x % 2 === 0 && y % 2 === 0;
            var chance = config.density / 100;
            if (cache)
            {
                var distance = Math.max(insetX - edgeX, insetY - edgeY);
                pillar = false;
                if (distance === 2)
                {
                    chance = Math.min(1, config.density / 65);
                }
                else if (distance < 2 || distance % 2 !== 0)
                {
                    chance = 0;
                }
                if (distance <= 0)
                {
                    var prize = randomItem(config, random);
                    if (prize >= 0)
                    {
                        items[y * w + x] = prize;
                    }
                }
            }
            else if (scatter)
            {
                pillar = random() * 100 < config.stones;
            }
            else if (config.layout === "Crossroads")
            {
                if (Math.abs(x - midX) <= 1 || Math.abs(y - midY) <= 1)
                {
                    pillar = false;
                    chance = 0;
                }
            }
            else if (config.layout === "Racetrack")
            {
                var gate = x === midX || y === midY;
                pillar = edge === 3 ? !gate : edge > 3 && pillar;
                if (edge <= 2 || gate)
                {
                    chance = 0;
                }
            }
            else if (config.layout === "Switchbacks")
            {
                var gap = y % 6 === 3 ? w - 3 : 2;
                pillar = y % 3 === 0 && Math.abs(x - gap) > 1 && x !== midX;
                if (Math.abs(x - gap) <= 1 || x === midX || y % 3 === 1)
                {
                    chance = 0;
                }
            }
            cells.push(edge === 0 || pillar ? 1 : random() < chance ? 2 : 0);
        }
    }
    giveSpawnsRoom(cells, spawns, w, h);
    if (scatter)
    {
        connectRandomFloor(cells, w, h, spawns[0].y * w + spawns[0].x);
    }
    if (!cache)
    {
        cells.forEach(function (cell, i)
        {
            if (cell === 2 && random() * 100 < config.drops)
            {
                var item = randomItem(config, random);
                if (item >= 0)
                {
                    items[i] = item;
                }
            }
        });
    }
    var players = seats.map(function (seat, index)
    {
        var spawn = spawns[seat];
        return {id: seat, team: config.teams ? index % config.teams : -1, x: spawn.x, y: spawn.y, fromX: spawn.x, fromY: spawn.y, destX: spawn.x, destY: spawn.y,
            progress: 1, walk: 0, walking: false, face: 1, input: 0, speed: config.speed, range: config.range, capacity: config.capacity,
            kick: false, guard: 0, vest: 0, bombPass: false, wallPass: false, detonator: false, alive: true};
    });
    var locations = [];
    var spareBlocks = [];
    var clearOfMonsters = [];
    players.forEach(function (p)
    {
        for (var dy = -2; dy <= 2; dy++)
        {
            var reach = 2 - Math.abs(dy);
            for (var dx = -reach; dx <= reach; dx++)
            {
                var x = p.x + dx;
                var y = p.y + dy;
                if (x > 0 && x < w - 1 && y > 0 && y < h - 1)
                {
                    clearOfMonsters[y * w + x] = true;
                }
            }
        }
    });
    cells.forEach(function (cell, i)
    {
        if (cell !== 1 && !clearOfMonsters[i])
        {
            (cell === 0 ? locations : spareBlocks).push(i);
        }
    });
    var timedSolo = config.seats === 1 && config.soloTime > 0;
    var counts = monsterTypes.map(function (species)
    {
        if (timedSolo && species.key === "coins")
        {
            return 0;
        }
        return config[species.key] || 0;
    });
    var requested = counts.reduce(function (sum, count)
    {
        return sum + count;
    }, 0);
    while (locations.length < requested && spareBlocks.length)
    {
        var pick = Math.floor(random() * spareBlocks.length);
        var opened = spareBlocks[pick];
        spareBlocks[pick] = spareBlocks[spareBlocks.length - 1];
        spareBlocks.pop();
        cells[opened] = 0;
        delete items[opened];
        locations.push(opened);
    }
    var monsters = [];
    var type = 0;
    while (monsters.length < requested && locations.length)
    {
        while (!counts[type])
        {
            type = (type + 1) % counts.length;
        }
        var species = monsterTypes[type];
        var k = Math.floor(random() * locations.length);
        if (!species.pillarPass)
        {
            k = groundSpawn(cells, items, locations, k, w, species.flying);
        }
        var cell = locations[k];
        locations[k] = locations[locations.length - 1];
        locations.pop();
        var mx = cell % w;
        var my = Math.floor(cell / w);
        monsters.push(makeMonster(monsters.length, type, mx, my));
        counts[type]--;
        type = (type + 1) % counts.length;
    }
    return {config: config, starts: spawns, cells: cells, items: items, players: players, monsters: monsters,
        bombs: [], fire: {}, events: [], debris: [], time: 0, revision: 0, result: "", soloTargets: monsters.length,
        soloDeadline: timedSolo && monsters.length ? config.soloTime : 0, monsterSeed: state};
}

function spawnOvertimeCoins(game)
{
    game.coinWaveDone = true;
    var player = game.players[0];
    if (!game.config.soloCoins || !player || !player.alive || !game.monsters.some(function (m)
    {
        return m.alive;
    }))
    {
        return;
    }
    var w = game.config.width;
    var occupied = [];
    game.bombs.forEach(function (bomb)
    {
        occupied[bomb.i] = true;
        if (bomb.from !== undefined && bomb.nextRoll > game.time)
        {
            occupied[bomb.from] = true;
        }
    });
    game.monsters.forEach(function (m)
    {
        occupied[indexOfActor(game, m)] = true;
        if (m.progress < 1)
        {
            occupied[m.fromY * w + m.fromX] = true;
            occupied[m.destY * w + m.destX] = true;
        }
    });
    var choices = [];
    for (var y = 1; y < game.config.height - 1; y++)
    {
        for (var x = 1; x < w - 1; x++)
        {
            var i = y * w + x;
            var dx = x - player.x;
            var dy = y - player.y;
            if (!game.cells[i] && !occupied[i] && !game.fire[i] && game.items[i] === undefined && dx * dx + dy * dy >= 9)
            {
                choices.push(i);
            }
        }
    }
    var type = monsterTypes.findIndex(function (species)
    {
        return species.key === "coins";
    });
    var count = Math.min(choices.length, game.config.soloCoins);
    for (var n = 0; n < count; n++)
    {
        var pick = Math.floor(monsterRandom(game) * choices.length);
        var tile = choices[pick];
        choices[pick] = choices[choices.length - 1];
        choices.pop();
        game.monsters.push(makeMonster(game.soloTargets + n, type, tile % w, Math.floor(tile / w)));
    }
}

function groundSpawn(cells, items, locations, start, width, cratePass)
{
    var steps = [-width, 1, width, -1];
    var crate = -1;
    var fallback = start;
    for (var offset = 0; offset < locations.length; offset++)
    {
        var index = (start + offset) % locations.length;
        var tile = locations[index];
        for (var d = 0; d < steps.length; d++)
        {
            var neighbor = tile + steps[d];
            if (canCrossTerrain(cells[neighbor], false, cratePass))
            {
                return index;
            }
            if (crate < 0 && cells[neighbor] === 2)
            {
                crate = neighbor;
                fallback = index;
            }
        }
    }
    if (crate >= 0)
    {
        cells[crate] = 0;
        delete items[crate];
    }
    return fallback;
}

function indexOfActor(game, actor)
{
    return Math.round(actor.y) * game.config.width + Math.round(actor.x);
}

function canCrossTerrain(tile, pillarPass, cratePass)
{
    return tile === 0 || (tile === 1 && Boolean(pillarPass)) || (tile === 2 && Boolean(cratePass));
}

function canEnter(game, actor, x, y)
{
    var w = game.config.width;
    if (x <= 0 || y <= 0 || x >= w - 1 || y >= game.config.height - 1)
    {
        return false;
    }
    var i = y * w + x;
    var species = monsterTypes[actor.type];
    if (!canCrossTerrain(game.cells[i], species && species.pillarPass, actor.flying || actor.wallPass))
    {
        return false;
    }
    if (!actor.bombPass)
    {
        if (actor.type !== undefined && game.monsterBombTiles)
        {
            return !game.monsterBombTiles[i];
        }
        for (var n = 0; n < game.bombs.length; n++)
        {
            var bomb = game.bombs[n];
            if (bomb.i === i || (actor.type !== undefined && bomb.from === i && game.time < bomb.nextRoll))
            {
                return false;
            }
        }
    }
    return true;
}

function movementScale(config)
{
    return (config.pace || 33) / 100;
}

function move(game, actor, chooseDirection, dt, scaledTime)
{
    if (!(actor.speed > 0))
    {
        return;
    }
    if (actor.waitingForBomb)
    {
        if (!canEnter(game, actor, actor.destX, actor.destY))
        {
            retreatFromBomb(game, actor);
            if (actor.waitingForBomb)
            {
                return;
            }
        }
        actor.waitingForBomb = false;
    }
    var remaining = scaledTime === undefined ? movementScale(game.config) * dt : scaledTime;
    while (remaining > 0.000001)
    {
        if (actor.progress >= 1)
        {
            var dir = chooseDirection(game, actor);
            if (!dir)
            {
                return;
            }
            actor.face = dir;
            var nx = actor.destX + directions[dir][0];
            var ny = actor.destY + directions[dir][1];
            if (!canEnter(game, actor, nx, ny))
            {
                return;
            }
            actor.fromX = actor.destX;
            actor.fromY = actor.destY;
            actor.destX = nx;
            actor.destY = ny;
            actor.progress = 0;
        }
        var distance = remaining * actor.speed;
        var toCenter = 1 - actor.progress;
        if (distance < toCenter)
        {
            actor.progress += distance;
            actor.x = actor.fromX + (actor.destX - actor.fromX) * actor.progress;
            actor.y = actor.fromY + (actor.destY - actor.fromY) * actor.progress;
            return;
        }
        actor.progress = 1;
        actor.x = actor.destX;
        actor.y = actor.destY;
        remaining -= toCenter / actor.speed;
    }
}

var bomberRadius = 0.375;
var collisionEpsilon = 0.000001;

function bomberWall(game, p, horizontal, strip, lane)
{
    var x = horizontal ? strip : lane;
    var y = horizontal ? lane : strip;
    var width = game.config.width;
    return x <= 0 || y <= 0 || x >= width - 1 || y >= game.config.height - 1
        || !canCrossTerrain(game.cells[y * width + x], false, p.wallPass);
}

function bomberWallRun(game, p, horizontal, sign, distance)
{
    var along = horizontal ? p.x : p.y;
    var across = horizontal ? p.y : p.x;
    var low = Math.floor(across + collisionEpsilon);
    var high = Math.ceil(across - collisionEpsilon);
    var entry = sign > 0 ? Math.floor(along + collisionEpsilon) : Math.ceil(along - collisionEpsilon);
    for (var gap = sign * (entry - along); gap <= distance + collisionEpsilon; entry += sign, gap++)
    {
        var strip = entry + sign;
        var lowWall = bomberWall(game, p, horizontal, strip, low);
        var highWall = high === low ? lowWall : bomberWall(game, p, horizontal, strip, high);
        if (!lowWall && !highWall)
        {
            continue;
        }
        var guide = 0;
        if (lowWall !== highWall)
        {
            var lane = lowWall ? high : low;
            // Both cells on the inside of the bend must join.
            if (!bomberWall(game, p, horizontal, entry, lane))
            {
                guide = lane - across;
            }
        }
        // The middle pixel of a DOS tile belongs to the lane on its higher coordinate.
        var diagonal = guide < 0 ? 7 / 16 : 8 / 16;
        return {distance: Math.max(0, gap), guide: guide, lead: Math.max(0, diagonal + Math.min(0, gap))};
    }
    return {distance: distance, guide: 0, lead: 0};
}

function bomberBombContact(game, p, dx, dy, distance)
{
    if (p.bombPass || !game.bombs.length)
    {
        return null;
    }
    var reach = 0.5 + bomberRadius;
    var width = game.config.width;
    var travelY = dy * distance;
    var firstTile = width * Math.ceil(p.y + Math.min(0, travelY) - reach - collisionEpsilon);
    var pastLastTile = width * (1 + Math.floor(p.y + Math.max(0, travelY) + reach + collisionEpsilon));
    var nearest = null;
    for (var i = 0; i < game.bombs.length; i++)
    {
        var bomb = game.bombs[i];
        if (bomb.i < firstTile || bomb.i >= pastLastTile)
        {
            continue;
        }
        var x = bomb.i % width - p.x;
        var y = Math.floor(bomb.i / width) - p.y;
        if ((!dx && Math.abs(x) >= reach - collisionEpsilon) || (!dy && Math.abs(y) >= reach - collisionEpsilon))
        {
            continue;
        }
        var entry = Math.max(dx ? x * dx - reach : -Infinity, dy ? y * dy - reach : -Infinity);
        var exit = Math.min(dx ? x * dx + reach : Infinity, dy ? y * dy + reach : Infinity);
        // A bomber can leave the bomb already beneath their feet.
        if (entry < -collisionEpsilon || entry > distance + collisionEpsilon || exit <= Math.max(0, entry) + collisionEpsilon)
        {
            continue;
        }
        distance = Math.max(0, Math.min(distance, entry));
        nearest = {distance: distance, bomb: bomb};
    }
    return nearest;
}

function skullMoveSeconds(curse, until, startTime, seconds)
{
    if (curse === slowFeet && until > startTime)
    {
        return seconds - 0.5 * Math.min(seconds, until - startTime);
    }
    return seconds;
}

function movePlayer(game, p, dt)
{
    if (p.bombPass && p.kick)
    {
        // Older rounds let a bomber with both items walk through bombs.
        p.kick = false;
    }
    var dir = p.input;
    p.walk = p.walk || 0;
    p.walking = false;
    p.destX = Math.round(p.x);
    p.destY = Math.round(p.y);
    if (!dir)
    {
        return;
    }
    p.face = dir;
    var horizontal = directions[dir][0] !== 0;
    var along = horizontal ? "x" : "y";
    var across = horizontal ? "y" : "x";
    var sign = directions[dir][0] || directions[dir][1];
    var budget = p.speed * skullMoveSeconds(p.curse, p.curseUntil, game.time - dt, dt);
    while (budget > collisionEpsilon)
    {
        var wall = bomberWallRun(game, p, horizontal, sign, budget);
        var forward = sign;
        var side = 0;
        var distance = Math.min(budget, wall.distance);
        if (distance <= collisionEpsilon)
        {
            var shift = Math.abs(wall.guide);
            if (shift <= collisionEpsilon)
            {
                break;
            }
            // Slide along the wall first. Within half a tile both axes advance together.
            side = Math.sign(wall.guide);
            var slide = shift - wall.lead;
            forward = slide > collisionEpsilon ? 0 : sign;
            distance = Math.min(budget, forward ? shift : slide);
        }
        var contact = bomberBombContact(game, p, horizontal ? forward : side, horizontal ? side : forward, distance);
        if (contact)
        {
            distance = contact.distance;
        }
        p[along] += forward * distance;
        p[across] += side * distance;
        p.walk += distance;
        budget -= distance;
        if (distance > collisionEpsilon)
        {
            p.walking = true;
        }
        if (!contact)
        {
            continue;
        }
        var bx = contact.bomb.i % game.config.width;
        var by = Math.floor(contact.bomb.i / game.config.width);
        var offset = p[across] - (horizontal ? by : bx);
        var ahead = sign * ((horizontal ? bx : by) - p[along]);
        var reach = 0.5 + bomberRadius;
        if (!forward || Math.abs(ahead - reach) > collisionEpsilon)
        {
            break;
        }
        if (p.kick && Math.abs(offset) < 0.5 && !contact.bomb.dir && rollBomb(game, contact.bomb, dir))
        {
            continue;
        }
        // A shoulder can slip past a bomb if there is room on that side.
        if (side || Math.abs(offset) < 0.25 || budget <= collisionEpsilon)
        {
            break;
        }
        side = Math.sign(offset);
        var clearance = Math.min(budget, reach - Math.abs(offset));
        var space = bomberWallRun(game, p, !horizontal, side, clearance);
        distance = Math.min(clearance, space.distance);
        contact = bomberBombContact(game, p, horizontal ? 0 : side, horizontal ? side : 0, distance);
        if (contact)
        {
            distance = contact.distance;
        }
        if (distance <= collisionEpsilon)
        {
            break;
        }
        p[across] += side * distance;
        p.walk += distance;
        p.walking = true;
        budget -= distance;
    }
    p.destX = Math.round(p.x);
    p.destY = Math.round(p.y);
}

function bombSite(game, player)
{
    var i = indexOfActor(game, player);
    if (!player.alive || game.cells[i] !== 0 || (player.curse === sealedBombs && player.curseUntil > game.time))
    {
        return -1;
    }
    var owned = 0;
    for (var n = 0; n < game.bombs.length; n++)
    {
        var bomb = game.bombs[n];
        if (bomb.i === i)
        {
            return -1;
        }
        if (bomb.owner === player.id)
        {
            owned++;
        }
    }
    return owned < player.capacity ? i : -1;
}

function retreatFromBomb(game, m)
{
    m.waitingForBomb = !canEnter(game, m, m.fromX, m.fromY);
    if (m.waitingForBomb)
    {
        return;
    }
    var x = m.fromX;
    var y = m.fromY;
    m.fromX = m.destX;
    m.fromY = m.destY;
    m.destX = x;
    m.destY = y;
    m.progress = 1 - m.progress;
    m.face = [0, 4, 3, 2, 1][m.face];
}

function turnMonstersFromBomb(game, tile)
{
    for (var n = 0; n < game.monsters.length; n++)
    {
        var m = game.monsters[n];
        if (m.alive && m.progress < 1 && m.destY * game.config.width + m.destX === tile)
        {
            retreatFromBomb(game, m);
        }
    }
}

function hasWeakFlame(game, player)
{
    return player.curse === weakFlame && player.curseUntil > game.time;
}

function nextBombRange(ordinaryRange, powerReady, weakActive, width, height)
{
    if (weakActive)
    {
        return 1;
    }
    if (powerReady)
    {
        return Math.max(fullFireRange, width, height, ordinaryRange);
    }
    return ordinaryRange;
}

function plant(game, player)
{
    var i = bombSite(game, player);
    if (i >= 0)
    {
        var due = player.detonator ? null : game.time + game.config.fuse / 1000;
        var weakActive = hasWeakFlame(game, player);
        var range = nextBombRange(player.range, player.powerBombReady, weakActive, game.config.width, game.config.height);
        var bomb = {i: i, owner: player.id, range: range, due: due};
        if (player.powerBombReady && !weakActive)
        {
            bomb.powered = true;
            player.powerBombReady = false;
        }
        game.bombs.push(bomb);
        turnMonstersFromBomb(game, i);
    }
}

function armOwnedBombs(game, ownerId, delay)
{
    game.bombs.forEach(function (bomb)
    {
        if (bomb.owner === ownerId && (delay === 0 || bomb.due === null))
        {
            bomb.due = game.time + delay;
        }
    });
}

function rollBomb(game, bomb, dir, startTime)
{
    if (bomb.chained || (typeof bomb.due === "number" && bomb.due <= game.time + 0.000000001))
    {
        return false;
    }
    var i = bomb.i + directions[dir][0] + directions[dir][1] * game.config.width;
    var x = i % game.config.width;
    var y = Math.floor(i / game.config.width);
    if (game.cells[i] !== 0 || game.bombs.some(function (other)
    {
        return other !== bomb && (other.i === i || (other.from === i && game.time < other.nextRoll));
    }) || game.players.some(function (p)
    {
        return p.alive && Math.abs(p.x - x) < 0.5 + bomberRadius - collisionEpsilon
            && Math.abs(p.y - y) < 0.5 + bomberRadius - collisionEpsilon;
    }))
    {
        return false;
    }
    bomb.from = bomb.i;
    bomb.i = i;
    bomb.dir = dir;
    bomb.rollAt = startTime === undefined ? game.time : startTime;
    bomb.nextRoll = bomb.rollAt + 0.06 / movementScale(game.config);
    turnMonstersFromBomb(game, i);
    return true;
}

var flameAxis = {
    flameEndDown: "verticalFlame", flameEndUp: "verticalFlame", verticalFlame: "verticalFlame",
    flameEndLeft: "horizontalFlame", flameEndRight: "horizontalFlame", horizontalFlame: "horizontalFlame"
};
var flameTips = ["", "flameEndDown", "flameEndRight", "flameEndLeft", "flameEndUp"];
var flameLifetime = 14 / 30;
var chainDelay = 4 / 30;

function igniteBomb(game, bomb)
{
    if (!bomb.chained)
    {
        var deadline = game.time + chainDelay;
        bomb.due = bomb.due === null ? deadline : Math.min(bomb.due, deadline);
        bomb.chained = true;
        bomb.dir = 0;
    }
}

function restorePowerBomb(game, bomb)
{
    if (bomb.powered)
    {
        var owner = game.players.find(function (p)
        {
            return p.id === bomb.owner;
        });
        if (owner)
        {
            owner.powerBombReady = true;
        }
    }
}

function burnItem(game, i)
{
    if (game.items[i] !== undefined && game.cells[i] === 0)
    {
        game.burningItems = game.burningItems || [];
        game.burningItems.push([i, game.items[i], game.time]);
        delete game.items[i];
        game.revision++;
    }
}

function lightFlame(game, i, shape, range)
{
    var previous = game.fire[i];
    if (previous && previous.until > game.time)
    {
        range = Math.max(range, previous.range || 1);
        if (previous.shape !== shape)
        {
            var axis = flameAxis[shape];
            shape = axis && axis === flameAxis[previous.shape] ? axis : "explosionFlame";
        }
    }
    var until = game.time + flameLifetime;
    game.fire[i] = {until: until, shape: shape, range: range};
    if (!game.nextFlameExpiry)
    {
        game.nextFlameExpiry = until;
    }
    game.fireJSON = null;
}

function explode(game)
{
    var waiting = game.bombs.filter(function (b)
    {
        if (game.fire[b.i] && game.fire[b.i].until > game.time)
        {
            igniteBomb(game, b);
        }
        return b.due !== null && b.due <= game.time + 0.000000001;
    });
    if (!waiting.length)
    {
        return null;
    }
    var bombAt = {};
    game.bombs.forEach(function (bomb)
    {
        bombAt[bomb.i] = bomb;
    });
    var broken = {};
    var impacts = {};
    function strike(tile, shape, range)
    {
        impacts[tile] = true;
        burnItem(game, tile);
        lightFlame(game, tile, shape, range);
    }
    for (var b = 0; b < waiting.length; b++)
    {
        var bomb = waiting[b];
        restorePowerBomb(game, bomb);
        effect(game, "blast", bomb.i);
        strike(bomb.i, "explosionFlame", bomb.range);
        for (var dir = 1; dir <= 4; dir++)
        {
            var stride = directions[dir][0] + game.config.width * directions[dir][1];
            for (var distance = 1; distance <= bomb.range; distance++)
            {
                var i = bomb.i + distance * stride;
                if (game.cells[i] === 1 || game.cells[i] === 3)
                {
                    break;
                }
                if (game.cells[i] === 2)
                {
                    broken[i] = true;
                    break;
                }
                var other = bombAt[i];
                var tip = flameTips[dir];
                var rounded = other || (distance === bomb.range && game.cells[i + stride] === 0);
                strike(i, rounded ? tip : flameAxis[tip], bomb.range);
                if (other)
                {
                    igniteBomb(game, other);
                    break;
                }
            }
        }
    }
    Object.keys(broken).forEach(function (i)
    {
        game.cells[i] = 0;
        game.debris.push([Number(i), game.time]);
        game.revision++;
    });
    game.bombs = game.bombs.filter(function (bomb)
    {
        return waiting.indexOf(bomb) < 0;
    });
    return impacts;
}

function pickup(game, p, i)
{
    var item = game.items[i];
    if (item === undefined || game.cells[i] !== 0)
    {
        return;
    }
    effect(game, "pickup", i, p.id);
    p.pickups = (p.pickups || 0) + 1;
    switch (item)
    {
        case 0: p.capacity++; break;
        case 1: p.range++; break;
        case 2: p.speed = Math.min(game.config.speedCap, p.speed + 0.5); break;
        case 3:
            p.kick = true;
            p.bombPass = false;
            break;
        case 4:
            p.bombPass = true;
            p.kick = false;
            break;
        case 5: p.wallPass = true; break;
        case 6: p.vest = game.time + game.config.shield; break;
        case 7: p.guard = game.time + game.config.shield; break;
        case 8: p.detonator = true; break;
        case powerBombItem:
            if (p.powerBombReady === undefined)
            {
                p.powerBombReady = true;
            }
            break;
        case fullFireItem:
            p.range = Math.max(p.range, fullFireRange);
            break;
        case heartItem:
            p.hearts = (p.hearts || 0) + 1;
            break;
        case cloakItem:
            p.cloakUntil = game.time + (game.config.cloakTime || 5);
            break;
        case skullItem:
            game.skullSeed = nextRandomState(game.skullSeed === undefined ? game.monsterSeed : game.skullSeed);
            p.curse = 1 + Math.floor(game.skullSeed * 3 / 4294967296);
            p.curseUntil = game.time + 10;
            break;
    }
    delete game.items[i];
    game.revision++;
}

function monsterRandom(game)
{
    game.monsterSeed = nextRandomState(game.monsterSeed || 0);
    return game.monsterSeed / 4294967296;
}

var tracking;

function expandTracking(game)
{
    if (!tracking || tracking.arena !== game || !tracking.queue || tracking.stepped === game.time)
    {
        return;
    }
    tracking.stepped = game.time;
    var queue = tracking.queue;
    var distances = tracking.distances;
    // A large open map can take several ticks to survey.
    var stop = tracking.head + 48;
    while (tracking.head < queue.length && tracking.head < stop)
    {
        var cell = queue[tracking.head++];
        var next = distances[cell] + 1;
        for (var d = 0; d < 4; d++)
        {
            var n = cell + tracking.steps[d];
            if (game.cells[n] === 0 && distances[n] === undefined)
            {
                distances[n] = next;
                queue.push(n);
            }
        }
    }
    if (tracking.head === queue.length)
    {
        tracking.queue = null;
        tracking.prior = null;
    }
}

function bomberDistances(game, origin)
{
    if (tracking && tracking.arena === game && (game.time >= tracking.revealAt || tracking.targets.some(function (p)
    {
        return !p.alive || p.cloakUntil > game.time;
    })))
    {
        tracking = null;
    }
    if (tracking && tracking.arena === game && (tracking.queue || game.time < tracking.checkAt))
    {
        return tracking.distances[origin] !== undefined ? tracking.distances : tracking.prior;
    }
    var bombs = [];
    for (var b = 0; b < game.bombs.length; b++)
    {
        var bomb = game.bombs[b];
        bombs.push(bomb.i);
        if (bomb.from !== undefined && game.time < bomb.nextRoll)
        {
            bombs.push(bomb.from);
        }
    }
    var queue = [];
    var targets = [];
    var revealAt = Infinity;
    for (var i = 0; i < game.players.length; i++)
    {
        var p = game.players[i];
        if (!p.alive)
        {
            continue;
        }
        if (p.cloakUntil > game.time)
        {
            revealAt = Math.min(revealAt, p.cloakUntil);
            continue;
        }
        targets.push(p);
        var tile = indexOfActor(game, p);
        if (game.cells[tile] === 0)
        {
            queue.push(tile);
        }
    }
    var signature = game.revision + ":" + queue.join(",") + ":" + bombs.join(",");
    if (tracking && tracking.arena === game && tracking.signature === signature)
    {
        tracking.checkAt = game.time + 0.4;
        return tracking.distances;
    }
    var distances = [];
    for (var n = 0; n < bombs.length; n++)
    {
        distances[bombs[n]] = -1;
    }
    for (var j = 0; j < queue.length; j++)
    {
        distances[queue[j]] = 0;
    }
    var width = game.config.width;
    var prior = tracking && tracking.arena === game ? tracking.distances : null;
    var stepped = prior ? tracking.stepped : undefined;
    tracking = {arena: game, signature: signature, checkAt: game.time + 0.4, queue: queue, head: 0, targets: targets, revealAt: revealAt,
        steps: [width, 1, -1, -width], distances: distances, prior: prior, stepped: stepped};
    expandTracking(game);
    return distances[origin] !== undefined ? distances : prior;
}

function monsterDirection(game, m)
{
    var species = monsterTypes[m.type];
    m.flying = species.flying;
    var reverse = [0, 4, 3, 2, 1][m.face];
    var options = [];
    var canReverse = false;
    var origin = m.destY * game.config.width + m.destX;
    var distances = species.tracks ? bomberDistances(game, origin) : null;
    var nearest = distances && distances[origin];
    var toward = 0;
    for (var d = 1; d <= 4; d++)
    {
        var nx = m.destX + directions[d][0];
        var ny = m.destY + directions[d][1];
        if (canEnter(game, m, nx, ny))
        {
            if (distances)
            {
                var step = distances[ny * game.config.width + nx];
                if (step >= 0 && (step < nearest || (toward && step === nearest && d === m.face)))
                {
                    nearest = step;
                    toward = d;
                }
            }
            if (d === reverse && !species.turnsBack)
            {
                canReverse = true;
            }
            else
            {
                options.push(d);
            }
        }
    }
    m.speed = species.speed;
    if (!options.length && !canReverse)
    {
        return 0;
    }
    if (species.dashSpeed)
    {
        if (!m.strideLeft)
        {
            m.dashing = !m.dashing;
            m.strideLeft = m.dashing ? 2 + Math.floor(monsterRandom(game) * 4) : 1;
        }
        m.strideLeft--;
        if (m.dashing)
        {
            m.speed = species.dashSpeed;
        }
    }
    if (toward)
    {
        return toward;
    }
    if (!options.length)
    {
        return reverse;
    }
    if (species.periodicHunt)
    {
        if (!m.huntSteps)
        {
            m.hunting = m.hunting === undefined ? monsterRandom(game) < 0.4 : !m.hunting;
            m.huntSteps = m.hunting ? 2 + Math.floor(monsterRandom(game) * 3) : 3 + Math.floor(monsterRandom(game) * 4);
        }
        m.huntSteps--;
    }
    if (options.length === 1)
    {
        return options[0];
    }
    if (!m.hunting && options.indexOf(m.face) >= 0 && (species.keepsHeading || (species.straightChance && monsterRandom(game) < species.straightChance)))
    {
        return m.face;
    }
    if (m.hunting || species.chases || species.tracks)
    {
        var best = Infinity;
        var chosen = 0;
        for (var j = 0; j < options.length; j++)
        {
            var dir = options[j];
            var x = m.destX + directions[dir][0];
            var y = m.destY + directions[dir][1];
            for (var i = 0; i < game.players.length; i++)
            {
                var p = game.players[i];
                if (p.alive && !(p.cloakUntil > game.time))
                {
                    var distance = Math.abs(x - p.x) + Math.abs(y - p.y);
                    if (distance < best)
                    {
                        best = distance;
                        chosen = dir;
                    }
                }
            }
        }
        if (chosen)
        {
            return chosen;
        }
    }
    return options[Math.floor(monsterRandom(game) * options.length)];
}

function bombersTouch(wearer, target, checkCrossing)
{
    var reach = 2 * bomberRadius + collisionEpsilon;
    var endX = target.x - wearer.x;
    var endY = target.y - wearer.y;
    if (Math.abs(endX) <= reach && Math.abs(endY) <= reach)
    {
        return true;
    }
    if (!checkCrossing)
    {
        return false;
    }
    // A fast crossing can begin and end outside both bombers' footprints.
    var startX = target.stepX - wearer.stepX;
    var startY = target.stepY - wearer.stepY;
    var dx = (endX - startX) / 2;
    var dy = (endY - startY) / 2;
    var middleX = startX + dx;
    var middleY = startY + dy;
    // Test the two tile axes and the axis perpendicular to the crossing.
    return Math.abs(middleX) <= reach + Math.abs(dx)
        && Math.abs(middleY) <= reach + Math.abs(dy)
        && Math.abs(middleX * dy - middleY * dx) <= reach * (Math.abs(dx) + Math.abs(dy));
}

function cancelTouchingFields(game, fields)
{
    var sparks = {};
    for (var i = 0; i < fields.length; i++)
    {
        var first = fields[i];
        for (var j = i + 1; j < fields.length; j++)
        {
            var second = fields[j];
            if (bombersTouch(first, second, first.shieldAtStart && second.shieldAtStart))
            {
                first.guard = 0;
                second.guard = 0;
                var tile = Math.round((first.y + second.y) / 2) * game.config.width + Math.round((first.x + second.x) / 2);
                if (!sparks[tile])
                {
                    sparks[tile] = true;
                    effect(game, "fieldBreak", tile);
                }
            }
        }
    }
    return fields.filter(function (p)
    {
        return p.guard > game.time;
    });
}

function spreadSkull(game)
{
    for (var n = 0; n < game.players.length; n++)
    {
        var carrier = game.players[n];
        if (!carrier.alive || !(carrier.curseUntil > game.time) || carrier.infectedAt === game.time)
        {
            continue;
        }
        for (var j = 0; j < game.players.length; j++)
        {
            var other = game.players[j];
            if (other.alive && !(other.curseUntil > game.time) && bombersTouch(carrier, other, carrier.curseUntil === carrier.curseAtStart))
            {
                other.curse = carrier.curse;
                other.curseUntil = carrier.curseUntil;
                other.infectedAt = game.time;
            }
        }
    }
}

function touchesMonster(monsters, rows, p)
{
    var reach = 0.69;
    var first = rows ? Math.floor(p.y - reach) : 0;
    var last = rows ? Math.floor(p.y + reach) : 0;
    for (var y = first; y <= last; y++)
    {
        var row = rows ? rows[y] : monsters;
        if (!row)
        {
            continue;
        }
        for (var i = 0; i < row.length; i++)
        {
            var m = row[i];
            if (m.alive && Math.abs(m.x - p.x) + Math.abs(m.y - p.y) < reach)
            {
                return true;
            }
        }
    }
    return false;
}

function expireDefeatedMonsters(game, time)
{
    if (!(game.nextMonsterExpiry <= time))
    {
        return;
    }
    game.nextMonsterExpiry = Infinity;
    game.monsters = game.monsters.filter(function (monster)
    {
        if (monster.alive)
        {
            return true;
        }
        var end = monster.diedAt + monsterDefeatSeconds;
        if (end > time)
        {
            game.nextMonsterExpiry = Math.min(game.nextMonsterExpiry, end);
            return true;
        }
        return false;
    });
}

var closingInterval = 1.5;
var closingWarningSeconds = 0.8;

function closingRing(config, step)
{
    var w = config.width;
    var h = config.height;
    if (step < 0 || step >= Math.ceil((Math.max(w, h) - 2) / 2))
    {
        return null;
    }
    var left = Math.min(step + 1, Math.floor((w - 1) / 2));
    var top = Math.min(step + 1, Math.floor((h - 1) / 2));
    var right = w - 1 - left;
    var bottom = h - 1 - top;
    // A narrow corridor keeps its middle lane while the ends close in.
    return {left: left, right: right, top: top, bottom: bottom,
        sidesX: right - left >= 2 || bottom - top < 2, sidesY: bottom - top >= 2 || right - left < 2};
}

function closingWarning(config, time)
{
    if (!(config.roundTime > 0) || config.seats < 2)
    {
        return null;
    }
    var step = Math.max(0, Math.floor((time - config.roundTime + 0.000000001) / closingInterval) + 1);
    var remaining = config.roundTime + step * closingInterval - time;
    if (remaining > closingWarningSeconds + 0.000000001)
    {
        return null;
    }
    var ring = closingRing(config, step);
    if (ring)
    {
        ring.remaining = remaining;
    }
    return ring;
}

function dropClosingRing(game, ring)
{
    var w = game.config.width;
    for (var y = ring.top; y <= ring.bottom; y++)
    {
        var wholeRow = ring.sidesY && (y === ring.top || y === ring.bottom);
        if (!wholeRow && !ring.sidesX)
        {
            continue;
        }
        var stride = wholeRow ? 1 : Math.max(1, ring.right - ring.left);
        for (var x = ring.left; x <= ring.right; x += stride)
        {
            var tile = y * w + x;
            game.cells[tile] = 3;
            delete game.items[tile];
            delete game.fire[tile];
        }
    }
    game.revision++;
    game.fireJSON = null;
    game.bombs = game.bombs.filter(function (bomb)
    {
        var crushed = game.cells[bomb.i] === 3 || (game.time < bomb.nextRoll && game.cells[bomb.from] === 3);
        if (crushed)
        {
            restorePowerBomb(game, bomb);
        }
        return !crushed;
    });
    function uncovered(entry)
    {
        return game.cells[entry[0]] !== 3;
    }
    game.debris = game.debris.filter(uncovered);
    if (game.burningItems)
    {
        game.burningItems = game.burningItems.filter(uncovered);
    }
    var left = ring.left + (ring.sidesX ? 1 : 0) - 0.5;
    var right = ring.right - (ring.sidesX ? 1 : 0) + 0.5;
    var top = ring.top + (ring.sidesY ? 1 : 0) - 0.5;
    var bottom = ring.bottom - (ring.sidesY ? 1 : 0) + 0.5;
    game.players.forEach(function (p)
    {
        if (p.alive && (p.x - bomberRadius < left - collisionEpsilon || p.x + bomberRadius > right + collisionEpsilon
            || p.y - bomberRadius < top - collisionEpsilon || p.y + bomberRadius > bottom + collisionEpsilon))
        {
            p.alive = false;
            p.walking = false;
            p.diedAt = game.time;
            armOwnedBombs(game, p.id, game.config.fuse / 1000);
            effect(game, "death", p.id);
        }
    });
    game.monsters.forEach(function (m)
    {
        if (m.alive && game.cells[indexOfActor(game, m)] === 3)
        {
            m.alive = false;
            m.diedAt = game.time;
            game.nextMonsterExpiry = Math.min(game.nextMonsterExpiry || Infinity, game.time + monsterDefeatSeconds);
        }
        else if (m.alive && m.progress < 1 && game.cells[m.destY * w + m.destX] === 3)
        {
            retreatFromBomb(game, m);
        }
    });
}

function closeArena(game)
{
    var limit = game.config.roundTime;
    if (!(limit > 0) || game.config.seats < 2 || game.time + 0.000000001 < limit)
    {
        return;
    }
    var step = game.closedRings || 0;
    while (game.time + 0.000000001 >= limit + step * closingInterval)
    {
        var ring = closingRing(game.config, step);
        if (!ring)
        {
            return;
        }
        dropClosingRing(game, ring);
        effect(game, "closingRing", step);
        step++;
        game.closedRings = step;
    }
}

function advance(game, dt)
{
    game.time += dt;
    expireDefeatedMonsters(game, game.time);
    if (game.burningItems && game.burningItems.length)
    {
        game.burningItems = game.burningItems.filter(function (burn)
        {
            return game.time - burn[2] < 0.65;
        });
    }
    game.debris = game.debris.filter(function (d)
    {
        return game.time - d[1] < 0.4;
    });
    if (!game.nextFlameExpiry || game.time >= game.nextFlameExpiry)
    {
        var nextExpiry = Infinity;
        Object.keys(game.fire).forEach(function (i)
        {
            var until = game.fire[i].until;
            if (until <= game.time)
            {
                delete game.fire[i];
                game.fireJSON = null;
            }
            else
            {
                nextExpiry = Math.min(nextExpiry, until);
            }
        });
        game.nextFlameExpiry = nextExpiry === Infinity ? 0 : nextExpiry;
    }
    for (var playerIndex = 0; playerIndex < game.players.length; playerIndex++)
    {
        var p = game.players[playerIndex];
        if (p.alive)
        {
            p.stepX = p.x;
            p.stepY = p.y;
            p.shieldAtStart = p.guard > game.time - dt;
            p.curseAtStart = p.curseUntil;
            movePlayer(game, p, dt);
        }
    }
    expandTracking(game);
    var monsterTime = movementScale(game.config) * dt;
    if (game.bombs.length >= 4 && game.monsters.length >= 8)
    {
        game.monsterBombTiles = [];
        for (var b = 0; b < game.bombs.length; b++)
        {
            var blocking = game.bombs[b];
            game.monsterBombTiles[blocking.i] = true;
            if (blocking.from !== undefined && game.time < blocking.nextRoll)
            {
                game.monsterBombTiles[blocking.from] = true;
            }
        }
    }
    for (var monsterIndex = 0; monsterIndex < game.monsters.length; monsterIndex++)
    {
        var m = game.monsters[monsterIndex];
        if (m.alive)
        {
            // A live rules update can remove a dash before the monster reaches its next tile.
            if (m.dashing !== undefined && !monsterTypes[m.type].dashSpeed)
            {
                m.speed = monsterTypes[m.type].speed;
                delete m.dashing;
                delete m.strideLeft;
            }
            move(game, m, monsterDirection, dt, monsterTime);
        }
    }
    game.monsterBombTiles = null;
    game.bombs.forEach(function (bomb)
    {
        if (bomb.dir && game.time + collisionEpsilon >= bomb.nextRoll && !game.fire[bomb.i] && (bomb.due === null || game.time < bomb.due))
        {
            if (!rollBomb(game, bomb, bomb.dir, bomb.nextRoll))
            {
                bomb.dir = 0;
            }
        }
    });
    closeArena(game);
    var impacts = explode(game);
    game.players.forEach(function (p)
    {
        if (p.alive)
        {
            pickup(game, p, indexOfActor(game, p));
        }
    });
    var monsterRows = game.monsters.length > 8 && game.players.length > 2 ? [] : null;
    game.monsters.forEach(function (m)
    {
        if (m.alive && game.nextFlameExpiry && game.fire[indexOfActor(game, m)])
        {
            m.alive = false;
            m.diedAt = game.time;
            game.nextMonsterExpiry = Math.min(game.nextMonsterExpiry || Infinity, m.diedAt + monsterDefeatSeconds);
        }
        else if (monsterRows && m.alive)
        {
            var y = Math.floor(m.y);
            if (!monsterRows[y])
            {
                monsterRows[y] = [];
            }
            monsterRows[y].push(m);
        }
    });
    var shielded = game.players.filter(function (p)
    {
        return p.alive && p.guard > game.time;
    });
    if (shielded.length > 1)
    {
        shielded = cancelTouchingFields(game, shielded);
    }
    game.players.forEach(function (p)
    {
        if (!p.alive || p.guard > game.time || p.heartUntil > game.time)
        {
            return;
        }
        var touchedShield = p.vest <= game.time && shielded.some(function (other)
        {
            return bombersTouch(other, p, other.shieldAtStart && !p.shieldAtStart);
        });
        var struckByFlame = impacts && impacts[indexOfActor(game, p)] && p.vest <= game.time;
        if (struckByFlame || touchedShield || touchesMonster(game.monsters, monsterRows, p))
        {
            if (p.hearts > 0)
            {
                p.hearts--;
                p.heartUntil = game.time + 2;
                return;
            }
            p.alive = false;
            p.diedAt = game.time;
            armOwnedBombs(game, p.id, game.config.fuse / 1000);
            effect(game, "death", p.id);
        }
    });
    spreadSkull(game);
    if (game.soloDeadline && !game.coinWaveDone && game.time + 0.000000001 >= game.soloDeadline)
    {
        spawnOvertimeCoins(game);
    }
    if (game.bombs.some(function (bomb)
    {
        return bomb.chained;
    }))
    {
        return;
    }
    var living = game.players.filter(function (p)
    {
        return p.alive;
    });
    if (!living.length)
    {
        game.result = game.players.length > 1 || game.config.teams ? "Draw" : "Game over";
    }
    else if (game.config.teams)
    {
        if (game.players.length > 1 && living.every(function (p)
        {
            return p.team === living[0].team;
        }))
        {
            game.result = "Team " + (living[0].team + 1) + " wins";
        }
    }
    else if (game.players.length > 1 && living.length === 1)
    {
        game.result = (living[0].name || "Player " + (living[0].id + 1)) + " wins";
    }
    else if (game.players.length === 1 && game.soloTargets > 0 && !game.monsters.some(function (m)
    {
        return m.alive;
    }))
    {
        game.result = "Arena cleared";
    }
}
