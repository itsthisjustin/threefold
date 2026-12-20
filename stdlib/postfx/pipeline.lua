-- Capture a perspective scene, then composite it before the game's GUI pass.
local fx = {}
local color, depth = graphics.BUFFER_TYPE_COLOR0_BIT, graphics.BUFFER_TYPE_DEPTH_BIT
local function attachment(format, filter)
    return {
        format=format, width=16, height=16,
        min_filter=filter, mag_filter=filter,
        u_wrap=graphics.TEXTURE_WRAP_CLAMP_TO_EDGE, v_wrap=graphics.TEXTURE_WRAP_CLAMP_TO_EDGE,
        flags=render.TEXTURE_BIT,
    }
end
function fx.new(options)
    options = options or {}
    local c = attachment(graphics.TEXTURE_FORMAT_RGBA, graphics.TEXTURE_FILTER_LINEAR)
    local d = attachment(graphics.TEXTURE_FORMAT_DEPTH, graphics.TEXTURE_FILTER_NEAREST)
    return {
        options=options,
        scene=render.render_target("fx_scene",{[color]=c,[depth]=d}),
        ambient=options.ao~=0 and render.render_target("fx_ambient",{[color]=c}),
        glow=options.bloom~=0 and render.render_target("fx_glow",{[color]=c}),
        constants=render.constant_buffer(),
        screen=render.predicate({"postfx"}),
    }
end
function fx.begin(f,w,h)
    local scale = f.options.scale or 1
    -- Limit the extra pixels spent on supersampling as the window grows.
    -- Never reduce a native or high-DPI framebuffer below its own size.
    local limit = f.options.supersampleLimit
    if limit and scale>1 and w*h>0 then
        scale = math.min(scale,math.max(1,math.sqrt(limit/(w*h))))
    end
    local x,y = math.max(1,math.floor(w*scale)),math.max(1,math.floor(h*scale))
    -- AO can use fewer fragments while sampling the full scene depth buffer.
    local a = math.max(.5,math.min(1,f.options.ambient_scale or 1))
    local ax,ay = math.max(1,math.floor(x*a)),math.max(1,math.floor(y*a))
    if x~=f.x or y~=f.y or ax~=f.ax or ay~=f.ay then
        f.ax,f.ay=ax,ay
        f.x,f.y=x,y
        f.gx,f.gy=math.max(1,math.floor(x/4)),math.max(1,math.floor(y/4))
        render.set_render_target_size(f.scene,x,y)
        if f.ambient then render.set_render_target_size(f.ambient,ax,ay) end
        if f.glow then render.set_render_target_size(f.glow,f.gx,f.gy) end
    end
    render.set_render_target(f.scene)
    render.set_viewport(0,0,x,y)
end
function fx.finish(f,near,far,fov,focus,light_data)
    local c,o=f.constants,f.options
    c.frame=vmath.vector4(1/f.x,1/f.y,math.tan(fov*.5),f.x/f.y)
    c.lens=vmath.vector4(near,far,focus,(o.blur or 6)*f.y/720)
    c.look=vmath.vector4(math.max(.001,o.radius or .55),o.ao or 2.0,o.bloom or .22,o.grade or 1)
    render.disable_state(graphics.STATE_DEPTH_TEST)
    render.disable_state(graphics.STATE_CULL_FACE)
    render.disable_state(graphics.STATE_BLEND)
    render.set_depth_mask(false)
    if f.ambient then
        render.set_render_target(f.ambient)
        render.set_viewport(0,0,f.ax,f.ay)
        render.enable_material("postfx_ambient")
        render.enable_texture("depth_tex",f.scene,depth)
        render.draw(f.screen,{constants=c})
        render.disable_material()
    end
    if f.glow then
        render.set_render_target(f.glow)
        render.set_viewport(0,0,f.gx,f.gy)
        render.enable_material("postfx_glow")
        render.enable_texture("scene_tex",f.scene,color)
        render.draw(f.screen,{constants=c})
        render.disable_material()
    end
    render.set_render_target(render.RENDER_TARGET_DEFAULT)
    render.set_viewport(0,0,render.get_window_width(),render.get_window_height())
    render.enable_texture("depth_tex",f.scene,depth)
    render.enable_texture("scene_tex",f.scene,color)
    if f.ambient then render.enable_texture("ambient_tex",f.ambient,color) end
    if f.glow then render.enable_texture("glow_tex",f.glow,color) end
    if light_data then render.enable_texture("light_data",light_data) end
    render.draw(f.screen,{constants=c})
    if light_data then render.disable_texture("light_data") end
    if f.ambient then render.disable_texture("ambient_tex") end
    if f.glow then render.disable_texture("glow_tex") end
    render.disable_texture("scene_tex")
    render.disable_texture("depth_tex")
end
return fx
