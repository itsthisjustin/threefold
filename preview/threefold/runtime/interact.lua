-- threefold.runtime.interact
-- The script host. Every interactive object runs a gameplay script compiled
-- from TypeScript (packages/scripts, stdlib/ or the game's own): the host
-- creates one record per object (`self` in the script), calls its hooks
-- (init, onLoad, update, onUse, onMessage), and provides what verification
-- needs and no game should have to write: picking what the player aims at,
-- published state (snapshot), persistence of the fields a script lists in
-- `persist`, and reset. It knows nothing about doors, drawers or items:
-- those are standard-library scripts (stdlib/*.ts) like any other.
local state = require("threefold.runtime.state")
local api = require("threefold.runtime.api")
local animation = require("threefold.runtime.animation")

local M = { spawn = require("threefold.runtime.spawn") }

-- Callbacks may create and destroy copies. Iterate a stable list for the
-- duration of each dispatch. Retired entries are disabled immediately.
local function ordered_objects()
    if not M.ordered then M.ordered = api.objects() end
    return M.ordered
end

local function records()
    if not M.factories then return pairs(state.objects) end
    return ipairs(ordered_objects())
end

-- call a script hook; a script error becomes a "script_error" event (tours
-- fail on it) and a log line, instead of stopping the game
local function call(rec, hook, ...)
    local s = rec.script
    local fn = s and s[hook]
    if not fn then return nil end
    -- a closure: Lua 5.1's xpcall (the HTML5 build) passes no arguments
    local args, n = { ... }, select("#", ...)
    local ok, r = xpcall(function() return fn(rec, unpack(args, 1, n)) end, debug.traceback)
    if not ok then
        print("THREEFOLD_SCRIPT_ERROR " .. rec.id .. " " .. hook .. ": " .. tostring(r))
        state.event({ type = "script_error", object = rec.id, hook = hook, message = tostring(r) })
        return nil
    end
    return r
end
M.call = call

function M.init(objects, save_key, scripts, scene)
    M.focus = nil
    M.disconnect = scene.gamepad_disconnect and hash(scene.gamepad_disconnect)
    M.disconnected = nil
    M.save_key = save_key
    api.scene = scene
    api.host = M
    M.by_go = {}
    M.factories = scene.factories
    M.ordered = nil
    M.animation_listeners = {}
    api.registry = {}
    api.save_hook = M.save
    scripts = scripts or {}
    for id, o in pairs(objects) do
        local gid = go.get_id(o.go)
        local rec = {
            id = id, meta = o, go = gid, props = o.props or {}, state = {},
            base_pos = go.get_position(gid), base_rot = go.get_rotation(gid), base_scale = go.get_scale(gid),
            moving = false, blocked = false, disabled = false,
        }
        if o.script then
            rec.script = scripts[o.script]
            if not rec.script then
                print("THREEFOLD_SCRIPT_ERROR " .. id .. " missing script " .. tostring(o.script))
                state.event({ type = "script_error", object = id, message = "missing script " .. tostring(o.script) })
            end
        end
        if rec.script and rec.script.onAnimation then
            M.animation_listeners[#M.animation_listeners + 1] = rec
        end
        state.objects[id] = rec
        api.registry[id] = rec
        -- physics reports absolute ids ("/drawer_1"); scene.lua has relative ones
        M.by_go[gid] = rec
    end
    table.sort(M.animation_listeners, function(a, b) return a.id < b.id end)
    M.spawn.init(scene)
    -- Defold provides one listener for the whole window. Only claim it
    -- when requested, so scenes using window.set_listener directly keep it.
    for _, rec in pairs(state.objects) do
        if rec.script and rec.script.onWindow then
            window.set_listener(function(_, event, data)
                for _, obj in records() do
                    if obj.script and obj.script.onWindow and not obj.disabled then
                        call(obj, "onWindow", event, data or {})
                    end
                end
            end)
            break
        end
    end
    for _, rec in records() do call(rec, "init") end
    M.load()
end

function M.update(dt)
    M.disconnected = nil
    local pending = animation.take_events()
    if pending then
        for _, e in ipairs(pending) do
            for _, rec in ipairs(M.factories and ordered_objects() or M.animation_listeners) do
                -- Keep the tour log and subsequent listeners isolated from mutations.
                if not rec.disabled and rec.script and rec.script.onAnimation then call(rec, "onAnimation", {
                    type = e.type, clip = e.clip, time = e.time, event = e.event, reversed = e.reversed or false
                }) end
            end
        end
    end
    for _, rec in records() do
        if rec.script and rec.script.update and not rec.disabled then call(rec, "update", dt) end
    end
end

-- A modal interaction owns input until release, disable or reset. Inform
-- scripts losing input so they can clear held movement and buffered actions.
function M.capture(owner)
    if owner ~= nil then
        assert(api.registry[owner.id] == owner and not owner.retiring and not owner.disabled and owner.script and owner.script.onInput,
            "captureInput needs an enabled object with an onInput hook")
    end
    local before = M.focus
    if before == owner then return end
    assert(not M.notifying, "Cannot change input focus inside onInputFocus")
    M.focus = owner
    M.notifying = true
    for _, rec in records() do
        local was, now = not before or rec == before, not owner or rec == owner
        if was ~= now and rec.script and rec.script.onInputFocus and not rec.disabled then
            call(rec, "onInputFocus", now)
        end
    end
    M.notifying = false
end

function M.input(action_id, action)
    -- Defold HTML5 can send one last set of held buttons/axes *after*
    -- DISCONNECTED. Keep that event authoritative for this slot until
    -- update. Keyboard, touch and other controllers still get through.
    local slot = action.gamepad
    if slot ~= nil and M.disconnect then
        if M.disconnected and M.disconnected[slot] then return end
        if action_id == M.disconnect then
            M.disconnected = M.disconnected or {}
            M.disconnected[slot] = true
        end
    end
    if M.focus then
        call(M.focus, "onInput", action_id, action)
        return
    end
    for _, rec in records() do
        if rec.script and rec.script.onInput and not rec.disabled then
            call(rec, "onInput", action_id, action)
            -- Never send the key that opened a panel straight back to it.
            if M.focus then return end
        end
    end
end

--- A Defold message to an object's game object (relay.script): its onDefoldMessage.
function M.engine_message(go_id, message_id, message)
    local rec = M.by_go[go_id]
    if rec and rec.script and rec.script.onDefoldMessage then call(rec, "onDefoldMessage", message_id, message) end
end

--- Send a message to an object's onMessage and return its answer (the bridge's
-- player commands: pose, walk, use).
function M.message(id, message, data)
    local rec = state.objects[id]
    if not rec then return nil, "no object '" .. tostring(id) .. "'" end
    if not (rec.script and rec.script.onMessage) then return nil, id .. " has no onMessage" end
    return call(rec, "onMessage", message, data, nil)
end

-- true while something is still on its way; a part held by the player
-- (blocked) is not moving: it waits for the player, who may never move
function M.moving()
    for _, rec in pairs(state.objects) do
        if rec.moving and not rec.blocked then return true end
    end
    return false
end

function M.blocked_ids()
    local out = {}
    for id, rec in pairs(state.objects) do
        if rec.blocked and rec.moving then table.insert(out, id) end
    end
    table.sort(out)
    return out
end

--- Use an object by id (what pressing "use" on it does): its script's onUse.
function M.activate(id)
    local rec = state.objects[id]
    if not rec then return { ok = false, error = "no interactive object '" .. tostring(id) .. "'" } end
    if rec.disabled then
        return { ok = false, error = id .. (rec.state.collected and " was already collected" or " is disabled") }
    end
    if not (rec.script and rec.script.onUse) then return { ok = false, error = id .. " has no interaction" } end
    local r = call(rec, "onUse")
    if r == nil then return { ok = true, object = id, result = "used" } end
    if type(r) ~= "table" then r = { result = tostring(r) } end
    local out = { ok = true, object = id }
    for k, v in pairs(r) do out[k] = v end
    return out
end

local WORLD = hash("world")
local INTERACT = hash("interact")

-- A content hit can precede its parent's box or follow it, depending on
-- ray angle. Check every enclosing container either way. Static containers
-- with no open state (a basket, for example) remain accessible.
local function reachable_inside(rec, through)
    local nested = through == nil
    local id = rec.meta.parent
    while id do
        local parent = state.objects[id]
        if not parent then break end
        if parent.meta.container and (parent.state.open == false or parent.moving) then return false end
        if parent == through then nested = true end
        id = parent.meta.parent
    end
    return nested
end

--- What the player is looking at: the nearest interact target along the ray.
-- Static world geometry (walls, a cabinet's carcass) blocks the ray; the
-- colliders of moving parts don't (their interaction boxes stand for them).
-- An object whose script is `reachInside` (a collectible) behind the first
-- target wins only if it is inside that target (the watch in an open
-- drawer), never through a closed one.
function M.pick(from, to)
    local hits = physics.raycast(from, to, { INTERACT, WORLD }, { all = true })
    if not hits then return nil end
    if hits.id then hits = { hits } end
    table.sort(hits, function(a, b) return a.fraction < b.fraction end)
    local first
    for _, h in ipairs(hits) do
        local rec = M.by_go[h.id]
        if h.group == WORLD then
            if not rec then break end                      -- static geometry occludes
        elseif rec and not rec.disabled then
            if rec.script and rec.script.reachInside then
                if reachable_inside(rec, first and first[1]) then return rec, h end
            elseif not first then
                first = { rec, h }
            end
        end
    end
    if first then return first[1], first[2] end
    return nil
end

--- The point a player aims at to use an object: the centre of the face of its
-- interaction box turned most towards `eye` (falls back to the object origin).
function M.aim_point(rec, eye)
    local pos, rot = go.get_world_position(rec.go), go.get_world_rotation(rec.go)
    local t = rec.meta.target
    if not t then return pos end
    local srot = rot * vmath.quat(t.rotation[1], t.rotation[2], t.rotation[3], t.rotation[4])
    local center = pos + vmath.rotate(rot, vmath.vector3(t.center[1], t.center[2], t.center[3]))
    -- faces turned towards the eye, most squarely first; take the first one
    -- the player can actually see (another object may cover it: the top of a
    -- drawer is under the drawer above)
    local faces = {}
    local axes = { vmath.vector3(1, 0, 0), vmath.vector3(0, 1, 0), vmath.vector3(0, 0, 1) }
    for i, axis in ipairs(axes) do
        for _, sign in ipairs({ 1, -1 }) do
            local n = vmath.rotate(srot, axis * sign)
            local face = center + n * (t.size[i] / 2)
            local d = vmath.dot(n, vmath.normalize(eye - face))
            if d > 0 then faces[#faces + 1] = { p = face, d = d } end
        end
    end
    table.sort(faces, function(a, b) return a.d > b.d end)
    for _, f in ipairs(faces) do
        local beyond = eye + (f.p - eye) * 1.02
        if M.pick(eye, beyond) == rec then return f.p end
    end
    return faces[1] and faces[1].p or center
end

function M.snapshot()
    local out = {}
    for id, rec in pairs(state.objects) do
        local p = go.get_world_position(rec.go)
        local s = {}
        for k, v in pairs(rec.state) do s[k] = v end
        s.position = { p.x, p.y, p.z }
        out[id] = s
    end
    return out
end

-- the save file; automation gives each native test run its own folder
-- (THREEFOLD_SAVE_APP) so runs never see each other's or a player's saves
local function save_file()
    local app = (not html5 and os and os.getenv and os.getenv("THREEFOLD_SAVE_APP")) or "threefold"
    return sys.get_save_file(app, M.save_key)
end

function M.save()
    if not M.save_key then return end
    local data = { objects = {} }
    for id, rec in pairs(state.objects) do
        if rec.meta.persistent and rec.script and rec.script.persist then
            local s = {}
            for _, k in ipairs(rec.script.persist) do s[k] = rec.state[k] end
            data.objects[id] = s
        end
    end
    sys.save(save_file(), data)
end

function M.load()
    if not M.save_key then return end
    local data = sys.load(save_file())
    if type(data) ~= "table" or type(data.objects) ~= "table" then return end
    -- Restore the full snapshot before onLoad can observe other objects or
    -- save again. Table iteration order must not decide which fields survive.
    local loaded = {}
    for id, s in pairs(data.objects) do
        local rec = state.objects[id]
        if type(s) == "table" and rec and rec.meta.persistent and rec.script and rec.script.persist then
            for _, k in ipairs(rec.script.persist) do
                if s[k] ~= nil then rec.state[k] = s[k] end
            end
            loaded[#loaded + 1] = rec
        end
    end
    for _, rec in ipairs(loaded) do call(rec, "onLoad") end
end

function M.reset()
    if M.save_key then sys.save(save_file(), {}) end
end

--- Restore every object to its initial state (transform, enabled, its
-- script's init), empty the
-- event log, and forget saved state (the "reset" command).
function M.reset_all(reset_instances)
    M.focus = nil
    M.spawn.reset()
    -- A copy's onDestroy can still return a pool slot before all handles
    -- are invalidated and the authored init hooks acquire new ones.
    if reset_instances then reset_instances() end
    -- clear the log first, so anything the restore emitted would show up
    for i = #state.events, 1, -1 do state.events[i] = nil end
    for _, rec in pairs(state.objects) do
        go.cancel_animations(rec.go)
        if rec.disabled then msg.post(rec.go, "enable") end
        rec.disabled, rec.moving, rec.blocked = false, false, false
        go.set_position(rec.base_pos, rec.go)
        go.set_rotation(rec.base_rot, rec.go)
        go.set_scale(rec.base_scale, rec.go)
        rec.state = {}
    end
    -- A script may hide or reposition siblings. Restore the whole scene
    -- first so iteration order cannot undo those initialisation decisions.
    for _, rec in records() do call(rec, "init") end
    M.reset()
end

return M
