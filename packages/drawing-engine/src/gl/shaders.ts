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
uniform int tip;
uniform vec2 grainOrigin;
uniform vec2 size;
uniform float scale;
out vec4 outPixel;
// Paper grain uses board coordinates. Adjacent tiles and the live preview
// sample the same cells, including when the board crosses the origin.
float grain(vec2 xy){
  vec3 v=fract(xy.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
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
  if(tip==1){
    coverage*=1.-smoothstep(0.,max(.85,r),x);
  }else if(tip==2){
    vec2 xy=mod(grainOrigin+vec2(gl_FragCoord.x,size.y-gl_FragCoord.y)/scale,512.);
    float fleck=grain(floor(xy*2.));
    float tooth=grain(floor(xy));
    float density=mix(.59,.12+.66*fleck+.28*tooth,smoothstep(.35,2.,scale));
    coverage*=density*(1.-.72*smoothstep(.55,1.,x/max(.5,r)));
  }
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
uniform float opacity;
uniform float fill;
uniform int kind;
out vec4 outPixel;
float segment(vec2 p,vec2 a,vec2 b){
 vec2 v=b-a;
 return length(p-a-v*clamp(dot(p-a,v)/max(dot(v,v),.0001),0.,1.));
}
void main(){
 vec2 halfSize=max(.001*vec2(1.),rect.zw*.5);
 vec2 p=gl_FragCoord.xy-rect.xy-halfSize;
 vec2 q=abs(p);
 float edge;
 if(kind==2){
    vec2 u=q/halfSize;
    float len=length(u);
    edge=len<.0001?-min(halfSize.x,halfSize.y):(len-1.)*len/length(u/halfSize);
 }else if(kind==3){
    vec2 a=vec2(0.,halfSize.y),b=vec2(halfSize.x,-halfSize.y);
    float d=min(segment(vec2(q.x,p.y),a,b),segment(vec2(q.x,p.y),b,vec2(0.,b.y)));
    edge=2.*q.x/halfSize.x+p.y/halfSize.y<=1.?-d:d;
 }else if(kind==4){
    float d=segment(q,vec2(0.,halfSize.y),vec2(halfSize.x,0.));
    edge=dot(q/halfSize,vec2(1.))<=1.?-d:d;
 }else{
    float radius=min(thickness,min(halfSize.x,halfSize.y));
    vec2 delta=q-halfSize+radius;
    edge=length(max(delta,0.))+min(0.,max(delta.x,delta.y))-radius;
 }
 // Combine outline and fill in one pass so translucent edges never double up.
 float outer=clamp(.5-edge,0.,1.);
 float inner=clamp(.5-edge-thickness,0.,1.);
 float alpha=opacity*(outer-(1.-fill)*inner);
 outPixel=vec4(colour*alpha,alpha);
}`
