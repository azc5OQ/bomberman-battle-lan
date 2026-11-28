"use strict";

const byId = id => document.getElementById(id);
const view = new ArenaView(byId("arena"));

function fitRoomHeight()
{
    const viewport = window.visualViewport;
    if (viewport && Math.abs(viewport.scale - 1) > 0.01)
    {
        return;
    }
    const height = Math.floor(viewport?.height || window.innerHeight);
    document.documentElement.style.setProperty("--room-height", height + "px");
}

fitRoomHeight();
window.addEventListener("resize", fitRoomHeight);
window.visualViewport?.addEventListener("resize", fitRoomHeight);

const keys = new Map([["ArrowDown",1],["KeyS",1],["ArrowRight",2],["KeyD",2],["ArrowLeft",3],["KeyA",3],["ArrowUp",4],["KeyW",4]]);
const held = new Set();
let socket;
let id;
let owner = false;
let seat = -1;
let config;
let schema;
let worlds;
let layouts;
let appearances;
let lobbyPlan;
let state;
let selectingGame;
let selectionKey = "";
let openingSetup = false;
let rendering = false;
let rosterKey = "";
let sentDir = 0;
let stickDir = 0;
let stickId = null;
let stickGeometry;
let lastEvent = null;
let lastPickupCount = 0;
const previousDeaths = new Uint8Array(64);
let myColor = 0;
let context;
const audioFiles = new Map();
const blastEffect = {file: "blast.wav"};
const pickupEffect = {file: "pickup.wav"};
const deathEffect = {file: "out.wav", volume: 0.8};
const victoryAccent = {file: "victory.wav", volume: 0.82};
const resultRevealSeconds = 0.65;
const opening = {file: "round-start.wav", volume: 0.82};
const roundEndings = {
    victory: {file: "round-win.flac", volume: 0.82},
    draw: {file: "round-draw.flac", volume: 0.82},
    clear: {file: "round-clear.flac", volume: 0.82},
    out: {file: "round-out.flac", volume: 0.82}
};
const heardResultCues = new Set();
const musicTracks = [
    null,
    {file: "pc-battle.flac", volume: 0.43, loopStart: 155978 / 44100, loopEnd: 1097866 / 44100},
    {file: "level-music.flac", volume: 0.43, loopStart: 763788 / 44100, loopEnd: 3048905 / 44100},
    {file: "level-music-2.flac", volume: 0.43, loopStart: 154319 / 44100, loopEnd: 1869270 / 44100},
    {file: "level-music-3.flac", volume: 0.43, loopStart: 14355 / 44100, loopEnd: 2009929 / 44100},
    {file: "pc-stage-1.flac", volume: 0.43, loopStart: 169979 / 44100, loopEnd: 2453123 / 44100},
    {file: "pc-stage-2.flac", volume: 0.43, loopStart: 107406 / 44100, loopEnd: 3871471 / 44100},
    {file: "battle-music.flac", volume: 0.43, loopStart: 6914 / 44100, loopEnd: 957184 / 44100}
];
let score = musicTracks[2];
let wantedMusic;
let loadingMusic;
let previewTrack;
let musicPreviewId = null;
// The PC opening has two seconds of notes followed by the FM release.
const openingSeconds = 229663 / 44100;
const countdownSeconds = 2;
let roundClock;
let heardOpening;
let lastBlast = -Infinity;
const activeBlasts = new Set();
let sound = localStorage.getItem("arenaSound") !== "off";

let playerName = "";

function unlockAudio()
{
    if (window.AudioContext || window.webkitAudioContext)
    {
        if (!context)
        {
            context = new (window.AudioContext || window.webkitAudioContext)();
            context.onstatechange = syncRoundAudio;
        }
        if (sound)
        {
            loadAudioTrack(blastEffect);
            loadAudioTrack(pickupEffect);
            loadAudioTrack(deathEffect);
            loadAudioTrack(victoryAccent);
            loadAudioTrack(opening);
            if (config)
            {
                prepareMusic(previewTrack || score);
            }
        }
        if (context.state === "suspended" || context.state === "interrupted")
        {
            context.resume().catch(() =>
            {
                // The next gesture can resume audio.
            });
        }
        syncRoundAudio();
    }
}

async function fetchAudioBytes(file, signal)
{
    const response = await fetch(file + "?audio=1", {signal, cache: "force-cache"});
    if (!response.ok)
    {
        throw new Error("Could not load " + file);
    }
    return response.arrayBuffer();
}

async function loadSample(audio, file, signal)
{
    try
    {
        // Decoding consumes its input. Keep the packed track for the next round.
        const packed = audioFiles.get(file);
        const bytes = packed ? packed.slice(0) : await fetchAudioBytes(file, signal);
        if (!signal?.aborted)
        {
            return await audio.decodeAudioData(bytes);
        }
    }
    catch
    {
        // A later request can retry the sample.
    }
    return null;
}

function loadAudioTrack(track)
{
    if (track.buffer || track.loading || performance.now() < (track.retryAt || 0))
    {
        return;
    }
    track.loading = true;
    loadSample(context, track.file).then(buffer =>
    {
        track.loading = false;
        track.buffer = buffer;
        track.retryAt = performance.now() + 5000;
        if (buffer)
        {
            syncRoundAudio();
        }
    });
}

function stopRoundTrack(track)
{
    if (track.voice)
    {
        const {source, gain} = track.voice;
        track.voice = null;
        source.onended = null;
        source.stop();
        source.disconnect();
        gain.disconnect();
    }
}

function matchMusicId(id, cfg = config)
{
    if (Number.isInteger(id) && musicTracks[id])
    {
        return id;
    }
    if (cfg?.seats > 1)
    {
        return 5;
    }
    if (cfg?.environment === "Night")
    {
        return 1;
    }
    const stageThemes = [2, 2, 2, 3, 2, 4, 3, 4];
    return stageThemes[worlds?.indexOf(cfg?.environment)] || 2;
}

function prepareMusic(track)
{
    if (track !== wantedMusic)
    {
        if (wantedMusic)
        {
            wantedMusic.buffer = null;
        }
        wantedMusic = track;
        if (loadingMusic && loadingMusic.track !== track)
        {
            loadingMusic.controller.abort();
        }
    }
    if (track.buffer || loadingMusic || performance.now() < (track.retryAt || 0))
    {
        return;
    }
    const controller = new AbortController();
    loadingMusic = {track, controller};
    loadSample(context, track.file, controller.signal).then(buffer =>
    {
        loadingMusic = null;
        if (wantedMusic === track && !controller.signal.aborted)
        {
            track.buffer = buffer;
            track.retryAt = buffer ? 0 : performance.now() + 5000;
        }
        if (sound && !document.hidden && wantedMusic && !wantedMusic.buffer)
        {
            prepareMusic(wantedMusic);
        }
        syncRoundAudio();
    });
}

function stopMusicPreview()
{
    if (previewTrack)
    {
        stopRoundTrack(previewTrack);
        previewTrack = null;
        musicPreviewId = null;
        document.dispatchEvent(new Event("musicpreviewchange"));
    }
}

function previewMatchMusic(id)
{
    const same = musicPreviewId === id;
    stopMusicPreview();
    if (same || !sound || document.hidden || state?.phase !== "Lobby")
    {
        return false;
    }
    previewTrack = musicTracks[matchMusicId(id)];
    musicPreviewId = id;
    unlockAudio();
    if (!context)
    {
        stopMusicPreview();
        return false;
    }
    document.dispatchEvent(new Event("musicpreviewchange"));
    syncRoundAudio();
    return true;
}

function roundResultSound(next)
{
    if (next.result === "Arena cleared")
    {
        return roundEndings.clear;
    }
    if (next.result === "Game over")
    {
        return roundEndings.out;
    }
    if (next.roundWinnerTeam >= 0 || (Number.isInteger(next.roundWinner) ? next.roundWinner >= 0 : next.result.endsWith(" wins")))
    {
        return roundEndings.victory;
    }
    return roundEndings.draw;
}

function acceptRoundAudio(next, firstPacket = false)
{
    const track = musicTracks[matchMusicId(config?.music)];
    if (score !== track)
    {
        stopRoundTrack(score);
        score = track;
    }
    if (next?.phase === "Lobby")
    {
        heardOpening = undefined;
        if (sound && context && !document.hidden)
        {
            loadAudioTrack(opening);
            prepareMusic(previewTrack || score);
        }
    }
    else
    {
        stopMusicPreview();
    }
    if (!next || replaced || document.hidden || byId("battle").hidden || !["Countdown", "Playing", "Finished"].includes(next.phase))
    {
        next = null;
    }
    const following = !!next && roundClock?.generation === next.generation;
    if (following && next.phase === "Playing" && roundClock.phase === "Playing" && score.voice)
    {
        return;
    }
    if (!following)
    {
        heardResultCues.clear();
        stopRoundTrack(deathEffect);
    }
    if (!following || next.phase === "Finished")
    {
        stopRoundTrack(opening);
        if (previewTrack !== score)
        {
            stopRoundTrack(score);
        }
    }
    if (roundClock?.ending && (!following || next.phase !== "Finished"))
    {
        stopRoundTrack(roundClock.ending);
        stopRoundTrack(victoryAccent);
    }
    const clock = next && {generation: next.generation, phase: next.phase, arrived: performance.now(),
        sawCountdown: next.phase === "Countdown" || (following && roundClock.sawCountdown),
        time: next.phase === "Countdown" ? -(next.introTicks ?? 60) / 30 : next.time};
    if (clock?.phase === "Finished" && following && sound)
    {
        if (roundClock.phase === "Finished")
        {
            clock.ending = roundClock.ending;
            clock.accent = roundClock.accent;
            clock.revealSeconds = roundClock.revealSeconds;
        }
        else if (next.result && !firstPacket)
        {
            clock.ending = roundResultSound(next);
            clock.accent = clock.ending === roundEndings.victory;
            clock.revealSeconds = (next.resultRevealTicks ?? resultRevealSeconds * 30) / 30;
            const localTeamWon = next.roundWinnerTeam >= 0 && next.players?.some(p => p[0] === seat && p[30] === next.roundWinnerTeam);
            if (clock.accent && seat >= 0 && (next.roundWinner === seat || localTeamWon) && roundEndings.clear.buffer)
            {
                clock.ending = roundEndings.clear;
            }
        }
        const durationTicks = next.resultTotalTicks ?? (next.match && next.match.completed < next.match.limit ? 120 : 180);
        clock.time = Math.max(0, (durationTicks - (next.resultTicks ?? durationTicks)) / 30);
    }
    roundClock = clock;
    if (clock && clock.phase !== "Finished" && next.players?.length && sound && context)
    {
        const multiplayer = next.players.length > 1;
        loadAudioTrack(multiplayer ? roundEndings.victory : roundEndings.clear);
        loadAudioTrack(multiplayer ? roundEndings.draw : roundEndings.out);
        if (multiplayer && seat >= 0)
        {
            loadAudioTrack(roundEndings.clear);
        }
    }
    syncRoundAudio();
}

function startRoundTrack(track, elapsed, delay = 0, preview = false)
{
    const start = context.currentTime + delay;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = track.buffer;
    source.loop = track.loopEnd !== undefined;
    let offset = elapsed;
    if (source.loop)
    {
        source.loopStart = track.loopStart;
        source.loopEnd = Math.min(source.buffer.duration, track.loopEnd);
        if (source.loopStart >= source.loopEnd)
        {
            source.loopStart = 0;
        }
        if (source.loopEnd > source.loopStart && elapsed >= source.loopEnd)
        {
            offset = source.loopStart + (elapsed - source.loopStart) % (source.loopEnd - source.loopStart);
        }
    }
    gain.gain.value = track.volume;
    if (source.loop && elapsed > 0.02)
    {
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(track.volume, start + 0.02);
    }
    source.connect(gain);
    gain.connect(context.destination);
    track.voice = {source, gain};
    source.onended = () =>
    {
        if (track.voice?.source === source)
        {
            track.voice = null;
            if (preview && previewTrack === track)
            {
                stopMusicPreview();
            }
        }
        source.disconnect();
        gain.disconnect();
    };
    if (preview)
    {
        source.start(start, offset, 8);
    }
    else
    {
        source.start(start, offset);
    }
}

function syncRoundAudio()
{
    const ending = roundClock?.ending;
    if (document.hidden || !sound || !context || context.state === "closed")
    {
        stopMusicPreview();
        stopRoundTrack(deathEffect);
        stopRoundTrack(opening);
        stopRoundTrack(score);
        if (ending)
        {
            stopRoundTrack(ending);
            stopRoundTrack(victoryAccent);
        }
        return;
    }
    if (context.state !== "running")
    {
        stopRoundTrack(deathEffect);
        stopRoundTrack(opening);
        stopRoundTrack(score);
        if (ending)
        {
            stopRoundTrack(ending);
            stopRoundTrack(victoryAccent);
        }
        return;
    }
    if (previewTrack)
    {
        prepareMusic(previewTrack);
        if (previewTrack.buffer && !previewTrack.voice)
        {
            startRoundTrack(previewTrack, 0, 0, true);
        }
        return;
    }
    if (!roundClock)
    {
        return;
    }
    const time = roundClock.time + (performance.now() - roundClock.arrived) / 1000;
    if (roundClock.phase === "Finished")
    {
        if (ending)
        {
            const revealTime = time - roundClock.revealSeconds;
            playResultCue(ending, roundClock.accent && ending === roundEndings.clear ? revealTime : time);
            if (roundClock.accent)
            {
                playResultCue(victoryAccent, revealTime);
            }
        }
        return;
    }
    const elapsed = Math.max(0, countdownSeconds + time);
    if (roundClock.sawCountdown && heardOpening !== roundClock.generation && elapsed < openingSeconds)
    {
        loadAudioTrack(opening);
        if (opening.buffer && elapsed < opening.buffer.duration)
        {
            heardOpening = roundClock.generation;
            startRoundTrack(opening, elapsed);
        }
    }
    prepareMusic(score);
    if (!score.voice && score.buffer)
    {
        startRoundTrack(score, Math.max(0, time), Math.max(0, -time));
    }
}

function playResultCue(track, elapsed)
{
    if (!heardResultCues.has(track))
    {
        loadAudioTrack(track);
        if (track.buffer && elapsed < track.buffer.duration)
        {
            heardResultCues.add(track);
            startRoundTrack(track, Math.max(0, elapsed), Math.max(0, -elapsed));
        }
    }
}

function playBlast(volume)
{
    const now = context.currentTime;
    if (!blastEffect.buffer || now - lastBlast < 0.045 || activeBlasts.size >= 3)
    {
        return;
    }
    lastBlast = now;
    const source = context.createBufferSource();
    source.buffer = blastEffect.buffer;
    const gain = context.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(context.destination);
    activeBlasts.add(source);
    source.onended = () =>
    {
        activeBlasts.delete(source);
        source.disconnect();
        gain.disconnect();
    };
    source.start(now);
}

function playRoomSounds(next)
{
    const listener = next.players.find(player => player[0] === seat);
    const pickups = listener?.[23];
    let newlyDead = false;
    if (lastEvent === null)
    {
        previousDeaths.fill(0);
    }
    for (const player of next.players)
    {
        const dead = next.players.length > 1 && player[5] === false && Number.isFinite(player[22]);
        newlyDead ||= dead && !previousDeaths[player[0]];
        previousDeaths[player[0]] = Number(dead);
    }
    if (lastEvent === null)
    {
        lastEvent = next.events.at(-1)?.[0] || 0;
        lastPickupCount = pickups ?? 0;
        return;
    }
    const audible = sound && context?.state === "running";
    if (newlyDead && audible && deathEffect.buffer)
    {
        stopRoundTrack(deathEffect);
        startRoundTrack(deathEffect, 0);
    }
    if (pickups !== undefined)
    {
        if (audible)
        {
            for (let i = lastPickupCount; i < pickups; i++)
            {
                playPickup();
            }
        }
        lastPickupCount = pickups;
    }
    let loudest = 0;
    for (const [serial, kind, tile, , collector] of next.events)
    {
        if (serial <= lastEvent)
        {
            continue;
        }
        lastEvent = serial;
        if (!audible)
        {
            continue;
        }
        if (kind === "pickup" && pickups === undefined && seat >= 0 && collector === seat)
        {
            playPickup();
        }
        else if (kind === "blast")
        {
            let gain = 1;
            if (listener)
            {
                const dx = tile % config.width - listener[1];
                const dy = Math.floor(tile / config.width) - listener[2];
                gain = Math.max(0.18, 1 / (1 + (dx * dx + dy * dy) / 36));
            }
            loudest = Math.max(loudest, gain);
        }
    }
    if (loudest > 0)
    {
        playBlast(loudest);
    }
}

function playPickup()
{
    if (pickupEffect.buffer)
    {
        const source = context.createBufferSource();
        source.buffer = pickupEffect.buffer;
        source.connect(context.destination);
        source.onended = () => source.disconnect();
        source.start();
    }
}

function playMenuSound(kind)
{
    if (!sound || document.hidden)
    {
        return;
    }
    if (context?.state !== "running")
    {
        unlockAudio();
    }
    if (!context || context.state === "closed")
    {
        return;
    }
    const now = context.currentTime;
    const tone = context.createOscillator();
    const level = context.createGain();
    const section = kind === "section";
    const end = now + (section ? 0.165 : 0.052);
    tone.type = section ? "triangle" : "square";
    level.gain.setValueAtTime(0.0001, now);
    if (section)
    {
        tone.frequency.setValueAtTime(587.33, now);
        tone.frequency.setValueAtTime(880, now + 0.068);
        level.gain.linearRampToValueAtTime(0.17, now + 0.004);
        level.gain.exponentialRampToValueAtTime(0.0001, now + 0.066);
        level.gain.linearRampToValueAtTime(0.13, now + 0.074);
    }
    else
    {
        tone.frequency.setValueAtTime(440, now);
        tone.frequency.exponentialRampToValueAtTime(294, end);
        level.gain.linearRampToValueAtTime(0.077, now + 0.003);
    }
    level.gain.exponentialRampToValueAtTime(0.0001, end);
    tone.connect(level);
    level.connect(context.destination);
    tone.onended = () =>
    {
        tone.disconnect();
        level.disconnect();
    };
    tone.start(now);
    tone.stop(end);
}

function appendUnsigned(bytes, value)
{
    while (value >= 128)
    {
        bytes.push(128 + value % 128);
        value = Math.floor(value / 128);
    }
    bytes.push(value);
}

function encodeInput(message)
{
    if (message.type === "detonate")
    {
        return Uint8Array.of(6);
    }
    const move = message.type === "move";
    if ((!move && message.type !== "bomb") || !Number.isSafeInteger(message.seq) || message.seq < 0)
    {
        return null;
    }
    if (move && (!Number.isInteger(message.dir) || message.dir < 0 || message.dir > 4))
    {
        return null;
    }
    if (!move && (!Number.isSafeInteger(message.generation) || message.generation < 0))
    {
        return null;
    }
    const bytes = [move ? message.dir : 5];
    appendUnsigned(bytes, message.seq);
    if (!move)
    {
        appendUnsigned(bytes, message.generation);
    }
    return Uint8Array.from(bytes);
}

function transmit(message)
{
    if (socket?.readyState === WebSocket.OPEN)
    {
        const frame = socket.compactInputs && encodeInput(message);
        socket.send(frame || JSON.stringify(message));
    }
}

function controlsBomber()
{
    return !replaced && !byId("battle").hidden && socket?.readyState === WebSocket.OPEN
        && state?.players.some(p => p[0] === seat && p[5]);
}

function move()
{
    const playing = state?.phase === "Playing" && controlsBomber();
    const dir = playing ? stickDir || keys.get(Array.from(held).pop()) || 0 : 0;
    if (dir !== sentDir)
    {
        sentDir = dir;
        const seq = view.local.input(dir, performance.now());
        if (playing)
        {
            transmit({type: "move", dir, seq});
        }
    }
}

function resetStick()
{
    const pointer = stickId;
    stickId = null;
    stickDir = 0;
    byId("thumb").style.transform = "";
    const zone = byId("stickZone");
    if (pointer !== null && zone.hasPointerCapture(pointer))
    {
        zone.releasePointerCapture(pointer);
    }
}

function release()
{
    held.clear();
    resetStick();
    move();
}

function stickMove(e)
{
    if (e.pointerId !== stickId)
    {
        return;
    }
    const dx = e.clientX - stickGeometry.x;
    const dy = e.clientY - stickGeometry.y;
    const distance = Math.hypot(dx, dy);
    const scale = Math.min(1, stickGeometry.travel / Math.max(1, distance));
    byId("thumb").style.transform = "translate(" + dx * scale + "px," + dy * scale + "px)";
    if (distance <= (stickDir ? 4 : 7))
    {
        stickDir = 0;
    }
    else
    {
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        let horizontal = ax > ay;
        // Keep the current axis while the thumb hovers near a diagonal.
        if (stickDir && Math.max(ax, ay) < 1.22 * Math.min(ax, ay))
        {
            horizontal = stickDir === 2 || stickDir === 3;
        }
        stickDir = horizontal ? (dx < 0 ? 3 : 2) : (dy < 0 ? 4 : 1);
    }
    move();
}

const stickZone = byId("stickZone");
stickZone.onpointerdown = e =>
{
    if (stickId !== null || e.button !== 0)
    {
        return;
    }
    e.preventDefault();
    const ring = byId("stick").getBoundingClientRect();
    stickGeometry = {
        x: ring.left + ring.width / 2,
        y: ring.top + ring.height / 2,
        travel: (ring.width - byId("thumb").offsetWidth) / 2
    };
    stickId = e.pointerId;
    stickZone.setPointerCapture(e.pointerId);
    stickMove(e);
    unlockAudio();
};
stickZone.onpointermove = stickMove;
function endStick(e)
{
    if (e.pointerId === stickId)
    {
        resetStick();
        move();
    }
}
stickZone.onpointerup = endStick;
stickZone.onpointercancel = endStick;
stickZone.onlostpointercapture = endStick;
window.addEventListener("resize", () =>
{
    if (stickId !== null)
    {
        resetStick();
        move();
    }
});
function bombAction(type)
{
    const player = state?.players.find(p => p[0] === seat);
    if (state?.phase === "Playing" && player?.[5] && (type !== "detonate" || player[20]))
    {
        if (type === "bomb")
        {
            const seq = view.predictBomb(seat, performance.now());
            transmit({type, seq, generation: state.generation});
        }
        else
        {
            transmit({type});
        }
    }
}
for (const [control, type] of [["drop", "bomb"], ["detonate", "detonate"]])
{
    byId(control).onpointerdown = e =>
    {
        if (e.button === 0)
        {
            e.preventDefault();
            unlockAudio();
            bombAction(type);
        }
    };
    byId(control).onclick = e =>
    {
        if (e.detail === 0)
        {
            bombAction(type);
        }
    };
}
function gameKey(e)
{
    return keys.has(e.key) ? e.key : e.code;
}

function focusArena()
{
    const arena = byId("arena");
    arena.tabIndex = -1;
    arena.focus({preventScroll: true});
}

window.addEventListener("keydown", e =>
{
    if (!controlsBomber() || (state.phase !== "Countdown" && state.phase !== "Playing")
        || byId("matchMenu").open || e.isComposing || e.ctrlKey || e.altKey || e.metaKey)
    {
        return;
    }
    const key = gameKey(e);
    const target = e.target;
    if (!target.closest?.("[hidden]") && (target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)
        || (["Space", "Enter", "NumpadEnter"].includes(key) && target.closest?.("button"))))
    {
        return;
    }
    if (keys.has(key))
    {
        e.preventDefault();
        if (!held.has(key))
        {
            unlockAudio();
            held.add(key);
            move();
        }
    }
    else if (state.phase === "Playing" && ["Space", "KeyX", "Enter", "NumpadEnter"].includes(key))
    {
        e.preventDefault();
        if (!e.repeat)
        {
            unlockAudio();
            bombAction(key === "Space" ? "bomb" : "detonate");
        }
    }
});
window.addEventListener("keyup", e =>
{
    if (held.delete(gameKey(e)))
    {
        move();
    }
});
window.addEventListener("blur", release);
document.addEventListener("visibilitychange", () =>
{
    if (document.hidden)
    {
        acceptRoundAudio(null);
        release();
    }
});
function soundLabel()
{
    byId("sound").textContent = sound ? "Sound on" : "Sound off";
    byId("sound").setAttribute("aria-pressed", String(sound));
}
byId("sound").onclick = () =>
{
    sound = !sound;
    localStorage.setItem("arenaSound", sound ? "on" : "off");
    unlockAudio();
    soundLabel();
    playMenuSound("option");
};
soundLabel();
document.addEventListener("pointerdown", unlockAudio, {once: true});
document.addEventListener("keydown", unlockAudio, {once: true});

const screens = ["Players", "Arena", "Match rules", "Monsters", "Power-ups"];
const openSettings = new Map();
const itemWeights = new Map();
let currentPage = 0;
let menuKey = "";
let lastMatch;
let resultTimer;
let pendingConfig;
let pendingSince = 0;

function el(tag, className, text)
{
    const element = document.createElement(tag);
    if (className)
    {
        element.className = className;
    }
    if (text !== undefined)
    {
        element.textContent = text;
    }
    return element;
}

function button(label, className, action)
{
    const b = el("button", className, label);
    b.type = "button";
    b.onclick = action;
    return b;
}

function portrait(color, width = 24, height = 26)
{
    const canvas = el("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view.players, 0, color * 26, 24, 26, 0, 0, width, height);
    return canvas;
}

function menuConfig()
{
    return pendingConfig ? {...config, ...pendingConfig} : config;
}

function sameSetting(a, b)
{
    return a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length
        && a.every((value, index) => value === b[index]));
}

function changeSetting(key, value, related = {}, target = "field-" + key)
{
    if (!owner || state.phase !== "Lobby")
    {
        return;
    }
    const current = menuConfig();
    const changes = {...related, [key]: value};
    if (key === "environment")
    {
        changes.appearance = "Original";
    }
    if (Object.keys(changes).every(field => sameSetting(current[field], changes[field])))
    {
        return;
    }
    playMenuSound("option");
    pendingConfig = {...pendingConfig, ...changes};
    pendingSince = performance.now();
    const message = key === "music" ? {type: "music", music: value} : {type: "settings", changes};
    transmit({...message, page: currentPage, target});
    drawSetup(true);
}

function setPage(page)
{
    if (owner && page >= 0 && page < screens.length)
    {
        playMenuSound("section");
        currentPage = page;
        transmit({type: "page", page});
        drawSetup(true);
    }
}

function restoreSetupFocus(container, previous)
{
    if (!previous)
    {
        return;
    }
    const attr = ["data-choice", "name", "aria-label"].find(name => previous.hasAttribute(name));
    const focus = [...container.querySelectorAll("button, input, summary")].find(control =>
    {
        if (control.tagName !== previous.tagName || control.disabled)
        {
            return false;
        }
        return attr ? control.getAttribute(attr) === previous.getAttribute(attr) : control.textContent === previous.textContent;
    });
    if (focus)
    {
        if (focus instanceof HTMLInputElement && previous.value !== previous.defaultValue)
        {
            focus.value = previous.value;
        }
        focus.focus({preventScroll: true});
    }
}

const suitsPerPage = 16;
let suitPage = 0;
let lastSelectedSuit;

function pageArrows(label, text, turn)
{
    const nav = el("div", "page-arrows");
    nav.setAttribute("role", "group");
    nav.setAttribute("aria-label", label);
    const back = button("<", "page-key", () => turn(-1));
    const forward = button(">", "page-key", () => turn(1));
    back.setAttribute("aria-label", "Previous " + label);
    forward.setAttribute("aria-label", "Next " + label);
    const counter = el("span", "", text);
    counter.setAttribute("aria-live", "polite");
    nav.append(back, counter, forward);
    return nav;
}

let showSetupTarget;
let followedSetupRevision;

function shareSetupTarget(target, expanded)
{
    if (owner && !selectingGame && state?.phase === "Lobby")
    {
        transmit({type: "setupFocus", page: currentPage, target, expanded});
    }
}

function followSetupTarget(focus)
{
    if (!focus || owner)
    {
        followedSetupRevision = undefined;
        return;
    }
    if (followedSetupRevision === focus.revision)
    {
        return;
    }
    followedSetupRevision = focus.revision;
    if (/^team-\d+$/.test(focus.target))
    {
        const team = Number(focus.target.slice(5));
        if (team < config.teams && teamPage !== Math.floor(team / 8))
        {
            teamPage = Math.floor(team / 8);
            drawSetup(true);
        }
    }
    else if (/^lineup-\d+$/.test(focus.target))
    {
        const group = Number(focus.target.slice(7));
        if (group < Math.ceil(config.seats / 4) && lineupGroup !== group)
        {
            lineupGroup = group;
            drawSetup(true);
        }
    }
    const target = [...byId("setupBody").querySelectorAll("[data-setup-target]")].find(node => node.dataset.setupTarget === focus.target);
    if (!target)
    {
        return;
    }
    const drawer = target.closest("details[data-setting]");
    if (drawer)
    {
        drawer.open = focus.expanded ?? true;
        openSettings.set(drawer.dataset.setting, drawer.open);
    }
    showSetupTarget?.(target);
}

function fitMenuPages(content)
{
    const compactMenus = matchMedia("(any-pointer: coarse), (max-width: 720px), (max-height: 550px)");
    const frame = content.parentElement;
    const screen = frame.parentElement;
    let page = 0;
    let step = "";
    let scheduled = false;
    let anchor;
    const shared = content.id === "setupBody";
    const nav = pageArrows("options", "", direction =>
    {
        page += direction;
        anchor = null;
        playMenuSound("section");
        layout();
        if (shared && owner)
        {
            const bounds = frame.getBoundingClientRect();
            const first = [...content.querySelectorAll("[data-setup-target]")].find(node =>
            {
                const rect = node.getBoundingClientRect();
                return rect.height > 0 && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1
                    && !node.inert && node.checkVisibility?.() !== false;
            });
            if (first)
            {
                shareSetupTarget(first.dataset.setupTarget, first.closest("details[data-setting]")?.open);
            }
        }
    });
    nav.classList.add("menu-pager");
    nav.hidden = true;
    frame.after(nav);
    const rowSelectors = [
        ".lineup", ".lineup-pages", ".standings h2", ".standings li", ".rack-heading", ".mode-pick", ".team-key",
        ".team-color-title", ".swatch", ".page-arrows", ".rule-row", ".monster-option", ".loot", ".world-map",
        ".world-preview", ".arena-options legend", ".arena-options button", ".layout-diagram", ".music-picker",
        ".setting-drawer > summary", ".odds-heading", ".closing-options small", ".select-option-head",
        ".select-entry", ".select-details > canvas", ".select-details:not(:has(> *))"
    ].join(",");
    function layout(target)
    {
        scheduled = false;
        if (!screen.getClientRects().length)
        {
            return;
        }
        const controls = content.querySelectorAll("button,input,select,summary,[tabindex]");
        if (target instanceof Element)
        {
            anchor = target;
        }
        else if (anchor?.isConnected && anchor.getClientRects().length)
        {
            target = anchor;
        }
        const height = content.offsetHeight;
        const available = frame.clientHeight + nav.offsetHeight;
        if (!compactMenus.matches || height <= available + 1)
        {
            page = 0;
            nav.hidden = true;
            content.style.removeProperty("transform");
            content.style.removeProperty("clip-path");
            for (const control of controls)
            {
                control.inert = false;
            }
            if (target instanceof Element && !compactMenus.matches)
            {
                target.scrollIntoView({block: "nearest", inline: "nearest"});
            }
            return;
        }
        nav.hidden = false;
        const capacity = frame.clientHeight;
        if (!capacity)
        {
            return;
        }
        if (step !== screen.dataset.page)
        {
            step = screen.dataset.page;
            page = 0;
        }
        const origin = content.getBoundingClientRect().top;
        const spans = [];
        for (const node of content.querySelectorAll(rowSelectors))
        {
            const rect = node.getBoundingClientRect();
            if (rect.height && node.checkVisibility?.() !== false)
            {
                spans.push([Math.floor(rect.top - origin), Math.ceil(rect.bottom - origin)]);
            }
        }
        spans.sort((a, b) => a[0] - b[0]);
        const rows = [];
        for (const span of spans)
        {
            const previous = rows[rows.length - 1];
            if (previous && span[0] < previous[1] - 1)
            {
                previous[1] = Math.max(previous[1], span[1]);
            }
            else
            {
                rows.push(span);
            }
        }
        const pages = [0];
        for (const [top, bottom] of rows)
        {
            if (bottom > pages[pages.length - 1] + capacity && top > pages[pages.length - 1])
            {
                pages.push(top);
            }
            while (bottom > pages[pages.length - 1] + capacity)
            {
                pages.push(pages[pages.length - 1] + capacity);
            }
        }
        if (target instanceof Element)
        {
            const rect = target.getBoundingClientRect();
            const center = rect.top - origin + rect.height / 2;
            page = pages.findIndex((start, i) => center >= start && center < (pages[i + 1] ?? height + 1));
        }
        page = Math.max(0, Math.min(page, pages.length - 1));
        const top = pages[page];
        const bottom = Math.min(top + capacity, pages[page + 1] ?? height);
        content.style.transform = "translateY(" + -top + "px)";
        content.style.clipPath = "inset(" + top + "px 0 " + Math.max(0, height - bottom) + "px)";
        const counter = nav.querySelector("span");
        const value = "Options " + (page + 1) + " / " + pages.length;
        if (counter.textContent !== value)
        {
            counter.textContent = value;
        }
        nav.firstElementChild.disabled = page === 0;
        nav.lastElementChild.disabled = page === pages.length - 1;
        const offset = content.getBoundingClientRect().top;
        for (const control of controls)
        {
            const rect = control.getBoundingClientRect();
            const center = rect.top + rect.height / 2 - offset;
            control.inert = center < top || center >= bottom;
        }
    }
    function schedule()
    {
        if (!scheduled)
        {
            scheduled = true;
            requestAnimationFrame(layout);
        }
    }
    const dimensions = new ResizeObserver(schedule);
    dimensions.observe(frame);
    dimensions.observe(content);
    new MutationObserver(schedule).observe(content, {childList: true, subtree: true});
    content.addEventListener("toggle", schedule, true);
    compactMenus.addEventListener("change", schedule);
    if (shared)
    {
        showSetupTarget = layout;
        content.addEventListener("click", () =>
        {
            anchor = null;
        }, true);
    }
}


function swatches(target, team = -1)
{
    const previous = target.contains(document.activeElement) ? document.activeElement : null;
    target.replaceChildren();
    const cfg = menuConfig();
    const colors = team >= 0 ? normalizeTeamColors(cfg.teams, cfg.teamColors) : [];
    const selectedColor = team >= 0 ? colors[team] : myColor;
    const selection = team + "/" + selectedColor;
    if (lastSelectedSuit !== selection)
    {
        lastSelectedSuit = selection;
        suitPage = Math.floor(selectedColor / suitsPerPage);
    }
    const pages = Math.ceil(suits.length / suitsPerPage);
    const offset = suitPage * suitsPerPage;
    for (let color = offset; color < Math.min(offset + suitsPerPage, suits.length); color++)
    {
        const selected = selectedColor === color;
        const occupied = team < 0 && state.members.some(m => m[1] >= 0 && m[3] === color && m[1] !== seat);
        const b = button("", "swatch" + (selected ? " selected" : ""), () =>
        {
            if (team >= 0 && !selected)
            {
                const changed = colors.slice();
                const other = changed.indexOf(color);
                if (other >= 0)
                {
                    changed[other] = selectedColor;
                }
                changed[team] = color;
                changeSetting("teamColors", changed, {}, "team-" + team);
            }
            else if (team < 0 && !selected)
            {
                playMenuSound("option");
                transmit({type: "color", color});
            }
        });
        b.dataset.choice = (team >= 0 ? "team-color-" : "suit-") + color;
        b.append(portrait(color));
        b.setAttribute("aria-label", suits[color] + (occupied ? " (taken)" : ""));
        b.setAttribute("aria-pressed", String(selected));
        b.disabled = occupied || (team < 0 ? seat < 0 : !owner);
        if (team >= 0 && !selected && colors.includes(color))
        {
            b.title = "Swap colors with Team " + (colors.indexOf(color) + 1);
            b.setAttribute("aria-label", suits[color] + ". " + b.title);
        }
        target.append(b);
    }
    target.append(pageArrows("suit page", (suitPage + 1) + " / " + pages, direction =>
    {
        playMenuSound("section");
        suitPage = (suitPage + pages + direction) % pages;
        swatches(target, team);
    }));
    restoreSetupFocus(target, previous);
}

let lineupGroup = 0;
let lineupSeat;
let editingTeam = 0;
let teamPage = 0;

function matchScores(match)
{
    return match.teamScores ? match.teamScores.map(score => ({...score, name: "Team " + (score.team + 1)})) : match.scores;
}

function teamOptions(kit, cfg)
{
    const row = el("div", "mode-pick");
    row.dataset.setupTarget = "team-mode";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Match type");
    for (const [label, enabled] of [["Free-for-all", false], ["Teams", true]])
    {
        const chosen = Boolean(cfg.teams) === enabled;
        const key = button(label, chosen ? "gold" : "secondary", () =>
        {
            if (!chosen)
            {
                changeSetting("teams", enabled ? 2 : 0, {}, "team-mode");
            }
        });
        key.setAttribute("aria-pressed", String(chosen));
        key.disabled = !owner || (enabled && cfg.seats < 2);
        row.append(key);
    }
    kit.append(row);
    if (!cfg.teams)
    {
        return;
    }
    kit.append(numberControl("teams", "Teams"));
    const colors = normalizeTeamColors(cfg.teams, cfg.teamColors);
    editingTeam = Math.min(editingTeam, cfg.teams - 1);
    const pages = Math.ceil(cfg.teams / 8);
    teamPage = Math.min(teamPage, pages - 1);
    const teams = el("div", "team-kits");
    teams.setAttribute("aria-label", "Team colors");
    for (let i = teamPage * 8; i < Math.min(cfg.teams, teamPage * 8 + 8); i++)
    {
        const chosen = i === editingTeam;
        const key = button("", chosen && owner ? "team-key chosen" : "team-key", () =>
        {
            playMenuSound("section");
            editingTeam = i;
            shareSetupTarget("team-" + i);
            drawSetup(true);
        });
        key.dataset.choice = "team-" + i;
        key.dataset.setupTarget = key.dataset.choice;
        key.disabled = !owner;
        key.setAttribute("aria-pressed", String(chosen));
        key.setAttribute("aria-label", "Change Team " + (i + 1) + " color");
        key.append(portrait(colors[i]), el("span", "", "Team " + (i + 1)));
        teams.append(key);
    }
    if (pages > 1)
    {
        teams.append(pageArrows("team page", (teamPage + 1) + " / " + pages, direction =>
        {
            teamPage = (teamPage + direction + pages) % pages;
            editingTeam = teamPage * 8;
            shareSetupTarget("team-" + editingTeam);
            playMenuSound("section");
            drawSetup(true);
        }));
    }
    kit.append(teams);
    if (owner)
    {
        kit.append(el("h2", "team-color-title", "Team " + (editingTeam + 1) + " color"));
        const picker = el("div", "swatches");
        swatches(picker, editingTeam);
        kit.append(picker);
    }
}

function playerScreen(panel)
{
    const cfg = menuConfig();
    const pages = Math.ceil(cfg.seats / 4);
    if (seat !== lineupSeat)
    {
        lineupSeat = seat;
        if (seat >= 0)
        {
            lineupGroup = Math.floor(seat / 4);
        }
    }
    lineupGroup = Math.max(0, Math.min(lineupGroup, pages - 1));
    const terrace = el("div", "terrace");
    const slots = el("div", "lineup");
    slots.dataset.setupTarget = "lineup-" + lineupGroup;
    for (let i = lineupGroup * 4; i < Math.min(lineupGroup * 4 + 4, cfg.seats); i++)
    {
        const m = state.members.find(m => m[1] === i);
        const spot = el("div", "spot" + (!m ? " empty" : m[0] === id ? " mine" : ""));
        const marker = el("small", "marker", m?.[0] === id ? "YOU" : "P" + (i + 1));
        const stand = el("div", "stand");
        const team = cfg.teams ? m?.[5] : -1;
        const figure = portrait(cfg.teamColors?.[team] ?? m?.[3] ?? 0);
        figure.setAttribute("aria-hidden", "true");
        stand.append(figure);
        const plate = el("div", "nameplate");
        plate.append(el("b", "", m?.[4] || "Open seat"));
        if (m)
        {
            const notes = [team >= 0 ? "Team " + (team + 1) : "", m[0] === state.admin ? "Admin" : "", !m[2] ? "Reconnecting" : ""].filter(Boolean);
            if (notes.length)
            {
                plate.append(el("small", "", notes.join("  ")));
            }
        }
        spot.append(marker, stand, plate);
        slots.append(spot);
    }
    terrace.append(slots);
    panel.append(terrace);
    if (lastMatch?.completed)
    {
        const standings = el("section", "standings");
        standings.append(el("h2", "", lastMatch.completed >= lastMatch.limit ? "Final standings" : "Match standings"));
        const list = el("ol");
        for (const score of matchScores(lastMatch))
        {
            const row = el("li");
            const cup = el("span", "cup");
            cup.setAttribute("aria-hidden", "true");
            const points = el("b", "", String(score.trophies));
            points.setAttribute("aria-label", score.trophies + " trophies");
            row.append(portrait(score.color), el("span", "score-name", score.name), cup, points);
            list.append(row);
        }
        standings.append(list);
        panel.append(standings);
    }
    const kit = el("div", "suit-kit");
    const rack = el("div", "rack-heading");
    const slotsControl = numberControl("seats", "Player slots");
    slotsControl.classList.add("slot-count");
    teamOptions(kit, cfg);
    kit.append(rack);
    if (pages > 1)
    {
        const groups = el("div", "lineup-pages");
        groups.setAttribute("role", "group");
        groups.setAttribute("aria-label", "Player seats");
        if (pages > 4)
        {
            const first = lineupGroup * 4 + 1;
            groups.append(pageArrows("player seats", first + " to " + Math.min(first + 3, cfg.seats), direction =>
            {
                playMenuSound("section");
                lineupGroup = (lineupGroup + pages + direction) % pages;
                shareSetupTarget("lineup-" + lineupGroup);
                drawSetup(true);
            }));
        }
        for (let p = 0; pages <= 4 && p < pages; p++)
        {
            const key = button((p * 4 + 1) + " to " + Math.min(cfg.seats, p * 4 + 4), p === lineupGroup ? "page-key chosen" : "page-key", () =>
            {
                if (lineupGroup !== p)
                {
                    playMenuSound("section");
                    lineupGroup = p;
                    shareSetupTarget("lineup-" + lineupGroup);
                    drawSetup(true);
                }
            });
            key.setAttribute("aria-label", "Seats " + key.textContent);
            key.setAttribute("aria-pressed", String(p === lineupGroup));
            groups.append(key);
        }
        terrace.append(groups);
    }
    if (seat >= 0 && !cfg.teams)
    {
        const title = el("div", "rack-label");
        title.append(el("strong", "", "Color"));
        const colors = el("div", "swatches");
        swatches(colors);
        rack.append(title);
        colors.setAttribute("role", "group");
        colors.setAttribute("aria-label", "Choose your color");
        kit.append(colors);
    }
    rack.append(slotsControl);
    panel.append(kit);
}

function numberControl(key, label)
{
    const f = key === "teams" ? [key, "Teams", 2, menuConfig().seats] : schema.find(row => row[0] === key);
    const value = menuConfig()[key];
    const row = el("div", "rule-row");
    const name = label || f[1];
    row.append(el("span", "", name));
    const control = el("div", "rule-number");
    const input = el("input");
    const decimal = key === "speed" || key === "fuse";
    input.type = decimal ? "text" : "number";
    input.name = key;
    control.dataset.setupTarget = "field-" + key;
    const divisor = key === "fuse" ? 1000 : 1;
    const increment = key === "fuse" ? 250 : key === "speed" ? 0.25 : 1;
    input.defaultValue = String(value / divisor);
    input.min = f[2] / divisor;
    input.step = key === "speed" ? 0.25 : 1 / divisor;
    if (f[3] !== null)
    {
        input.max = f[3] / divisor;
    }
    if (decimal)
    {
        input.inputMode = "decimal";
        input.setAttribute("role", "spinbutton");
        input.setAttribute("aria-valuemin", input.min);
        input.setAttribute("aria-valuemax", input.max);
        input.setAttribute("aria-valuenow", input.defaultValue);
        input.oninput = () =>
        {
            if (input.value.includes(","))
            {
                const caret = input.selectionStart;
                input.value = input.value.replaceAll(",", ".");
                input.setSelectionRange(caret, caret);
            }
        };
    }
    input.setAttribute("aria-label", name);
    const locked = !owner || (key === "rounds" && lastMatch?.completed > 0 && lastMatch.completed < lastMatch.limit);
    input.disabled = locked;
    function commit(n)
    {
        if (!Number.isFinite(n) || (key !== "speed" && !Number.isSafeInteger(n)))
        {
            input.value = menuConfig()[key] / divisor;
            return;
        }
        const accepted = Math.max(f[2], Math.min(f[3] ?? Number.MAX_SAFE_INTEGER, n));
        input.defaultValue = String(accepted / divisor);
        input.value = input.defaultValue;
        if (decimal)
        {
            input.setAttribute("aria-valuenow", input.value);
        }
        changeSetting(key, accepted);
    }
    function readValue()
    {
        const n = decimal && /^\d+(?:\.\d*)?$|^\.\d+$/.test(input.value) ? Number(input.value) : input.valueAsNumber;
        return key === "speed" ? Math.round(n * 4) / 4 : Math.round(n * divisor);
    }
    input.onchange = () => commit(readValue());
    input.onkeydown = event =>
    {
        if (event.key === "Enter")
        {
            input.blur();
        }
        else if (decimal && (event.key === "ArrowUp" || event.key === "ArrowDown"))
        {
            event.preventDefault();
            commit(readValue() + (event.key === "ArrowUp" ? increment : -increment));
        }
    };
    const minus = button("", "arrow step-down", () => commit(menuConfig()[key] - increment));
    const plus = button("", "arrow step-up", () => commit(menuConfig()[key] + increment));
    minus.setAttribute("aria-label", "Decrease " + name);
    plus.setAttribute("aria-label", "Increase " + name);
    minus.disabled = locked || value <= f[2];
    plus.disabled = locked || (f[3] !== null && value >= f[3]);
    const dial = el("span", "dial-value");
    dial.append(input);
    if (key === "fuse" || key === "roundTime")
    {
        dial.append(el("span", "unit", "s"));
    }
    control.append(minus, dial, plus);
    row.append(control);
    return row;
}

function postcard(world)
{
    const cfg = menuConfig();
    const [sx, sy] = terrainOrigin(world, cfg.appearance);
    const canvas = el("canvas", "postcard");
    const sample = ["000200000", "010101010", "002000020", "010101010", "020000200"];
    canvas.width = sample[0].length * 16;
    canvas.height = sample.length * 16;
    const label = "Arena " + (worlds.indexOf(world) + 1);
    canvas.setAttribute("aria-label", label + " terrain preview");
    const ctx = canvas.getContext("2d");
    for (let y = 0; y < sample.length; y++)
    {
        for (let x = 0; x < sample[y].length; x++)
        {
            const tile = sample[y][x] === "1" ? 48 : sample[y][x] === "2" ? 32 : 0;
            ctx.drawImage(view.sprite, sx + tile, sy, 16, 16, x * 16, y * 16, 16, 16);
        }
    }
    return canvas;
}

function layoutDiagram(plan)
{
    const figure = el("figure", "layout-diagram");
    figure.dataset.setupTarget = "layout-plan";
    const canvas = el("canvas");
    const w = plan.config.width;
    const h = plan.config.height;
    canvas.width = 4 * w;
    canvas.height = 4 * h;
    canvas.setAttribute("aria-label", w + " by " + h + " layout with " + plan.starts.length + " starting positions");
    const ctx = canvas.getContext("2d");
    const colors = ["#142334", "#79909b", "#82563b"];
    for (let i = 0; i < plan.cells.length; i++)
    {
        ctx.fillStyle = colors[Number(plan.cells[i])];
        ctx.fillRect((i % w) * 4, Math.floor(i / w) * 4, 4, 4);
    }
    ctx.fillStyle = "#ffcb62";
    for (const i of Object.keys(plan.items))
    {
        ctx.fillRect((i % w) * 4 + 1, Math.floor(i / w) * 4 + 1, 3, 3);
    }
    ctx.fillStyle = "#72f1e5";
    for (const i of plan.starts)
    {
        ctx.fillRect((i % w) * 4, Math.floor(i / w) * 4, 4, 4);
    }
    figure.append(canvas);
    const caption = el("figcaption");
    caption.append(el("span", "start-key", "Start"));
    if (Object.keys(plan.items).length)
    {
        caption.append(el("span", "pickup-key", "Pickup"));
    }
    figure.append(caption);
    return figure;
}


function arenaChoices(key, label, choices)
{
    const cfg = menuConfig();
    const group = el("fieldset", "arena-options");
    group.append(el("legend", "", label));
    const options = el("div");
    const hints = {
        "Even grid": "Regular pillars with starting positions spread across the arena.",
        "Center cache": "Start at the perimeter and break through to the pickups in the middle.",
        "Random blocks": "Scatter solid walls and crates. Every spawn has an escape route.",
        "Crossroads": "Four crate fields meet at wide open crossing lanes.",
        "Racetrack": "Race around the outside or cut through one of four gates.",
        "Switchbacks": "Turn at the ends of each lane or risk the middle shortcut."
    };
    for (const [i, choice] of choices.entries())
    {
        const selected = cfg[key] === choice;
        const variant = key === "appearance";
        const target = key + "-" + i;
        const select = button(variant ? String(i + 1) : choice, selected ? "chosen" : "", () => changeSetting(key, choice, {}, target));
        select.dataset.setupTarget = target;
        if (variant)
        {
            select.classList.add("appearance-choice");
            select.prepend(terrainTile(cfg.environment, choice));
            select.setAttribute("aria-label", "Appearance " + (i + 1));
        }
        if (hints[choice])
        {
            select.title = hints[choice];
            const icon = el("canvas", "layout-icon");
            const pattern = {
                "Even grid": ["0000000","0101010","0000000","0101010","0000000"],
                "Center cache": ["3333333","3000003","3022203","3000003","3333333"],
                "Random blocks": ["0100100","0001010","1010000","0001101","0100000"],
                "Crossroads": ["1310131","3130313","0000000","1310131","3130313"],
                "Racetrack": ["0000000","0110110","0003000","0110110","0000000"],
                "Switchbacks": ["0000000","1110010","0000000","0100111","0000000"]
            }[choice];
            icon.width = 21;
            icon.height = 15;
            icon.setAttribute("aria-hidden", "true");
            const ink = icon.getContext("2d");
            for (let y = 0; y < pattern.length; y++)
            {
                for (let x = 0; x < pattern[y].length; x++)
                {
                    ink.fillStyle = ["#1d3a40", "#c6dad2", "#ffbf4c", "#a97145"][Number(pattern[y][x])];
                    ink.fillRect(x * 3, y * 3, 3, 3);
                }
            }
            select.prepend(icon);
        }
        select.setAttribute("aria-pressed", String(selected));
        select.disabled = !owner;
        options.append(select);
    }
    group.append(options);
    if (key === "layout")
    {
        if (lobbyPlan)
        {
            group.classList.add("with-plan");
            group.append(layoutDiagram(lobbyPlan));
        }
    }
    return group;
}


function terrainTile(world, appearance)
{
    const tile = el("canvas");
    tile.width = 48;
    tile.height = 32;
    tile.setAttribute("aria-hidden", "true");
    const [x, y] = terrainOrigin(world, appearance);
    const ink = tile.getContext("2d");
    const offsets = [0, 48, 0, 32, 0, 32];
    for (let i = 0; i < offsets.length; i++)
    {
        ink.drawImage(view.sprite, x + offsets[i], y, 16, 16, (i % 3) * 16, Math.floor(i / 3) * 16, 16, 16);
    }
    return tile;
}

function campaignMap(world, controls)
{
    const map = el("div", "world-map");
    map.dataset.setupTarget = "world-map";
    const canvas = el("canvas");
    canvas.width = 256;
    canvas.height = 160;
    const current = worlds.indexOf(world) + 1;
    map.setAttribute("role", controls ? "group" : "img");
    map.setAttribute("aria-label", "World map. Arena " + current + " of " + worlds.length + " selected");
    canvas.setAttribute("aria-hidden", "true");
    view.drawWorldMap(canvas.getContext("2d"), world, Math.max(0, myColor));
    map.append(canvas);
    if (controls)
    {
        for (const [i, name] of worlds.entries())
        {
            const {x, y} = worldMapLocations[name];
            const stop = button("", "map-stop", () => changeSetting("environment", name, {}, "world-map"));
            stop.dataset.choice = "arena-" + i;
            stop.style.left = (100 * x / canvas.width) + "%";
            stop.style.top = (100 * y / canvas.height) + "%";
            stop.setAttribute("aria-label", "Arena " + (i + 1));
            stop.setAttribute("aria-pressed", String(name === world));
            stop.disabled = !owner;
            map.append(stop);
        }
    }
    return map;
}

function arenaScreen(panel)
{
    const cfg = menuConfig();
    const layout = el("div", "world-chooser");
    const scene = el("figure", "world-preview");
    scene.dataset.setupTarget = "field-environment";
    scene.append(postcard(cfg.environment));
    const nav = el("figcaption", "world-caption");
    const cycle = d => changeSetting("environment", worlds[(worlds.indexOf(cfg.environment) + d + worlds.length) % worlds.length]);
    const left = button("", "arrow previous-env", () => cycle(-1));
    const right = button("", "arrow next-env", () => cycle(1));
    left.setAttribute("aria-label", "Previous environment");
    right.setAttribute("aria-label", "Next environment");
    left.disabled = right.disabled = !owner;
    const caption = el("span", "", "Arena ");
    caption.append(el("span", "world-count", (worlds.indexOf(cfg.environment) + 1) + " of " + worlds.length));
    nav.append(left, caption, right);
    scene.append(nav);
    layout.append(campaignMap(cfg.environment, true), scene);
    panel.append(layout);
    if (appearances[cfg.environment])
    {
        panel.append(arenaChoices("appearance", "Appearance", appearances[cfg.environment]));
    }
    const shapes = el("fieldset", "arena-options arena-shape");
    shapes.append(el("legend", "", "Shape"));
    const shapesRow = el("div");
    const activeShape = cfg.width === cfg.height ? "Square" : cfg.width > cfg.height ? "Wide" : "Tall";
    for (const [name, w, h] of [["Square", 19, 19], ["Wide", 31, 15], ["Tall", 15, 31]])
    {
        const active = activeShape === name;
        const pick = button("", active ? "shape-key chosen" : "shape-key", () =>
        {
            if (!active)
            {
                changeSetting("width", w, {height: h}, "shape-" + name);
            }
        });
        const emblem = el("i", "shape-icon");
        pick.dataset.setupTarget = "shape-" + name;
        emblem.dataset.shape = name;
        emblem.setAttribute("aria-hidden", "true");
        pick.append(emblem, el("span", "", name), el("small", "", (active ? cfg.width : w) + " by " + (active ? cfg.height : h)));
        pick.setAttribute("aria-label", name);
        pick.setAttribute("aria-pressed", String(active));
        pick.disabled = !owner;
        shapesRow.append(pick);
    }
    shapes.append(shapesRow);
    const fine = [numberControl("width", "Width"), numberControl("height", "Height"), numberControl("density", "Breakable blocks in percent")];
    if (cfg.layout === "Random blocks")
    {
        fine.push(numberControl("stones"));
    }
    panel.append(shapes, arenaChoices("layout", "Layout", layouts), settingsDrawer("arena-size", "Size and blocks", fine));
}

let musicChoices = [];

function updatePreviewButton()
{
    const preview = byId("previewMusic");
    if (preview)
    {
        const active = musicPreviewId !== null;
        preview.textContent = active ? "Stop" : (sound ? "Listen" : "Enable sound and listen");
        preview.setAttribute("aria-pressed", String(active));
    }
}
document.addEventListener("musicpreviewchange", updatePreviewButton);

function rulesScreen(panel)
{
    const board = el("div", "rule-dials");
    for (const [key, label, rect] of [
        ["rounds", "Rounds", [761,619,16,22]],
        ["speed", "Bomber speed", [48,48,16,16]],
        ["fuse", "Bomb timer", [89,150,14,18]]
    ])
    {
        const option = numberControl(key, label);
        const icon = el("canvas", "dial-art");
        icon.width = rect[2];
        icon.height = rect[3];
        icon.setAttribute("aria-hidden", "true");
        icon.getContext("2d").drawImage(view.sprite, ...rect, 0, 0, icon.width, icon.height);
        option.prepend(icon);
        board.append(option);
    }
    const music = el("div", "music-picker");
    music.dataset.setupTarget = "field-music";
    const label = el("label", "", "Music");
    label.htmlFor = "selectMusic";
    const select = el("select");
    select.id = "selectMusic";
    select.name = "music";
    musicChoices.forEach((name, index) => select.add(new Option(name, String(index))));
    select.value = String(menuConfig().music || 0);
    select.disabled = !owner;
    select.onchange = () =>
    {
        stopMusicPreview();
        changeSetting("music", Number(select.value));
    };
    const preview = button(musicPreviewId !== null ? "Stop" : (sound ? "Listen" : "Enable sound and listen"), "secondary", () =>
    {
        if (!sound)
        {
            sound = true;
            localStorage.setItem("arenaSound", "on");
            soundLabel();
        }
        previewMatchMusic(Number(select.value));
    });
    preview.id = "previewMusic";
    preview.title = "Preview selected music";
    preview.setAttribute("aria-pressed", String(musicPreviewId !== null));
    music.append(label, select, preview);
    const rules = [
        numberControl("capacity", "Starting bombs"), numberControl("range", "Flame length"), numberControl("speedCap", "Top speed")
    ];
    if (menuConfig().seats === 1)
    {
        rules.push(numberControl("soloTime", "Solo clock in seconds"));
    }
    panel.append(board);
    if (menuConfig().seats > 1)
    {
        const timed = menuConfig().roundTime > 0;
        const closing = el("section", "closing-options");
        const control = el("div", "mode-pick");
        control.dataset.setupTarget = "closing-arena";
        control.append(el("strong", "", "Closing arena"));
        for (const [label, enabled] of [["Off", false], ["On", true]])
        {
            const key = button(label, timed === enabled ? "gold" : "secondary", () =>
            {
                if (timed !== enabled)
                {
                    changeSetting("roundTime", enabled ? 120 : 0, {}, "closing-arena");
                }
            });
            key.disabled = !owner;
            key.setAttribute("aria-pressed", String(timed === enabled));
            control.append(key);
        }
        closing.append(control);
        if (timed)
        {
            closing.append(numberControl("roundTime", "Time limit"), el("small", "", "At time up, blocks close in from the edges."));
        }
        panel.append(closing);
    }
    panel.append(music, settingsDrawer("bomb-options", "More rules", rules));
}

function settingsDrawer(key, label, controls)
{
    const details = el("details", "setting-drawer");
    details.dataset.setting = key;
    const grid = el("div", "drawer-grid");
    grid.append(...controls);
    const summary = el("summary", "", label);
    summary.dataset.setupTarget = "drawer-" + key;
    summary.onclick = () =>
    {
        playMenuSound("section");
        shareSetupTarget(summary.dataset.setupTarget, !details.open);
    };
    details.append(summary, grid);
    details.open = openSettings.get(key) || false;
    return details;
}

function monsterScreen(panel)
{
    const grid = el("div", "monster-lineup");
    const cfg = menuConfig();
    for (const [index, monster] of (view.monsterTypes || window.monsterTypes || []).entries())
    {
        const overtime = monster.key === "coins" && cfg.seats === 1 && cfg.soloTime > 0;
        const key = overtime ? "soloCoins" : monster.key;
        const card = el("article", "monster-option" + (cfg[key] ? "" : " inactive"));
        const habitat = el("div", "habitat");
        const preview = el("span", "monster-preview");
        const icon = el("canvas", "monster-art");
        const length = monster.frames.length;
        icon.width = 16 * length;
        icon.height = 18;
        icon.style.width = length * 100 + "%";
        icon.style.setProperty("--pose-count", length);
        icon.style.setProperty("--cycle-time", (length * (monster.poseMs || 435)) + "ms");
        icon.style.animationDelay = (-index * 325) + "ms";
        icon.setAttribute("aria-hidden", "true");
        const ctx = icon.getContext("2d");
        for (let pose = 0; pose < length; pose++)
        {
            view.drawMonster(ctx, index, pose, pose * 16, 0, 16, 18);
        }
        preview.append(icon);
        habitat.append(preview);
        card.append(habitat, numberControl(key, overtime ? "Count at time up" : "Monster " + (index + 1) + " count").lastChild);
        if (overtime)
        {
            card.append(el("small", "monster-timing", "At time up"));
        }
        grid.append(card);
    }
    panel.append(grid, settingsDrawer("monster-options", "Movement settings", [numberControl("pace", "Monster and kick pace in percent")]));
}

function iconFor(item)
{
    const canvas = el("canvas", "item-icon");
    canvas.width = canvas.height = 16;
    const c = canvas.getContext("2d");
    c.imageSmoothingEnabled = false;
    c.drawImage(item === 3 ? view.kick : view.sprite, ...pickupTiles[item], 0, 0, 16, 16);
    return canvas;
}

function powerScreen(panel)
{
    const cfg = menuConfig();
    const rack = el("div", "loot-rack");
    const odds = [];
    for (const i of [0, 10, 1, 11, 2, 3, 8, 4, 5, 6, 7, 13, 12, 9])
    {
        const key = "weight" + i;
        const field = schema.find(row => row[0] === key);
        if (!field)
        {
            continue;
        }
        const accessible = field[1].replace(/ weight$/, "");
        const enabled = cfg[key] > 0;
        const pick = button("", "loot" + (enabled ? " equipped" : ""), () =>
        {
            if (enabled)
            {
                itemWeights.set(key, cfg[key]);
            }
            changeSetting(key, enabled ? 0 : itemWeights.get(key) || field[4] || 1, {}, "loot-" + key);
        });
        pick.dataset.setupTarget = "loot-" + key;
        pick.setAttribute("aria-label", accessible + " enabled");
        pick.setAttribute("aria-pressed", String(enabled));
        pick.disabled = !owner;
        const icon = iconFor(i);
        icon.setAttribute("aria-hidden", "true");
        const mark = el("span", "loot-mark");
        mark.setAttribute("aria-hidden", "true");
        pick.append(icon, mark);
        rack.append(pick);
        const weight = numberControl(key, accessible);
        weight.firstElementChild.replaceChildren(iconFor(i));
        odds.push(weight);
    }
    const controls = [];
    if (cfg.layout !== "Center cache")
    {
        controls.push(numberControl("drops", "Drop chance in percent"));
    }
    controls.push(numberControl("itemSize", "Icon pixels"), numberControl("shield", "Protection seconds"),
        numberControl("cloakTime", "Cloak seconds"),
        el("h2", "odds-heading", "Item weights"), ...odds);
    panel.append(rack, settingsDrawer("pickups", "Drop settings", controls));
}

function openGameSelect()
{
    playMenuSound("section");
    release();
    byId("matchMenu").close();
    selectingGame = true;
    display(state);
    byId("selectTitle").focus();
    window.scrollTo(0, 0);
}

function enterSelectedGame(page)
{
    followedSetupRevision = undefined;
    unlockAudio();
    if (!(state.phase === "Lobby" && owner && Number.isInteger(page)))
    {
        playMenuSound("section");
    }
    selectingGame = false;
    display(state);
    if (state.phase === "Lobby")
    {
        if (owner && Number.isInteger(page))
        {
            setPage(page);
        }
        drawSetup(true);
        byId("screenTitle").focus();
    }
    else
    {
        fitArena();
        focusArena();
    }
    window.scrollTo(0, 0);
}

function drawGameSelect(next)
{
    const mine = seat >= 0 && next.players.some(actor => actor[0] === seat && actor[5]);
    const key = JSON.stringify([owner, seat, mine, next.phase, next.round, next.members, config]);
    if (key === selectionKey)
    {
        return;
    }
    selectionKey = key;
    const lobby = next.phase === "Lobby";
    const seated = next.members.filter(member => member[1] >= 0);
    const admin = next.members.find(member => member[0] === next.admin);
    byId("roomPhase").textContent = lobby ? "Lobby" : "Round " + next.round + " of " + config.rounds;
    byId("selectionStatus").textContent = lobby ? (owner ? "You host this match" : (admin?.[4] || "Host") + " is setting up") :
        (mine ? "Your seat is ready" : "Spectating this round");
    byId("selectionAction").textContent = lobby ? (owner ? "Open setup" : "View shared setup") : (mine ? "Resume round" : "Watch round");
    byId("selectSetup").hidden = lobby || !owner;

    const grid = byId("gameChoices");
    const open = new Set([...grid.querySelectorAll("details[open]")].map(row => row.dataset.page));
    const previous = grid.contains(document.activeElement) ? document.activeElement : null;
    const focusedPage = previous?.closest("[data-page]")?.dataset.page;
    grid.replaceChildren();
    const species = view.monsterTypes || window.monsterTypes;
    const timedSolo = config.seats === 1 && config.soloTime > 0;
    const numberOfMonsters = species.reduce((sum, type) => sum + (timedSolo && type.key === "coins" ? 0 : config[type.key] || 0), 0);
    const availableItems = pickupTiles.map((_, index) => index).filter(index => config["weight" + index] !== undefined);
    const items = availableItems.filter(index => config["weight" + index] > 0);
    const monsterArt = (type) =>
    {
        const art = el("canvas");
        art.width = 16;
        art.height = 18;
        view.drawMonster(art.getContext("2d"), type, 0, 0, 0, 16, 18);
        return art;
    };
    const trophy = el("canvas");
    trophy.width = 14;
    trophy.height = 18;
    trophy.getContext("2d").drawImage(view.sprite, 89, 150, 14, 18, 0, 0, 14, 18);
    const myTeam = next.members.find(member => member[1] === seat)?.[5];
    const artwork = [portrait(config.teamColors?.[myTeam] ?? Math.max(0, myColor)), terrainTile(config.environment, config.appearance), trophy,
        monsterArt(Math.max(0, species.findIndex(type => config[type.key] > 0 && !(timedSolo && type.key === "coins")))), iconFor(items[0] ?? 0)];
    const format = config.teams ? " / " + config.teams + " teams" : "";
    const values = [seated.length + " of " + config.seats + format, config.width + " by " + config.height,
        config.rounds + (config.rounds === 1 ? " round" : " rounds"), String(numberOfMonsters), items.length + " of " + availableItems.length];
    screens.forEach((title, page) =>
    {
        const editable = owner && lobby;
        const row = el(editable ? "div" : "details", "select-option");
        row.dataset.page = String(page);
        const action = editable ? button("", "select-option-head", () => enterSelectedGame(page)) : el("summary", "select-option-head");
        action.append(artwork[page], el("strong", "", title), el("span", "select-value", values[page]));
        row.append(action);
        if (!editable)
        {
            action.onclick = () => playMenuSound("section");
            const details = el("div", "select-details");
            if (page === 0)
            {
                for (const member of seated)
                {
                    const player = el("span", "select-entry");
                    const label = lobby ? member[4] : "P" + (member[1] + 1);
                    const team = config.teams ? member[5] : -1;
                    player.append(portrait(config.teamColors?.[team] ?? member[3]), document.createTextNode(label + (team >= 0 ? " / Team " + (team + 1) : "")));
                    details.append(player);
                }
                if (lobby && seat >= 0 && !config.teams)
                {
                    const colors = el("div", "swatches");
                    colors.setAttribute("role", "group");
                    colors.setAttribute("aria-label", "Choose your color");
                    swatches(colors);
                    details.append(colors);
                }
            }
            else if (page === 1)
            {
                details.append(campaignMap(config.environment, false), terrainTile(config.environment, config.appearance),
                    document.createTextNode(config.layout));
            }
            else if (page === 2)
            {
                details.textContent = "Bombs " + config.capacity + "   Flame " + config.range + "   Speed " + config.speed + "   Music " + musicChoices[config.music || 0];
                if (config.seats > 1 && config.roundTime)
                {
                    details.textContent += "   Closing arena at " + config.roundTime + "s";
                }
                if (timedSolo && numberOfMonsters)
                {
                    details.textContent += "   Solo clock " + config.soloTime + "s";
                }
            }
            else if (page === 3)
            {
                species.forEach((type, index) =>
                {
                    const overtime = timedSolo && type.key === "coins";
                    const count = overtime ? (numberOfMonsters ? config.soloCoins : 0) : config[type.key];
                    if (count > 0)
                    {
                        const entry = el("span", "select-entry");
                        entry.append(monsterArt(index), document.createTextNode(count + (overtime ? " at time up" : "")));
                        details.append(entry);
                    }
                });
            }
            else
            {
                for (const item of items)
                {
                    details.append(iconFor(item));
                }
            }
            if (!details.hasChildNodes())
            {
                details.textContent = "None";
            }
            row.append(details);
            row.open = open.has(row.dataset.page);
        }
        grid.append(row);
        if (row.dataset.page === focusedPage)
        {
            if (previous.dataset.choice)
            {
                restoreSetupFocus(row, previous);
            }
            else
            {
                action.focus({preventScroll: true});
            }
        }
    });
}

byId("selectionAction").onclick = () => enterSelectedGame();
byId("selectSetup").onclick = () =>
{
    if (owner && state.phase !== "Lobby")
    {
        playMenuSound("section");
        openingSetup = true;
        transmit({type: "lobby"});
    }
};
byId("matchSelect").onclick = openGameSelect;
byId("gameChoicesButton").onclick = openGameSelect;
byId("gameSelect").onkeydown = event =>
{
    const direction = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 :
        ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 0;
    if (direction)
    {
        const choices = [...byId("gameSelect").querySelectorAll("summary, button:enabled")].filter(choice => !choice.inert && choice.getClientRects().length);
        const index = choices.indexOf(document.activeElement);
        event.preventDefault();
        choices[(Math.max(index, direction < 0 ? 0 : -1) + direction + choices.length) % choices.length].focus();
    }
};

function drawSetup(force)
{
    if (!state || state.phase !== "Lobby")
    {
        return;
    }
    const key = JSON.stringify([currentPage, state.generation, menuConfig(), state.members, state.admin, lastMatch, id]);
    if (!force && key === menuKey)
    {
        return;
    }
    menuKey = key;
    const setup = byId("setup");
    const newScreen = setup.dataset.page !== String(currentPage);
    setup.dataset.page = String(currentPage);
    const cfg = menuConfig();
    const title = byId("screenTitle");
    title.textContent = screens[currentPage];
    byId("setupStep").textContent = "Step " + (currentPage + 1) + " of " + screens.length;
    const body = byId("setupBody");
    const previousFocus = body.contains(document.activeElement) ? document.activeElement : null;
    for (const drawer of body.querySelectorAll("details[data-setting]"))
    {
        openSettings.set(drawer.dataset.setting, drawer.open);
    }
    body.replaceChildren();
    [playerScreen, arenaScreen, rulesScreen, monsterScreen, powerScreen][currentPage](body);
    const finalScreen = currentPage === screens.length - 1;
    byId("next").hidden = !owner || finalScreen;
    byId("prev").hidden = !owner || currentPage === 0;
    byId("round").hidden = !owner || !finalScreen;
    byId("round").disabled = Boolean(cfg.teams) && state.canStart === false;
    const between = lastMatch?.completed > 0 && lastMatch.completed < lastMatch.limit;
    byId("round").textContent = between ? "Start round " + (lastMatch.completed + 1) : "Start match";
    byId("round").title = "Round " + (between ? lastMatch.completed + 1 : 1) + " of " + cfg.rounds;
    const count = state.members.filter(m => m[1] >= 0).length;
    byId("notice").textContent = byId("round").disabled ? "Waiting for a second team" : "Players " + count + " of " + cfg.seats;
    if (newScreen)
    {
        title.focus({preventScroll: true});
        window.scrollTo(0, 0);
    }
    else
    {
        restoreSetupFocus(body, previousFocus);
    }
}
byId("next").onclick = () => setPage(currentPage + 1);
byId("prev").onclick = () => setPage(currentPage - 1);
byId("round").onclick = () => transmit({type: "start"});
byId("openMenu").onclick = () =>
{
    playMenuSound("section");
    release();
    byId("matchMenu").showModal();
};
byId("resume").onclick = () => byId("matchMenu").close();
byId("matchMenu").onclose = () =>
{
    if (state?.phase === "Playing" && controlsBomber())
    {
        focusArena();
    }
};
byId("leaveRound").onclick = () =>
{
    transmit({type: "lobby"});
    byId("matchMenu").close();
};

function resultDelay(next)
{
    const total = next.resultTotalTicks ?? (next.match?.completed < next.match?.limit ? 120 : 180);
    const elapsed = total - (next.resultTicks ?? total);
    return Math.max(0, (next.resultRevealTicks ?? 20) - elapsed) * 1000 / 30;
}

let ceremony;

function placeCeremonyGroup(scores, left, width, baseline, sad)
{
    const columns = Math.max(1, Math.floor(width / 21));
    const rows = Math.ceil(scores.length / columns);
    return scores.map((score, index) =>
    {
        const row = Math.floor(index / columns);
        const count = Math.min(columns, scores.length - row * columns);
        const step = Math.min(34, width / count);
        const x = left + width / 2 + ((index % columns) - (count - 1) / 2) * step;
        const feet = baseline - (rows - row - 1) * 32;
        return {color: score.color, x: Math.round(x - 9), y: Math.round(feet - 30), sad};
    });
}

function drawCeremony(frame)
{
    if (ceremony.frame === frame)
    {
        return;
    }
    ceremony.frame = frame;
    const canvas = byId("championStage");
    const ink = canvas.getContext("2d");
    ink.imageSmoothingEnabled = false;
    ink.clearRect(0, 0, canvas.width, canvas.height);
    const {figures, trophy, bubble} = ceremony;
    if (bubble)
    {
        ink.drawImage(view.sprite, 326 + frame * 64, 65, 62, 36, bubble.x, bubble.y, 62, 36);
    }
    if (trophy)
    {
        ink.drawImage(view.sprite, 865, 558, 25, 85, trophy.x, trophy.y, 25, 85);
    }
    for (const figure of figures)
    {
        const column = figure.color % 16;
        const bank = suits.length * 26 + Math.floor(figure.color / 16) * 60;
        ink.drawImage(view.players, column * 20, bank + (figure.sad ? 30 : 0), 19, 30, figure.x, figure.y, 19, 30);
    }
    if (ceremony.carrier)
    {
        const carrier = ceremony.carrier;
        const column = carrier.color % 16;
        const bank = suits.length * 26 + Math.floor(carrier.color / 16) * 60;
        ink.drawImage(view.players, 320 + 8 * column, bank, 7, 21, carrier.x - 3, carrier.y, 7, 21);
    }
}

function updateChampionship(next)
{
    const active = next.phase === "Finished" && next.resultTicks > 0 && next.resultTicks <= next.championTicks;
    if (!active && !ceremony)
    {
        return;
    }
    const scene = byId("championship");
    scene.hidden = !active;
    byId("battle").classList.toggle("show-championship", active);
    if (!active)
    {
        ceremony = null;
        return;
    }
    byId("championClock").textContent = "Back to setup in " + Math.ceil(next.resultTicks / 30);
    if (ceremony && ceremony.generation === next.generation)
    {
        return;
    }
    const scores = next.match.scores;
    const ranking = matchScores(next.match);
    const teamPlay = Boolean(next.match.teamScores);
    const high = ranking[0]?.trophies || 0;
    const leadersInMatch = ranking.filter(score => high > 0 && score.trophies === high);
    const winners = scores.filter(score => high > 0 && score.trophies === high);
    const others = scores.filter(score => !high || score.trophies < high);
    const single = leadersInMatch.length === 1;
    const own = single && next.players.some(actor => actor[0] === seat && actor[14] === leadersInMatch[0].color && actor[16] === high);
    const title = byId("championTitle");
    title.replaceChildren();
    if (teamPlay && high)
    {
        title.textContent = single ? leadersInMatch[0].name + " wins!" : "Teams tied!";
    }
    else if (single)
    {
        const words = [[643, 675, 106, 15], [646, 691, 145, 15]];
        if (own)
        {
            words.splice(1, 0, [757, 675, 114, 15]);
        }
        const letters = el("canvas");
        letters.width = 145;
        letters.height = words.length * 21 - 6;
        const ink = letters.getContext("2d");
        words.forEach(([x, y, width, height], row) =>
        {
            ink.drawImage(view.sprite, x, y, width, height, Math.floor((145 - width) / 2), row * 21, width, height);
        });
        letters.setAttribute("aria-hidden", "true");
        title.append(letters, el("span", "visually-hidden", own ? "Very good! You are the Bomber Champ!" : "Bomber Champ!"));
    }
    else
    {
        title.textContent = high ? "Shared victory!" : scores.length === 1 ? "Game over" : "Match drawn";
    }
    const names = leadersInMatch.map(winner => winner.name);
    const summary = names.length > 3 ? names.length + " champions" : names.join(" and ");
    byId("championNames").textContent = high ? summary + "   " + high + (high === 1 ? " trophy" : " trophies") + (single ? "" : " each") : "No trophies awarded";
    const roster = byId("championStage");
    const width = scores.length > 16 ? 448 : 304;
    const leaderMargin = scores.length > 16 ? 92 : 110;
    const division = others.length && winners.length
        ? Math.max(leaderMargin, Math.min(width - 98, Math.round(width * winners.length / scores.length))) : width;
    const leaderWidth = division - 38;
    const left = winners.length ? division : 4;
    const crowdWidth = width - left - 4;
    const leaderRows = Math.ceil(winners.length / Math.max(1, Math.floor(leaderWidth / 21)));
    const crowdRows = Math.ceil(others.length / Math.max(1, Math.floor(crowdWidth / 21)));
    roster.width = width;
    roster.height = Math.max(122, leaderRows * 32 + 10, crowdRows * 32 + 52);
    const leaders = placeCeremonyGroup(winners, 30, leaderWidth, roster.height - 5, false);
    const crowd = placeCeremonyGroup(others, left, crowdWidth, roster.height - 15, true);
    const carrier = leaders[0];
    const trophy = single ? {x: carrier.x - 20, y: carrier.y - 71} : high ? {x: 5, y: 26} : null;
    const bubble = crowd.length ? {x: Math.round(left + (crowdWidth - 62) / 2), y: Math.max(0, crowd[0].y - 40)} : null;
    ceremony = {generation: next.generation, figures: [...crowd, ...leaders], trophy, bubble, carrier: single ? carrier : null};
    roster.setAttribute("aria-label", [names.length ? "Champions: " + names.join(", ") : "",
        others.length ? "Runners-up: " + others.map(score => score.name).join(", ") : ""].filter(Boolean).join(". "));
    drawCeremony(0);
}

function roundStandings(next, match, final)
{
    const detail = byId("roundDetail");
    detail.replaceChildren();
    const winner = Number.isInteger(next.roundWinner)
        ? next.players.find(p => p[0] === next.roundWinner)
        : next.players.find(p => p[5] && (next.result.endsWith(" wins") || next.result === "Arena cleared"));
    const round = "Round " + next.round;
    const heading = byId("roundHeading");
    if (next.roundWinnerTeam >= 0)
    {
        const name = "Team " + (next.roundWinnerTeam + 1);
        heading.textContent = round + " won";
        const announcement = el("div", "round-winner");
        const color = match?.teamScores?.find(entry => entry.team === next.roundWinnerTeam)?.color ?? config.teamColors[next.roundWinnerTeam];
        announcement.append(portrait(color, 32, 35), el("strong", "", final ? name + " wins round " + next.round : name));
        detail.append(announcement);
    }
    else if (winner)
    {
        const name = next.lineup?.find(p => p[0] === winner[0])?.[1] || next.members.find(m => m[1] === winner[0])?.[4]
            || (next.result.endsWith(" wins") ? next.result.slice(0, -5) : suits[winner[14]]);
        heading.textContent = next.result === "Arena cleared" ? "Arena cleared" : round + " won";
        const announcement = el("div", "round-winner");
        announcement.append(portrait(winner[14], 32, 35), el("strong", "", final ? name + " wins round " + next.round : name));
        detail.append(announcement);
    }
    else
    {
        const outcome = next.result === "Draw" || next.result === "Time up" ? round + " drawn" : "No players left standing";
        heading.textContent = outcome;
        if (final)
        {
            detail.append(el("strong", "round-outcome", outcome));
        }
    }
    if (!match?.scores.length)
    {
        return;
    }
    const ranking = matchScores(match);
    const high = ranking[0].trophies;
    const leaders = ranking.filter(score => score.trophies === high);
    if (final)
    {
        const summary = !high ? "No trophies awarded" : leaders.length === 1 ? leaders[0].name + " wins the match"
            : leaders.length === 2 ? "Match tied with " + leaders.map(s => s.name).join(" and ") : leaders.length + " share the match win";
        detail.append(el("strong", "match-winner", summary));
    }
    const table = el("ol", "round-scores");
    table.setAttribute("aria-label", "Current trophy standings");
    table.style.setProperty("--result-columns", Math.min(ranking.length, 4));
    table.style.setProperty("--result-phone-columns", Math.min(ranking.length, 2));
    for (const score of ranking)
    {
        const leader = final && high > 0 && score.trophies === high;
        const row = el("li", leader ? "leader" : "");
        const cup = el("span", "cup");
        cup.setAttribute("aria-hidden", "true");
        const count = el("b", "round-points", String(score.trophies));
        count.setAttribute("aria-label", score.trophies + (score.trophies === 1 ? " trophy" : " trophies"));
        row.append(portrait(score.color, 18, 20), el("span", "result-name", score.name), cup, count);
        table.append(row);
    }
    detail.append(table);
    if (ranking.length > 8)
    {
        let page = 0;
        const pages = Math.ceil(ranking.length / 8);
        const pager = pageArrows("score page", "", direction =>
        {
            page = (page + pages + direction) % pages;
            showPage();
        });
        function showPage()
        {
            Array.from(table.children).forEach((row, index) =>
            {
                row.hidden = Math.floor(index / 8) !== page;
            });
            pager.querySelector("span").textContent = (page + 1) + " / " + pages;
        }
        showPage();
        detail.append(pager);
    }
}

function overlay(next)
{
    clearTimeout(resultTimer);
    const ready = next.phase === "Countdown";
    const finished = next.phase === "Finished";
    const cover = byId("roundCard");
    cover.hidden = !ready;
    if (!finished)
    {
        byId("roundDetail").replaceChildren();
    }
    if (!ready && !finished)
    {
        return;
    }
    const match = lastMatch;
    const final = finished && match && match.completed >= match.limit;
    cover.classList.toggle("counting", ready);
    const heading = byId("roundHeading");
    heading.textContent = ready ? "Round " + next.round + " of " + (match?.limit || config.rounds) : final ? "Game over" : "Round over";
    heading.classList.toggle("visually-hidden", Boolean(final));
    byId("roundDetail").hidden = ready;
    byId("endLetters").hidden = !final;
    byId("setupTimer").hidden = !final;
    if (ready)
    {
        cover.style.setProperty("--intro-opacity", Math.min(1, (next.introTicks ?? 60) / 18));
        return;
    }
    roundStandings(next, match, final);
    byId("setupTimer").textContent = "Back to setup in " + next.countdown;
    const delay = resultDelay(next);
    if (delay)
    {
        resultTimer = setTimeout(() =>
        {
            cover.hidden = false;
        }, delay);
    }
    else
    {
        cover.hidden = false;
    }
}

let hudKey = "";
let hudPage = 0;
let hudSeat;
let hudPages = 1;
const hudPageSize = 16;
byId("hudPage").onclick = () =>
{
    if (state && hudPages > 1)
    {
        hudPage = (hudPage + 1) % hudPages;
        updateHud(state);
    }
};
function placeSpawnMarker()
{
    const marker = byId("spawnMarker");
    const battle = byId("battle");
    const player = !battle.hidden && state?.phase === "Countdown" && state.players.find(p => p[0] === seat && p[5]);
    marker.hidden = !player;
    if (!player)
    {
        return;
    }
    const field = byId("arena").getBoundingClientRect();
    const bounds = battle.getBoundingClientRect();
    const tile = field.width / config.width;
    marker.style.left = (field.left - bounds.left + (player[1] + 0.5) * tile) + "px";
    marker.style.top = (field.top - bounds.top + (player[2] + 0.15) * field.height / config.height) + "px";
    marker.style.setProperty("--ring-size", Math.max(28, Math.min(80, tile * 1.9)) + "px");
    marker.classList.toggle("from-left", player[1] >= (config.width - 1) / 2);
}

const fitArena = () =>
{
    if (byId("battle").hidden || !config)
    {
        return;
    }
    const stage = byId("stage");
    const available = Math.max(1, stage.clientHeight - byId("matchbar").offsetHeight);
    const width = Math.min(stage.clientWidth, Math.floor(available * config.width / config.height));
    byId("playfield").style.setProperty("--board-width", width + "px");
    if (view.config)
    {
        view.fit(width, window.devicePixelRatio || 1);
    }
    placeSpawnMarker();
};
const arenaResize = new ResizeObserver(fitArena);
arenaResize.observe(byId("stage"));
arenaResize.observe(byId("matchbar"));
window.addEventListener("resize", fitArena);

function updateHud(next)
{
    const closingAt = config?.seats > 1 ? config.roundTime || 0 : 0;
    const deadline = next.soloDeadline || closingAt;
    const countdown = deadline > 0;
    const closing = closingAt > 0 && next.time >= closingAt;
    const totalSeconds = countdown ? Math.max(0, Math.ceil(deadline - next.time - 1e-8)) : Math.floor(next.time);
    const clock = byId("hudTime");
    const clockLabel = closing ? "Arena closing" : countdown ? "Time remaining" : "Time played this round";
    if (clock.parentElement.title !== clockLabel)
    {
        clock.parentElement.title = clockLabel;
        clock.parentElement.classList.toggle("closing-clock", closing);
        clock.setAttribute("aria-label", clockLabel);
    }
    const time = Math.floor(totalSeconds / 60) + ":" + String(totalSeconds % 60).padStart(2, "0");
    if (byId("hudTime").textContent !== time)
    {
        byId("hudTime").textContent = time;
    }
    const local = next.players.find(p => p[0] === seat && p[5]);
    const curse = local?.[25] > next.time ? local[24] : 0;
    const skull = byId("skullTime").parentElement;
    if (curse && skull.dataset.curse !== String(curse))
    {
        skull.dataset.curse = String(curse);
        skull.title = ["", "Half speed", "One-tile flames", "Cannot plant bombs"][curse];
    }
    const hearts = local?.[27] || 0;
    const heartCount = byId("heartCount");
    heartCount.parentElement.hidden = !hearts;
    if (hearts && heartCount.textContent !== String(hearts))
    {
        heartCount.textContent = String(hearts);
    }
    const range = byId("hudRange");
    range.parentElement.hidden = !local;
    const nextRange = local && (window.nextBombRange?.(local[9], local[26], curse === 2, config.width, config.height) ?? local[9]);
    if (local && range.textContent !== String(nextRange))
    {
        range.textContent = String(nextRange);
        range.parentElement.title = "Next bomb range in tiles: " + nextRange;
    }
    for (const [id, expiry] of [["fieldTime", local?.[6]], ["vestTime", local?.[7]], ["skullTime", local?.[25]], ["cloakTime", local?.[29]]])
    {
        const counter = byId(id);
        const remaining = next.phase === "Playing" ? Math.max(0, Math.ceil((expiry || 0) - next.time)) : 0;
        counter.parentElement.classList.toggle("expiring", remaining > 0 && remaining <= protectionWarningSeconds);
        if (counter.parentElement.hidden === Boolean(remaining))
        {
            counter.parentElement.hidden = !remaining;
        }
        if (remaining && counter.textContent !== String(remaining))
        {
            counter.textContent = String(remaining);
        }
    }
    const teamPlay = Boolean(config?.teams);
    const ownSlot = teamPlay ? next.players.find(p => p[0] === seat)?.[30] : seat;
    let rosterRows;
    if (teamPlay)
    {
        const byTeam = [];
        for (const p of next.players)
        {
            const team = p[30];
            if (!byTeam[team])
            {
                byTeam[team] = [team, p[14], p[5], p[16] || 0];
            }
            else if (p[5])
            {
                byTeam[team][2] = true;
            }
        }
        rosterRows = byTeam.filter(Boolean);
    }
    else
    {
        rosterRows = next.players;
    }
    const seatKey = (teamPlay ? "t" : "p") + ownSlot;
    if (seatKey !== hudSeat)
    {
        hudSeat = seatKey;
        const ownIndex = rosterRows.findIndex(row => row[0] === ownSlot);
        hudPage = Math.floor(Math.max(0, ownIndex) / hudPageSize);
    }
    const pages = Math.max(1, Math.ceil(rosterRows.length / hudPageSize));
    hudPages = pages;
    hudPage = Math.min(pages - 1, hudPage);
    const start = hudPage * hudPageSize;
    const visibleRows = rosterRows.slice(start, start + hudPageSize);
    const rows = teamPlay ? visibleRows : visibleRows.map(p => [p[0], p[14], p[5], p[16] || 0]);
    const key = JSON.stringify([seatKey, hudPage, pages, rows]);
    if (key === hudKey)
    {
        return;
    }
    hudKey = key;
    const pager = byId("hudPage");
    pager.hidden = pages === 1;
    if (pages > 1)
    {
        pager.textContent = (hudPage + 1) + "/" + pages + " >";
        pager.setAttribute("aria-label", "Scoreboard page " + (hudPage + 1) + " of " + pages + ". Show next page");
    }
    byId("hudNotice").textContent = "";
    const roster = byId("hudRoster");
    roster.replaceChildren();
    roster.style.setProperty("--columns", Math.max(1, rows.length));
    roster.style.setProperty("--narrow-columns", Math.min(8, Math.max(1, rows.length)));
    for (const [number, color, alive, score] of rows)
    {
        const mine = number === ownSlot;
        const item = el("li", "hud-bomber" + (mine ? " mine" : "") + (alive ? "" : " out"));
        const name = teamPlay ? "Team " + (number + 1) : suits[color] + " suit";
        const label = name + (mine ? " (you)" : "") + "   " + score + (score === 1 ? " trophy" : " trophies") + (alive ? "" : "   Out");
        item.setAttribute("aria-label", label);
        item.title = label;
        const face = el("canvas");
        face.width = 16;
        face.height = 18;
        face.setAttribute("aria-hidden", "true");
        face.getContext("2d").drawImage(view.players, 4, color * 26 + 2, 16, 18, 0, 0, 16, 18);
        item.append(face, el("span", "hud-points", String(score)));
        roster.append(item);
    }
    fitArena();
}


function drawArena(now)
{
    if (state.phase === "Lobby" || selectingGame)
    {
        rendering = false;
        return;
    }
    if (ceremony)
    {
        drawCeremony(view.reducedMotion?.matches ? 0 : Math.floor(now / 310) % 4);
    }
    else
    {
        view.draw(now, seat);
    }
    requestAnimationFrame(drawArena);
}

function display(next, firstPacket = false)
{
    if (next.cells)
    {
        config = next.config;
        schema = next.fields;
        worlds = next.environments;
        musicChoices = next.musicChoices.map(name => name.replace(" · ", " "));
        view.monsterTypes = next.monsterTypes || window.monsterTypes;
        layouts = next.layouts;
        appearances = next.appearances;
        if (next.phase === "Lobby" && next.starts)
        {
            lobbyPlan = next;
        }
        if (pendingConfig && (Object.keys(pendingConfig).every(k => sameSetting(pendingConfig[k], config[k])) || performance.now() - pendingSince > 1200))
        {
            pendingConfig = null;
        }
    }
    if (next.match || next.cells)
    {
        lastMatch = next.match;
    }
    const changed = state?.generation !== next.generation;
    const phaseChanged = state?.phase !== next.phase;
    const leftLobby = state?.phase === "Lobby" && next.phase !== "Lobby";
    if (changed)
    {
        release();
        lastEvent = null;
    }
    state = next;
    owner = next.admin === id;
    if (selectingGame === undefined)
    {
        selectingGame = owner && next.phase === "Lobby";
    }
    const mine = next.members.find(m => m[0] === id);
    seat = mine?.[1] ?? -1;
    myColor = mine?.[3] ?? 0;
    if (currentPage === 2 && next.page !== 2)
    {
        stopMusicPreview();
    }
    currentPage = next.page || 0;
    const live = next.phase !== "Lobby";
    if (leftLobby || (phaseChanged && next.phase === "Countdown"))
    {
        lobbyPlan = null;
        byId("setupBody").replaceChildren();
        byId("gameChoices").replaceChildren();
        selectionKey = "";
    }
    if (!live && openingSetup)
    {
        selectingGame = false;
        openingSetup = false;
    }
    const showArena = live && !selectingGame;
    document.body.classList.toggle("in-match", showArena);
    byId("welcome").hidden = true;
    const enteringSelection = selectingGame && byId("gameSelect").hidden;
    byId("gameSelect").hidden = !selectingGame;
    byId("setup").hidden = live || selectingGame;
    const battle = byId("battle");
    battle.hidden = !showArena;
    if (selectingGame)
    {
        drawGameSelect(next);
        if (enteringSelection)
        {
            byId("selectTitle").focus({preventScroll: true});
        }
    }
    const outgoing = next.phase === "Finished" && lastMatch && lastMatch.completed < lastMatch.limit;
    const incoming = next.phase === "Countdown" && next.round > 1;
    const waiting = outgoing && !next.members.some(member => member[2] && member[1] >= 0);
    const opacity = outgoing ? (next.resultTicks ?? next.countdown * 30) / 48 : incoming ? (60 - next.introTicks) / 42 : 1;
    battle.classList.toggle("between-rounds", Boolean((outgoing && !waiting) || incoming));
    battle.style.setProperty("--arena-opacity", Math.max(0, Math.min(1, opacity)));
    if (live)
    {
        view.accept(next, seat);
        if (phaseChanged && next.phase === "Playing" && controlsBomber() && !byId("matchMenu").open)
        {
            focusArena();
            move();
        }
        if (showArena && !rendering)
        {
            rendering = true;
            requestAnimationFrame(drawArena);
        }
        updateHud(next);
        if (changed || phaseChanged)
        {
            fitArena();
        }
        const me = next.players.find(p => p[0] === seat);
        const playing = next.phase === "Playing" && me?.[5];
        byId("touch").hidden = !playing;
        byId("detonate").hidden = !playing || !me[20];
        const summary = (me?.[5] ? "Bombs " + me[8] + "   Flame " + byId("hudRange").textContent : "Spectating") + "   " + config.width + " by " + config.height + "   "
            + next.players.filter(p => p[5]).length + " players alive";
        if (byId("matchSummary").textContent !== summary)
        {
            byId("matchSummary").textContent = summary;
        }
        byId("leaveRound").hidden = !owner;
    }
    else
    {
        if (byId("matchMenu").open)
        {
            byId("matchMenu").close();
        }
        if (!selectingGame)
        {
            drawSetup(phaseChanged);
            followSetupTarget(next.setupFocus);
        }
    }
    if (next.phase === "Finished" && phaseChanged && byId("matchMenu").open)
    {
        byId("matchMenu").close();
    }
    if (phaseChanged || changed || next.phase === "Countdown")
    {
        overlay(next);
        placeSpawnMarker();
    }
    if (next.phase === "Finished")
    {
        if (byId("roundCard").hidden && resultDelay(next) === 0)
        {
            clearTimeout(resultTimer);
            byId("roundCard").hidden = false;
        }
        const timer = byId("setupTimer");
        timer.hidden = Boolean(outgoing && !waiting);
        const label = waiting ? "Waiting for a player to reconnect" : "Back to setup in " + next.countdown;
        if (!timer.hidden && timer.textContent !== label)
        {
            timer.textContent = label;
        }
    }
    updateChampionship(next);
    acceptRoundAudio(showArena || !live ? next : null, firstPacket);
    if (showArena)
    {
        playRoomSounds(next);
    }
    else
    {
        lastEvent = null;
    }
}

let replaced = false;
let lastRemembered = 0;
let retryTimer;
let probeOnWake;

function rememberConnection()
{
    const now = Date.now();
    if (now - lastRemembered > 3000)
    {
        lastRemembered = now;
        localStorage.setItem("arenaLastSeen", String(now));
    }
}

function checkAfterWake()
{
    if (!playerName || replaced || document.hidden)
    {
        return;
    }
    if (context && sound && context.state !== "running")
    {
        unlockAudio();
    }
    if (probeOnWake)
    {
        probeOnWake();
    }
    else if (!socket)
    {
        connect();
    }
}
window.addEventListener("online", checkAfterWake);
window.addEventListener("pageshow", checkAfterWake);
document.addEventListener("visibilitychange", checkAfterWake);

window.addEventListener("pagehide", () =>
{
    acceptRoundAudio(null);
    if (state && !replaced && socket?.readyState === WebSocket.OPEN)
    {
        localStorage.setItem("arenaLastSeen", String(Date.now()));
    }
});
let clientKey = localStorage.getItem("arenaClient") || sessionStorage.getItem("arenaClient");
if (!clientKey)
{
    clientKey = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
}
localStorage.setItem("arenaClient", clientKey);
function connect()
{
    if (socket || replaced)
    {
        return;
    }
    clearTimeout(retryTimer);
    const url = new URL("/room", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("client", clientKey);
    url.searchParams.set("heartbeat", "1");
    url.searchParams.set("inputs", "1");
    url.searchParams.set("name", playerName);
    if (typeof DecompressionStream === "function" && typeof Blob.prototype.stream === "function")
    {
        try
        {
            new DecompressionStream("deflate");
            url.searchParams.set("snapshots", "zlib1");
        }
        catch
        {
            // This browser receives text snapshots when deflate is unavailable.
        }
    }
    const current = new WebSocket(url);
    socket = current;
    let firstPacket = true;
    let checking = false;
    const inbox = [];
    let reading = false;
    let timer = setTimeout(() => reconnect(900), 10000);

    function reconnect(delay)
    {
        if (socket !== current)
        {
            return;
        }
        socket = null;
        inbox.length = 0;
        probeOnWake = null;
        clearTimeout(timer);
        release();
        if (current.readyState < WebSocket.CLOSING)
        {
            current.close();
        }
        if (!replaced)
        {
            hudKey = "";
            byId("hudNotice").textContent = "Reconnecting...";
            byId("connection").textContent = "Reconnecting...";
            byId("connection").classList.remove("live");
            retryTimer = setTimeout(connect, delay);
        }
    }

    function waitForHeartbeat()
    {
        checking = false;
        clearTimeout(timer);
        timer = setTimeout(probe, 16000);
    }

    function probe()
    {
        if (current.readyState !== WebSocket.OPEN || checking || replaced)
        {
            return;
        }
        checking = true;
        current.send('{"type":"probe"}');
        clearTimeout(timer);
        timer = setTimeout(() => reconnect(0), 2500);
    }

    function receive(msg)
    {
        if (msg.type === "hello")
        {
            current.compactInputs = msg.inputs === 1;
            lastEvent = null;
            clearTimeout(timer);
            if (msg.heartbeat)
            {
                probeOnWake = probe;
                waitForHeartbeat();
            }
            id = msg.id;
            byId("connection").textContent = "LAN connected";
            byId("connection").classList.add("live");
        }
        else if (msg.type === "ping")
        {
            current.send('{"type":"pong"}');
            rememberConnection();
            if (!checking)
            {
                waitForHeartbeat();
            }
        }
        else if (msg.type === "alive")
        {
            waitForHeartbeat();
        }
        else if (msg.type === "replaced")
        {
            replaced = true;
            acceptRoundAudio(null);
            byId("hudNotice").textContent = byId("notice").textContent = "Playing in another tab";
            byId("connection").textContent = "Seat moved to another tab";
        }
        else if (msg.type === "state")
        {
            display(msg, firstPacket);
            firstPacket = false;
            rememberConnection();
        }
    }

    current.onmessage = async event =>
    {
        if (socket !== current)
        {
            return;
        }
        if (inbox.length >= 32)
        {
            reconnect(0);
            return;
        }
        inbox.push(event.data);
        if (reading)
        {
            return;
        }
        reading = true;
        try
        {
            while (socket === current && inbox.length)
            {
                const frame = inbox.shift();
                let json = frame;
                if (typeof frame !== "string")
                {
                    const blob = frame instanceof Blob ? frame : new Blob([frame]);
                    const stream = blob.stream().pipeThrough(new DecompressionStream("deflate"));
                    json = await new Response(stream).text();
                }
                if (socket === current)
                {
                    receive(JSON.parse(json));
                }
            }
        }
        catch
        {
            reconnect(900);
        }
        finally
        {
            reading = false;
        }
    };
    current.onclose = () => reconnect(900);
}

async function preloadRoom(styleReady)
{
    const tracks = [blastEffect, pickupEffect, deathEffect, victoryAccent, opening,
        ...Object.values(roundEndings), ...musicTracks.filter(Boolean)];
    const banner = new Image();
    banner.src = "banner.png";
    const artwork = [view.ready, banner.decode(),
        styleReady.then(() => document.fonts.load('16px "Arena Pixels"'))];
    const progress = byId("loadingProgress");
    progress.max = artwork.length + tracks.length;
    progress.value = 0;

    const pending = tracks.values();
    async function loadSounds()
    {
        for (const track of pending)
        {
            audioFiles.set(track.file, await fetchAudioBytes(track.file));
            progress.value++;
        }
    }

    // Limit simultaneous downloads when several phones join the same host.
    await Promise.all([...artwork.map(ready => ready.then(() => progress.value++)),
        loadSounds(), loadSounds(), loadSounds()]);
}

async function startClient(styleReady)
{
    await preloadRoom(styleReady);
    fitMenuPages(byId("setupBody"));
    fitMenuPages(byId("gameChoices"));
    byId("mastBomber").getContext("2d").drawImage(portrait(0), 0, 0);
    byId("stopwatch").getContext("2d").drawImage(view.sprite, 89, 150, 14, 18, 0, 0, 14, 18);
    for (const [id, item] of [["fieldIcon", 7], ["vestIcon", 6], ["detonatorIcon", 8], ["rangeIcon", 1], ["skullIcon", 9], ["heartIcon", 12], ["cloakIcon", 13]])
    {
        byId(id).getContext("2d").drawImage(view.sprite, ...pickupTiles[item], 0, 0, 16, 16);
    }
    byId("endLetters").getContext("2d").drawImage(view.sprite, 199, 115, 156, 27, 0, 0, 156, 27);
    byId("greeter").getContext("2d").drawImage(portrait(0, 96, 104), 0, 0);
    const input = byId("playerName");
    input.value = input.value || localStorage.getItem("arenaName") || "";
    function validateName()
    {
        const valid = input.value.trim().length > 0 && !/[\p{Cc}\p{Cf}]/u.test(input.value);
        input.setCustomValidity(valid ? "" : "Enter a player name.");
        byId("join").disabled = !valid;
    }
    input.oninput = validateName;
    validateName();
    byId("joinForm").onsubmit = e =>
    {
        e.preventDefault();
        playerName = input.value.trim();
        localStorage.setItem("arenaName", playerName);
        input.blur();
        unlockAudio();
        byId("join").disabled = true;
        byId("loadStatus").textContent = "Connecting...";
        connect();
    };
    byId("loading").hidden = true;
    byId("mast").hidden = false;
    byId("welcome").hidden = false;
    if (input.value.trim() && Date.now() - Number(localStorage.getItem("arenaLastSeen")) < 90000)
    {
        playerName = input.value.trim();
        byId("join").disabled = true;
        byId("loadStatus").textContent = "Connecting...";
        connect();
    }
}


