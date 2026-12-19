-- threefold.runtime.lights
-- Point and spot lights as a float texture (packages/compiler/lightgrid.mjs):
-- every light's data plus a world-space grid listing the lights that reach
-- each cell. Created once at start; when a script changes a light
-- (threefold/runtime setLight), its colour texel is rewritten and the texture
-- uploaded again. The render script binds it as `light_data` for both passes.
local M = { path = "/threefold_lights.texturec" }

local function floats(s)
    local out = {}
    for v in string.gmatch(s or "", "%S+") do out[#out + 1] = tonumber(v) end
    return out
end

local function params(g)
    return { type = graphics.TEXTURE_TYPE_2D, width = g.width, height = g.height, format = graphics.TEXTURE_FORMAT_RGBA32F }
end

function M.init(scene)
    local g = scene.lighting and scene.lighting.light_grid
    M.grid = g
    if not g then
        msg.post("@render:", "threefold_lights", { off = true })
        return
    end
    M.lights = scene.lighting.point_lights
    M.buf = buffer.create(g.width * g.height, { { name = hash("rgba"), type = buffer.VALUE_TYPE_FLOAT32, count = 4 } })
    M.stream = buffer.get_stream(M.buf, hash("rgba"))
    local st = M.stream
    -- buffer.create does not clear its memory (the HTML5 build hands back old
    -- heap): every texel the shader can read must be written, the cells' moving
    -- halves (z, w) and empty cells included
    for i = 1, g.width * g.height * 4 do st[i] = 0 end
    for i, v in ipairs(floats(g.lights)) do st[i] = v end
    local cells = floats(g.cells)
    local cell_base = g.layout[1]
    for k = 1, #cells, 3 do
        local t = (cell_base + cells[k]) * 4
        st[t + 1] = cells[k + 1]
        st[t + 2] = cells[k + 2]
    end
    local index_base = g.layout[2] * 4
    for j, v in ipairs(floats(g.indices)) do st[index_base + j] = v end
    local ok, err = pcall(function()
        M.texture = resource.create_texture(M.path, params(g), M.buf)
    end)
    if not ok then
        print("THREEFOLD_ERROR light texture: " .. tostring(err))
        msg.post("@render:", "threefold_lights", { off = true })
        return
    end
    -- lights in moving objects (lighting.mjs `moving`): their game object and local placement
    M.static_count = #floats(g.indices)
    M.moving = nil
    for k, p in ipairs(M.lights) do
        if p.moving and p.moving.go then
            M.moving = M.moving or {}
            local o, d = p.moving.offset, p.moving.direction
            local chain = {}
            for i, g in ipairs(p.moving.chain or { p.moving.go }) do chain[i] = go.get_id(g) end
            table.insert(M.moving, { k = k - 1, id = p.id, chain = chain, radius = p.radius or 0,
                offset = vmath.vector3(o[1], o[2], o[3]), dir = d and vmath.vector3(d[1], d[2], d[3]) or nil })
        end
    end
    local info = resource.get_texture_info(M.texture)
    msg.post("@render:", "threefold_lights", {
        handle = info.handle,
        grid_min = vmath.vector4(g.grid_min[1], g.grid_min[2], g.grid_min[3], g.grid_min[4]),
        grid_dims = vmath.vector4(g.grid_dims[1], g.grid_dims[2], g.grid_dims[3], 0),
        layout = vmath.vector4(g.layout[1], g.layout[2], g.layout[3], g.layout[4]),
    })
end

local function grid_cell_range(g, p, r)
    local mn, cell, d = g.grid_min, g.grid_min[4], g.grid_dims
    local lo, hi = {}, {}
    local pc = { p.x, p.y, p.z }
    for a = 1, 3 do
        if r > 0 then
            lo[a] = math.max(0, math.floor((pc[a] - r - mn[a]) / cell))
            hi[a] = math.min(d[a] - 1, math.floor((pc[a] + r - mn[a]) / cell))
        else
            lo[a], hi[a] = 0, d[a] - 1
        end
    end
    return lo, hi
end

-- distance from p to cell (x, y, z)'s box
local function cell_distance(g, p, x, y, z)
    local mn, cell = g.grid_min, g.grid_min[4]
    local function axis(v, i, m) local a = m + i * cell; local b = a + cell; if v < a then return a - v elseif v > b then return v - b end return 0 end
    local dx, dy, dz = axis(p.x, x, mn[1]), axis(p.y, y, mn[2]), axis(p.z, z, mn[3])
    return math.sqrt(dx * dx + dy * dy + dz * dz)
end

--- Lights in moving objects: put their texels where their game object is
--- now, and list them in the cells their range reaches (the z/w half of a
--- cell texel). Called every frame; uploads only when something moved.
function M.update()
    if not M.texture or not M.moving then return end
    local g, st = M.grid, M.stream
    local moved = false
    -- this frame's world transforms, composed from local ones (the engine's
    -- world transforms are last frame's until after update)
    local world = {}
    local function world_of(chain)
        local w
        for _, id in ipairs(chain) do
            local c = world[id]
            if not c then
                local l = vmath.matrix4_compose(go.get_position(id), go.get_rotation(id), go.get_scale(id))
                c = w and w * l or l
                world[id] = c
            end
            w = c
        end
        return w
    end
    for _, m in ipairs(M.moving) do
        local ok, T = pcall(world_of, m.chain)
        if ok and T then
            local p = T * vmath.vector4(m.offset.x, m.offset.y, m.offset.z, 1)
            local pos = vmath.vector3(p.x, p.y, p.z)
            if not m.pos or vmath.length_sqr(pos - m.pos) > 1e-10 or (m.dir and not m.wdir) then
                moved = true
                m.pos = pos
                local t = m.k * 16
                st[t + 1], st[t + 2], st[t + 3] = pos.x, pos.y, pos.z
                if m.dir then
                    local d = T * vmath.vector4(m.dir.x, m.dir.y, m.dir.z, 0)
                    local n = vmath.normalize(vmath.vector3(d.x, d.y, d.z))
                    m.wdir = n
                    st[t + 9], st[t + 10], st[t + 11] = n.x, n.y, n.z
                end
            elseif m.dir then
                local d = T * vmath.vector4(m.dir.x, m.dir.y, m.dir.z, 0)
                local n = vmath.normalize(vmath.vector3(d.x, d.y, d.z))
                if vmath.length_sqr(n - m.wdir) > 1e-10 then
                    moved = true
                    m.wdir = n
                    local t = m.k * 16
                    st[t + 9], st[t + 10], st[t + 11] = n.x, n.y, n.z
                end
            end
        end
    end
    if not moved then return end
    -- clear the cells listed last time, then list every moving light again
    local cell_base, index_base = g.layout[1], g.layout[2] * 4
    local dims = g.grid_dims
    for c in pairs(M.dyn_cells or {}) do local t = (cell_base + c) * 4; st[t + 3], st[t + 4] = 0, 0 end
    local lists = {}
    for _, m in ipairs(M.moving) do
        if m.pos then
            local lo, hi = grid_cell_range(g, m.pos, m.radius)
            for z = lo[3], hi[3] do for y = lo[2], hi[2] do for x = lo[1], hi[1] do
                if m.radius <= 0 or cell_distance(g, m.pos, x, y, z) <= m.radius then
                    local c = x + dims[1] * (y + dims[2] * z)
                    local l = lists[c]
                    if not l then l = {}; lists[c] = l end
                    l[#l + 1] = m.k
                end
            end end end
        end
    end
    local offset = M.static_count
    for c, l in pairs(lists) do
        local t = (cell_base + c) * 4
        st[t + 3], st[t + 4] = offset, #l
        for i, k in ipairs(l) do st[index_base + offset + i] = k end
        offset = offset + #l
    end
    M.dyn_cells = lists
    resource.set_texture(M.texture, params(g), M.buf)
end

--- Every point and spot light by id: intensity, colour and where it is this
--- frame (a moving one where its object has carried it; tours assert `lights`).
function M.snapshot()
    local out = {}
    local now = {}
    for _, m in ipairs(M.moving or {}) do if m.pos then now[m.k + 1] = m end end
    local r = function(v) return math.floor(v * 10000 + 0.5) / 10000 end
    for k, p in ipairs(M.lights or {}) do
        if p.id then
            local m = now[k]
            local pos = m and { r(m.pos.x), r(m.pos.y), r(m.pos.z) } or { r(p.position[1]), r(p.position[2]), r(p.position[3]) }
            local e = { intensity = p.intensity, color = { p.color[1], p.color[2], p.color[3] }, position = pos }
            if m and m.wdir then e.direction = { r(m.wdir.x), r(m.wdir.y), r(m.wdir.z) } end
            out[p.id] = e
        end
    end
    return out
end

--- Rewrite the colour texels of every light (after setLight) and upload.
function M.refresh()
    if not M.texture then return end
    local st = M.stream
    for k, p in ipairs(M.lights) do
        local t = ((k - 1) * 4 + 1) * 4
        st[t + 1], st[t + 2], st[t + 3], st[t + 4] = p.color[1], p.color[2], p.color[3], p.intensity
    end
    resource.set_texture(M.texture, params(M.grid), M.buf)
end

return M
