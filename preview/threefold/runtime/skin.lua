-- threefold.runtime.skin
-- Skinned meshes (Three.js SkinnedMesh): every frame, each bone's skinning
-- matrix = bone world transform x (boneInverse x bindMatrix), written as
-- three rows into the mesh's `bones` shader constant (threefold_skinned.vp).
-- Bone world transforms are composed from the game objects' local transforms
-- (this frame's pose, not the engine's last-frame world transforms).
local M = { skins = {} }

local function from_rows(s)
    local v = {}
    for x in string.gmatch(s, "%S+") do v[#v + 1] = tonumber(x) end
    local m = vmath.matrix4()
    m.m00, m.m01, m.m02, m.m03 = v[1], v[2], v[3], v[4]
    m.m10, m.m11, m.m12, m.m13 = v[5], v[6], v[7], v[8]
    m.m20, m.m21, m.m22, m.m23 = v[9], v[10], v[11], v[12]
    m.m30, m.m31, m.m32, m.m33 = 0, 0, 0, 1
    return m
end

--- scene.skins: { [mesh node] = { bones = { {go, go, ...}, ... }, bind = { rows, ... }, detached } }
--- urls: { [mesh node] = { url, ... } } (the mesh components of that skinned mesh)
function M.init(scene, urls)
    M.skins = {}
    for node, s in pairs(scene.skins or {}) do
        local sk = { urls = urls[node] or {}, bones = {}, bind = {}, detached = s.detached and from_rows(s.detached) or nil }
        for i, chain in ipairs(s.bones) do
            local ids = {}
            for k, g in ipairs(chain) do ids[k] = go.get_id(g) end
            sk.bones[i] = ids
            sk.bind[i] = from_rows(s.bind[i])
        end
        M.skins[#M.skins + 1] = sk
    end
    M.update()
end

function M.update()
    if #M.skins == 0 then return end
    local world = {}
    local function world_of(chain)
        local m
        for _, id in ipairs(chain) do
            local w = world[id]
            if not w then
                local l = vmath.matrix4_compose(go.get_position(id), go.get_rotation(id), go.get_scale(id))
                w = m and m * l or l
                world[id] = w
            end
            m = w
        end
        return m
    end
    for _, sk in ipairs(M.skins) do
        for i, chain in ipairs(sk.bones) do
            local m = world_of(chain) * sk.bind[i]
            if sk.detached then m = sk.detached * m end
            local base = (i - 1) * 3
            local r0 = vmath.vector4(m.m00, m.m01, m.m02, m.m03)
            local r1 = vmath.vector4(m.m10, m.m11, m.m12, m.m13)
            local r2 = vmath.vector4(m.m20, m.m21, m.m22, m.m23)
            for _, url in ipairs(sk.urls) do
                go.set(url, "bones", r0, { index = base + 1 })
                go.set(url, "bones", r1, { index = base + 2 })
                go.set(url, "bones", r2, { index = base + 3 })
            end
        end
    end
end

return M
