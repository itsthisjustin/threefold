#version 140
in highp vec2 uv;
out vec4 frag;
uniform sampler2D scene_tex;
uniform fs_uniforms { highp vec4 frame; };
void main() {
    vec3 glow = vec3(0.0);
    for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) {
        vec3 c = texture(scene_tex, uv+vec2(x,y)*frame.xy*2.0).rgb;
        float l = dot(c,vec3(.26,.65,.09));
        glow += c*c*smoothstep(.64,.96,l);
    }
    frag = vec4(glow/9.0,1.0);
}
