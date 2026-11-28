"use strict";

const terrain =
{
    "Classic": [367, 110], "Rock Garden": [367, 143], "Water": [367, 176],
    "Forest": [689, 110], "Stone Cavern": [689, 143], "Temple": [689, 176],
    "Brick Keep": [689, 77], "Factory": [689, 44], "Night": [0, 951]
};
const worldMapLocations =
{
    "Classic": {x: 21, y: 96},
    "Rock Garden": {x: 64, y: 86},
    "Water": {x: 67, y: 135},
    "Forest": {x: 119, y: 108},
    "Stone Cavern": {x: 162, y: 95},
    "Temple": {x: 202, y: 118},
    "Brick Keep": {x: 217, y: 80},
    "Factory": {x: 244, y: 100},
    "Night": {x: 154, y: 54}
};
function terrainOrigin(world, appearance)
{
    if (world === "Water" && appearance === "Still blue")
    {
        return [0, 983];
    }
    if (world === "Forest" && appearance === "Sunlit")
    {
        return [0, 1015];
    }
    return terrain[world];
}

const suits = ["White", "Green", "Red", "Blue", "Black", "Lime", "Cobalt", "Scarlet", "Yellow",
    "Cyan", "Violet", "Pink", "Orange", "Beige", "Teal", "Grey",
    "Lilac", "Mint", "Oxblood", "Coral", "Petrol", "Copper", "Chartreuse", "Indigo",
    "Bone", "Rosewood", "Glacier", "Saffron", "Lagoon", "Cinder", "Orchid", "Denim",
    "Pistachio", "Mulberry", "Amber", "Slate", "Seafoam", "Vermilion", "Plum", "Sand",
    "Jade", "Periwinkle", "Raspberry", "Espresso", "Pearl", "Olive", "Tangerine", "Marine",
    "Buttercup", "Heather", "Malachite", "Salmon", "Twilight", "Bronze", "Fuchsia", "Spruce",
    "Porcelain", "Burgundy", "Lavender", "Peacock", "Lemon", "Cocoa", "Cornflower", "Blush"];
const shieldFrames = [[707, 517, 32, 32], [739, 517, 32, 32], [771, 517, 32, 32]];
const pickupTiles = [[17, 49, 14, 14], [1, 49, 14, 14], [49, 49, 14, 14], [1, 1, 14, 14],
    [65, 49, 14, 14], [81, 49, 14, 14], [97, 49, 14, 14], shieldFrames[0], [801, 1016, 14, 14],
    [129, 49, 14, 14], [721, 1016, 14, 14], [737, 1016, 14, 14], [33, 49, 14, 14], [161, 49, 14, 14]];
const powerBombFrames = [[752, 1015, 16, 16], [768, 1015, 16, 16], [784, 1015, 16, 16]];
const bombPoses = [0, 1, 2, 1];
const localCorrectionSpeed = 8;
const protectionWarningSeconds = 2;
const remotePredictionSeconds = 0.18;
const remotePredictionTiles = 0.75;

function closingStamp(rows, colors)
{
    const stamp = document.createElement("canvas");
    stamp.width = 16;
    stamp.height = 16;
    const ctx = stamp.getContext("2d");
    for (let y = 0; y < rows.length; y++)
    {
        for (let x = 0; x < rows[y].length; x++)
        {
            const ink = colors[rows[y][x]];
            if (ink)
            {
                ctx.fillStyle = ink;
                ctx.fillRect(x, y, 1, 1);
            }
        }
    }
    return stamp;
}

function actorsById(actors)
{
    const indexed = [];
    for (const actor of actors)
    {
        indexed[actor[0]] = actor;
    }
    return indexed;
}

function releasedOffset(displayed, position)
{
    const tile = Math.round(position);
    const inside = Math.max(tile - 0.5, Math.min(tile + 0.5 - 0.000001, displayed));
    return inside - position;
}

class LocalMotion
{
    constructor()
    {
        this.pending = [];
        this.direction = 0;
        this.sequence = 0;
        this.offsetX = 0;
        this.offsetY = 0;
        this.correctAt = 0;
        this.recovering = false;
    }

    advance(now)
    {
        if (!this.active || !window.stepBomber)
        {
            return;
        }
        if (now > this.cursor)
        {
            const seconds = (now - this.cursor) / 1000;
            this.game.time += seconds;
            window.stepBomber(this.game, this.player, seconds);
            this.cursor = now;
        }
    }

    pose(now)
    {
        if (!this.player)
        {
            return null;
        }
        this.advance(now);
        const moving = !!this.direction && this.active && this.player.walking;
        // Keep small input timing differences still on release within the same tile.
        const settle = moving || this.recovering || !this.active;
        const restX = settle ? 0 : releasedOffset(this.player.x + this.offsetX, this.player.x);
        const restY = settle ? 0 : releasedOffset(this.player.y + this.offsetY, this.player.y);
        const dx = restX - this.offsetX;
        const dy = restY - this.offsetY;
        const gap = Math.hypot(dx, dy);
        if (gap > 0)
        {
            // A stalled frame must not spend the entire correction in one draw.
            const seconds = Math.max(0, Math.min(32, now - this.correctAt)) / 1000;
            const speed = Math.min(localCorrectionSpeed, Math.max(3, gap * 8));
            const travel = speed * seconds;
            if (travel >= gap)
            {
                this.offsetX = restX;
                this.offsetY = restY;
                this.recovering = false;
            }
            else
            {
                this.offsetX += dx * travel / gap;
                this.offsetY += dy * travel / gap;
            }
        }
        this.correctAt = now;
        return {
            x: this.player.x + this.offsetX,
            y: this.player.y + this.offsetY,
            face: this.player.face,
            moving: moving
        };
    }

    input(dir, now)
    {
        this.advance(now);
        this.direction = dir;
        const change = {seq: ++this.sequence, dir, at: now};
        if (this.active)
        {
            this.player.input = dir;
            this.pending.push(change);
        }
        return change.seq;
    }

    reconcile(previousX, previousY, now)
    {
        if (!this.offsetX && !this.offsetY)
        {
            this.correctAt = now;
        }
        // Changing the simulation position leaves the displayed position continuous.
        this.offsetX += previousX - this.player.x;
        this.offsetY += previousY - this.player.y;
        if (Math.hypot(this.offsetX, this.offsetY) > 0.125)
        {
            this.recovering = true;
        }
        else if (!this.offsetX && !this.offsetY)
        {
            this.recovering = false;
        }
    }

    accept(snapshot, seat, board, now)
    {
        const a = snapshot.players.find(p => p[0] === seat);
        this.advance(now);
        const previous = this.player;
        if (!a || !board || !window.stepBomber || (snapshot.phase !== "Playing" && snapshot.phase !== "Finished"))
        {
            this.player = null;
            this.active = false;
            this.pending.length = 0;
            this.anchor = null;
            this.offsetX = this.offsetY = 0;
            this.recovering = false;
            return;
        }
        this.active = a[5] && snapshot.phase === "Playing";
        if (!this.active)
        {
            this.player = {x: a[1], y: a[2], face: a[3], walking: false};
            this.pending.length = 0;
            this.anchor = null;
            if (previous)
            {
                this.reconcile(previous.x, previous.y, now);
            }
            return;
        }
        const ack = a[17] || 0;
        while (this.pending.length && this.pending[0].seq <= ack)
        {
            this.anchor = this.pending.shift();
        }
        // Unacknowledged input still needs its full local travel on replay.
        let applied = this.anchor?.seq === ack ? this.anchor.at + (snapshot.time - a[18]) * 1000 : now;
        if (this.pending.length)
        {
            applied = Math.min(applied, this.pending[0].at);
        }
        this.cursor = Math.min(applied, now);
        this.player = {
            x: a[1], y: a[2], face: a[3], walking: a[4], input: a[19] || 0, alive: true,
            speed: a[10], kick: a[11], bombPass: a[12], wallPass: a[13], curse: a[24], curseUntil: a[25]
        };
        this.game = {
            config: board.config,
            cells: board.cells,
            time: snapshot.time,
            bombs: snapshot.bombs.map(i =>
            {
                const roll = snapshot.rolls?.[i];
                return {i, from: roll?.[0], nextRoll: roll?.[2], dir: Boolean(roll), chained: Boolean(snapshot.fire?.[i])};
            }),
            players: snapshot.players.map(p => p[0] === seat ? this.player : {alive: p[5], x: p[1], y: p[2]}),
            monsters: []
        };
        for (const change of this.pending)
        {
            this.advance(change.at);
            this.player.input = change.dir;
        }
        this.player.input = this.direction;
        this.advance(now);
        if (previous)
        {
            this.reconcile(previous.x, previous.y, now);
        }
    }
}

const walkFrameMs = 1000 / 6;
const walkPoses = [0, 1, 0, 2];
const flameWidths = [4, 3, 2, 1, 2, 3, 4];
const flameCenters = [5, 4, 2, 1, 2, 4, 5];
const monsterPuffs = [[680,307,21,23], [712,306,20,24], [739,306,28,24], [774,309,21,7], [812,308,10,8]];

class WalkCycle
{
    constructor()
    {
        this.players = new Map();
    }

    frame(id, moving, now)
    {
        let gait = this.players.get(id);
        if (!gait)
        {
            gait = {phase: 0, next: now + walkFrameMs, moving: false};
            this.players.set(id, gait);
        }
        if (moving && !gait.moving && walkPoses[gait.phase] === 0)
        {
            gait.phase = 0;
            gait.next = now + walkFrameMs;
        }
        gait.moving = moving;
        if (now >= gait.next)
        {
            const steps = Math.floor((now - gait.next) / walkFrameMs) + 1;
            gait.phase = moving ? (gait.phase + steps) % walkPoses.length : 0;
            gait.next += steps * walkFrameMs;
        }
        return walkPoses[gait.phase];
    }
}


class ArenaView
{
    constructor(canvas)
    {
        this.local = new LocalMotion();
        this.strides = new WalkCycle();
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d", {alpha: false});
        this.reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
        this.floor = document.createElement("canvas");
        this.sprite = new Image();
        this.players = new Image();
        this.kick = new Image();
        this.sprite.src = "sprites.png";
        this.players.src = "players.png";
        this.kick.src = "kick.png";
        this.ready = Promise.all([this.sprite.decode(), this.players.decode(), this.kick.decode(),
            fetch("sprites.json").then(response => response.json()), import("./rules.js")]).then(values =>
        {
            this.atlas = values[3];
            this.pickupIcons = this.makePickupIcons();
            this.vestSprites = document.createElement("canvas");
            this.vestSprites.width = 12 * 24;
            this.vestSprites.height = this.players.height;
            const mask = this.vestSprites.getContext("2d");
            mask.drawImage(this.players, 0, 0);
            mask.globalCompositeOperation = "source-in";
            mask.fillStyle = "#fff";
            mask.fillRect(0, 0, this.vestSprites.width, this.vestSprites.height);
        });
    }

    accept(next, seat)
    {
        const now = performance.now();
        const changed = !this.state || this.state.generation !== next.generation;
        this.rememberMotion(next, now, changed);
        let effectTime = next.time;
        if (next.phase === "Finished" && next.match && Number.isFinite(next.resultTicks))
        {
            const duration = next.resultTotalTicks ?? (next.match.completed < next.match.limit ? 120 : 180);
            effectTime += (duration - next.resultTicks) / 30;
        }
        if (changed || effectTime !== this.effectTime)
        {
            this.effectTime = effectTime;
            this.effectArrival = now;
        }
        if (changed)
        {
            this.visualTime = effectTime;
            this.warnedRing = null;
            this.playerDeathFrames = new Map();
            this.remotePoses = {players: new Map(), monsters: new Map()};
            this.nextRemoteRoute = 0;
            this.local = new LocalMotion();
            this.strides = new WalkCycle();
            this.nameTags = new Map();
            this.bombSequence = 0;
            this.pendingBombs = [];
        }
        else if (next.monsters.length < this.state.monsters.length)
        {
            const live = this.motionSamples.at(-1).monsters;
            for (const id of this.remotePoses.monsters.keys())
            {
                if (!live[id])
                {
                    this.remotePoses.monsters.delete(id);
                }
            }
        }
        const bomber = next.players.find(p => p[0] === seat);
        const ack = bomber?.[21] || 0;
        this.bombSequence = Math.max(this.bombSequence, ack);
        this.pendingBombs = next.phase === "Playing" && bomber?.[5]
            ? this.pendingBombs.filter(b => b.seq > ack && b.until > now) : [];
        this.previous = changed ? next : this.state;
        this.state = next;
        this.arrived = now;
        if (next.cells)
        {
            this.monsterTypes = next.monsterTypes || window.monsterTypes;
            this.monsterDefeatSeconds = next.monsterDefeatSeconds || 0.66;
            this.playerDeathFrameSeconds = (next.playerDeathSeconds || 4) / 8;
            this.config = next.config;
            this.teamNames = this.config.teams ? new Map(next.lineup || []) : null;
            if (!this.board || this.floorCells !== next.cells)
            {
                this.board = {config: next.config, cells: Array.from(next.cells, Number)};
            }
            else
            {
                this.board.config = next.config;
            }
            this.cachePickups(next.items);
            this.cacheGround(next.cells);
        }
        this.flameCells = Object.keys(next.fire);
        this.fieldBreaks = next.events.filter(event => event[1] === "fieldBreak" && effectTime - event[3] < 0.35);
        this.remoteGame = {...this.board, time: next.time, players: [], monsters: [], bombs: next.bombs.map(i => ({i}))};
        this.remoteBombs = new Set(next.bombs);
        this.poweredBombs = next.poweredBombs?.length ? new Set(next.poweredBombs) : null;
        for (const roll of Object.values(next.rolls || {}))
        {
            if (roll[2] > next.time)
            {
                this.remoteBombs.add(roll[0]);
            }
        }
        this.local.accept(next, seat, this.board, now);
    }

    predictBomb(seat, now)
    {
        const seq = ++this.bombSequence;
        const actor = this.state.players.find(p => p[0] === seat);
        if (this.state.phase !== "Playing" || !actor?.[5] || !window.bombSite)
        {
            return seq;
        }
        this.local.advance(now);
        const pose = this.local.player;
        const player = {id: seat, x: pose?.x ?? actor[1], y: pose?.y ?? actor[2], alive: true,
            capacity: actor[8], curse: actor[24], curseUntil: actor[25]};
        const bombs = this.state.bombs.map((i, n) => ({i, owner: this.state.bombOwners?.[n]}));
        for (const b of this.pendingBombs)
        {
            if (b.until > now && !this.state.bombs.includes(b.i))
            {
                bombs.push({i: b.i, owner: seat});
            }
        }
        const time = this.state.time + Math.max(0, now - this.arrived) / 1000;
        const i = window.bombSite({...this.board, bombs, time}, player);
        if (i >= 0)
        {
            const powered = Boolean(actor[26]) && !this.pendingBombs.some(bomb => bomb.powered && bomb.until > now);
            this.pendingBombs.push({i, seq, powered, until: now + 600});
        }
        return seq;
    }

    rememberMotion(next, now, reset)
    {
        if (reset || !this.motionSamples || now - this.motionArrival > 600)
        {
            this.motionSamples = [];
            this.motionTime = next.time;
            this.motionFrame = now;
            this.motionJitter = 0;
        }
        const previous = this.motionSamples.at(-1);
        if (previous && next.time === previous.time)
        {
            return;
        }
        if (previous)
        {
            const spacing = (now - this.motionArrival) / 1000;
            const deviation = Math.abs(spacing - (next.time - previous.time));
            this.motionJitter += (Math.min(.12, deviation) - this.motionJitter) * .16;
        }
        this.motionArrival = now;
        this.motionSamples.push({
            time: next.time,
            players: actorsById(next.players),
            monsters: actorsById(next.monsters)
        });
        if (this.motionSamples.length > 10)
        {
            this.motionSamples.shift();
        }
    }

    motionAt(now)
    {
        const samples = this.motionSamples;
        const latest = samples.at(-1);
        const elapsed = Math.max(0, (now - this.motionFrame) / 1000);
        const desired = latest.time + (now - this.motionArrival) / 1000 - .085 - 2 * this.motionJitter;
        this.motionFrame = now;
        const speed = Math.max(.75, Math.min(1.25, 1 + 4 * (desired - this.motionTime)));
        const horizon = this.state.phase === "Playing" ? remotePredictionSeconds : 0;
        this.motionTime = Math.min(latest.time + horizon, Math.max(samples[0].time, this.motionTime + elapsed * speed));
        let index = 0;
        while (index + 1 < samples.length && samples[index + 1].time <= this.motionTime)
        {
            index++;
        }
        const from = samples[index];
        const to = samples[index + 1] || from;
        const fraction = from === to ? 0 : (this.motionTime - from.time) / (to.time - from.time);
        return {from, to, fraction, ahead: Math.max(0, this.motionTime - latest.time), prior: samples.at(-2)};
    }

    floorOpen(x, y, pillarPass, cratePass, bombPass = false)
    {
        const {width, height} = this.config;
        if (x <= 0 || y <= 0 || x >= width - 1 || y >= height - 1)
        {
            return false;
        }
        const i = y * width + x;
        const tile = this.board.cells[i];
        return window.canCrossTerrain(tile, pillarPass, cratePass) && (bombPass || !this.remoteBombs.has(i));
    }

    monsterPathOpen(pose, axis, end, species)
    {
        const start = pose[axis];
        const cross = axis === "x" ? pose.y : pose.x;
        const lane = Math.round(cross);
        if (Math.abs(cross - lane) > 0.001)
        {
            return false;
        }
        const forward = end > start;
        const sign = forward ? 1 : -1;
        const first = forward ? Math.floor(start) + 1 : Math.ceil(start) - 1;
        const last = forward ? Math.ceil(end) : Math.floor(end);
        for (let cell = first; sign * (last - cell) >= 0; cell += sign)
        {
            if (!this.floorOpen(axis === "x" ? cell : lane, axis === "y" ? cell : lane, species?.pillarPass, species?.flying))
            {
                return false;
            }
        }
        return true;
    }

    remoteTarget(collection, actor, motion)
    {
        const from = motion.from[collection][actor[0]] || actor;
        const to = motion.to[collection][actor[0]] || actor;
        const target = {x: from[1] + (to[1] - from[1]) * motion.fraction,
            y: from[2] + (to[2] - from[2]) * motion.fraction, face: to[3], walking: to[4]};
        if (motion.ahead <= 0)
        {
            return target;
        }
        if (collection === "players")
        {
            if (to[4] && to[5] && to[19] && window.stepBomber)
            {
                Object.assign(target, {speed: to[10], input: to[19], bombPass: to[12], wallPass: to[13]});
                const ahead = Math.min(motion.ahead, remotePredictionTiles / to[10]);
                const seconds = window.skullMoveSeconds ? window.skullMoveSeconds(to[24], to[25], motion.to.time, ahead) : ahead;
                window.stepBomber(this.remoteGame, target, seconds);
            }
            return target;
        }
        const previous = motion.prior?.monsters[actor[0]];
        if (previous)
        {
            // A monster chooses its next direction at a tile centre.
            const axis = !Number.isInteger(to[1]) ? 1 : !Number.isInteger(to[2]) ? 2 : 0;
            const delta = axis ? to[axis] - previous[axis] : 0;
            if (delta)
            {
                const endpoint = delta > 0 ? Math.ceil(to[axis]) : Math.floor(to[axis]);
                const x = axis === 1 ? endpoint : Math.round(to[1]);
                const y = axis === 2 ? endpoint : Math.round(to[2]);
                const species = this.monsterTypes?.[to[3]];
                if (this.floorOpen(x, y, species?.pillarPass, species?.flying))
                {
                    const speed = Math.abs(delta) / (motion.to.time - motion.prior.time);
                    const distance = Math.min(Math.abs(endpoint - to[axis]), speed * motion.ahead, remotePredictionTiles);
                    target[axis === 1 ? "x" : "y"] += Math.sign(delta) * distance;
                }
            }
        }
        return target;
    }

    remoteDetour(pose, target, pillarPass, cratePass, bombPass)
    {
        // A long interruption can hide an actor's entire route around a wall.
        const {width} = this.config;
        const start = Math.round(pose.y) * width + Math.round(pose.x);
        const end = Math.round(target.y) * width + Math.round(target.x);
        if (start === end)
        {
            return null;
        }
        const queue = [start];
        const parent = new Map([[start, start]]);
        for (let n = 0; n < queue.length; n++)
        {
            const i = queue[n];
            for (const next of [i - 1, i + 1, i - width, i + width])
            {
                if (parent.has(next) || !this.floorOpen(next % width, Math.floor(next / width), pillarPass, cratePass, bombPass))
                {
                    continue;
                }
                parent.set(next, i);
                if (next === end)
                {
                    const route = [];
                    for (let cell = end; cell !== start; cell = parent.get(cell))
                    {
                        route.push({x: cell % width, y: Math.floor(cell / width)});
                    }
                    return route;
                }
                queue.push(next);
            }
        }
        return null;
    }

    remotePose(collection, actor, motion, now)
    {
        const target = this.remoteTarget(collection, actor, motion);
        const poses = this.remotePoses[collection];
        const pose = poses.get(actor[0]);
        const player = collection === "players";
        const species = player ? null : this.monsterTypes?.[actor[3]];
        if (!pose || (!player && (now - pose.at > 500 || this.state.phase !== "Playing")))
        {
            if (!player && !this.floorOpen(Math.round(target.x), Math.round(target.y), species?.pillarPass, species?.flying))
            {
                target.x = actor[1];
                target.y = actor[2];
            }
            target.at = now;
            poses.set(actor[0], target);
            return target;
        }
        const elapsed = Math.min(0.08, Math.max(0, now - pose.at) / 1000);
        pose.at = now;
        const speed = player ? actor[10] : (species?.dashSpeed || species?.speed || 2) * (this.config.pace || 33) / 100;
        const targetDistance = Math.abs(target.x - pose.x) + Math.abs(target.y - pose.y);
        if (targetDistance < 0.001)
        {
            pose.detour = null;
        }
        const waypoint = pose.detour?.at(-1);
        if (waypoint && Math.abs(waypoint.x - pose.x) + Math.abs(waypoint.y - pose.y) < 0.01)
        {
            pose.detour.pop();
            if (!pose.detour.length)
            {
                pose.detour = null;
            }
        }
        const destination = pose.detour?.at(-1) || target;
        const dx = destination.x - pose.x;
        const dy = destination.y - pose.y;
        let budget = Math.max(1, speed * 1.65) * elapsed;
        // Two samples in the same lane can hide a turn around a pillar.
        const straightAxis = dx ? "x" : "y";
        if (!motion.ahead && !pose.detour && !pose.recovering && (!dx || !dy) && targetDistance <= budget + 0.001
            && (player || !targetDistance || this.monsterPathOpen(pose, straightAxis, target[straightAxis], species)))
        {
            Object.assign(pose, target);
            return pose;
        }
        const oldX = pose.x;
        const oldY = pose.y;
        let xFirst = Math.abs(dx) >= Math.abs(dy);
        if (!player && (!Number.isInteger(pose.x) || !Number.isInteger(pose.y)))
        {
            xFirst = !Number.isInteger(pose.x);
        }
        for (const axis of (xFirst ? ["x", "y"] : ["y", "x"]))
        {
            const delta = destination[axis] - pose[axis];
            const distance = Math.min(budget, Math.abs(delta));
            if (distance < 0.000001)
            {
                continue;
            }
            const beforeX = pose.x;
            const beforeY = pose.y;
            if (player && window.stepBomber)
            {
                pose.speed = 1;
                pose.input = axis === "x" ? (delta > 0 ? 2 : 3) : (delta > 0 ? 1 : 4);
                pose.bombPass = actor[12];
                pose.wallPass = actor[13];
                window.stepBomber(this.remoteGame, pose, distance);
            }
            else
            {
                const next = pose[axis] + Math.sign(delta) * distance;
                if (this.monsterPathOpen(pose, axis, next, species))
                {
                    pose[axis] = next;
                }
            }
            budget -= Math.abs(pose.x - beforeX) + Math.abs(pose.y - beforeY);
        }
        const moved = Math.abs(pose.x - oldX) + Math.abs(pose.y - oldY);
        if (moved < 0.00001 && targetDistance > 0.8 && now >= (pose.nextRoute || 0) && now >= this.nextRemoteRoute)
        {
            pose.detour = this.remoteDetour(pose, target, species?.pillarPass, player ? actor[13] : species?.flying,
                player && actor[12]);
            pose.nextRoute = now + 200;
            this.nextRemoteRoute = now + 20;
        }
        pose.face = target.face;
        pose.walking = motion.ahead > 0 ? moved > 0.00001 : target.walking;
        pose.recovering = Boolean(motion.ahead) || Math.abs(target.x - pose.x) + Math.abs(target.y - pose.y) > 0.001;
        return pose;
    }

    fit(width, pixelRatio)
    {
        this.displayWidth = width;
        this.pixelRatio = pixelRatio;
        const w = this.config.width * 16;
        const h = this.config.height * 16;
        const displayScale = Math.ceil(width * pixelRatio / w);
        const areaLimit = Math.floor(Math.sqrt(2000000 / (w * h)));
        const scale = Math.max(1, Math.min(displayScale, areaLimit, 4));
        if (this.scale === scale && this.canvas.width === w * scale && this.canvas.height === h * scale)
        {
            return;
        }
        this.scale = scale;
        this.canvas.width = w * scale;
        this.canvas.height = h * scale;
        this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
        this.ctx.imageSmoothingEnabled = false;
    }

    cacheGround(cells)
    {
        const {width, height, environment} = this.config;
        const terrainKey = [width, height, environment, this.config.appearance].join("/");
        const oldCells = this.terrainKey === terrainKey ? this.floorCells : null;
        if (oldCells === cells)
        {
            return;
        }
        this.floorCells = cells;
        this.terrainKey = terrainKey;
        if (!oldCells)
        {
            this.floor.width = width * 16;
            this.floor.height = height * 16;
            this.canvas.style.width = width * 42 + "px";
            this.canvas.style.aspectRatio = width + "/" + height;
            this.fit(this.displayWidth || this.floor.width, this.pixelRatio || 1);
        }
        const ctx = this.floor.getContext("2d");
        const [sx, sy] = terrainOrigin(environment, this.config.appearance);
        ctx.imageSmoothingEnabled = false;
        for (let y = 0; y < height; y++)
        {
            for (let x = 0; x < width; x++)
            {
                const i = y * width + x;
                if (oldCells && oldCells[i] === cells[i])
                {
                    continue;
                }
                if (cells[i] === "3")
                {
                    this.prepareClosingSprites();
                    ctx.drawImage(this.closingBlock, x * 16, y * 16);
                    continue;
                }
                let tile = cells[i] === "2" ? 32 : cells[i] === "1" ? 48 : 0;
                if (y === 0)
                {
                    tile = x === 0 ? 64 : x === width - 1 ? 112 : 88;
                }
                else if (y === height - 1)
                {
                    tile = x === 0 ? 176 : x === width - 1 ? 232 : 204;
                }
                else if (x === 0 || x === width - 1)
                {
                    tile = x === 0 ? 256 : 128;
                }
                ctx.drawImage(this.sprite, sx + tile, sy, 16, 16, x * 16, y * 16, 16, 16);
            }
        }
    }

    prepareClosingSprites()
    {
        if (this.closingBlock)
        {
            return;
        }
        this.closingBlock = closingStamp([
            "0111111111111120",
            "1343333333333432",
            "1431111111111342",
            "1312222222222132",
            "13122H2222H22132",
            "13122AH22HA22132",
            "131222AHHA222132",
            "1312222AA2222132",
            "1312222222222132",
            "1312222222222132",
            "1311111111111132",
            "1433333333333342",
            "0222222222222220",
            "0233223322332230",
            "0222222222222220",
            "0000000000000000"
        ], {"0":"#171622", "1":"#cad0bc", "2":"#454651", "3":"#808894", "4":"#eef0d1",
            H:"#ffcf58", A:"#c77426"});
        this.closingMarker = closingStamp([
            "................",
            ".ooooo....ooooo.",
            ".oYYY......YYYo.",
            ".oY..........Yo.",
            ".oY..........Yo.",
            ".o............o.",
            "................",
            "................",
            "................",
            "................",
            ".o............o.",
            ".oY..........Yo.",
            ".oY..........Yo.",
            ".oYYY......YYYo.",
            ".ooooo....ooooo.",
            "................"
        ], {o:"#47252a", Y:"#ffdf58"});
    }

    drawClosingWalls(time)
    {
        if (!this.config.roundTime || this.state.phase !== "Playing" || !window.closingWarning)
        {
            return;
        }
        const warning = window.closingWarning(this.config, time);
        if (warning)
        {
            this.warnedRing = warning;
            this.ringDeadline = time + warning.remaining;
        }
        const ring = this.warnedRing;
        if (!ring || time > this.ringDeadline + 0.35)
        {
            return;
        }
        const remaining = Math.max(0, this.ringDeadline - time);
        this.prepareClosingSprites();
        const reduced = this.reducedMotion?.matches;
        const height = reduced ? 0 : Math.round(16 * (1 - Math.min(1, remaining / 0.24)) ** 2);
        const opacity = reduced ? 1 : 0.82 + 0.18 * Math.cos(remaining * 13);
        const ctx = this.ctx;
        for (let y = ring.top; y <= ring.bottom; y++)
        {
            const row = ring.sidesY && (y === ring.top || y === ring.bottom);
            if (!row && !ring.sidesX)
            {
                continue;
            }
            const stride = row ? 1 : Math.max(1, ring.right - ring.left);
            for (let x = ring.left; x <= ring.right; x += stride)
            {
                if (this.board.cells[y * this.config.width + x] === 3)
                {
                    continue;
                }
                ctx.globalAlpha = opacity;
                ctx.drawImage(this.closingMarker, x * 16, y * 16);
                ctx.globalAlpha = 1;
                if (height > 0)
                {
                    ctx.drawImage(this.closingBlock, 0, 16 - height, 16, height, x * 16, y * 16, 16, height);
                }
            }
        }
    }

    drawWorldMap(ctx, selectedEnvironment, color = 0)
    {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.sprite, 0, 768, 256, 160, 0, 0, 256, 160);
        let number = 0;
        for (const [environment, {x, y}] of Object.entries(worldMapLocations))
        {
            number++;
            const selected = environment === selectedEnvironment;
            const radius = selected ? 8 : 6;
            ctx.fillStyle = "#181526";
            ctx.fillRect(x - radius + 2, y - radius - 1, radius * 2 - 3, radius * 2 + 3);
            ctx.fillRect(x - radius - 1, y - radius + 2, radius * 2 + 3, radius * 2 - 3);
            ctx.fillStyle = selected ? "#ffcc48" : "#afc5cf";
            ctx.fillRect(x - radius + 2, y - radius, radius * 2 - 3, radius * 2 + 1);
            ctx.fillRect(x - radius, y - radius + 2, radius * 2 + 1, radius * 2 - 3);
            ctx.fillStyle = selected ? "#783008" : "#223447";
            ctx.fillRect(x - 5, y - 4, 11, 9);
            ctx.fillRect(x - 4, y - 5, 9, 11);
            ctx.drawImage(this.sprite, 802 + number * 8, 912, 8, 7, x - 4, y - 3, 8, 7);
        }
        const location = worldMapLocations[selectedEnvironment];
        if (location)
        {
            const suit = Number.isInteger(color) && color >= 0 && color < suits.length ? color : 0;
            ctx.drawImage(this.players, 0, suit * 26, 24, 26, location.x - 12, location.y - 32, 24, 26);
        }
        ctx.restore();
    }

    drawTile(rect, x, y, w = 16, h = 16)
    {
        this.ctx.drawImage(this.sprite, rect[0], rect[1], rect[2], rect[3], x, y, w, h);
    }

    makePickupIcons()
    {
        const sheet = document.createElement("canvas");
        sheet.width = 16 * pickupTiles.length;
        sheet.height = 16;
        const ink = sheet.getContext("2d");
        ink.imageSmoothingEnabled = false;
        ink.fillStyle = "#0000ff";
        ink.fillRect(0, 0, sheet.width, 16);
        for (const [item, rect] of pickupTiles.entries())
        {
            const x = item * 16;
            let inset = 1;
            if (item === 7)
            {
                ink.fillStyle = "#00b3f3";
                ink.fillRect(x + 1, 1, 14, 14);
                ink.fillStyle = "#133383";
                ink.fillRect(x + 2, 2, 12, 12);
                inset = 2;
            }
            ink.drawImage(item === 3 ? this.kick : this.sprite, ...rect,
                x + inset, inset, 16 - 2 * inset, 16 - 2 * inset);
        }
        return sheet;
    }

    cachePickups(items)
    {
        const {width, itemSize} = this.config;
        const keys = Object.keys(items);
        const old = this.pickups;
        if (old && old.width === width && old.size === itemSize && old.tiles.length === keys.length &&
            keys.every(key => old.items[key] === items[key]))
        {
            return;
        }
        const inset = Math.floor((16 - itemSize) / 2);
        const tiles = [];
        let left = Infinity;
        let top = Infinity;
        let right = 0;
        let bottom = 0;
        for (const key of keys)
        {
            const x = key % width * 16 + inset;
            const y = Math.floor(key / width) * 16 + inset;
            tiles.push({x, y, item: items[key]});
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + itemSize);
            bottom = Math.max(bottom, y + itemSize);
        }
        const w = right - left;
        const h = bottom - top;
        const dense = tiles.length >= 12 && tiles.length * 16 * 16 * 6 >= w * h;
        this.pickups = {items, width, size: itemSize, tiles, left, top, w, h, dense};
        if (!dense)
        {
            this.pickupLayers = null;
        }
    }

    paintPickups(ctx, pickups, phase)
    {
        const {size, tiles} = pickups;
        const border = phase ? "#9df3f7" : "#0000ff";
        for (const {x, y, item} of tiles)
        {
            ctx.fillStyle = border;
            ctx.fillRect(x, y, size, size);
            ctx.drawImage(this.pickupIcons, item * 16 + 1, 1, 14, 14,
                x + 1, y + 1, size - 2, size - 2);
        }
    }

    drawPickups(ctx, now)
    {
        const pickups = this.pickups;
        const phase = Math.floor(now / 350) % 2;
        if (!pickups.dense)
        {
            this.paintPickups(ctx, pickups, phase);
            return;
        }
        // Keep both border colours at the display resolution so scaled icons stay sharp.
        this.pickupLayers ||= [];
        const layer = this.pickupLayers[phase] ||= {canvas: document.createElement("canvas")};
        const {left, top, w, h} = pickups;
        if (layer.pickups !== pickups || layer.scale !== this.scale)
        {
            const canvas = layer.canvas;
            if (canvas.width !== w * this.scale || canvas.height !== h * this.scale)
            {
                canvas.width = w * this.scale;
                canvas.height = h * this.scale;
            }
            const paint = canvas.getContext("2d");
            paint.setTransform(this.scale, 0, 0, this.scale, -left * this.scale, -top * this.scale);
            paint.clearRect(left, top, w, h);
            paint.imageSmoothingEnabled = false;
            this.paintPickups(paint, pickups, phase);
            layer.pickups = pickups;
            layer.scale = this.scale;
        }
        ctx.drawImage(layer.canvas, left, top, w, h);
    }

    drawFlame(tile, flame, step)
    {
        const x = tile % this.config.width * 16;
        const y = Math.floor(tile / this.config.width) * 16;
        const center = flame.shape === "explosionFlame";
        const frame = center ? flameCenters[step] : flameWidths[step];
        const art = this.atlas[flame.shape + "Sprite" + frame];
        const width = 6 + 2 * Math.min(5, flame.range ?? 5);
        const inset = (16 - width) / 2;
        if (!inset)
        {
            this.drawTile(art, x, y);
        }
        else if (center)
        {
            const [sx, sy] = art;
            this.drawTile(art, x + inset, y + inset, width, width);
            this.drawTile([sx, sy, 1, 16], x, y + inset, inset, width);
            this.drawTile([sx + 15, sy, 1, 16], x + 16 - inset, y + inset, inset, width);
            this.drawTile([sx, sy, 16, 1], x + inset, y, width, inset);
            this.drawTile([sx, sy + 15, 16, 1], x + inset, y + 16 - inset, width, inset);
        }
        else if (flame.shape === "horizontalFlame" || flame.shape === "flameEndLeft" || flame.shape === "flameEndRight")
        {
            this.drawTile(art, x, y + inset, 16, width);
        }
        else
        {
            this.drawTile(art, x + inset, y, width, 16);
        }
    }

    drawMonster(ctx, type, pose, x, y, width, height)
    {
        const species = (this.monsterTypes || window.monsterTypes)?.[type];
        if (!species)
        {
            return;
        }
        const frame = species.frames[pose % species.frames.length];
        if (ctx.imageSmoothingEnabled)
        {
            ctx.imageSmoothingEnabled = false;
        }
        if (width === frame[2] && height === frame[3])
        {
            ctx.drawImage(this.sprite, frame[0], frame[1], width, height, x, y, width, height);
            return;
        }
        const ratio = Math.min(width / frame[2], height / frame[3]);
        const w = Math.round(frame[2] * ratio);
        const h = Math.round(frame[3] * ratio);
        ctx.drawImage(this.sprite, frame[0], frame[1], frame[2], frame[3], x + Math.floor((width - w) / 2), y + Math.floor((height - h) / 2), w, h);
    }

    position(i)
    {
        return [i % this.config.width * 16, Math.floor(i / this.config.width) * 16];
    }

    drawMonsterDeath(actor, x, y, age)
    {
        const frames = (this.monsterTypes || window.monsterTypes)?.[actor[3]]?.deathFrames;
        if (frames?.length)
        {
            const rect = frames[Math.floor(age * frames.length)];
            this.drawTile(rect, x + Math.floor((16 - rect[2]) / 2), y + 16 - rect[3], rect[2], rect[3]);
            return;
        }
        const step = Math.floor(age * (monsterPuffs.length + 1));
        if (step === 0)
        {
            this.drawMonster(this.ctx, actor[3], 0, x - 1, y + 1, 18, 15);
            return;
        }
        const rect = monsterPuffs[step - 1];
        this.drawTile(rect, x + Math.floor((16 - rect[2]) / 2), y - 3, rect[2], rect[3]);
    }

    nameTag(name)
    {
        let tag = this.nameTags.get(name);
        if (!tag)
        {
            tag = document.createElement("canvas");
            const ink = tag.getContext("2d");
            const font = "600 24px system-ui, sans-serif";
            ink.font = font;
            tag.width = Math.ceil(ink.measureText(name).width) + 6;
            tag.height = 30;
            ink.font = font;
            ink.lineJoin = "round";
            ink.lineWidth = 4;
            ink.strokeStyle = "#15151c";
            ink.strokeText(name, 3, 22);
            ink.fillStyle = "#fff";
            ink.fillText(name, 3, 22);
            this.nameTags.set(name, tag);
        }
        return tag;
    }

    drawTeamLabels(figures, me, time)
    {
        const boardWidth = this.config.width * 16;
        const unit = boardWidth / (this.displayWidth || boardWidth);
        const ctx = this.ctx;
        let local;
        const paint = (figure, mine) =>
        {
            const center = figure.x + 8;
            const helmet = figure.y - 9;
            const name = this.teamNames?.get(figure.actor[0]);
            if (name)
            {
                const tag = this.nameTag(name);
                const w = tag.width * unit / 2;
                const h = tag.height * unit / 2;
                let left = center - w / 2;
                const top = helmet - (mine ? 8 : 1) * unit - h;
                if (mine && top < -3 * unit)
                {
                    left = center < boardWidth / 2 ? center + 5 * unit : center - 5 * unit - w;
                }
                ctx.drawImage(tag, Math.max(0, Math.min(boardWidth - w, left)), Math.max(0, top), w, h);
            }
            if (mine)
            {
                const top = Math.max(0, helmet - 7 * unit);
                const left = center - 5.5 * unit;
                ctx.fillStyle = "#202018";
                ctx.fillRect(left, top, 11 * unit, unit);
                for (let row = 0; row < 5; row++)
                {
                    const x = left + row * unit;
                    const y = top + (row + 1) * unit;
                    ctx.fillStyle = "#202018";
                    ctx.fillRect(x, y, (11 - 2 * row) * unit, unit);
                    ctx.fillStyle = "#ffda4a";
                    ctx.fillRect(x + unit, y, (9 - 2 * row) * unit, unit);
                }
                ctx.fillStyle = "#202018";
                ctx.fillRect(center - 0.5 * unit, top + 6 * unit, unit, unit);
            }
        };
        ctx.imageSmoothingEnabled = true;
        for (const figure of figures)
        {
            if (!figure.isPlayer || !figure.actor[5])
            {
                continue;
            }
            if (figure.actor[0] === me)
            {
                local = figure;
            }
            else if (!(figure.actor[29] > time))
            {
                paint(figure, false);
            }
        }
        if (local)
        {
            paint(local, true);
        }
        ctx.imageSmoothingEnabled = false;
    }

    drawFieldBreaks(time)
    {
        const ctx = this.ctx;
        for (const event of this.fieldBreaks)
        {
            const age = (time - event[3]) / 0.35;
            if (age < 0 || age >= 1)
            {
                continue;
            }
            const [x, y] = this.position(event[2]);
            const radius = 3 + age * 13;
            ctx.globalAlpha = 1 - age * age;
            for (let ray = 0; ray < 8; ray++)
            {
                const angle = ray * Math.PI / 4;
                const dx = Math.cos(angle);
                const dy = Math.sin(angle);
                ctx.fillStyle = "#00cedb";
                ctx.fillRect(x + 7 + Math.round(dx * radius), y + 3 + Math.round(dy * radius), 3, 3);
                ctx.fillStyle = "#f3ffff";
                ctx.fillRect(x + 8 + Math.round(dx * (radius + 2)), y + 4 + Math.round(dy * (radius + 2)), 1, 1);
            }
            ctx.globalAlpha = 1;
        }
    }

    draw(now, me)
    {
        const s = this.state;
        if (!s)
        {
            return;
        }
        const elapsed = Math.max(0, (now - this.effectArrival) / 1000);
        const time = Math.max(this.visualTime, this.effectTime + Math.min(Math.max(1, this.monsterDefeatSeconds), elapsed));
        this.visualTime = time;
        const motion = this.motionAt(now);
        const ctx = this.ctx;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.floor, 0, 0);
        const size = this.config.itemSize;
        const inset = Math.floor((16 - size) / 2);
        this.drawPickups(ctx, now);
        const bombPose = bombPoses[Math.floor(now / 300) % bombPoses.length];
        const bombSprite = this.atlas["bombSprite" + (bombPose + 1)];
        const powerSprite = powerBombFrames[bombPose];
        for (const i of s.bombs)
        {
            let [x, y] = this.position(i);
            const roll = s.rolls?.[i];
            if (roll)
            {
                const [fromX, fromY] = this.position(roll[0]);
                const fraction = Math.min(1, Math.max(0, (time - roll[1]) / (roll[2] - roll[1])));
                x = Math.round((fromX + fraction * (x - fromX)) * this.scale) / this.scale;
                y = Math.round((fromY + fraction * (y - fromY)) * this.scale) / this.scale;
            }
            this.drawTile(this.poweredBombs?.has(i) ? powerSprite : bombSprite, x, y);
        }
        for (const b of this.pendingBombs)
        {
            if (b.until > now && !s.bombs.includes(b.i))
            {
                this.drawTile(b.powered ? powerSprite : bombSprite, ...this.position(b.i));
            }
        }
        const base = terrainOrigin(this.config.environment, this.config.appearance);
        for (const [i, born] of s.debris)
        {
            const frame = Math.floor((time - born) * 18);
            if (frame >= 0 && frame < 7)
            {
                this.drawTile([base[0] + 128 + 16 * frame, base[1] + 16, 16, 16], ...this.position(i));
            }
        }
        for (const i of this.flameCells)
        {
            const flame = s.fire[i];
            if (time >= flame.until)
            {
                continue;
            }
            const step = Math.max(0, Math.min(6, Math.ceil((flame.until - time) * 15) - 1));
            this.drawFlame(Number(i), flame, step);
        }
        for (const [i, item, born] of s.burningItems || [])
        {
            const age = time - born;
            if (age < 0 || age >= 0.65)
            {
                continue;
            }
            const [tx, ty] = this.position(i);
            const x = tx + inset;
            const y = ty + inset;
            const left = Math.max(0, 1 - age / 0.4);
            if (left > 0)
            {
                ctx.drawImage(this.pickupIcons, item * 16, 0, 16, Math.ceil(16 * left),
                    x, y, size, Math.ceil(size * left));
            }
            const frame = Math.min(6, Math.floor(age * 7 / 0.65));
            this.drawTile([frame * 32, 367, 32, 29], x - 1, y - 2, size + 2, size + 2);
        }
        const local = this.local.pose(now);
        const figures = [];
        for (const [collection, isPlayer] of [["players", true], ["monsters", false]])
        {
            for (const actor of s[collection])
            {
                const predicted = isPlayer && actor[0] === me ? local : null;
                const pose = predicted || this.remotePose(collection, actor, motion, now);
                const x = Math.round(pose.x * 16 * this.scale) / this.scale;
                const y = Math.round(pose.y * 16 * this.scale) / this.scale;
                figures.push({actor, x, y, isPlayer, pose});
            }
        }
        for (const actor of s.defeated || [])
        {
            const deathAge = (time - actor[4]) / this.monsterDefeatSeconds;
            if (deathAge >= 0 && deathAge < 1)
            {
                figures.push({actor, x: Math.round(actor[1] * 16), y: Math.round(actor[2] * 16), deathAge});
            }
        }
        figures.sort((a, b) => a.y - b.y);
        for (const {actor, x, y, isPlayer, deathAge, pose} of figures)
        {
            if (deathAge !== undefined)
            {
                this.drawMonsterDeath(actor, x, y, deathAge);
                continue;
            }
            if (!isPlayer)
            {
                const frameMs = this.monsterTypes?.[actor[3]]?.poseMs || 435;
                const pose = Math.floor(now / frameMs) + actor[0];
                this.drawMonster(ctx, actor[3], pose, x, y - 2, 16, 18);
                continue;
            }
            const id = actor[0];
            if (!actor[5])
            {
                const diedAt = actor[22] ?? s.events.find(e => e[1] === "death" && e[2] === id)?.[3];
                if (diedAt === undefined)
                {
                    continue;
                }
                const deathAge = this.effectTime - diedAt + elapsed;
                const poseIndex = Math.floor(deathAge / this.playerDeathFrameSeconds + 1e-8);
                const frame = Math.min(8, Math.max(this.playerDeathFrames.get(id) ?? 0, poseIndex));
                this.playerDeathFrames.set(id, frame);
                if (frame < 8)
                {
                    ctx.drawImage(this.players, (12 + frame) * 24, actor[14] * 26, 24, 26, x - 4, y - 10, 24, 26);
                }
                continue;
            }
            const predicted = id === me ? local : null;
            const face = pose?.face ?? actor[3];
            const moving = predicted?.moving ?? pose?.walking ?? actor[4];
            const frame = this.strides.frame(id, moving, now);
            const walk = (face - 1) * 3 + frame;
            if (actor[29] > time)
            {
                if (id === me)
                {
                    ctx.globalAlpha = 0.7;
                    ctx.drawImage(this.players, walk * 24, actor[14] * 26, 24, 26, x - 4, y - 10, 24, 26);
                    ctx.globalAlpha = 1;
                }
                continue;
            }
            const vestRemaining = actor[7] - time;
            const vestAge = this.config.shield - vestRemaining;
            const heartRemaining = actor[28] - time;
            const flash = heartRemaining > 0
                ? this.reducedMotion?.matches || Math.floor(Math.max(0, 2 - heartRemaining) * 16) % 2 === 0
                : vestRemaining > 0 && Math.floor(Math.max(0, vestAge) * 5) % 2 === 0;
            ctx.drawImage(flash ? this.vestSprites : this.players, walk * 24, actor[14] * 26, 24, 26,
                x - 4, y - 10, 24, 26);
            if (this.config.environment === "Water" && this.config.appearance !== "Still blue")
            {
                const name = moving || frame ? "playerRunningInWaterSprite" + (1 + frame) : "playerStandingInWaterSprite1";
                this.drawTile(this.atlas[name], x, y + 12, 16, 4);
            }
            const fieldRemaining = actor[6] - time;
            if (fieldRemaining > 0)
            {
                const age = Math.max(0, this.config.shield - fieldRemaining);
                const frame = Math.floor(age * 25) % shieldFrames.length;
                if (fieldRemaining <= protectionWarningSeconds)
                {
                    const warningAge = protectionWarningSeconds - fieldRemaining;
                    ctx.globalAlpha = 0.68 + 0.32 * Math.cos(warningAge * 3 * Math.PI);
                }
                this.drawTile(shieldFrames[frame], x - 8, y - 9, 32, 32);
                ctx.globalAlpha = 1;
            }
            if (vestRemaining > 0 && vestRemaining <= protectionWarningSeconds)
            {
                ctx.fillStyle = "#ffbf42";
                ctx.fillRect(x - 2, y + 12, 1, 4);
                ctx.fillRect(x - 2, y + 15, 4, 1);
                ctx.fillRect(x + 17, y + 12, 1, 4);
                ctx.fillRect(x + 14, y + 15, 4, 1);
            }
            if (actor[25] > time)
            {
                this.drawTile(pickupTiles[9], x + 12, y - 11, 9, 9);
            }
        }
        this.drawClosingWalls(time);
        if (this.fieldBreaks.length)
        {
            this.drawFieldBreaks(time);
        }
        if (this.config.teams && s.phase === "Playing")
        {
            this.drawTeamLabels(figures, me, time);
        }
    }
}
