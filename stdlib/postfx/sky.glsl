// Directional sky. Only the far plane runs the noise octaves.
float skyHash(vec2 p) {
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
 q+=dot(q,q.yzx+19.19);
 return fract((q.x+q.y)*q.z);
}
float valueAt(vec2 p) {
 vec2 i=floor(p), f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(mix(skyHash(i),skyHash(i+vec2(1,0)),f.x),
            mix(skyHash(i+vec2(0,1)),skyHash(i+1.),f.x),f.y);
}
vec3 atmosphere(vec2 screen) {
 vec3 fwd=normalize(horizon.xyz);
 vec3 right=normalize(cross(fwd,vec3(0,1,0)));
 vec2 s=(screen*2.-1.)*vec2(frame.w,1.)*frame.z;
 vec3 ray=normalize(fwd+right*s.x+cross(right,fwd)*s.y);
 float up=max(0.,ray.y);
 vec2 p=ray.xz*1.6/(up+.08)+clock_fx.x*vec2(.0038,.0016);
 float vapor=0.;
 float w=.52;
 for(int j=0;j<5;j++){
  vapor+=valueAt(p)*w;
  p=mat2(1.62,1.23,-1.23,1.62)*p+18.5;
  w*=.5;
 }
 float cloud=smoothstep(.46,.74,vapor)*smoothstep(0.,.12,up);
 float sun=max(0.,dot(ray,normalize(vec3(-8.,4.4,3.))));
 vec3 day=mix(vec3(.94,.86,.72),vec3(.23,.48,.72),pow(up,.44));
 day=mix(day,vec3(1.,.963,.86),cloud*.92);
 day+=vec3(1.,.8,.48)*(.38*pow(sun,18.)+pow(sun,420.));
 vec3 evening=mix(vec3(1.,.652,.389),vec3(.196,.292,.488),pow(up,.58));
 evening=mix(evening,vec3(.89,.682,.544),cloud*.78);
 evening+=vec3(1.,.6,.214)*(.46*pow(sun,9.)+pow(sun,300.));
 day=mix(day,evening,weather.x);
 day=mix(day,mix(vec3(.685,.725,.744),vec3(.282,.346,.437),up)+cloud*.13,weather.y);
 vec3 night=mix(vec3(.19,.255,.32),vec3(.032,.062,.14),pow(up,.47));
 night+=cloud*vec3(.055,.08,.11);
 float moon=length(ray-normalize(vec3(.87,.31,-.27)));
 float disk=1.-smoothstep(.037,.039,moon);
 night+=vec3(.62,.72,.89)*(disk*(.76+.32*valueAt(ray.xy*117.))+.35*exp(-moon*11.))*(1.-cloud*.68);
 vec3 sky=mix(night,day,smoothstep(.27,.5,horizon.w));
 return sky*sky;
}

// Approximate the illuminated air at the ray's closest approach to a lamp axis.
// Stop at the scene depth so walls and the van occlude the light.
float shaft(vec3 ray, float endAt, vec3 source, float spread) {
 vec3 delta=source-viewer.xyz;
 float t=dot(delta.xz,ray.xz)/max(dot(ray.xz,ray.xz),.001);
 vec3 d=delta-ray*t;
 float width=.12+max(d.y,0.)*spread;
 float haze=exp(-2.*dot(d.xz,d.xz)/(width*width));
 haze*=smoothstep(-.06,.22,d.y)*(1.-smoothstep(.25,source.y,d.y));
 haze*=smoothstep(0.,width,t)*smoothstep(-width,width,endAt-t);
 float lampT=dot(delta,ray);
 vec3 bulb=delta-ray*lampT;
 float glow=exp(-dot(bulb,bulb)*10.)*smoothstep(.0,.3,lampT)*smoothstep(-.18,.2,endAt-lampT);
 return haze*.05+glow*.16;
}
vec3 mist(vec2 screen,float z) {
 vec3 f=normalize(horizon.xyz);
 vec3 r=normalize(cross(f,vec3(0,1,0)));
 vec2 s=(screen*2.-1.)*vec2(frame.w,1.)*frame.z;
 vec3 ray=normalize(f+r*s.x+cross(r,f)*s.y);
 float farT=z/max(.01,dot(ray,f));
 vec3 air=vec3(0.);
 if(horizon.w<.27 && viewer.y>-.5) {
  float amber=0.;
  if(viewer.x<35.)
   for(int i=0;i<3;i++) amber+=shaft(ray,farT,vec3(-16.6+12.*float(i),5.52,2.42),.44);
  if(viewer.x>5.) {
   // Walk the columns of the east road. Select only those the current ray
   // can reach to keep the other side of a wall completely dark.
   for(int i=0;i<5;i++) {
    float x=i==4?80.6:32.3+12.*float(i);
    if(abs(viewer.x-x)<min(32.,farT+2.)){
     amber+=shaft(ray,farT,vec3(x,5.205,2.2),.39);
     amber+=shaft(ray,farT,vec3(x,5.205,-2.2),.39);
    }
   }
  }
  float patrol=viewer.w > -100. && viewer.z > -16. ? shaft(ray,farT,vec3(viewer.w,2.74,0.),.68) : 0.;
  air+=vec3(1.,.66,.36)*amber+vec3(1.,.84,.62)*patrol*1.6;
 }
 // Integrate single scattering from the rim up to the closest visible
 // surface. Concentrate samples by the head where the cone grows fastest.
 if(lantern.w>0. && z>.38){
  vec3 delta=lantern.xyz-viewer.xyz;
  float rim=dot(delta,f);
  vec2 mount=vec2(dot(delta,r),dot(delta,cross(r,f)));
  float amount=0.;
  float limit=min(6.,max(0.,z-rim));
  for(int j=0;j<8;j++) {
   float t=(float(j)+.5)*.125;
   float h=t*t*limit;
   vec2 fromAxis=s*(h+rim)-mount;
   float radius=.045+h*lantern.w;
   float power=dot(fromAxis,fromAxis)/(radius*radius);
   amount+=exp2(-4.*power)*(2.*t*limit*.125)/(1.+h*h*.62);
  }
  air+=vec3(1.,.75,.4)*amount*(horizon.w<.27?.033:.008);
 }
 return air;
}

// Depth-bounded layers of drops. Project onto two vertical world planes,
// using the dominant axis of the ray so the streaks stay vertical in a turn.
float drops(vec3 p, float size, float drift, float seconds) {
 vec2 q=vec2((p.x+p.y*.147)*size,p.y*.85+seconds*drift);
 vec2 cell=floor(q);
 float phase=skyHash(cell);
 vec2 d=fract(q)-vec2(.08+phase*.84,.16+.68*skyHash(cell+8.2));
 vec2 r=d/vec2(.021,.106);
 return max(0.,1.-dot(r,r))*smoothstep(.5,.806,phase);
}
vec3 storm(vec2 xy,float z,vec3 color) {
 float time=clock_fx.x;
 if(weather.z>.001 && z>.2){
  vec3 fwd=normalize(horizon.xyz);
  vec3 right=normalize(cross(fwd,vec3(0,1,0)));
  vec2 s=(xy*2.-1.)*vec2(frame.w,1.)*frame.z;
  vec3 delta=fwd+right*s.x+cross(right,fwd)*s.y;
  float strands=0.;
  for(int i=0;i<4;i++){
   float t=1.32+float(i*i)*.61;
   vec3 p=viewer.xyz+delta*t;
   float rainMask=smoothstep(t*.8,t,z)*smoothstep(.0,.16,p.y);
   float amount=drops(p+float(i)*8.323,4.7,5.9,time);
   float across=drops(p.zyx-float(i)*7.131,5.43,6.2,time);
   strands+=rainMask*mix(amount,across,smoothstep(.14,.78,abs(normalize(delta).x)));
  }
  color+=vec3(.128,.155,.185)*weather.z*strands;
 }
 if(weather.w>.5){
  // Monochrome gain with a shoulder. It remains possible to read bright
  // labels under a desk lamp without burning out the full image.
  float luminance=dot(color,vec3(.213,.715,.072));
  float amplified=1.-exp(-4.3*pow(max(luminance,0.),.73));
  color=mix(color,vec3(.36,.99,.692)*amplified,.87);
 }
 if(clock_fx.y>0.) {
  float edge=smoothstep(.13,.45,length(xy-.5));
  float pulse=clock_fx.z>0.?sin(time*1.78)*.15+.85:1.;
  float fade=edge*pulse*clock_fx.y;
  color=color*(1.-fade*.39)+vec3(.055,.024,.002)*fade;
 }
 return color;
}
