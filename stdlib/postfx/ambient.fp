#version 140
#include "/stdlib/postfx/lens.glsl"
in highp vec2 uv;
out vec4 frag;
vec3 pointAt(vec2 p) {
    return vec3((2.0*p-1.0)*frame.z*vec2(frame.w,1.0),1.0)*depthAt(p);
}
vec3 tangent(vec2 origin, vec3 center, vec2 axis) {
    vec3 a = pointAt(origin+axis) - center, b = center - pointAt(origin-axis);
    return abs(a.z)<abs(b.z) ? a : b;
}
void main() {
    // Half-resolution fragments lie on full-resolution texel boundaries.
    // Anchor every offset to the same depth sample before estimating slopes.
    vec2 origin = (floor(uv/frame.xy + 0.001) + 0.5) * frame.xy;
    vec3 p = pointAt(origin);
    float horizonFade = 1.0-smoothstep(lens.z*1.15,lens.z*1.65,p.z);
    if (horizonFade<0.001 || p.z >= lens.y*0.997 || look.y <= 0.0) {
        frag = vec4(1.0);
        return;
    }
    vec3 tx = tangent(origin,p,vec2(frame.x,0.0));
    vec3 ty = tangent(origin,p,vec2(0.0,frame.y));
    vec3 normal = cross(ty,tx);
    normal *= inversesqrt(max(dot(normal,normal),1e-24));
    float pixel = 2.0*frame.z*frame.y*p.z;
    float radius = min(look.x,pixel*56.0);
    float seed = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float angle = 6.283185*seed;
    vec2 axis = vec2(cos(angle),sin(angle));
    float occ = 0.0;
    // Low-discrepancy spiral. Reject unrelated surfaces by world distance.
    for (int i=0;i<16;i++) {
        float f = (float(i)+0.5)/16.0;
        vec2 dp = axis*max(1.5, (0.28*f+0.72*f*f)*radius/pixel);
        vec3 delta = pointAt(origin+round(dp)*frame.xy)-p;
        float r2 = max(dot(delta,delta),1e-10);
        float horizon = max(0.0,(dot(delta,normal)-0.17*pixel)*inversesqrt(r2)-0.055);
        occ += horizon * max(0.0,1.0-r2/(radius*radius));
        axis = mat2(-.73737,.67549,-.67549,-.73737)*axis;
    }
    frag = vec4(vec3(max(.38,1.0-horizonFade*occ*(look.y/16.0))),1.0);
}
