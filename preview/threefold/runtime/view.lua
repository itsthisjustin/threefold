-- Frame state shared by scene scripts and independent lifecycle components.
local state = require("threefold.runtime.state")
local M = {present = require("threefold.runtime.presentation").present}
local instances = require("threefold.runtime.instances")
M.getInstanceCount = instances.getInstanceCount
M.getInstance = instances.getInstance
M.setInstanceTransform = instances.setInstanceTransform
M.setInstanceColor = instances.setInstanceColor
M.setInstanceVisible = instances.setInstanceVisible
M.acquireInstance = instances.acquireInstance
M.updateInstance = instances.updateInstance
M.releaseInstance = instances.releaseInstance

function M.setCamera(camera)
    if camera then
        assert(vmath.length_sqr(camera.target - camera.eye) > 0, "Camera needs a distinct target")
        assert(not camera.fov or camera.fov > 0 and camera.fov < math.pi, "Invalid vertical field of view")
        assert(not camera.ortho or camera.ortho > 0, "Invalid orthographic span")
        assert((camera.near or .05) > 0 and (camera.far or 200) > (camera.near or .05), "Invalid clipping planes")
        assert((camera.exposure or 1) >= 0, "Invalid exposure")
    end
    state.camera = camera
end

function M.setSpotlight(light)
    if light then
        assert(vmath.length_sqr(light.direction) > 0, "Spotlight needs a direction")
        assert((light.range or 12) > .05 and (light.intensity or 40) >= 0, "Invalid spotlight range or intensity")
        assert((light.angle or 22) > 0 and (light.angle or 22) < 90, "Invalid spotlight angle")
        local penumbra = light.penumbra or .35
        assert(penumbra >= 0 and penumbra <= 1 and (light.softRadius or 0) >= 0, "Invalid spotlight softness")
        local bounce = light.bounce or 0
        assert(bounce == 0 or light.shadow and bounce > 0 and bounce <= 1, "Bounce requires shadows and a gain in [0,1]")
    end
    state.spotlight = light
end
return M
