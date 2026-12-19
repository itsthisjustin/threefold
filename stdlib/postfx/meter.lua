-- Keep adaptation on the GPU. Read last frame's meter, write the other pixel.
local color=graphics.BUFFER_TYPE_COLOR0_BIT
local function pixel(name)
 return render.render_target(name,{[color]={format=graphics.TEXTURE_FORMAT_RGBA,
  width=1,height=1,flags=render.TEXTURE_BIT,min_filter=graphics.TEXTURE_FILTER_NEAREST,
  mag_filter=graphics.TEXTURE_FILTER_NEAREST}})
end
-- Reproject current camera-space points into the last exposed pose.
-- Each row stores the previous basis in the current frame and the
-- translation along that basis. Never smear a cut or resume from pause.
local function track(self, optics, sensor)
 local c=self.fx.constants
 local previous=self.exposurePose
 self.exposurePose=nil
 c.shutterPath=vmath.vector4(0)
 if optics.x==0 or sensor.w<=0 or sensor.y<=0 then return end
 local forward=vmath.normalize(self.target-self.eye)
 local up=math.abs(forward.y)>.999 and vmath.vector3(0,0,-1) or vmath.vector3(0,1,0)
 local right=vmath.normalize(vmath.cross(forward,up))
 up=vmath.cross(right,forward)
 self.exposurePose={eye=self.eye,right=right,up=up,forward=forward,roll=optics.y,fov=self.fov}
 if not previous or math.abs(previous.fov-self.fov)>.001 then return end
 local delta=self.eye-previous.eye
 if vmath.length(delta)>.7 or vmath.dot(forward,previous.forward)<.7 then return end
 local function row(axis)
  return vmath.vector4(vmath.dot(axis,right),vmath.dot(axis,up),vmath.dot(axis,forward),vmath.dot(axis,delta))
 end
 c.prevRight=row(previous.right)
 c.prevUp=row(previous.up)
 c.prevForward=row(previous.forward)
 c.shutterPath=vmath.vector4(math.min(1,sensor.w/sensor.y),optics.y-previous.roll,0,0)
end
return function(self)
 local f=self.fx
 local optics=self.optics or vmath.vector4(0)
 local sensor=self.sensor or vmath.vector4(0)
 f.constants.optics=optics
 track(self,optics,sensor)
 if optics.x==0 then
  self.meterReady=false
  -- The finish program still declares this sampler in bypass mode.
  render.enable_texture("meter_tex",f.scene,color)
  return
 end
 if not self.previousMeter then
  self.previousMeter=pixel("meter_a")
  self.nextMeter=pixel("meter_b")
 end
 sensor.z=self.meterReady and 0 or 1
 f.constants.sensor=sensor
 render.disable_state(graphics.STATE_DEPTH_TEST)
 render.disable_state(graphics.STATE_CULL_FACE)
 render.disable_state(graphics.STATE_BLEND)
 render.set_render_target(self.nextMeter)
 render.set_viewport(0,0,1,1)
 render.enable_material("bodycam_meter")
 render.enable_texture("scene_tex",f.scene,color)
 render.enable_texture("meter_tex",self.previousMeter,color)
 render.draw(f.screen,{constants=f.constants})
 render.disable_material()
 render.disable_texture("scene_tex")
 render.disable_texture("meter_tex")
 self.previousMeter,self.nextMeter=self.nextMeter,self.previousMeter
 self.meterReady=true
 render.set_render_target(render.RENDER_TARGET_DEFAULT)
 render.enable_texture("meter_tex",self.previousMeter,color)
end
