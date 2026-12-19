-- threefold.runtime.animation
-- Plays the Three.js animation clips the compiler sampled
-- (packages/scene/animation.mjs): per animated object, its transform relative
-- to its parent game object at a fixed rate. Between samples: linear for
-- position and scale, slerp for rotation. Clips play, loop, stop and can be
-- set to an exact time (tours and captures compare both targets that way).
-- Scripts control them through threefold/runtime (playAnimation, ...).
local state = require("threefold.runtime.state")
local morph = require("threefold.runtime.morph")

local M = { clips = {}, players = {}, rest = {} }

local function floats(s)
    local out = {}
    for v in string.gmatch(s, "%S+") do out[#out + 1] = tonumber(v) end
    return out
end

function M.init(scene)
    M.clips, M.players, M.rest, M.order, M.pending = {}, {}, {}, {}, nil
    for _, c in ipairs(scene.animations or {}) do
        local clip = { name = c.name, duration = c.duration, rate = c.rate, tracks = {}, events = c.events or {} }
        for _, t in ipairs(c.tracks) do
            local id = go.get_id(t.go)
            local P, R, S = floats(t.position), floats(t.rotation), floats(t.scale)
            local tr = { go = id, object = t.object, n = t.samples, pos = {}, rot = {}, scl = {} }
            for i = 0, t.samples - 1 do
                tr.pos[i] = vmath.vector3(P[i * 3 + 1], P[i * 3 + 2], P[i * 3 + 3])
                tr.rot[i] = vmath.quat(R[i * 4 + 1], R[i * 4 + 2], R[i * 4 + 3], R[i * 4 + 4])
                tr.scl[i] = vmath.vector3(S[i * 3 + 1], S[i * 3 + 2], S[i * 3 + 3])
            end
            if not M.rest[id] then
                M.rest[id] = { pos = go.get_position(id), rot = go.get_rotation(id), scl = go.get_scale(id) }
            end
            clip.tracks[#clip.tracks + 1] = tr
        end
        -- morph target weights (per mesh node; `targets` weights per sample)
        clip.morph = {}
        for _, t in ipairs(c.morph_tracks or {}) do
            local W = floats(t.weights)
            clip.morph[#clip.morph + 1] = { node = t.node, n = t.samples, targets = t.targets, w = W }
        end
        M.clips[c.name] = clip
    end
    M.autoplay = scene.autoplay or {}
    M.start_autoplay()
end

function M.start_autoplay()
    for _, a in ipairs(M.autoplay or {}) do M.play(a.clip, { loop = a.loop ~= false, speed = a.speed }) end
end

local function apply(clip, time)
    local f = math.max(0, math.min(time, clip.duration)) * clip.rate
    for _, tr in ipairs(clip.tracks) do
        local i0 = math.min(math.floor(f), tr.n - 1)
        local i1 = math.min(i0 + 1, tr.n - 1)
        local u = math.min(math.max(f - i0, 0), 1)
        go.set_position(vmath.lerp(u, tr.pos[i0], tr.pos[i1]), tr.go)
        go.set_rotation(vmath.slerp(u, tr.rot[i0], tr.rot[i1]), tr.go)
        go.set_scale(vmath.lerp(u, tr.scl[i0], tr.scl[i1]), tr.go)
    end
    for _, mt in ipairs(clip.morph) do
        local i0 = math.min(math.floor(f), mt.n - 1)
        local i1 = math.min(i0 + 1, mt.n - 1)
        local u = math.min(math.max(f - i0, 0), 1)
        local w, T = {}, mt.targets
        for k = 1, T do w[k] = mt.w[i0 * T + k] * (1 - u) + mt.w[i1 * T + k] * u end
        morph.set_all(mt.node, w)
    end
end

local function clip_or_error(name)
    local clip = M.clips[name]
    if not clip then
        local names = {}
        for k in pairs(M.clips) do names[#names + 1] = k end
        table.sort(names)
        error("no animation clip '" .. tostring(name) .. "' (clips: " .. table.concat(names, ", ") .. ")")
    end
    return clip
end

-- Never call game code while iterating the player table or applying a
-- pose. A listener may safely start another clip, even on the same mesh.
local function signal(name, time, marker, reversed)
    local e = { type = marker and "animation_event" or "animation_finished", clip = name,
        time = time, event = marker, reversed = reversed or nil }
    state.event(e)
    M.pending = M.pending or {}
    M.pending[#M.pending + 1] = e
end

function M.take_events()
    local pending = M.pending
    M.pending = nil
    return pending
end

-- Chronological within each clip, including reverse playback. Exclude the
-- previous pose except when entering a clip or wrapping to the next cycle.
local function crossed(name, clip, before, after, backwards, include_start)
    local events = clip.events
    if backwards then
        for i = #events, 1, -1 do
            local e = events[i]
            if e.time >= after and (e.time < before or include_start and e.time == before) then
                signal(name, e.time, e.name, true)
            end
        end
    else
        for _, e in ipairs(events) do
            if e.time <= after and (e.time > before or include_start and e.time == before) then
                signal(name, e.time, e.name, false)
            end
        end
    end
end

--- Start (or restart) a clip. opts: loop (default false), speed (default 1; negative plays it backwards, from the end), from (seconds).
function M.play(name, opts)
    local clip = clip_or_error(name)
    opts = opts or {}
    local speed = opts.speed or 1
    -- played backwards, a clip starts from its end unless told otherwise
    if not M.players[name] then M.order[#M.order + 1] = name end
    M.players[name] = { clip = clip, time = opts.from or (speed < 0 and clip.duration or 0), speed = speed, loop = opts.loop == true, playing = true }
    apply(clip, M.players[name].time)
    local t = M.players[name].time
    crossed(name, clip, t, t, speed < 0, true)
end

function M.stop(name)
    local p = M.players[name]
    if p then p.playing = false end
end

--- Put a clip at an exact time and hold it there (paused), or keep playing from it.
function M.seek(name, time, keep_playing)
    local clip = clip_or_error(name)
    if not M.players[name] then M.order[#M.order + 1] = name end
    local p = M.players[name] or { clip = clip, speed = 1, loop = false }
    p.time, p.playing = time, keep_playing == true
    M.players[name] = p
    apply(clip, time)
end

function M.time(name)
    local p = M.players[name]
    return p and p.time or nil
end

function M.update(dt)
    for _, name in ipairs(M.order) do
        local p = M.players[name]
        if p.playing then
            local before = p.time
            p.time = p.time + dt * p.speed
            local d = p.clip.duration
            local backwards = p.speed < 0
            local first, last = backwards and d or 0, backwards and 0 or d
            local remaining = backwards and p.time or d - p.time
            if d <= 0 then
                p.time = 0
                if not p.loop then p.playing = false; signal(name, 0, nil, backwards) end
            elseif remaining > 0 then
                crossed(name, p.clip, before, p.time, backwards)
            else
                crossed(name, p.clip, before, last, backwards)
                if p.loop then
                    local past = -remaining
                    for _ = 1, math.floor(past / d) do crossed(name, p.clip, first, last, backwards, true) end
                    p.time = backwards and d - past % d or past % d
                    crossed(name, p.clip, first, p.time, backwards, true)
                else
                    p.time, p.playing = last, false
                    signal(name, last, nil, backwards)
                end
            end
            apply(p.clip, p.time)
        end
    end
end

function M.snapshot()
    local out = {}
    for name, p in pairs(M.players) do out[name] = { time = math.floor(p.time * 1000 + 0.5) / 1000, playing = p.playing, loop = p.loop } end
    return out
end

--- Back to the rest pose, then autoplay again (the reset command).
function M.reset()
    M.players, M.order, M.pending = {}, {}, nil
    morph.reset()
    for id, r in pairs(M.rest) do
        go.set_position(r.pos, id); go.set_rotation(r.rot, id); go.set_scale(r.scl, id)
    end
    M.start_autoplay()
end

return M
