-- Native scene presentation shared by the preview and standalone Lua hosts.
local scene = require("main.generated.scene")
local state = require("threefold.runtime.state")
local lights = require("threefold.runtime.lights")
local probes = require("threefold.runtime.probes")
local instances = require("threefold.runtime.instances")
local function v4(t, w) return vmath.vector4(t[1], t[2], t[3], w or t[4] or 0) end

local function mesh_urls()
    local out = {}
    for _, m in ipairs(scene.meshes) do out[#out + 1] = msg.url(nil, m.go, m.component or "mesh") end
    return out
end

-- Both the scene host and a custom TypeScript main use the same sun,
-- local lights and probes. Initialize their GPU resources once.
local function init_lighting()
    local L = scene.lighting
    if L.shadows then
        msg.post("@render:", "threefold_shadow", {
            center = vmath.vector3(unpack(L.shadows.center)), radius = L.shadows.radius,
            dir = vmath.vector3(unpack(L.sun_dir)),
        })
    end
    lights.init(scene)
    probes.init(scene)
end

local function apply_mesh(url, mat, L)
    go.set(url, "base_color", v4(mat.base_color, mat.alpha or 1))
    go.set(url, "emissive", v4(mat.emissive, 0))
    go.set(url, "params", vmath.vector4(mat.roughness, mat.metallic, L.fog_density or 0, (L.fog_density or 0) > 0 and 1 or 0))
    go.set(url, "fog_color", v4(L.background, 1))
    local tp = mat.tex_params or { 0, 1, 0, 0 }
    go.set(url, "tex_params", vmath.vector4(tp[1], tp[2], tp[3], tp[4]))
    local tp2 = mat.tex_params2 or { 0, 0, 0, 0 }
    go.set(url, "tex_params2", vmath.vector4(tp2[1], tp2[2], tp2[3], tp2[4]))
    local tp3 = mat.tex_params3 or { 0, 0, 0, 0 }
    go.set(url, "tex_params3", vmath.vector4(tp3[1], tp3[2], tp3[3], tp3[4]))
    go.set(url, "light_dir", v4(L.sun_dir, L.sun_intensity))
    go.set(url, "light_color", v4(L.sun_color, 1))
    go.set(url, "ambient", v4(L.ambient_color, L.ambient_intensity))
end

local function apply_materials(self)
    instances.init()
    local L = scene.lighting
    if scene.instances and #scene.instances > 0 then
        msg.post("@render:", "threefold_instance_lighting", {
            light_dir = v4(L.sun_dir, L.sun_intensity),
            light_color = v4(L.sun_color, 1),
            ambient = v4(L.ambient_color, L.ambient_intensity),
            fog = v4(L.background, L.fog_density or 0),
        })
    end
    for i, m in ipairs(scene.meshes) do
        apply_mesh(self.urls[i], m.material, L)
    end
end

-- Points, Lines, Sprites (threefold_unlit material)
local function apply_unlit()
    local L = scene.lighting
    for _, u in ipairs(scene.unlit or {}) do
        local url = msg.url(nil, u.go, u.component)
        go.set(url, "base_color", v4(u.base_color, u.alpha or 1))
        go.set(url, "unlit_params", vmath.vector4(u.params[1], u.params[2], u.params[3], u.params[4]))
        go.set(url, "unlit_tex", vmath.vector4(u.tex[1], u.tex[2], u.tex[3], u.tex[4]))
        go.set(url, "params", vmath.vector4(0, 0, L.fog_density or 0, (L.fog_density or 0) > 0 and 1 or 0))
        go.set(url, "fog_color", v4(L.background, 1))
    end
end

local function send_camera(self, eye, target, fov, cam)
    cam = cam or {}
    state.listener = { eye = eye, target = target }   -- the audio listener is the camera
    msg.post("@render:", "threefold_camera", {
        eye = eye, target = target, fov = fov or math.rad(self.fov_default or 50),
        near = cam.near or self.near or .05, far = cam.far or self.far or 200, ortho = cam.ortho, viewmodel = self.viewmodel_shown,
        clear_color = v4(scene.lighting.background, 1), exposure = cam.exposure,
    })
end

-- The camera this frame: an inspection camera (a view, automation), else the
-- player's eye. Viewmodels are held by the player: they sit at the player's
-- eye and are drawn while the player's camera is the one in use; an
-- inspection camera shows them (at itself) only when it asks (viewmodel: true).
local function current_camera(self)
    local cam = state.camera_override or state.camera or state.default_camera
    if cam then return cam.eye, cam.target, cam.fov, cam end
    if state.player then
        local p = state.player
        return p.eye, p.eye + p.dir, math.rad(scene.player.fov or 70), nil
    end
end

local function camera_rotation(eye, target)
    -- Three.js camera space: -Z forward, +Y up, +X right
    local f = vmath.normalize(target - eye)
    local up = math.abs(f.y) > 0.999 and vmath.vector3(0, 0, -1) or vmath.vector3(0, 1, 0)
    local r = vmath.normalize(vmath.cross(f, up))
    return vmath.quat_basis(r, vmath.cross(r, f), -f)
end

local function place_viewmodels(self, eye, target, cam)
    local vms = scene.viewmodels
    if not vms or #vms == 0 or not eye then self.viewmodel_shown = nil; return end
    local held_by_player = state.player and not (cam and cam.viewmodel)
    local e, t = eye, target
    if held_by_player and cam then
        local p = state.player
        e, t = p.eye, p.eye + p.dir
    end
    local rot = camera_rotation(e, t)
    for _, vm in ipairs(vms) do
        go.set_position(e, vm.go)
        go.set_rotation(rot, vm.go)
    end
    -- drawn with the player's camera, or with an inspection camera that asks for it
    local show = (cam == nil and state.player ~= nil) or (cam ~= nil and cam.viewmodel == true)
    self.viewmodel_shown = show and { fov = vms[1].fov and math.rad(vms[1].fov) or nil, near = vms[1].near } or nil
end

local function apply_spotlight(self, F)
    if F then
        local pos, dir = F.position, vmath.normalize(F.direction)
        local shadow = F.shadow and (F.range or 12) > 0.05
        if shadow then
            msg.post("@render:", "threefold_beam", {eye=pos,dir=dir,fov=math.rad((F.angle or 22)*2),range=F.range or 12})
        elseif self.beam_shadow then msg.post("@render:", "threefold_beam", {off=true}) end
        self.beam_shadow = shadow
        -- These values are identical for every lit draw. Keep the beam
        -- shadow independent so a shadowless light still illuminates.
        msg.post("@render:", "threefold_spotlight", {
            pos = vmath.vector4(pos.x, pos.y, pos.z, F.range or 12),
            dir = vmath.vector4(dir.x, dir.y, dir.z, math.cos(math.rad(F.angle or 22))),
            color = v4(F.color or { 1, 0.95, 0.85 }, F.intensity or 40),
            params = vmath.vector4(math.cos(math.rad((F.angle or 22) * (1 - (F.penumbra or 0.35)))), shadow and 1 or 0, F.softRadius or 0, F.bounce or 0),
        })
        self.spot_was_on = true
    elseif self.spot_was_on then
        msg.post("@render:", "threefold_spotlight", { off = true })
        if self.beam_shadow then msg.post("@render:", "threefold_beam", {off=true}) end
        self.beam_shadow = false
        self.spot_was_on = false
    end
end

return {
    init_lighting = init_lighting,
    camera_rotation = camera_rotation,
    mesh_urls = mesh_urls,
    apply_materials = apply_materials,
    apply_mesh = apply_mesh,
    apply_unlit = apply_unlit,
    send_camera = send_camera,
    current_camera = current_camera,
    place_viewmodels = place_viewmodels,
    apply_spotlight = apply_spotlight,
    present = function(self)
        if not self.urls then
            self.urls = mesh_urls()
            apply_materials(self)
            apply_unlit()
            init_lighting()
            self.threefold_auto_lighting = true
        end
        -- Custom hosts that provide their own URLs also schedule light updates.
        if self.threefold_auto_lighting then lights.update() end
        local cam = state.camera
        if cam then
            send_camera(self, cam.eye, cam.target, cam.fov, cam)
        else
            local v = scene.views[scene.default_view]
            if v then
                send_camera(self, vmath.vector3(unpack(v.eye)), vmath.vector3(unpack(v.target)), math.rad(v.fov or 50), v)
            end
        end
        apply_spotlight(self, state.spotlight)
    end,
}
