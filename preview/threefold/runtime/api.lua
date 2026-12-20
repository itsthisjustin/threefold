-- threefold.runtime.api
-- The Lua side of the TypeScript module 'threefold/runtime' (see
-- packages/scripts/types/runtime.d.ts): what gameplay scripts call besides
-- the Defold API. The script host (interact.lua) owns the object records;
-- this module only reads and updates them.
local state = require("threefold.runtime.state")
local animation = require("threefold.runtime.animation")
local audio = require("threefold.runtime.audio")

local view = require("threefold.runtime.view")
local M = {setCamera = view.setCamera, setSpotlight = view.setSpotlight}
local instances = require("threefold.runtime.instances")
M.getInstanceCount = instances.getInstanceCount
M.getInstance = instances.getInstance
M.setInstanceTransform = instances.setInstanceTransform
M.setInstanceColor = instances.setInstanceColor
M.setInstanceVisible = instances.setInstanceVisible
M.acquireInstance = instances.acquireInstance
M.updateInstance = instances.updateInstance
M.releaseInstance = instances.releaseInstance

M.registry = {}   -- id -> object record (self in scripts)
M.host = nil      -- the script host (interact.lua), set by it
M.save_hook = nil -- set by the host: saves persistent state

function M.defineScript(s) return s end

function M.emit(obj, type, data)
    local e = {}
    if data then for k, v in pairs(data) do e[k] = v end end
    e.type = type
    e.object = obj and obj.id or e.object
    state.event(e)
end

function M.save() if M.save_hook then M.save_hook() end end

function M.object(id) return M.registry[id] end

function M.spawnObject(template, id, options) return M.host.spawn.create(template, id, options) end
function M.cloneObject(source, id, options) return M.host.spawn.clone(source, id, options) end
function M.reparentObject(copy, parent, keep_world) M.host.spawn.reparent(copy, parent, keep_world) end
function M.destroyObject(copy) M.host.spawn.destroy(copy) end

function M.objects()
    local out = {}
    for _, o in pairs(M.registry) do out[#out + 1] = o end
    table.sort(out, function(a, b) return a.id < b.id end)
    return out
end

function M.send(id, message, data, from)
    local o = M.registry[id]
    if not o then error("send: no scripted object '" .. tostring(id) .. "'") end
    if o.script and o.script.onMessage then return o.script.onMessage(o, message, data, from and from.id or nil) end
end

function M.captureInput(owner) M.host.capture(owner) end
function M.inputFocus() return M.host.focus end

function M.setEnabled(obj, enabled)
    assert(M.registry[obj.id] == obj, "setEnabled needs a live object")
    if not enabled and obj == M.host.focus then M.host.capture(nil) end
    obj.disabled = not enabled
    msg.post(obj.go, enabled and "enable" or "disable")
    instances.enable_owner(obj.go, enabled)
end

function M.clock() return state.clock end

-- Three.js animation clips (sampled at build time)
function M.playAnimation(name, opts) animation.play(name, opts) end
function M.stopAnimation(name) animation.stop(name) end
function M.seekAnimation(name, time, keep_playing) animation.seek(name, time, keep_playing) end
function M.animationTime(name) return animation.time(name) end

-- sound emitters (sound() in threefold/authoring)
-- In a frame-locked recording, keep the game's requests on its own
-- clock. The physical mixer can finish a voice between any two ticks.
local function sound_command(op, id, volume, speed)
    local commands = state.audio_commands
    if commands then
        commands[#commands + 1] = { f = state.frame, op = op, id = id, volume = volume, speed = speed }
    end
end
function M.playSound(id, opts)
    audio.play(id, opts)
    sound_command("play", id, opts and opts.volume, opts and opts.speed or 1)
end
function M.setSoundVolume(id, value)
    audio.volume(id, value)
    sound_command("volume", id, value)
end
function M.pauseSound(id, paused)
    audio.pause(id, paused ~= false)
    sound_command(paused == false and "resume" or "pause", id)
end
function M.stopSound(id)
    audio.stop(id)
    sound_command("stop", id)
end

M.scene = nil          -- the compiled scene (set by the host)
M.lights_dirty = false -- the renderer re-applies point lights when set

local function point_light(id)
    for _, p in ipairs(M.scene and M.scene.lighting and M.scene.lighting.point_lights or {}) do
        if p.id == id then return p end
    end
    error("no point light '" .. tostring(id) .. "' (give it an id: light(pos, color, intensity, range, { id }))")
end

--- Morph target weights (Three.js morphTargetInfluences): target is a name or a 0-based index.
function M.setMorph(id, target, weight) require("threefold.runtime.morph").set(id, target, weight) end
function M.getMorph(id, target) return require("threefold.runtime.morph").get(id, target) end

function M.setLight(id, intensity, color)
    local p = point_light(id)
    if intensity ~= nil then p.intensity = intensity end
    if color ~= nil then p.color = { color[1], color[2], color[3] } end
    M.lights_dirty = true
end

function M.getLight(id)
    local p = point_light(id)
    return { intensity = p.intensity, color = { p.color[1], p.color[2], p.color[3] } }
end

function M.meshes(obj)
    local out = {}
    assert(M.registry[obj.id] == obj, "meshes needs a live object")
    for _, m in ipairs(obj.spawn_meshes or (M.scene and M.scene.meshes) or {}) do
        if obj.spawn_meshes or go.get_id(m.go) == obj.go then
            out[#out + 1] = { url = msg.url(nil, obj.go, m.component or "mesh"), material = m.material.id }
        end
    end
    instances.append_meshes(obj.go, out)
    return out
end

-- setUniform(target, name, value, index?): target is an object (or its id),
-- whose own shader meshes are set, or a material id (every mesh using it).
-- An array uniform takes a list (from element 0) or one element at `index` (0-based).
function M.setUniform(target, name, value, index)
    local go_id = type(target) == "table" and target.go or (M.registry[target] and M.registry[target].go)
    local n = require("threefold.runtime.shaders").set(go_id, not go_id and target or nil, name, value, index)
    if n == 0 then error("setUniform: no translated ShaderMaterial uniform '" .. tostring(name) .. "' on " .. tostring(type(target) == "table" and target.id or target), 2) end
    return n
end

function M.player()
    local P = state.player
    if not P then return nil end
    return { position = P.position, yaw = math.deg(P.yaw), pitch = math.deg(P.pitch), eye = P.eye, direction = P.dir }
end

local function view_dir(yaw, pitch)
    return vmath.vector3(-math.sin(yaw) * math.cos(pitch), math.sin(pitch), -math.cos(yaw) * math.cos(pitch))
end
M.view_dir = view_dir

--- The first-person pose the camera and tours follow (published
-- by whichever script is the player: stdlib/player.ts).
function M.publishPlayer(p)
    state.player = { position = p.position, yaw = p.yaw, pitch = p.pitch, eye_height = p.eyeHeight, radius = p.radius, height = p.height,
        eye = p.position + vmath.vector3(0, p.eyeHeight, 0), dir = view_dir(p.yaw, p.pitch) }
end


-- the interaction ray: the host does the work (interact.lua sets M.host; a
-- require here would be a cycle, which Defold's build refuses)
function M.pick(from, to)
    local rec, hit = M.host.pick(from, to)
    if not rec then return nil end
    return { id = rec.id, fraction = hit and hit.fraction or 0 }
end

function M.rayHits(from, to)
    local hits = physics.raycast(from, to, { hash("world"), hash("interact") }, { all = true }) or {}
    if hits.id then hits = { hits } end
    table.sort(hits, function(a, b) return a.fraction < b.fraction end)
    local out = {}
    for _, h in ipairs(hits) do out[#out + 1] = { id = tostring(h.id), group = tostring(h.group), fraction = h.fraction } end
    return out
end

function M.useObject(id) return M.host.activate(id) end

function M.aimPoint(id, eye)
    local rec = M.registry[id]
    if not rec then return nil end
    return M.host.aim_point(rec, eye)
end

local function v3(t) return vmath.vector3(t[1], t[2], t[3]) end

-- signed clearance (m) between the object's interaction box at a local pose
-- (relative to its parent) and the player's capsule: negative when they
-- overlap, by how deep. Sampled along the capsule's axis.
function M.playerClearance(obj, pos, rot)
    local P, box = state.player, obj.meta.target
    if not P or not box or not P.radius then return nil end
    local wpos, wrot = pos, rot
    local parent = go.get_parent and go.get_parent(obj.go)
    if parent then
        local ppos, prot = go.get_world_position(parent), go.get_world_rotation(parent)
        wpos, wrot = ppos + vmath.rotate(prot, pos), prot * rot
    end
    local srot = wrot * vmath.quat(box.rotation[1], box.rotation[2], box.rotation[3], box.rotation[4])
    local center = wpos + vmath.rotate(wrot, v3(box.center))
    local inv = vmath.conj(srot)
    local half = v3(box.size) * 0.5
    local best = math.huge
    for i = 0, 6 do
        local y = P.radius + (P.height - 2 * P.radius) * i / 6
        local p = vmath.rotate(inv, P.position + vmath.vector3(0, y, 0) - center)
        local qx, qy, qz = math.abs(p.x) - half.x, math.abs(p.y) - half.y, math.abs(p.z) - half.z
        local ox, oy, oz = math.max(qx, 0), math.max(qy, 0), math.max(qz, 0)
        local sd = math.sqrt(ox * ox + oy * oy + oz * oz) + math.min(math.max(qx, qy, qz), 0)
        best = math.min(best, sd - P.radius)
    end
    return best
end

return M
