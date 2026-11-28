"use strict";

var config = settings();
var members = [];
var adminKey = "";
var setupPage = 0;
var setupFocus = {revision: 0, target: ""};
var readyTicks = 0;
var roundNumber = 0;
var phase = "Lobby";
var generation = 0;
var layoutSeed = Math.floor(Math.random() * 4294967296);
var game;
var serial = 0;
var dirty = true;
var clock = 0;

function activeSeats()
{
    return members.filter(function (m)
    {
        return m.seat >= 0 && m.online;
    }).map(function (m)
    {
        return m.seat;
    });
}

function assignTeams(roster, match)
{
    var byKey = Object.create(null);
    var counts = config.teamColors.map(function ()
    {
        return 0;
    });
    if (match && match.teamScores && match.completed < match.limit)
    {
        match.scores.forEach(function (score)
        {
            byKey[score.key] = score.team;
        });
    }
    roster.forEach(function (member)
    {
        if (byKey[member.key] !== undefined)
        {
            counts[byKey[member.key]]++;
        }
    });
    roster.forEach(function (member)
    {
        if (byKey[member.key] === undefined)
        {
            var team = counts.indexOf(Math.min.apply(null, counts));
            byKey[member.key] = team;
            counts[team]++;
        }
    });
    return byKey;
}

function teamRoundAvailable()
{
    var roster = members.filter(function (m)
    {
        return m.seat >= 0 && m.online;
    });
    var space = config.seats - members.filter(function (m)
    {
        return m.seat >= 0;
    }).length;
    members.forEach(function (m)
    {
        if (space > 0 && m.seat < 0 && m.online)
        {
            roster.push(m);
            space--;
        }
    });
    var teams = assignTeams(roster, game.match);
    return roster.some(function (m)
    {
        return teams[m.key] !== teams[roster[0].key];
    });
}

function rebuild(onlineOnly)
{
    var match = game && game.match;
    generation++;
    var seated = members.filter(function (m)
    {
        return m.seat >= 0 && (!onlineOnly || m.online);
    });
    if (config.teams)
    {
        var teams = assignTeams(seated.filter(function (m)
        {
            return m.online;
        }), match);
        members.forEach(function (m)
        {
            m.team = m.seat >= 0 && teams[m.key] !== undefined ? teams[m.key] : -1;
        });
    }
    var seats = seated.map(function (m)
    {
        return m.seat;
    });
    game = makeArena(config, seats, layoutSeed);
    game.match = match;
    game.players.forEach(function (p)
    {
        var member = members.find(function (m)
        {
            return m.seat === p.id;
        });
        p.team = config.teams ? member.team : -1;
        p.color = p.team >= 0 ? config.teamColors[p.team] : member.color;
        p.name = member.name;
    });
    dirty = true;
}
rebuild();

function freeColor()
{
    for (var color = 0; color < maxBombers; color++)
    {
        if (!members.some(function (m)
        {
            return m.seat >= 0 && m.color === color;
        }))
        {
            return color;
        }
    }
    return -1;
}

function freeSeat()
{
    for (var seat = 0; seat < config.seats; seat++)
    {
        if (!members.some(function (m)
        {
            return m.seat === seat;
        }))
        {
            return seat;
        }
    }
    return -1;
}

function enterRoom(id, key, name)
{
    if (!adminKey)
    {
        adminKey = key;
    }
    var member = members.find(function (m)
    {
        return m.key === key;
    });
    if (member)
    {
        member.id = id;
        member.name = name;
        member.expires = Infinity;
        member.online = true;
        game.players.forEach(function (p)
        {
            if (p.id === member.seat)
            {
                p.input = 0;
                p.inputSeq = 0;
                p.inputTime = game.time;
            }
        });
    }
    else
    {
        var seat = phase === "Lobby" ? freeSeat() : -1;
        members.push({id: id, key: key, name: name, seat: seat, color: seat < 0 ? -1 : freeColor(), team: -1, online: true});
    }
    if (phase === "Lobby")
    {
        rebuild();
    }
    dirty = true;
}

function leaveRoom(id)
{
    var m = members.find(function (p)
    {
        return p.id === id;
    });
    if (!m)
    {
        return;
    }
    m.online = false;
    m.expires = clock + 90;
    var actor = game.players.find(function (p)
    {
        return p.id === m.seat;
    });
    if (actor)
    {
        actor.input = 0;
    }
    if (phase === "Lobby" && config.teams)
    {
        rebuild();
    }
    dirty = true;
}

function lobbySeats(onlineOnly)
{
    members = members.filter(function (m)
    {
        return m.online || m.expires > clock;
    });
    members.forEach(function (m)
    {
        if (m.seat >= config.seats)
        {
            m.seat = -1;
            m.color = -1;
        }
    });
    members.forEach(function (m)
    {
        if (m.seat < 0 && m.online)
        {
            var available = freeSeat();
            if (available >= 0)
            {
                m.color = freeColor();
                m.seat = available;
            }
        }
    });
    rebuild(onlineOnly);
}

function returnToSetup()
{
    setupFocus.target = "";
    if (game.match && game.match.teamScores && !game.match.completed)
    {
        game.match = null;
        roundNumber = 0;
    }
    phase = "Lobby";
    setupPage = 0;
    readyTicks = 0;
    layoutSeed = Math.floor(Math.random() * 4294967296);
    lobbySeats();
}

function startRound()
{
    if (config.teams && !teamRoundAvailable())
    {
        return false;
    }
    var match = game.match;
    if (!match || !match.completed || match.completed >= match.limit)
    {
        match = {completed: 0, limit: config.rounds, scores: []};
        if (config.teams)
        {
            match.teamScores = [];
        }
    }
    game.match = match;
    lobbySeats(true);
    members.forEach(function (member)
    {
        if (member.seat < 0 || !member.online)
        {
            return;
        }
        var score = match.scores.find(function (entry)
        {
            return entry.key === member.key;
        });
        if (!score)
        {
            score = {key: member.key, trophies: 0};
            match.scores.push(score);
        }
        score.name = member.name;
        score.color = member.color;
        if (config.teams)
        {
            score.team = member.team;
            score.color = config.teamColors[member.team];
            if (!match.teamScores[member.team])
            {
                match.teamScores[member.team] = {team: member.team, color: score.color, trophies: 0};
            }
            score.trophies = match.teamScores[member.team].trophies;
        }
        game.players.find(function (p)
        {
            return p.id === member.seat;
        }).trophies = score.trophies;
    });
    roundNumber = match.completed + 1;
    readyTicks = 60;
    phase = "Countdown";
    return true;
}

function resultRevealTicks()
{
    var ticks = 20;
    game.players.forEach(function (player)
    {
        if (!player.alive && Number.isFinite(player.diedAt))
        {
            var remaining = Math.max(0, playerDeathSeconds - (game.time - player.diedAt));
            ticks = Math.max(ticks, Math.ceil(remaining * 30));
        }
    });
    game.monsters.forEach(function (monster)
    {
        if (!monster.alive && Number.isFinite(monster.diedAt))
        {
            var remaining = monsterDefeatSeconds - (game.time - monster.diedAt);
            ticks = Math.max(ticks, Math.ceil(remaining * 30));
        }
    });
    return ticks;
}

function finishRound()
{
    var match = game.match;
    if (!match)
    {
        match = game.match = {completed: 0, limit: config.rounds, scores: []};
    }
    var survivors = game.players.filter(function (p)
    {
        return p.alive;
    });
    var winner = !config.teams && survivors.length === 1 ? survivors[0] : null;
    game.roundWinner = winner ? winner.id : -1;
    if (config.teams)
    {
        game.roundWinnerTeam = survivors.length ? survivors[0].team : -1;
        if (game.roundWinnerTeam >= 0)
        {
            var teamScore = match.teamScores[game.roundWinnerTeam];
            teamScore.trophies++;
            match.scores.forEach(function (entry)
            {
                if (entry.team === teamScore.team)
                {
                    entry.trophies = teamScore.trophies;
                }
            });
            game.players.forEach(function (p)
            {
                if (p.team === teamScore.team)
                {
                    p.trophies = teamScore.trophies;
                }
            });
        }
    }
    if (winner)
    {
        var member = members.find(function (m)
        {
            return m.seat === winner.id;
        });
        var score = member && match.scores.find(function (entry)
        {
            return entry.key === member.key;
        });
        if (score)
        {
            score.trophies++;
            winner.trophies = score.trophies;
        }
    }
    match.completed++;
    phase = "Finished";
    game.resultRevealTicks = resultRevealTicks();
    game.championTicks = match.completed >= match.limit ? 240 : 0;
    readyTicks = game.resultRevealTicks + 180 + (game.championTicks || 48);
    game.resultTotalTicks = readyTicks;
}

function shareSetupFocus(msg)
{
    if (msg.page !== setupPage || typeof msg.target !== "string" || !/^[a-zA-Z][a-zA-Z0-9-]{0,63}$/.test(msg.target))
    {
        return;
    }
    setupFocus = {revision: setupFocus.revision + 1, target: msg.target};
    if (typeof msg.expanded === "boolean")
    {
        setupFocus.expanded = msg.expanded;
    }
    dirty = true;
}

function command(id, owner, raw)
{
    owner = (id === 0 && owner) || members.some(function (m)
    {
        return m.id === id && m.online && m.key === adminKey;
    });
    var msg = JSON.parse(raw);
    if (!msg || typeof msg !== "object")
    {
        return;
    }
    if (owner && msg.type === "lobby")
    {
        returnToSetup();
    }
    else if (owner && msg.type === "page" && phase === "Lobby" && Number.isInteger(msg.page) && msg.page >= 0 && msg.page <= 4)
    {
        if (setupPage !== msg.page)
        {
            setupFocus.target = "";
        }
        setupPage = msg.page;
        dirty = true;
    }
    else if (owner && msg.type === "setupFocus" && phase === "Lobby")
    {
        shareSetupFocus(msg);
    }
    else if (owner && msg.type === "music" && Number.isInteger(msg.music) && msg.music >= 0 && msg.music < musicChoices.length)
    {
        if (phase === "Lobby")
        {
            shareSetupFocus(msg);
        }
        if (config.music !== msg.music)
        {
            config.music = msg.music;
            game.config.music = msg.music;
            game.revision++;
            dirty = true;
        }
    }
    else if (owner && msg.type === "settings" && phase === "Lobby" && (msg.changes || msg.config))
    {
        shareSetupFocus(msg);
        var requested = msg.changes ? Object.assign({}, config, msg.changes) : msg.config;
        var editWidth = requested.width !== undefined && Number(requested.width) !== config.width;
        var editHeight = requested.height !== undefined && Number(requested.height) !== config.height;
        var fixed = editWidth === editHeight ? null : (editWidth ? "width" : "height");
        var previous = config;
        config = settings(requested, fixed);
        if (game.match && config.teams !== previous.teams)
        {
            game.match = null;
            roundNumber = 0;
        }
        else if (game.match && game.match.teamScores)
        {
            game.match.teamScores.concat(game.match.scores).forEach(function (score)
            {
                score.color = config.teamColors[score.team];
            });
        }
        if (game.match && game.match.completed > 0 && game.match.completed < game.match.limit)
        {
            config.rounds = game.match.limit;
        }
        lobbySeats();
    }
    else if (owner && (msg.type === "start" && phase === "Lobby" || msg.type === "rematch" && phase === "Finished") && activeSeats().length)
    {
        if (phase === "Finished")
        {
            layoutSeed = Math.floor(Math.random() * 4294967296);
        }
        startRound();
    }
    else if (msg.type === "color" && phase === "Lobby" && !config.teams && Number.isInteger(msg.color) && msg.color >= 0 && msg.color < maxBombers)
    {
        var picker = members.find(function (m)
        {
            return m.id === id && m.online && m.seat >= 0;
        });
        if (picker && !members.some(function (m)
        {
            return m.seat >= 0 && m.color === msg.color && m.id !== id;
        }))
        {
            picker.color = msg.color;
            game.players.find(function (p)
            {
                return p.id === picker.seat;
            }).color = msg.color;
            dirty = true;
        }
    }
    else
    {
        playInput(id, msg.type, msg.dir, msg.seq, msg.generation);
    }
}

function playInput(id, type, dir, seq, roundGeneration)
{
    if (phase !== "Playing")
    {
        return;
    }
    var m = members.find(function (member)
    {
        return member.id === id && member.online && member.seat >= 0;
    });
    if (!m)
    {
        return;
    }
    var p = game.players.find(function (actor)
    {
        return actor.id === m.seat;
    });
    if (!p || !p.alive)
    {
        return;
    }
    if (type === "move" && Number.isInteger(dir) && dir >= 0 && dir <= 4)
    {
        p.input = dir;
        p.inputSeq = Number.isSafeInteger(seq) ? seq : 0;
        p.inputTime = game.time;
        if (!dir)
        {
            p.walking = false;
        }
    }
    else if (type === "bomb" && (roundGeneration === undefined || roundGeneration === generation))
    {
        if (Number.isSafeInteger(seq))
        {
            if (seq <= (p.bombSeq || 0))
            {
                return;
            }
            p.bombSeq = seq;
        }
        plant(game, p);
    }
    else if (type === "detonate" && p.detonator)
    {
        armOwnedBombs(game, p.id, 0);
    }
}

function tick()
{
    clock += 1 / 30;
    if (!adminKey && members.length)
    {
        chooseAdmin();
    }
    var before = members.length;
    members = members.filter(function (m)
    {
        if (!m.online && m.expires <= clock)
        {
            game.players.forEach(function (p)
            {
                if (p.id === m.seat)
                {
                    p.alive = false;
                    armOwnedBombs(game, p.id, game.config.fuse / 1000);
                }
            });
            return false;
        }
        return true;
    });
    if (members.length !== before)
    {
        chooseAdmin();
        dirty = true;
        if (phase !== "Lobby" && !(phase === "Finished" && game.championTicks) && !members.some(function (m)
        {
            return m.seat >= 0;
        }))
        {
            game.match = null;
            roundNumber = 0;
            returnToSetup();
        }
        else if (phase === "Lobby")
        {
            if (!members.length)
            {
                setupPage = 0;
                setupFocus.target = "";
            }
            lobbySeats();
        }
    }
    if (phase === "Countdown")
    {
        readyTicks--;
        dirty = true;
        if (readyTicks <= 0)
        {
            phase = "Playing";
        }
    }
    if (phase === "Playing")
    {
        advance(game, 1 / 30);
        if (game.result)
        {
            finishRound();
        }
        dirty = true;
    }
    else if (phase === "Finished")
    {
        readyTicks = Math.max(0, readyTicks - 1);
        var anotherRound = game.match && game.match.completed < game.match.limit;
        if (game.match)
        {
            var total = game.resultTotalTicks || (anotherRound ? 120 : 180);
            expireDefeatedMonsters(game, game.time + (total - readyTicks) / 30);
        }
        if (readyTicks === 0)
        {
            if (!anotherRound || !members.length)
            {
                returnToSetup();
            }
            else if (activeSeats().length || (freeSeat() >= 0 && members.some(function (m)
            {
                return m.online;
            })))
            {
                layoutSeed = Math.floor(Math.random() * 4294967296);
                if (!startRound())
                {
                    returnToSetup();
                }
            }
        }
        else if (readyTicks % 30 === 0 || readyTicks === game.resultTotalTicks - game.resultRevealTicks || (anotherRound && readyTicks <= 48))
        {
            dirty = true;
        }
    }
}

function chooseAdmin()
{
    if (!members.some(function (m)
    {
        return m.key === adminKey;
    }))
    {
        var next = members.find(function (m)
        {
            return m.online && m.seat >= 0;
        }) || members.find(function (m)
        {
            return m.online;
        });
        adminKey = next ? next.key : "";
    }
}

function status()
{
    return {phase: phase, config: config, joined: activeSeats().length, result: game.result,
        fields: fields, environments: environments, musicChoices: musicChoices};
}

function snapshot(full)
{
    var showNames = phase === "Lobby" || phase === "Finished";
    var out = {type: "state", phase: phase, generation: generation, revision: game.revision, time: game.time,
        result: game.result, members: members.map(function (m)
        {
            var member = [m.id, m.seat, m.online, m.color, showNames ? m.name : ""];
            if (config.teams)
            {
                member.push(m.team);
            }
            return member;
        }), players: game.players.map(function (p)
        {
            var player = [p.id, Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000, p.face,
                p.walking, p.alive, p.guard, p.vest, p.capacity, p.range, p.speed, p.kick, p.bombPass, p.wallPass, p.color, p.walk || 0, p.trophies || 0,
                p.inputSeq || 0, p.inputTime || 0, p.input, Boolean(p.detonator), p.bombSeq || 0];
            if (p.diedAt !== undefined)
            {
                player.push(p.diedAt);
            }
            if (p.pickups)
            {
                player[23] = p.pickups;
            }
            if (p.alive && p.curseUntil > game.time)
            {
                player[24] = p.curse;
                player[25] = p.curseUntil;
            }
            if (p.powerBombReady !== undefined)
            {
                player[26] = Number(p.powerBombReady && !hasWeakFlame(game, p));
            }
            if (p.hearts > 0)
            {
                player[27] = p.hearts;
            }
            if (p.alive && p.heartUntil > game.time)
            {
                player[28] = p.heartUntil;
            }
            if (p.alive && p.cloakUntil > game.time)
            {
                player[29] = p.cloakUntil;
            }
            if (config.teams)
            {
                player[30] = p.team;
            }
            return player;
        }), monsters: [], bombs: game.bombs.map(function (b)
        {
            return b.i;
        }), debris: game.debris, events: game.events};
    if (game.soloDeadline)
    {
        out.soloDeadline = game.soloDeadline;
    }
    if (game.burningItems && game.burningItems.length)
    {
        out.burningItems = game.burningItems;
    }
    for (var i = 0; i < game.monsters.length; i++)
    {
        var monster = game.monsters[i];
        if (!monster.alive && !(game.time < monster.diedAt + monsterDefeatSeconds))
        {
            continue;
        }
        var pose = [monster.id, Math.round(monster.x * 1000) / 1000, Math.round(monster.y * 1000) / 1000, monster.type];
        if (monster.alive)
        {
            out.monsters.push(pose);
        }
        else
        {
            pose.push(monster.diedAt);
            out.defeated = out.defeated || [];
            out.defeated.push(pose);
        }
    }
    if (game.bombs.length)
    {
        out.bombOwners = game.bombs.map(function (b)
        {
            return b.owner;
        });
        game.bombs.forEach(function (b)
        {
            if (b.powered)
            {
                out.poweredBombs = out.poweredBombs || [];
                out.poweredBombs.push(b.i);
            }
            if (b.from !== undefined && b.nextRoll > game.time)
            {
                out.rolls = out.rolls || {};
                out.rolls[b.i] = [b.from, b.rollAt, b.nextRoll];
            }
        });
    }
    var admin = members.find(function (m)
    {
        return m.key === adminKey;
    });
    out.admin = admin ? admin.id : -1;
    out.page = setupPage;
    if (phase === "Lobby" && setupFocus.target)
    {
        out.setupFocus = setupFocus;
    }
    out.round = roundNumber;
    out.countdown = Math.ceil(readyTicks / 30);
    if (config.teams && phase === "Lobby")
    {
        out.canStart = teamRoundAvailable();
    }
    if (phase === "Finished")
    {
        out.resultTicks = readyTicks;
        out.resultTotalTicks = game.resultTotalTicks;
        out.resultRevealTicks = game.resultRevealTicks;
        out.roundWinner = game.roundWinner;
        if (config.teams)
        {
            out.roundWinnerTeam = game.roundWinnerTeam;
        }
        if (game.championTicks)
        {
            out.championTicks = game.championTicks;
        }
    }
    if (phase === "Countdown")
    {
        out.introTicks = readyTicks;
    }
    if (game.match && (full || phase === "Finished" || phase === "Lobby"))
    {
        out.match = {completed: game.match.completed, limit: game.match.limit, scores: game.match.scores.map(function (score)
        {
            var entry = {name: showNames ? score.name : "", color: score.color, trophies: score.trophies};
            if (game.match.teamScores)
            {
                entry.team = score.team;
            }
            return entry;
        }).sort(function (a, b)
        {
            return b.trophies - a.trophies;
        })};
        if (game.match.teamScores)
        {
            out.match.teamScores = game.match.teamScores.filter(function (team)
            {
                return !!team;
            }).sort(function (a, b)
            {
                return b.trophies - a.trophies || a.team - b.team;
            });
            if (game.match.completed >= game.match.limit)
            {
                var top = out.match.teamScores[0];
                out.match.championTeams = out.match.teamScores.filter(function (entry)
                {
                    return entry.trophies === top.trophies;
                }).map(function (entry)
                {
                    return entry.team;
                });
            }
        }
    }
    if (full)
    {
        if (showNames || config.teams)
        {
            out.lineup = game.players.map(function (p)
            {
                var entry = [p.id, p.name];
                if (config.teams)
                {
                    entry.push(p.team);
                }
                return entry;
            });
        }
        out.config = config;
        out.fields = fields;
        out.environments = environments;
        out.musicChoices = musicChoices;
        out.monsterTypes = monsterTypes;
        out.monsterDefeatSeconds = monsterDefeatSeconds;
        out.playerDeathSeconds = playerDeathSeconds;
        out.layouts = layouts;
        out.appearances = appearances;
        if (phase === "Lobby")
        {
            out.starts = (game.starts || game.players).map(function (p)
            {
                return p.y * config.width + p.x;
            });
        }
        out.cells = game.cells.join("");
        out.items = {};
        Object.keys(game.items).forEach(function (i)
        {
            if (game.cells[i] === 0)
            {
                out.items[i] = game.items[i];
            }
        });
    }
    if (!game.nextFlameExpiry || !game.fireJSON || game.fireJSON.source !== game.fire)
    {
        game.fireJSON = {source: game.fire, text: JSON.stringify(game.fire)};
    }
    return '{"fire":' + game.fireJSON.text + ',' + JSON.stringify(out).slice(1);
}

function publish()
{
    if (!dirty)
    {
        return "";
    }
    dirty = false;
    return generation + "/" + game.revision;
}

function effect(game, type, i, playerId)
{
    var event = [++serial, type, i, game.time];
    if (playerId !== undefined)
    {
        event.push(playerId);
    }
    game.events.push(event);
    if (game.events.length > Math.max(32, 2 * game.config.seats))
    {
        game.events.shift();
    }
}

function hostStatus()
{
    return JSON.stringify(status());
}

