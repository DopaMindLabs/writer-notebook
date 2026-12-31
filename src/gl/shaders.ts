// Physical pixel space throughout. A single instanced draw expands cubics
// into variable-width capsules. Magnification changes the sampling density.
export const strokeVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 first;
layout(location=1) in vec4 last;
layout(location=2) in vec4 widths;
layout(location=3) in float steps;
uniform vec2 size;
uniform float scale;
flat out vec2 a;
flat out vec2 b;
flat out vec2 radii;

vec3 bezier(float t) {
  float s=1.-t;
  vec4 w=vec4(s*s*s,3.*s*s*t,3.*s*t*t,t*t*t);
  vec2 p=w.x*first.xy+w.y*first.zw+w.z*last.xy+w.w*last.zw;
  return vec3(p.x*scale,size.y-p.y*scale,dot(w,widths)*scale);
}
void main() {
  int k=gl_VertexID/6;
  int i=gl_VertexID%6;
  if (float(k)>=steps) {gl_Position=vec4(2.,2.,0.,1.);return;}
  vec3 p=bezier(float(k)/steps);
  vec3 q=bezier(float(k+1)/steps);
  a=p.xy;
  b=q.xy;
  radii=vec2(p.z,q.z);
  float len=length(b-a);
  vec2 tangent=len>0.0001?(b-a)/len:vec2(1.,0.);
  vec2 normal=vec2(-tangent.y,tangent.x);
  bool end=i==1||i==3||i==5;
  bool top=i==2||i==4||i==5;
  vec2 v=(end?b:a)+(max(p.z,q.z)+1.)*((end?tangent:-tangent)+(top?normal:-normal));
  gl_Position=vec4(2.*v/size-1.,0.,1.);
}`

export const strokeFragment = `#version 300 es
precision highp float;
flat in vec2 a;
flat in vec2 b;
flat in vec2 radii;
out vec4 outPixel;
void main(){
  vec2 d=b-a;
  vec2 p=gl_FragCoord.xy-a;
  float len=length(d);
  float dr=radii.y-radii.x;
  float t=step(radii.x,radii.y);
  if(len>abs(dr)+.0001){
    vec2 v=d/len;
    float normal=abs(p.x*v.y-p.y*v.x);
    t=clamp((dot(p,v)+normal*dr*inversesqrt(len*len-dr*dr))/len,0.,1.);
  }
  float r=mix(radii.x,radii.y,t);
  float x=length(p-t*d);
  // Integrate both edges of a hairline when zoomed far out.
  float coverage=clamp(r+.5-x,0.,1.)-clamp(.5-r-x,0.,1.);
  outPixel=vec4(coverage);
}`

export const triangle = `#version 300 es
void main(){
 gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
}`

// The coverage buffer uses MAX. Composite once so a highlighter crossing
// itself stays translucent, but separate strokes still layer in order.
export const apply = `#version 300 es
precision highp float;
uniform highp sampler2D mask;
uniform vec4 ink;
out vec4 outPixel;
void main(){
 float a=texelFetch(mask,ivec2(gl_FragCoord.xy),0).r*ink.a;
 outPixel=vec4(ink.rgb*a,a);
}`

export const paper = `#version 300 es
precision highp float;
uniform vec2 size;
uniform vec2 origin;
uniform float spacing;
uniform float dpr;
uniform int style;
out vec4 outPixel;
void main(){
 vec2 xy=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y);
 vec2 d=abs(mod(xy-origin+.5*spacing,spacing)-.5*spacing);
 float dist=style==1?length(d):style==2?d.y:min(d.x,d.y);
 float r=style==1?max(.95,.83*dpr):max(.46,.35*dpr);
 float alpha=style==0?0.:clamp(r+.5-dist,0.,1.)*(style==1?.36:.19);
 vec3 colour=mix(vec3(250.,249.,246.),vec3(111.,119.,116.),alpha)/255.;
 outPixel=vec4(colour,1.);
}`

// Tiles use bottom-up GL textures, imported images and glyphs are top-down.
export const image = `#version 300 es
precision highp float;
uniform highp sampler2D picture;
uniform vec4 rect;
out vec4 outPixel;
void main(){
 vec2 uv=(gl_FragCoord.xy-rect.xy)/rect.zw;
 outPixel=texture(picture,uv);
}`

export const object = `#version 300 es
precision highp float;
uniform vec4 rect;
uniform vec3 colour;
uniform float thickness;
uniform int kind;
out vec4 outPixel;
void main(){
 vec2 p=gl_FragCoord.xy-rect.xy;
 vec2 halfSize=rect.zw*.5;
 vec2 q=abs(p-halfSize);
 float r=thickness*.5;
 float d;
 if(kind==2){
    vec2 axes=max(halfSize-r,vec2(.01));
    vec2 u=q/axes;
    d=abs(length(u)-1.)*length(axes*normalize(u+vec2(.0001)))-r;
 }else{
    vec2 delta=q-halfSize+2.*r;
    float boxDist=length(max(delta,0.))+min(0.,max(delta.x,delta.y))-r;
    d=kind==0?boxDist-r:abs(boxDist)-r;
 }
 float alpha=clamp(.5-d,0.,1.);
 outPixel=vec4(colour*alpha,alpha);
}`
