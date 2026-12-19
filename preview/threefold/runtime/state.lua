-- threefold.runtime.state
-- Shared runtime state (game.project sets shared_state = 1, so every script
-- sees the same module table). Owned by the runtime components; games read it.
local M = {
    player = nil,          -- the published first-person pose (api.publishPlayer): { position, yaw, pitch (rad), eye_height, eye, dir }
    camera_override = nil, -- { eye, target, fov } while an inspection camera is active
    camera = nil, spotlight = nil,
    objects = {},          -- id -> runtime record (see interact.lua)
    events = {},           -- recent events, for tests: { type, object, t, ... }
    reset_hooks = {},      -- functions run by the "reset" command
    clock = 0,             -- seconds since the game started (event timestamps)
    seq = 0,               -- event sequence number (never reset: orders events across resets)
    frame = 0,             -- frames simulated since the game started
    trace = {},            -- frame-locked runs: state sampled every 30th frame
    fixed_dt = nil,        -- when set (timing command, record/replay), every frame advances
                           -- the simulation by exactly this many seconds: frame-locked,
                           -- reproducible runs independent of the wall clock
}

function M.event(e)
    e.t = M.clock
    M.seq = M.seq + 1
    e.seq = M.seq
    M.events[#M.events + 1] = e
    if #M.events > 256 then table.remove(M.events, 1) end
    print("THREEFOLD_EVENT " .. tostring(e.type) .. " " .. tostring(e.object or ""))
end

return M
