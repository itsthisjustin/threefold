-- threefold.runtime.morph
-- Morph targets (Three.js morphTargetInfluences): per mesh, its weights, sent
-- to the mesh components' `morph_weights` constant (threefold_morph.glsl)
-- when they change. Clips set them (threefold.runtime.animation), scripts set
-- them through threefold/runtime (setMorph / getMorph).
local M = { meshes = {} }

local function send(m)
    for k = 0, math.floor((m.targets - 1) / 4) do
        local w = m.weights
        local v = vmath.vector4(w[k * 4 + 1] or 0, w[k * 4 + 2] or 0, w[k * 4 + 3] or 0, w[k * 4 + 4] or 0)
        for _, url in ipairs(m.urls) do go.set(url, "morph_weights", v, { index = k + 1 }) end
    end
end

--- scene.meshes entries with `morph`, and their component urls (same order)
function M.init(scene, urls)
    M.meshes = {}
    for i, mesh in ipairs(scene.meshes) do
        local mo = mesh.morph
        if mo then
            local m = M.meshes[mo.node]
            if not m then
                m = { targets = mo.targets, names = {}, weights = {}, initial = {}, urls = {} }
                for k = 1, mo.targets do
                    m.weights[k] = mo.weights[k] or 0
                    m.initial[k] = m.weights[k]
                    if mo.names[k] and mo.names[k] ~= "" then m.names[mo.names[k]] = k end
                end
                M.meshes[mo.node] = m
            end
            local url = urls[i]
            table.insert(m.urls, url)
            go.set(url, "morph_info", vmath.vector4(mo.targets, mo.vertices, mo.width, mo.normals and 1 or 0))
            go.set(url, "morph_scale", vmath.vector4(mo.scale[1], mo.scale[2], 0, 0))
        end
    end
    -- a mesh is also found by its Three.js name, when no other mesh has it
    M.alias = {}
    local seen = {}
    for i, mesh in ipairs(scene.meshes) do
        local mo = mesh.morph
        if mo and mo.name and mo.name ~= mo.node and not seen[mo.node] then
            seen[mo.node] = true
            M.alias[mo.name] = M.alias[mo.name] == nil and mo.node or false
        end
    end
    for _, m in pairs(M.meshes) do send(m) end
end

local function mesh_or_error(id)
    local m = M.meshes[id] or (M.alias and M.alias[id] and M.meshes[M.alias[id]])
    if not m then
        local ids = {}
        for k in pairs(M.meshes) do ids[#ids + 1] = k end
        table.sort(ids)
        error("no mesh with morph targets '" .. tostring(id) .. "' (meshes: " .. table.concat(ids, ", ") .. ")")
    end
    return m
end

local function index_of(m, target)
    local k = type(target) == "number" and target + 1 or m.names[target]
    if not k or k < 1 or k > m.targets then error("no morph target '" .. tostring(target) .. "'") end
    return k
end

--- Set one weight: target is a name (morphTargetDictionary) or a 0-based index, as in Three.js.
function M.set(id, target, weight)
    local m = mesh_or_error(id)
    m.weights[index_of(m, target)] = weight
    send(m)
end

function M.get(id, target)
    local m = mesh_or_error(id)
    return m.weights[index_of(m, target)]
end

--- All weights at once (animation tracks), 1-based array.
function M.set_all(id, weights)   -- id: the mesh's node id (animation tracks)
    local m = M.meshes[id]
    if not m then return end
    for k = 1, m.targets do m.weights[k] = weights[k] or 0 end
    send(m)
end

function M.snapshot()
    local out = {}
    for id, m in pairs(M.meshes) do
        local w = {}
        for k = 1, m.targets do w[k] = math.floor(m.weights[k] * 1000 + 0.5) / 1000 end
        out[id] = w
    end
    return out
end

function M.reset()
    for _, m in pairs(M.meshes) do
        for k = 1, m.targets do m.weights[k] = m.initial[k] end
        send(m)
    end
end

return M
