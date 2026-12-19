-- Tour adapter for scenes that opt into a player. Gameplay stays in TypeScript.
local state = require("threefold.runtime.state")
local bridge = require("threefold.runtime.bridge")
local interact = require("threefold.runtime.interact")
local scene = require("main.generated.scene")
local function v3(t) return vmath.vector3(t[1], t[2], t[3]) end
local M = {}
local enabled = false
function M.reset()
    enabled = scene.lighting.flashlight and scene.lighting.flashlight.on or false
end
function M.install(api)
    api.setFlashlight = function(on) enabled = not not on end
    api.flashlight = function() return enabled end
    M.reset()
end
function M.snapshot(result)
    local holder = state.objects.player
    result.inventory = holder and holder.state.inventory or {}
    result.flashlight = enabled
end
function M.spotlight(scripts, rotation)
    local beam, pose = scripts["threefold:flashlight"], state.player
    if not beam then return end
    if state.camera_override then pose = nil end
    local lamp = scene.lighting.flashlight
    return beam(lamp, enabled, pose, pose and lamp.emitter and rotation(pose.eye, pose.eye + pose.dir))
end

-- the player is the object with id "player" (stdlib/player.ts, or the game's own
-- script answering the same messages: pose, walk, use)
local PLAYER = "player"
local function player_go()
    local rec = state.objects[PLAYER]
    return rec and rec.go
end
local function to_player(message, data)
    local r, err = interact.message(PLAYER, message, data)
    if err then return { ok = false, error = err } end
    return r
end

function M.register()
    bridge.register("flashlight", function(cmd)
        if cmd.on == nil then enabled = not enabled else enabled = cmd.on end
        bridge.wait_frames(2)
        return { on = enabled }
    end)
    if not state.objects[PLAYER] then return end
    bridge.register("player", function(cmd)
        -- teleport (setup only: navigation tests walk)
        to_player("pose", { position = cmd.position and v3(cmd.position), yaw = cmd.yaw and math.rad(cmd.yaw), pitch = cmd.pitch and math.rad(cmd.pitch) })
        state.camera_override = nil
        bridge.wait_frames(3)
        local p = go.get_position(player_go())
        return { position = { p.x, p.y, p.z } }
    end)
    bridge.register("look", function(cmd)
        local P = state.player
        if not P then return { ok = false, error = "no player" } end
        local at = cmd.at and v3(cmd.at)
        if cmd.object then
            local rec = state.objects[cmd.object]
            if not rec then return { ok = false, error = "no object '" .. tostring(cmd.object) .. "'" } end
            at = interact.aim_point(rec, P.eye)
        end
        local yaw, pitch
        if at then
            local d = at - P.eye
            yaw, pitch = math.atan2(-d.x, -d.z), math.atan2(d.y, math.sqrt(d.x * d.x + d.z * d.z))
        else
            yaw, pitch = cmd.yaw and math.rad(cmd.yaw), cmd.pitch and math.rad(cmd.pitch)
        end
        to_player("pose", { yaw = yaw, pitch = pitch })
        state.camera_override = nil
        bridge.wait_frames(2)
        return { yaw = math.deg(state.player.yaw), pitch = math.deg(state.player.pitch) }
    end)
    bridge.register("walk", function(cmd)
        -- walk to [x, z] through the physics world; reports whether it got there
        local target = vmath.vector3(cmd.to[1], 0, cmd.to[#cmd.to])
        local tolerance = cmd.tolerance or 0.15
        local timeout = cmd.timeout or 20
        local start = socket.gettime()
        local last_progress, best = start, math.huge
        state.camera_override = nil
        local id = player_go()
        while true do
            local p = go.get_position(id)
            local d = vmath.vector3(target.x - p.x, 0, target.z - p.z)
            local dist = vmath.length(d)
            if dist < tolerance then to_player("walk", {}); break end
            if dist < best - 0.02 then best = dist; last_progress = socket.gettime() end
            local now = socket.gettime()
            if now - last_progress > 1.5 or now - start > timeout then
                to_player("walk", {})
                bridge.wait_frames(2)
                return { reached = false, blocked = true, position = { p.x, p.y, p.z }, remaining = dist }
            end
            local dir = vmath.normalize(d)
            to_player("walk", { x = dir.x, z = dir.z, face = cmd.face ~= false })
            coroutine.yield()
        end
        bridge.wait_frames(2)
        local p = go.get_position(id)
        return { reached = true, position = { p.x, p.y, p.z } }
    end)
    bridge.register("use", function() local r = to_player("use", {}); bridge.wait_frames(1); return r end)
end

return M
