-- Preserve the authored picture in the center, revealing extra world on
-- the longer axis. The renderer and scene input must use the same fit.
local fit = sys.get_config_int("threefold.fit_camera", 0) == 1
local width = sys.get_config_int("display.width", 1280)
local height = sys.get_config_int("display.height", 720)
local M = {}

-- Defold already expands horizontally on wide screens. On a narrower
-- screen expand the vertical span without moving the near/far planes.
function M.projection(proj, w, h)
    if fit and w > 0 and w * height < h * width then
        local zoom = (w * height) / (h * width)
        proj.m00, proj.m11 = proj.m00 * zoom, proj.m11 * zoom
    end
    return proj
end

local function remap(p, sx, sy)
    if p.x then p.x = (p.x - width / 2) * sx + width / 2 end
    if p.y then p.y = (p.y - height / 2) * sy + height / 2 end
    if p.dx then p.dx = p.dx * sx end
    if p.dy then p.dy = p.dy * sy end
end

-- Only transform real window events. Scripted actions already use the
-- logical game coordinates. Preserve raw screen positions and deltas.
function M.input(action)
    if not fit or not (action.x or action.touch or action.dx) then return end
    local w, h = window.get_size()
    if w <= 0 or h <= 0 or w * height == h * width then return end
    local ratio = (w * height) / (h * width)
    local sx, sy = math.max(1, ratio), math.max(1, 1 / ratio)
    remap(action, sx, sy)
    if action.touch then
        for _, finger in ipairs(action.touch) do remap(finger, sx, sy) end
    end
end

return M
