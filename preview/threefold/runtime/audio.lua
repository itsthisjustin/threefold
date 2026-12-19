-- threefold.runtime.audio
-- Sound emitters made by sound() from threefold/authoring (the counterpart of
-- THREE.PositionalAudio / THREE.Audio). Each is a Defold sound component; for
-- positional ones, every frame the gain follows PositionalAudio's distance
-- model (the WebAudio PannerNode formulas) from the listener, the camera the
-- frame is drawn from, and the pan follows the emitter's side.
-- sound.get_rms reports what the mixer actually produced (tour assertions).
local state = require("threefold.runtime.state")

local M = { sounds = {} }

local function distance_gain(s, d)
    local ref, roll, max = s.ref_distance or 1, s.rolloff or 1, s.max_distance or 10000
    local model = s.distance_model or "inverse"
    if model == "linear" then
        local dc = math.min(math.max(d, ref), max)
        return math.max(0, 1 - roll * (dc - ref) / math.max(max - ref, 1e-6))
    elseif model == "exponential" then
        return math.pow(math.max(d, ref) / ref, -roll)
    end
    return ref / (ref + roll * (math.max(d, ref) - ref))
end

function M.init(scene)
    M.sounds = {}
    for id, s in pairs(scene.sounds or {}) do
        M.sounds[id] = { def = s, url = msg.url(nil, s.go, s.component), offset = vmath.vector3(s.offset[1], s.offset[2], s.offset[3]), playing = false, gain = 0, pan = 0, volume = s.gain or 1 }
    end
    M.start_autoplay()
end

function M.start_autoplay()
    for id, r in pairs(M.sounds) do if r.def.autoplay then M.play(id) end end
end

local function mix(r)
    local s = r.def
    local gain, pan = r.volume, 0
    if s.positional ~= false and state.listener then
        local L = state.listener
        local wp, wr = go.get_world_position(s.go), go.get_world_rotation(s.go)
        local pos = wp + vmath.rotate(wr, r.offset)
        local to = pos - L.eye
        local d = vmath.length(to)
        gain = gain * distance_gain(s, d)
        if d > 1e-4 then
            local fwd = L.target - L.eye
            local right = vmath.cross(fwd, vmath.vector3(0, 1, 0))
            if vmath.length_sqr(right) > 1e-8 then pan = vmath.dot(to / d, vmath.normalize(right)) end
        end
    end
    r.gain, r.pan = gain, pan
    sound.set_gain(r.url, gain)
    sound.set_pan(r.url, pan)
end

function M.play(id, opts)
    local r = M.sounds[id]
    if not r then error("no sound '" .. tostring(id) .. "'") end
    if opts and opts.volume then r.volume = opts.volume end
    if r.playing then sound.stop(r.url) end
    mix(r)
    r.playing = true
    r.play_id = sound.play(r.url, { gain = r.gain, pan = r.pan }, function(_, message_id)
        if message_id == hash("sound_done") or message_id == hash("sound_stopped") then
            if r.playing and not r.def.loop then
                r.playing = false
                state.event({ type = "sound_finished", sound = id })
            end
        end
    end)
    state.event({ type = "sound_started", sound = id })
end

function M.stop(id)
    local r = M.sounds[id]
    if not r then error("no sound '" .. tostring(id) .. "'") end
    if r.playing then
        r.playing = false
        sound.stop(r.url)
        state.event({ type = "sound_stopped", sound = id })
    end
end

function M.update()
    for _, r in pairs(M.sounds) do if r.playing then mix(r) end end
end

function M.snapshot()
    local out = {}
    for id, r in pairs(M.sounds) do
        out[id] = { playing = r.playing, gain = math.floor(r.gain * 1000 + 0.5) / 1000, pan = math.floor(r.pan * 1000 + 0.5) / 1000 }
    end
    return out
end

--- What the mixer produced over the last 0.1 s (root mean square, per channel).
function M.levels()
    local ok, l, r = pcall(sound.get_rms, "master", 0.1)
    if not ok then return { error = tostring(l) } end
    -- with nothing playing the mixer reports NaN: that is silence
    local function finite(v) return (v == v and v ~= math.huge and v ~= -math.huge) and v or 0 end
    l, r = finite(l), finite(r)
    return { left = math.floor(l * 10000 + 0.5) / 10000, right = math.floor(r * 10000 + 0.5) / 10000, level = math.floor(math.max(l, r) * 10000 + 0.5) / 10000 }
end

function M.reset()
    for id, r in pairs(M.sounds) do
        if r.playing then sound.stop(r.url) end
        r.playing, r.volume = false, r.def.gain or 1
    end
    M.start_autoplay()
end

return M
