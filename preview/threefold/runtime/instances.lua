-- Compiled InstancedMesh sets. Child transforms stay local to the authored
-- mesh. Keep reset data only for copies the game actually edits.
local M = {}
local sets, ordered
local function model_url(set, index)
    return msg.url(nil, set.prefix .. index, "model")
end

-- The scene host initializes before script dispatch. A custom main can edit
-- an instance before its first present(), so initialize lazily there too.
function M.init()
    if sets then return end
    sets, ordered = {}, {}
    for _, data in ipairs(require("main.generated.scene").instances or {}) do
        local set = {
            prefix = data.prefix, count = data.count, owner = go.get_id(data.owner),
            material = data.material.id, dynamic = data.dynamic,
            colors = {}, hidden = {}, edits = {}
        }
        sets[data.id] = set
        ordered[#ordered + 1] = set
        local next_color = data.colors and data.colors:gmatch("%S+")
        -- The shadow material override still needs the cutout parameters.
        local cutout = data.cast_shadow and data.material.tex_params2[2] > 0 and data.material.tex_params[1] > 0
        if next_color or cutout then
            local tex, alpha
            if cutout then
                tex = vmath.vector4(unpack(data.material.tex_params))
                alpha = vmath.vector4(unpack(data.material.tex_params2))
            end
            for i = 0, set.count - 1 do
                local url = model_url(set, i)
                if cutout then
                    go.set(url, "tex_params", tex)
                    go.set(url, "tex_params2", alpha)
                end
                if next_color then
                    local r, g, b = tonumber(next_color()), tonumber(next_color()), tonumber(next_color())
                    local tint = vmath.vector4(r, g, b, 1)
                    set.colors[i] = tint
                    go.set(url, "instance_color", tint)
                end
            end
        end
    end
end

local function find(id)
    if not sets then M.init() end
    local set = sets[id]
    if not set then error("No Model instances for '" .. tostring(id) .. "'. Check threefold inspect.", 3) end
    return set
end

local function lookup(id, index)
    local set = find(id)
    if type(index) ~= "number" or index % 1 ~= 0 or index < 0 or index >= set.count then
        error("Instance index for " .. id .. " must be an integer in [0, " .. (set.count - 1) .. "]", 3)
    end
    return set
end

local function edit(id, index)
    local set = lookup(id, index)
    if not set.dynamic then error("Set instances: 'dynamic' on " .. id .. " to edit its copies", 3) end
    local initial = set.edits[index]
    if not initial then
        local go_id = go.get_id(set.prefix .. index)
        initial = {
            go = go_id, url = model_url(set, index), color = set.colors[index],
            position = go.get_position(go_id), rotation = go.get_rotation(go_id), scale = go.get_scale(go_id)
        }
        set.edits[index] = initial
    end
    return set, initial
end

function M.getInstanceCount(id)
    return find(id).count
end

function M.getInstance(id, index)
    local set = lookup(id, index)
    local go_id = go.get_id(set.prefix .. index)
    local color = set.colors[index]
    return {
        position = go.get_position(go_id), rotation = go.get_rotation(go_id), scale = go.get_scale(go_id),
        color = color and {color.x, color.y, color.z} or {1, 1, 1}, visible = not set.disabled and not set.hidden[index]
    }
end

local function finite(n)
    return type(n) == "number" and n > -math.huge and n < math.huge
end

function M.setInstanceTransform(id, index, pose)
    local _, initial = edit(id, index)
    local p, q, s = pose.position, pose.rotation, pose.scale
    if p then assert(finite(p.x) and finite(p.y) and finite(p.z), "Invalid instance position") end
    if q then
        local len = vmath.length_sqr(q)
        assert(finite(len) and math.abs(len - 1) < 0.001, "Expected a unit quaternion")
    end
    if s then
        assert(finite(s.x) and finite(s.y) and finite(s.z) and s.x > 0 and s.y > 0 and s.z > 0, "Expected positive instance scale")
    end
    if p then go.set_position(p, initial.go) end
    if q then go.set_rotation(q, initial.go) end
    if s then go.set_scale(s, initial.go) end
end

function M.setInstanceColor(id, index, rgb)
    local set, initial = edit(id, index)
    for i = 1, 3 do assert(finite(rgb[i]) and rgb[i] >= 0 and rgb[i] <= 1, "Expected sRGB components in [0, 1]") end
    local tint = vmath.vector4(rgb[1], rgb[2], rgb[3], 1)
    go.set(initial.url, "instance_color", tint)
    set.colors[index] = tint
end

function M.setInstanceVisible(id, index, visible)
    local set, initial = edit(id, index)
    assert(type(visible) == "boolean", "Expected boolean visibility")
    if visible == (not set.hidden[index]) then return end
    set.hidden[index] = not visible or nil
    if not set.disabled then msg.post(initial.url, visible and "enable" or "disable") end
end

-- Defold enable/disable messages do not propagate to child game objects.
local function enable_set(set, enabled)
    set.disabled = not enabled
    for i = 0, set.count - 1 do
        if not set.hidden[i] then msg.post(model_url(set, i), enabled and "enable" or "disable") end
    end
end

function M.enable_owner(owner, enabled)
    for _, set in ipairs(ordered or {}) do
        if set.owner == owner then enable_set(set, enabled) end
    end
end

function M.append_meshes(owner, out)
    for _, set in ipairs(ordered or {}) do
        if set.owner == owner then
            for i = 0, set.count - 1 do
                out[#out + 1] = { url = model_url(set, i), material = set.material }
            end
        end
    end
end

function M.reset()
    for _, set in ipairs(ordered or {}) do
        for i, initial in pairs(set.edits) do
            go.set_position(initial.position, initial.go)
            go.set_rotation(initial.rotation, initial.go)
            go.set_scale(initial.scale, initial.go)
            go.set(initial.url, "instance_color", initial.color or vmath.vector4(1, 1, 1, 1))
            set.colors[i] = initial.color
            if set.hidden[i] and not set.disabled then msg.post(initial.url, "enable") end
        end
        set.edits, set.hidden = {}, {}
        if set.disabled then enable_set(set, true) end
    end
end

-- A tour requests just the indices it asserts, even for a very large set.
function M.snapshot(request)
    local out = {}
    for id, indices in pairs(request) do
        local rows = {}
        out[id] = rows
        for _, index in ipairs(indices) do
            local v = M.getInstance(id, index)
            local p, q, s = v.position, v.rotation, v.scale
            rows[tostring(index)] = {
                position = {p.x, p.y, p.z}, rotation = {q.x, q.y, q.z, q.w}, scale = {s.x, s.y, s.z},
                color = v.color, visible = v.visible
            }
        end
    end
    return out
end

return M
