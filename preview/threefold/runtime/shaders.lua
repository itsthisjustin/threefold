-- Translated ShaderMaterials (roadmap R1): their uniforms.
--
-- Each uniform is a vec4 (or matrix4) constant tf_u_<name>, packed by the
-- compiler (packages/compiler/glsl.mjs). This module sets the initial values,
-- sets new ones (setUniform), keeps the current value of every uniform of
-- every mesh (for tour asserts: `uniforms: { id: { name: value } }`), and
-- restores the initial values on reset.
local M = {}

local meshes = {}     -- scene.shader_meshes, each with .url and .current[name] = list of packed values
local owners = {}     -- game object path -> object id (scene.objects)

local function copy(list)
    local out = {}
    for i, v in ipairs(list) do
        local row = {}
        for k, x in ipairs(v) do row[k] = x end
        out[i] = row
    end
    return out
end

-- a value from a script -> the packed number list (4, or 16 column-major for matrices)
local function pack(v, matrix)
    local t = type(v)
    if matrix then
        if t == "table" then return v end
        return { v.c0.x, v.c0.y, v.c0.z, v.c0.w, v.c1.x, v.c1.y, v.c1.z, v.c1.w,
                 v.c2.x, v.c2.y, v.c2.z, v.c2.w, v.c3.x, v.c3.y, v.c3.z, v.c3.w }
    end
    if t == "number" then return { v, 0, 0, 0 } end
    if t == "boolean" then return { v and 1 or 0, 0, 0, 0 } end
    if t == "table" then return { v[1] or 0, v[2] or 0, v[3] or 0, v[4] or 0 } end
    if types.is_vector3(v) then return { v.x, v.y, v.z, 0 } end
    if types.is_vector4(v) or types.is_quat(v) then return { v.x, v.y, v.z, v.w } end
    error("setUniform: unsupported value " .. tostring(v), 3)
end

local function to_engine(p, matrix)
    if matrix then
        local m = vmath.matrix4()
        m.c0 = vmath.vector4(p[1], p[2], p[3], p[4]); m.c1 = vmath.vector4(p[5], p[6], p[7], p[8])
        m.c2 = vmath.vector4(p[9], p[10], p[11], p[12]); m.c3 = vmath.vector4(p[13], p[14], p[15], p[16])
        return m
    end
    return vmath.vector4(p[1], p[2], p[3], p[4])
end

local function apply(m, u, index, packed)
    m.current[u.name][index or 1] = packed
    -- a uniform the GPU's compiler removed (declared, never read) is not a property of the
    -- mesh: Three.js skips it, and so does this
    m.missing = m.missing or {}
    if m.missing[u.constant] then return end
    local ok = pcall(function()
        if index or u.array then go.set(m.url, u.constant, to_engine(packed, u.matrix), { index = index or 1 })
        else go.set(m.url, u.constant, to_engine(packed, u.matrix)) end
    end)
    if not ok then m.missing[u.constant] = true end
end

local function apply_initial(m)
    m.current = {}
    for _, u in ipairs(m.uniforms) do
        m.current[u.name] = {}
        for i, p in ipairs(copy(u.value)) do apply(m, u, u.array and i or nil, p) end
    end
end

function M.init(scene)
    meshes = scene.shader_meshes or {}
    owners = {}
    for id, o in pairs(scene.objects or {}) do if o.go then owners[o.go] = id end end
    for _, m in ipairs(meshes) do
        m.url = msg.url(nil, m.go, m.component)
        apply_initial(m)
    end
end

function M.reset()
    for _, m in ipairs(meshes) do apply_initial(m) end
end

-- setUniform(target, name, value, index?): see threefold.runtime.api
function M.set(go_id, material, name, value, index)
    local n = 0
    for _, m in ipairs(meshes) do
        local mine = go_id and (go.get_id(m.go) == go_id or (m.owner and go.get_id(m.owner) == go_id))
        if mine or (not go_id and m.material == material) then
            for _, u in ipairs(m.uniforms) do
                if u.name == name then
                    if u.array and index then
                        apply(m, u, index + 1, pack(value, u.matrix))
                    elseif u.array and type(value) == "table" and type(value[1]) ~= "number" then
                        for i, v in ipairs(value) do apply(m, u, i, pack(v, u.matrix)) end
                    else
                        apply(m, u, u.array and 1 or nil, pack(value, u.matrix))
                    end
                    n = n + 1
                end
            end
        end
    end
    return n
end

-- a packed value back in Three.js's form: number, boolean, or a list of numbers
local SIZE = { float = 1, int = 1, uint = 1, vec2 = 2, ivec2 = 2, uvec2 = 2, bvec2 = 2, vec3 = 3, ivec3 = 3, uvec3 = 3, bvec3 = 3 }
local function unpack_value(u, p)
    if u.matrix then return p end
    if u.type == "bool" then return p[1] ~= 0 end
    local n = SIZE[u.type] or 4
    if n == 1 then return p[1] end
    local out = {}
    for i = 1, n do out[i] = p[i] end
    return out
end

-- { [object id or material id] = { name = value } }: a mesh reports under the
-- object that owns it (its own game object or the one above it) and under its
-- material; for a material, the first mesh's values
function M.snapshot()
    local out = {}
    for _, m in ipairs(meshes) do
        local vals = {}
        for _, u in ipairs(m.uniforms) do
            local cur = m.current[u.name]
            if u.array then
                local list = {}
                for i, p in ipairs(cur) do list[i] = unpack_value(u, p) end
                vals[u.name] = list
            else
                vals[u.name] = unpack_value(u, cur[1])
            end
        end
        local owner = owners[m.owner or m.go] or owners[m.go]
        if owner and not out[owner] then out[owner] = vals end
        if not out[m.material] then out[m.material] = vals end
    end
    return out
end

return M
