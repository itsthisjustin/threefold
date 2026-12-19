-- threefold.runtime.probes
-- Light probes (THREE.LightProbe, LightProbeGrid) as a float texture
-- (packages/compiler/lighting.mjs buildProbeData): the summed global
-- coefficients, a header per grid and every grid probe's nine coefficients.
-- Static: created once at start. The render script binds it as `probe_data`.
local M = { path = "/threefold_probes.texturec" }

function M.init(scene)
    local p = scene.lighting and scene.lighting.probes
    if not p then
        msg.post("@render:", "threefold_probes", { off = true })
        return
    end
    local n = p.width * p.height
    local buf = buffer.create(n, { { name = hash("rgba"), type = buffer.VALUE_TYPE_FLOAT32, count = 4 } })
    local st = buffer.get_stream(buf, hash("rgba"))
    -- buffer.create does not clear its memory (the HTML5 build hands back old heap)
    for i = 1, n * 4 do st[i] = 0 end
    local i = 0
    for v in string.gmatch(p.data, "%S+") do i = i + 1; st[i] = tonumber(v) end
    local ok, err = pcall(function()
        M.texture = resource.create_texture(M.path, { type = graphics.TEXTURE_TYPE_2D, width = p.width, height = p.height, format = graphics.TEXTURE_FORMAT_RGBA32F }, buf)
    end)
    if not ok then
        print("THREEFOLD_ERROR probe texture: " .. tostring(err))
        msg.post("@render:", "threefold_probes", { off = true })
        return
    end
    local info = resource.get_texture_info(M.texture)
    msg.post("@render:", "threefold_probes", { handle = info.handle, layout = vmath.vector4(p.layout[1], p.layout[2], p.layout[3], p.layout[4]) })
end

return M
