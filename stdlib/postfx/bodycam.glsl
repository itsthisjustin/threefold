// optics: active, harness roll (radians), shutter travel in screen UV.
// Apply the same inverse lens to the scene, depth, AO, sky, fog and glow.
uniform sampler2D meter_tex;
vec2 lensUV(vec2 screen) {
    vec2 p=(screen-.5)*vec2(frame.w,1.);
    float r2=4.*dot(p,p)/(frame.w*frame.w+1.);
    float cs=cos(optics.y), sn=sin(optics.y);
    p=mat2(cs,sn,-sn,cs)*p;
    return .5+p*(1.+.28*r2)/(1.31*vec2(frame.w,1.));
}
vec3 shutter(vec2 p, float z, vec3 rgb) {
    vec2 axis=(p-.5)*vec2(frame.w,1.);
    float r2=4.*dot(axis,axis)/(frame.w*frame.w+1.);
    if (BODYCAM_FRINGE > 0.) {
        vec2 fringe=(p-.5)*r2*.004*BODYCAM_FRINGE;
        rgb.r=texture(scene_tex,p+fringe).r;
        rgb.b=texture(scene_tex,p-fringe).b;
    }
    vec2 motion=optics.zw*(.22+r2);
    if (shutterPath.x>0.) {
        vec2 scale=2.*frame.z*vec2(frame.w,1.);
        vec4 view=vec4((p-.5)*scale*z,z,1.);
        vec3 old=vec3(dot(prevRight,view),dot(prevUp,view),dot(prevForward,view));
        vec2 q=old.xy/max(.01,old.z);
        float c=cos(shutterPath.y), s=sin(shutterPath.y);
        vec2 prior=.5+mat2(c,s,-s,c)*q/scale;
        // Gather in the opposite direction so the trail extends into the past.
        motion=(p-prior)*shutterPath.x;
    }
    // Integrate along the projected path, avoiding foreground silhouettes.
    // Cap extreme turns in screen space and keep small inspection cues sharp.
    float travel=length(motion);
    if (travel>frame.x*.45) {
        motion*=min(1.,.022/travel)*mix(.32,1.,smoothstep(.0,.12,r2));
        vec3 sum=rgb*2.;
        float weight=2.;
        for (int i=1;i<=6;i++) {
            vec2 q=clamp(p+motion*(float(i)/6.),frame.xy,1.-frame.xy);
            float w=1.-smoothstep(.04,.23,abs(depthAt(q)/z-1.));
            sum+=texture(scene_tex,q).rgb*w;
            weight+=w;
        }
        rgb=sum/weight;
    }
    return rgb;
}
vec3 sensorColor(vec3 rgb,vec2 screen) {
    float meter=texture(meter_tex,vec2(.5)).r;
    float gain=mix(.68,1.46,meter);
    vec2 p=2.*screen-1.;
    float r2=dot(p,p);
    float falloff=1.-.22*smoothstep(.18,1.55,r2)-.36*smoothstep(1.16,2.08,r2);
    float light=dot(rgb,vec3(.2126,.7152,.0722));
    // Cool sensor shadows and keep the sodium lamps warm. Preserve night vision.
    if (weather.w<.5) {
        rgb=mix(vec3(light),rgb,.82);
        rgb*=mix(vec3(.90,1.02,1.09),vec3(1.04,1.0,.97),smoothstep(.14,.76,light));
    }
    rgb=(rgb-.24)*1.08+.24;
    rgb*=gain*falloff;
    // Saturate each sensor channel independently.
    rgb=clamp(rgb,0.,1.);
    vec2 cell=floor(gl_FragCoord.xy);
    float tick=mod(floor(sensor.x*30.),256.);
    float grain=skyHash(cell+tick*vec2(7.,13.))+skyHash(cell.yx+tick*vec2(29.,3.)+31.)-1.;
    return clamp(rgb+grain*BODYCAM_GRAIN*(.012+.029*meter*(1.-light)),0.,1.);
}
