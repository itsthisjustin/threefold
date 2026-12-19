// Optional world-space displacement for foliage batches. Use exactly the
// same vertex function in the camera, flashlight and shadow passes.
// wind.xy = peak deflection in metres, z = seconds, w = root height.
vec3 wind_offset(vec3 p, vec4 wind) {
    if (wind.x == 0.0 && wind.y == 0.0) return vec3(0.0);
    float h = max(0.0, p.y - wind.w);
    float weight = 0.28*smoothstep(0.0,0.44,h) + 0.72*smoothstep(1.0,7.0,h);
    float phase = dot(p.xz,vec2(0.67,0.41)) - wind.z*1.7;
    float gust = sin(phase)*0.62 + sin(phase*0.37+wind.z*2.1)*0.38;
    float flutter = sin(dot(p,vec3(4.1,2.6,1.9)) + wind.z*4.8)*0.085;
    return vec3(wind.x, 0.0, wind.y) * weight * (gust + flutter);
}
