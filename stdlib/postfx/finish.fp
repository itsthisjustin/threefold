#version 140
#include "/stdlib/postfx/lens.glsl"
in highp vec2 uv;
out vec4 frag;
uniform sampler2D scene_tex;
uniform sampler2D ambient_tex;
uniform sampler2D glow_tex;
float visibility(float z) {
    float shadow=0.0, weight=0.0;
    vec2 aoStep=1.0/vec2(textureSize(ambient_tex,0));
    float scale = max(0.025*look.x, 6.0*z*frame.y*frame.z);
    for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) {
        vec2 dp = vec2(x,y);
        vec2 q = uv+aoStep*dp;
        float w = (1.0 - smoothstep(0.0,scale,abs(depthAt(q)-z))) / (1.0+dot(dp,dp));
        shadow += texture(ambient_tex,q).r*w;
        weight += w;
    }
    return shadow/max(weight,.0001);
}
vec3 bloom() {
    vec3 sum = vec3(0.0);
    for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++) {
        vec2 offset = vec2(x,y);
        sum += texture(glow_tex,uv+offset*frame.xy*6.0).rgb*exp(-.29*dot(offset,offset));
    }
    return sum*.102;
}
vec3 lensColor(float z) {
    vec4 pixel = texture(scene_tex,uv);
    vec3 base = pixel.rgb;
    float defocus = smoothstep(0.14,0.55,abs(1.0-lens.z/z));
#ifdef THREEFOLD_LENS_ALPHA
    defocus *= pixel.a;
#endif
    float r = defocus*lens.w;
    vec3 color = base*base;
    float weight = 1.0;
    if (r>0.18) {
        vec2 axis = vec2(1.0,0.0);
        for(int i=0;i<16;i++){
            axis = mat2(-.73737,.67549,-.67549,-.73737)*axis;
            vec2 q = uv + axis*r*frame.xy*sqrt((float(i)+.5)/16.0);
            float w = 1.0-smoothstep(.06,.20,abs(depthAt(q)/z-1.0));
            vec3 sampleColor = texture(scene_tex,q).rgb;
            color += sampleColor*sampleColor*w;
            weight += w;
        }
    }
    return color/weight;
}
void main() {
    float z = depthAt(uv);
    vec3 c = lensColor(z) * visibility(z);
    c += look.z*bloom()*(1.0-c)*vec3(1.0,.91,.76);
    vec2 edge = uv-.5;
    vec3 graded = c*(1.0-.36*dot(edge,edge));
    graded = graded*(1.72*graded+.52)/(1.62*graded+.60);
    graded = graded*vec3(1.04,1.0,.966)+vec3(.001,.003,.006);
    frag = vec4(sqrt(max(mix(c,graded,look.w),vec3(0.0))),1.0);
}
