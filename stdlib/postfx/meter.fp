#version 140
uniform sampler2D scene_tex;
uniform sampler2D meter_tex;
uniform fs_uniforms { highp vec4 sensor; };
out vec4 frag;
void main() {
    // One fragment for the entire frame. Meter the middle of the image,
    // letting a bright window pull gain down faster than a shadow raises it.
    float light = 0.0, weights = 0.0;
    for (int y=-3; y<=3; ++y) for (int x=-5; x<=5; ++x) {
        vec3 rgb = textureLod(scene_tex,vec2(.5)+vec2(x,y)*vec2(.067,.094),0.).rgb;
        float w = 1. / (1.+.08*float(x*x+y*y));
        light += w*dot(rgb,vec3(.2126,.7152,.0722));
        weights += w;
    }
    float target = 1.-smoothstep(.10,.57,light/weights);
    // Fast iris response and slower correction create a brief overshoot
    // when leaving a dark room. Reset both on entry, hold both on pause.
    vec3 previous = texture(meter_tex,vec2(.5)).rgb;
    if (sensor.y<=0. && sensor.z<.5) { frag=vec4(previous,1.); return; }
    float rate = target<previous.g ? 10. : 4.8;
    float fast = mix(previous.g,target,1.-exp(-sensor.y*rate));
    float slow = mix(previous.b,target,1.-exp(-sensor.y*rate*.32));
    if (sensor.z>.5) { fast=target; slow=target; }
    frag = vec4(clamp(fast+.48*(fast-slow),0.,1.),fast,slow,1.);
}
