-- Native scene presentation shared by the preview and standalone Lua hosts.
local scene = require("main.generated.scene")
local api = require("threefold.runtime.api")
local state = require("threefold.runtime.state")
local function v4(t, w) return vmath.vector4(t[1], t[2], t[3], w or t[4] or 0) end

local function mesh_urls()
    local out = {}
    for _, m in ipairs(scene.meshes) do out[#out + 1] = msg.url(nil, m.go, m.component or "mesh") end
    return out
end

local function set_all(self, name, value)
    for _, url in ipairs(self.urls) do go.set(url, name, value) end
end


local function apply_materials(self)
    local L = scene.lighting
    for i, m in ipairs(scene.meshes) do
        local url = self.urls[i]
        local mat = m.material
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
        eye = eye, target = target, fov = fov or math.rad(self.fov_default),
        near = cam.near or self.near, far = cam.far or self.far, ortho = cam.ortho, viewmodel = self.viewmodel_shown,
        clear_color = v4(scene.lighting.background, 1),
    })
    if not self.last_eye or vmath.length_sqr(self.last_eye - eye) > 1e-10 then
        set_all(self, "camera_pos", vmath.vector4(eye.x, eye.y, eye.z, 0))
        self.last_eye = eye
    end
end

-- The camera this frame: an inspection camera (a view, automation), else the
-- player's eye. Viewmodels are held by the player: they sit at the player's
-- eye and are drawn while the player's camera is the one in use; an
-- inspection camera shows them (at itself) only when it asks (viewmodel: true).
local function current_camera(self)
    local cam = state.camera_override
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

local function update_flashlight(self)
    local F = scene.lighting.flashlight
    if F and F.light then
        -- the flashlight is a light of the scene (a beam in a viewmodel): switch it
        local want = state.flashlight and true or false
        if self.flash_light_on ~= want then
            local ok, L = pcall(api.getLight, F.light)
            if not ok then
                if not self.flash_light_warned then print("THREEFOLD flashlight: " .. tostring(L)); self.flash_light_warned = true end
                return
            end
            self.flash_light_full = self.flash_light_full or L.intensity
            api.setLight(F.light, want and self.flash_light_full or 0)
            self.flash_light_on = want
        end
        return
    end
    local on = F and state.flashlight and state.player and not state.camera_override
    if on then
        local p = state.player
        local pos, dir = nil, p.dir
        if F.mount == "chest" then
            -- Fixed to the sternum, even when looking steeply down. The torso
            -- tracks less pitch than the head. Roll never moves the origin.
            pos = p.eye - vmath.vector3(0, 0.30, 0)
            dir = vmath.normalize(vmath.vector3(dir.x, dir.y * 0.82 + 0.03, dir.z))
        elseif F.emitter then
            pos = p.eye + vmath.rotate(camera_rotation(p.eye, p.eye + p.dir), F.emitter)
        else
            local right = vmath.vector3(math.cos(p.yaw), 0, -math.sin(p.yaw))
            pos = p.eye + right * 0.18 - vmath.vector3(0, 0.12, 0)
        end
        local shadow = F.shadow and (F.range or 12) > 0.05
        if shadow then
            msg.post("@render:", "threefold_beam", {eye=pos,dir=dir,fov=math.rad((F.angle or 22)*2),range=F.range or 12})
        elseif self.beam_shadow then msg.post("@render:", "threefold_beam", {off=true}) end
        self.beam_shadow = shadow
        set_all(self, "spot_pos", vmath.vector4(pos.x, pos.y, pos.z, F.range or 12))
        set_all(self, "spot_dir", vmath.vector4(dir.x, dir.y, dir.z, math.cos(math.rad(F.angle or 22))))
        set_all(self, "spot_color", v4(F.color or { 1, 0.95, 0.85 }, F.intensity or 40))
        set_all(self, "spot_params", vmath.vector4(math.cos(math.rad((F.angle or 22) * (1 - (F.penumbra or 0.35)))), shadow and 1 or 0, F.soft_radius or 0, F.bounce or 0))
        self.flash_was_on = true
    elseif self.flash_was_on then
        set_all(self, "spot_pos", vmath.vector4(0, 0, 0, 0))
        if self.beam_shadow then msg.post("@render:", "threefold_beam", {off=true}) end
        self.beam_shadow = false
        self.flash_was_on = false
    end
end

return {
    mesh_urls = mesh_urls,
    apply_materials = apply_materials,
    apply_unlit = apply_unlit,
    send_camera = send_camera,
    current_camera = current_camera,
    place_viewmodels = place_viewmodels,
    update_flashlight = update_flashlight,
}
