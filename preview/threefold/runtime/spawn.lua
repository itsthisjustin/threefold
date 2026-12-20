-- One factory per authored rigid template. Defold owns the meshes,
-- transforms and physics. Scene scripts address the copies by stable id.
local api = require("threefold.runtime.api")
local state = require("threefold.runtime.state")
local M = {}
local templates, presentation, resetting

function M.init(scene)
    templates = {}
    local by_go = {}
    for id, component in pairs(scene.factories or {}) do
        local original = api.registry[id]
        local t = { url = msg.url(nil, "preview", component), original = original,
            meshes = {}, capacity = original.meta.spawnable.capacity, count = 0 }
        templates[id] = t
        by_go[original.meta.go] = t
    end
    if scene.factories then
        presentation = require("threefold.runtime.presentation")
        for _, m in ipairs(scene.meshes) do
            local t = by_go[m.go]
            if t then t.meshes[#t.meshes + 1] = m end
        end
    end
end

local function resolve(ref)
    local obj = type(ref) == "string" and api.registry[ref] or ref
    assert(type(obj) == "table" and not obj.retiring and api.registry[obj.id] == obj, "Expected a live object: " .. tostring(ref))
    return obj
end

local function spawned(ref)
    local obj = resolve(ref)
    assert(obj.template, "Cannot remove or reparent an authored object: " .. obj.id)
    return obj
end

local function parent_for(id, parent)
    if parent == nil then return nil end
    local p = resolve(parent)
    local current = p
    while current do
        assert(current.id ~= id, "Parent cycle for " .. id)
        local s = go.get_scale(current.go)
        assert(math.abs(s.x-1) < 1e-5 and math.abs(s.y-1) < 1e-5 and math.abs(s.z-1) < 1e-5,
            "Spawn parents need unit scale for collision: " .. current.id)
        current = current.meta.parent and api.registry[current.meta.parent]
    end
    return p
end

local function copy(value, seen)
    if type(value) ~= "table" then return value end
    seen = seen or {}
    if seen[value] then return seen[value] end
    local out = {}
    seen[value] = out
    for k, v in pairs(value) do out[k] = copy(v, seen) end
    return out
end

local function create(template, id, opts, source)
    assert(not resetting, "Cannot spawn during reset cleanup")
    local t = assert(templates[template], "Unknown spawnable template: " .. tostring(template))
    assert(type(id) == "string" and id:match("^[%w_%-]+$"), "Invalid spawned object id")
    assert(not api.registry[id], "Duplicate live object id: " .. id)
    assert(t.count < t.capacity, "Spawn capacity reached for " .. template)
    opts = opts or {}
    local parent = parent_for(id, opts.parent or (source and source.meta.parent))
    local pos = opts.position or (source and go.get_position(source.go)) or vmath.vector3()
    local rot = opts.rotation or (source and go.get_rotation(source.go)) or vmath.quat()
    assert(vmath.length(pos) < math.huge and math.abs(vmath.length(rot) - 1) < 1e-4,
        "Expected a finite spawn position and unit quaternion")
    local original = t.original
    local meta = copy(original.meta)
    local props = copy((source or original).props)
    for key, value in pairs(opts.props or {}) do props[key] = copy(value) end
    -- Runtime lifetimes belong to the game. Restore them from its save
    -- data, never by accidentally sharing the template's persistent fields.
    meta.id, meta.parent, meta.props, meta.persistent = id, parent and parent.id, props, nil
    local gid = assert(factory.create(t.url, pos, rot), "Defold could not spawn " .. id)
    meta.go = gid
    if parent then go.set_parent(gid, parent.go, false) end
    for _, m in ipairs(t.meshes) do
        presentation.apply_mesh(msg.url(nil, gid, m.component), m.material, api.scene.lighting)
    end
    local rec = {
        id = id, template = template, go = gid, meta = meta, props = props, state = {},
        base_pos = go.get_position(gid), base_rot = go.get_rotation(gid), base_scale = go.get_scale(gid),
        script = original.script, spawn_meshes = t.meshes, disabled = false, moving = false, blocked = false,
    }
    t.count = t.count + 1
    state.objects[id], api.registry[id], api.host.by_go[gid] = rec, rec, rec
    api.host.ordered = nil
    api.host.call(rec, "init")
    return rec
end

function M.create(template, id, opts)
    return create(template, id, opts)
end

function M.clone(ref, id, opts)
    local obj = resolve(ref)
    return create(obj.template or obj.id, id, opts, obj)
end

function M.reparent(ref, parent, keep_world)
    local obj = spawned(ref)
    local p = parent_for(obj.id, parent)
    if obj.meta.parent == parent then return end
    if keep_world ~= false then
        go.update_world_transform(obj.go)
        if p then go.update_world_transform(p.go) end
    end
    go.set_parent(obj.go, p and p.go, keep_world ~= false)
    obj.meta.parent = parent
end

local function retire(obj)
    local t = templates[obj.template]
    api.host.call(obj, "onDestroy")
    t.count = t.count - 1
    obj.disabled = true
    state.objects[obj.id], api.registry[obj.id], api.host.by_go[obj.go] = nil, nil, nil
    api.host.ordered = nil
    go.delete(obj.go)
end

function M.destroy(ref)
    local root = spawned(ref)
    -- Use the requested hierarchy, including set_parent messages which
    -- Defold may not have processed yet. Delete only owned objects.
    local children = {}
    for _, obj in pairs(api.registry) do
        local parent = obj.template and obj.meta.parent
        if parent then
            children[parent] = children[parent] or {}
            table.insert(children[parent], obj)
        end
    end
    local queue = { root }
    local release = false
    for _, obj in ipairs(queue) do
        assert(not obj.retiring, "Already removing " .. obj.id)
        if api.host.focus == obj then release = true end
        for _, child in ipairs(children[obj.id] or {}) do queue[#queue + 1] = child end
    end
    assert(not (release and api.host.notifying), "Cannot remove the focused object inside onInputFocus")
    for _, obj in ipairs(queue) do obj.retiring = true end
    if release then api.host.capture(nil) end
    for i = #queue, 1, -1 do retire(queue[i]) end
end

function M.reset()
    if not next(templates) then return end
    resetting = true
    local all = api.objects()
    for _, obj in ipairs(all) do
        if obj.template then obj.retiring = true end
    end
    for _, obj in ipairs(all) do
        if obj.template then retire(obj) end
    end
    resetting = false
end

return M
