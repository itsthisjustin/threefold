// When a near-native sample lands on a stair step, the area resolve can
// contain just one side. Look for a joint depth break on *two* adjacent
// edges. A straight silhouette, an isolated wire or a patch of texture
// leaves the footprint alone. Return the share to borrow from W,E,S,N.
vec4 cornerCoverage(ivec2 tc, ivec2 size, vec2 span, float z) {
    float footprint = span.x * span.y;
    if (footprint >= 2.5) return vec4(0.);
    float center = texelFetch(depth_tex,tc,0).r;
    vec4 d = vec4(texelFetch(depth_tex,max(tc-ivec2(1,0),ivec2(0)),0).r,
                  texelFetch(depth_tex,min(tc+ivec2(1,0),size-1),0).r,
                  texelFetch(depth_tex,max(tc-ivec2(0,1),ivec2(0)),0).r,
                  texelFetch(depth_tex,min(tc+ivec2(0,1),size-1),0).r);
    // Difference in reciprocal depth, relative to the centre.
    vec4 delta = (d-center)*((lens.y-lens.x)*z/(lens.x*lens.y));
    vec4 edge = smoothstep(.035,.095,abs(delta));
    vec4 side = edge * (1.-edge.yxwz);
    vec2 axes = vec2(dot(sign(delta.xy),side.xy),dot(sign(delta.zw),side.zw));
    float corner = max(0.,axes.x*axes.y);
    return side * (.16*corner*(1.-smoothstep(1.,2.5,footprint)));
}

// Integrate the output pixel's footprint over the source grid. For scales
// up to 2x, even a fractional offset overlaps at most three texels per axis.
// Evaluate derivatives before any depth or sky branches. A warped sensor
// magnifies the centre of the frame and compresses its corners.
vec4 resolveScene(vec2 p, inout float z, out float sky) {
    ivec2 size = textureSize(scene_tex, 0);
    vec2 coord = p * vec2(size);
    vec2 span = clamp(vec2(length(dFdx(coord)), length(dFdy(coord))), 1., 2.);
    vec2 left = coord - .5 * span;
    vec2 right = coord + .5 * span;
    ivec2 origin = ivec2(floor(coord));
    vec4 borrow = cornerCoverage(clamp(origin,ivec2(0),size-1),size,span,z);
    vec2 middle = min(right,vec2(origin)+1.)-max(left,vec2(origin));
    borrow *= middle.x*middle.y;
    vec4 sum = vec4(0.);
    float weight = 0.;
#ifdef THREEFOLD_RESOLVE_SKY
    float nearest = 1.;
    float horizonDepth = (lens.y - lens.x/.99) / (lens.y - lens.x);
#endif
    for (int y=-1; y<=1; y++) for (int x=-1; x<=1; x++) {
        ivec2 cell = origin + ivec2(x,y);
        vec2 lo = vec2(cell);
        vec2 overlap = max(vec2(0.), min(right,lo+1.) - max(left,lo));
        float w = overlap.x * overlap.y;
        if (y==0) w += x<0 ? borrow.x : x>0 ? borrow.y : -dot(borrow,vec4(1.));
        else if (x==0) w += y<0 ? borrow.z : borrow.w;
        if (w <= 0.) continue;
        ivec2 tc = clamp(cell, ivec2(0), size-1);
#ifdef THREEFOLD_RESOLVE_SKY
        float d = texelFetch(depth_tex,tc,0).r;
        if (d > horizonDepth) continue;
        nearest = min(nearest,d);
#endif
        vec4 s = texelFetch(scene_tex,tc,0);
        // The camera pass works in approximate linear light (rgb squared).
        sum += vec4(s.rgb*s.rgb,s.a)*w;
        weight += w;
    }
    sky = 0.;
#ifdef THREEFOLD_RESOLVE_SKY
    // Include the procedural sky in the coverage of fine silhouettes. The
    // clear colour is never part of that average, even at tree and wire edges.
    sky = clamp(1. - weight/(span.x*span.y),0.,1.);
    if (sky < .0001) sky = 0.;
    if (z > lens.y*.99 && weight > 0.)
        z = lens.x*lens.y / (lens.y - (lens.y-lens.x)*nearest);
#endif
    sum /= max(weight,.00001);
    return vec4(sqrt(sum.rgb),sum.a);
}
