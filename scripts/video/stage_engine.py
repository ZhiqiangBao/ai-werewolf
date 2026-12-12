"""Procedural meshes and offscreen lighting for the animated council."""
from functools import lru_cache
from math import cos, sin, pi, tan, radians
import numpy as np
import moderngl as gl
from stage_sculpt import meshes

TAU = 2 * pi
I = np.eye(4)
V = np.array


def T(x=0, y=0, z=0):
    m = I.copy()
    m[:3, 3] = (x, y, z)
    return m


def X(a):
    c, s = cos(a), sin(a)
    return V([[1., 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1]])


def Y(a):
    c, s = cos(a), sin(a)
    return V([[c, 0, s, 0], [0, 1., 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]])


def Z(a):
    c, s = cos(a), sin(a)
    return V([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1., 0], [0, 0, 0, 1]])


def unit(v):
    return v / max(1.e-7, np.linalg.norm(v))


def smooth(x):
    x = max(0, min(1, x))
    return x * x * (3 - 2*x)


def between(a, b):
    """A unit spindle's Y axis runs from -1 to 1."""
    y = (b-a) * .5
    x = unit(V((y[1], -y[0], 0.))) if abs(y[0])+abs(y[1]) > 1.e-6 else V((1., 0, 0))
    z = unit(V((-x[1]*y[2], x[0]*y[2], x[0]*y[1]-x[1]*y[0])))
    m = I.copy()
    m[:3, :3] = (x, y, z)
    m[:3, :3] = m[:3, :3].T
    m[:3, 3] = (a+b)*.5
    return m


def look(eye, aim, roll=0):
    z = unit(eye-aim)
    x = unit(V([z[2], 0., -z[0]]))
    m = I.copy()
    m[:3, :3] = (x, np.cross(z, x), z)
    return Z(roll) @ m @ T(*-eye)


def perspective(fov, ratio):
    f = 1/tan(radians(fov)/2)
    return V([[f/ratio, 0, 0, 0], [0, f, 0, 0], [0, 0, -1.002002, -.16016016], [0, 0, -1., 0]])


def lathe(profile, n):
    coords, indices = [], []
    for j, (radius, y) in enumerate(profile):
        x0, y0 = profile[max(0, j-1)]
        x1, y1 = profile[min(len(profile)-1, j+1)]
        nx, ny = unit(V([y1-y0, x0-x1]))
        for i in range(n):
            c, s = cos(i*TAU/n), sin(i*TAU/n)
            coords.append([radius*c, y, radius*s, nx*c, ny, nx*s])
            if j:
                a, b = (j-1)*n+i, (j-1)*n+(i+1)%n
                indices.extend((a, a+n, b, b, a+n, b+n))
    return coords, indices


def geometry():
    for key, n, m in [('ball', 20, 14), ('bead', 10, 7), ('face', 48, 32)]:
        yield key, lathe([(sin(pi*j/m), -cos(pi*j/m)) for j in range(m+1)], n)
    for name, r, n in [('rod', 1, 16), ('disc', 1, 48), ('cuff', .53, 20), ('spire', .04, 12), ('pillar', 1, 8)]:
        yield name, lathe([(0, -1), (.95, -1), (.99, -.98), (1, -.92), (r, .92),
                           (r*.99, .98), (r*.95, 1), (0, 1)], n)
    for name, minor in [('ring', .045), ('thin', .014), ('hoop', .12)]:
        yield name, lathe([(1+minor*cos(i*TAU/9), minor*sin(i*TAU/9)) for i in range(10)], 44)
    pts, idx = [], []
    for k in range(3):
        for direction in (-1, 1):
            normal = [0, 0, 0]
            normal[k] = direction
            n = len(pts)
            for a, b in [(-1,-1), (-1,1), (1,1), (1,-1)]:
                p = normal.copy()
                p[(k+1)%3], p[(k+2)%3] = a, b
                pts.append(p+normal)
            idx.extend([n, n+1, n+2, n, n+2, n+3])
    yield 'box', (pts, idx)
    yield from meshes()


@lru_cache(maxsize=256)
def rgb(color):
    return tuple(v/255 for v in bytes.fromhex(color))


VERT = """
#version 330
in vec3 pos, norm;
in vec4 r0, r1, r2, paint, anim;
in vec2 uv;
out vec4 act;
out vec2 st;
uniform mat4 camera;
out vec3 P, N, local;
out vec4 shade;
void main(){
    vec4 p=vec4(pos,1.);
    st=uv;
    act=anim;
    if(paint.w < -9.5){
        float move=anim.x*(1.-smoothstep(-1.,-.47,pos.y));
        p.y-=.047*move;
        p.z-=.012*move;
    }
    if(paint.w==-5.){
        float q=max(p.z-.119,0.);
        float curl=anim.x*(1.-smoothstep(.08,.13,abs(pos.x)));
        p.y+=curl*4.9*q*q;
        p.z-=curl*4.5*q*q;
    }
    P=vec3(dot(r0,p),dot(r1,p),dot(r2,p));
    mat3 m=transpose(mat3(r0.xyz,r1.xyz,r2.xyz));
    N=normalize(m * (norm / max(vec3(1.e-12),vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])))));
    gl_Position=camera*vec4(P,1.);
    local=pos;
    shade=paint;
}
"""
LIGHT = """
#version 330
in vec3 P, N, local;
in vec4 shade, act;
in vec2 st;
uniform vec3 eye, key, pulse, flare;
uniform float night, film, time;
uniform mat4 sun;
uniform sampler2DShadow shadows;
out vec4 color;
float visibility(vec3 p){
    vec3 s=(sun*vec4(p,1.)).xyz*.5+.5;
    if(max(abs(s.x-.5),abs(s.y-.5))>.496) return 1.;
    float v=0.;
    for(int i=0;i<4;i++){
        vec2 q=vec2(float(i%2),float(i/2))-.5;
        v+=texture(shadows,s+vec3(q*.00089,-.00081));
    }
    return v*.25;
}
float ink(float distance,float width){
    float aa=max(.0011,.66*fwidth(distance));
    return 1.-smoothstep(width-aa,width+aa,abs(distance));
}
float spot(vec2 p,vec2 radius){
    vec2 q=p/radius;
    return exp(-dot(q,q));
}
vec3 portrait(vec2 p,vec3 color,vec3 illumination,float index){
    // In surface coordinates so contour lines follow yaw, nod, and the animated jaw.
    float woman=mod(index,2.);
    float young=1.-step(5.8,index)*(1.-woman);
    float side=sign(p.x);
    vec2 q=vec2(abs(p.x),p.y);
    float jaw=act.x, openEye=1.-act.y, mood=act.w;
    float whiteHair=step(.1,1.-min(abs(index-4.),abs(index-8.)));
    vec3 charcoal=mix(vec3(.022,.009,.022),vec3(.17,.106,.11),whiteHair);
    vec3 line=vec3(.023,.005,.014);
    vec3 blush=vec3(.94,.168,.144);
    vec3 light=mix(vec3(.92,.852,.861),illumination,.61);
    vec3 cream=vec3(1.1,1.,.88);
    color=mix(color,blush*light,.29*spot(q-vec2(.544,-.283),vec2(.22,.125)));
    color=mix(color,vec3(.76,.21,.158)*light,.33*spot(q-vec2(0.,-.346),vec2(.134,.092)));
    color=mix(color,cream*light,.61*spot(q-vec2(.02,-.274),vec2(.036,.021)));
    color=mix(color,vec3(.49,.113,.08)*light,.43*spot(q-vec2(.063,-.365),vec2(.034,.014)));
    color*=1.-.123*spot(q-vec2(.005,-.688),vec2(.131,.029));
    // Leaf-shaped eyes. Keep the gaze independent of eyelid motion.
    float x=(q.x-.396)/(.258+.007*woman);
    float y=q.y+.076-.028*x-.014*mood*x;
    float arch=pow(max(0.,1.-x*x),.774);
    float upper=(.076+.045*woman+.019*young-.013*mood)*arch*openEye-.037*(1.-openEye)*arch;
    float lower=upper-(.144+.069*woman+.034*young-.017*mood)*arch*openEye;
    float span=1.-smoothstep(.977,1.031,abs(x));
    float aa=max(.0016,.75*fwidth(y));
    float sclera=smoothstep(-aa,aa,min(upper-y,y-lower))*span;
    float lid=upper-y;
    color=mix(color,vec3(.53,.131,.124)*light,(.21+.21*woman)*spot(vec2(x-.32,y-upper-.006),vec2(.84,.065)));
    color=mix(color,vec3(.5,.117,.074)*light,.48*ink(y-upper-.043,.0047)*span*arch);
    color=mix(color,line,.73*ink(y-lower,.004+.006*smoothstep(.14,1.,x))*span);
    color=mix(color,cream*light,.64*ink(y-lower+.019,.006)*arch*span);
    float rad=.108+.019*woman+.008*young;
    vec2 eyePt=vec2((q.x-.39-.057*side*act.z)/rad,(q.y+.07)/rad*.91);
    float r=length(eyePt);
    vec3 iris=vec3(.653,.213,.04);
    if(index<.5 || abs(index-4.)<.1) iris=vec3(.066,.418,.469);
    if(abs(index-2.)<.1 || abs(index-7.)<.1) iris=vec3(.746,.151,.058);
    if(abs(index-5.)<.1) iris=vec3(.42,.171,.778);
    float angle=atan(eyePt.y,eyePt.x);
    iris*=.92+.12*cos(28.*angle+3.*r);
    iris*=.054+1.32*smoothstep(-.25,.94,-eyePt.y);
    iris+=vec3(1.,.693,.453)*ink(r-.734,.034)*max(0.,-eyePt.y);
    iris=mix(iris,line,smoothstep(.759,.981,r));
    iris=mix(iris,vec3(.018,.001,.012),1.-smoothstep(.389,.525,r));
    iris+=vec3(.17,.103,.133)*spot(eyePt-vec2(.32,.29),vec2(.336,.24));
    vec3 white=vec3(1.19,1.133,1.104)*(1.-.265*abs(x));
    vec3 eyeCol=mix(iris,white,smoothstep(.952,1.03,r))*(.48+.52*smoothstep(.012,.071,lid));
    eyeCol+=2.33*ink(length(eyePt-vec2(-.414*side,.318)),.161);
    eyeCol+=1.63*ink(length(eyePt-vec2(.34*side,-.46)),.063);
    color=mix(color,eyeCol*light,sclera);
    float tip=1.-smoothstep(.969,1.345,x);
    float lashY=upper+.092*max(0.,x-.969);
    float lashWidth=(.0077+.007*woman+.008*smoothstep(-.42,.93,x))*(.579+.421*arch);
    color=mix(color,line,ink(y-lashY-.007,lashWidth)*tip*smoothstep(-1.056,-.794,x));
    color=mix(color,line,ink(y-upper-.012-.183*(x-.83),.006)*woman*smoothstep(.82,.92,x)*tip);
    // Tilt and taper the brows with the speaker's attitude.
    float bx=(q.x-.386)/.33;
    float by=.146+.034*woman+.033*(1.-openEye)+.052*(1.-bx*bx)+(.098*mood+.016)*bx;
    float browWeight=(.017+.009*(1.-woman)+.005*(1.-young))*(1.-.6*bx)*pow(max(.0,1.-bx*bx),.49);
    color=mix(color,charcoal,ink(q.y-by,browWeight)*(1.-smoothstep(.943,1.,abs(bx))));
    if(index==5.) color=mix(color,vec3(.71,.029,.09),ink(q.x+.36*abs(q.y-.269),.028));
    // Articulation with moving mouth corners, teeth, tongue and lower-lip highlight.
    float smile=fract(-shade.w+.00001)*4.;
    float lipx=p.x/(.174+.054*smile-.031*jaw);
    float bend=.051*(smile-.27)*lipx*lipx+.025*smile*lipx;
    float lipy=p.y+.568-bend+.014*jaw;
    float extent=pow(max(.0,1.-lipx*lipx),.736);
    float vermilion=(.18+.46*woman)*spot(vec2(lipx,lipy),vec2(.917,.068));
    color=mix(color,vec3(.977,.089,.106)*light,vermilion);
    float low=-(.01+.073*jaw)*extent;
    float top=(.008+.041*jaw)*extent;
    float gap=smoothstep(-aa,aa,min(top-lipy,lipy-low))*(1.-smoothstep(.93,1.013,abs(lipx)));
    vec3 inside=mix(vec3(.712,.081,.115),vec3(.143,.009,.024),smoothstep(-.072*jaw,-.021*jaw+.001,lipy));
    inside=mix(inside,cream,.94*step(.15,jaw)*smoothstep(top-.026*jaw,top-.014*jaw+.001,lipy));
    color=mix(color,inside*light,gap);
    color=mix(color,vec3(.203,.009,.028)*light,ink(lipy-top,.0068)*smoothstep(.0,.18,extent));
    color+=vec3(.371,.252,.222)*spot(vec2(lipx+.19,lipy-low+.023),vec2(.237,.008));
    return color;
}
void main(){
    vec3 n=normalize(N), v=normalize(eye-P);
    float kind=shade.w;
    vec3 base=pow(shade.rgb,vec3(2.05));
    float d=length(eye-P);
    vec3 haze=mix(vec3(.15,.17,.21),vec3(.035,.065,.122),night);
    float fog=(1.-exp(-max(0.,d-5.)*.048))*.65;
    if(kind>3.5){color=vec4(mix(base*(kind-3.),haze,fog*.4),1.);return;}
    float ndl=dot(n,key), ndv=clamp(dot(n,v),0.,1.);
    float edge=pow(1.-ndv,3.);
    vec3 halfV=normalize(v+key);
    float spec=max(0.,dot(n,halfV)), lit=visibility(P+.009*n);
    float metal=1.-step(.1,abs(kind-1.));
    float hair=max(1.-step(.1,abs(kind+1.)),1.-step(.1,abs(kind+3.)));
    float skin=max(1.-step(.1,abs(kind+2.)),1.-step(-9.5,kind));
    float fabric=1.-step(.1,abs(kind-3.));
    if(kind==2.){
        float wave=sin(58.*P.z+4.*sin(P.x*1.1)+.7*sin(27.*P.z));
        base*=.93+.07*wave+.05*cos(P.z*194.+wave*4.);
    }
    if(fabric>.5){
        vec2 q=vec2(atan(local.x,local.z)*7.,local.y*9.);
        float thread=abs(cos(q.x)+cos(q.y));
        base*=.95+.19*smoothstep(1.76,2.,thread);
    }
    if(kind==-2.){
        vec2 delta=(vec2(abs(local.x),local.y)-vec2(.57,-.28))*vec2(5.2,7.);
        base=mix(base,vec3(1.,.21,.17),.45*exp(-dot(delta,delta))*step(0.,local.z));
    }
    vec3 skylight=mix(vec3(.51,.50,.61),vec3(.21,.26,.48),night);
    skylight*=.79+.27*n.y;
    vec3 keyCol=mix(vec3(1.1,.81,.58),vec3(.43,.57,.96),night);
    vec3 warm=vec3(1.,.43,.17);
    vec3 rim=mix(vec3(.8,.56,.25),vec3(.24,.55,1.),night);
    vec3 illum=skylight+keyCol*(.14+.86*lit)*smoothstep(-.27,1.,ndl);
    illum+=warm*(.13+.34*night)*max(0.,dot(n,normalize(vec3(-P.x,.4-P.y,-P.z))));
    vec3 p=pulse-P;
    float mag=dot(p,p);
    illum+=flare*(.26+.74*max(dot(normalize(p),n),0.))/(.28+mag);
    vec3 col=base*illum;
    if(kind< -9.5){
        vec3 softLight=.58*illum+.42*(skylight+keyCol*(.23+.67*smoothstep(-.3,.102,ndl))+.096);
        col=base*softLight+vec3(.071,.025,.025);
        if(local.z>.303) col=portrait(st,col,softLight,floor(-kind)-10.);
    }
    col+=.57*warm*pow(max(0.,dot(n,normalize(vec3(-key.x,.48,-key.z)))),3.)*(.17+.35*edge);
    col+=(.015+metal*.8+hair*.026)*pow(spec,18.+metal*64.)*keyCol*lit;
    col+=edge*mix(rim,warm,.37+.3*n.x)*(.083+.057*hair+.45*metal+.051*film);
    if(metal>.5){
        vec3 r=reflect(-v,n);
        col+=base*(.14+1.35*pow(max(0.,cos(8.*r.y+1.3*r.x)),10.));
    }
    if(hair>.5){
        float u=st.x*9.+1.2*sin(st.y*6.);
        float sheen=.56+.21*cos(u*2.2)+.105*cos(5.13*u)+.125*cos(u);
        float glossy=pow(max(0.,1.-abs(dot(n,halfV)-.851)),17.);
        col*=.821+.187*sheen;
        col+=vec3(.082,.065,.096)*glossy*sheen*(.34+.66*lit);
        col+=vec3(.126,.073,.055)*pow(spec,48.)*sheen;
    }
    if(kind==-2. || kind==-5.) col+=vec3(.089,.046,.034)*(1.-.5*night);
    if(kind==-4.){
        float seam=abs(st.x-.762*(st.y-1.154));
        float left=abs(st.x+.762*(st.y-1.154));
        float edgeDist=min(seam,st.y>1.154 && st.x<.0?left:1.);
        vec3 gold=vec3(.966,.537,.138);
        vec2 f=vec2(st.x+st.y,st.y-st.x)*67.;
        float petal=(1.-smoothstep(.12,.33,abs(cos(f.x)+cos(f.y)-1.08)));
        col+=gold*petal*.059;
        if(local.z>.056 && edgeDist<.094 && st.y>.79){
            col=mix(col,base*.151+vec3(.022,.011,.036),.67);
            if(edgeDist<.014 || abs(edgeDist-.074)<.005) col=gold*illum;
            if(edgeDist>.089) col=vec3(1.,.857,.667)*illum;
        }
    }
    if(kind==-4. && local.z>.05){
        float layer=.708*(st.y-1.146)-abs(st.x);
        if(layer>.0) col=vec3(.851,.746,.609)*illum;
        if(layer>.046) col=mix(base*.49,vec3(.084,.037,.104),.19)*illum;
        if(layer>.054) col=vec3(1.24,1.191,1.08)*illum;
        if(layer>.088) col=vec3(.916,.553,.404)*illum;
    }
    color=vec4(mix(col,haze,fog),1.);
}
"""
QUAD = """
#version 330
out vec2 uv;
void main(){
    vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
    uv=p;
    gl_Position=vec4(p*2.-1.,0.,1.);
}
"""
POST = """
#version 330
uniform sampler2D scene, depth;
uniform float focus, film, night, fade;
in vec2 uv;
out vec4 color;
float distanceAt(vec2 p){return .08008008/max(.0001,1.001001-texture(depth,p).x);}
void main(){
    vec2 texel=1./vec2(textureSize(scene,0));
    float z=distanceAt(uv);
    float defocus=clamp(abs((z-focus)/z)-.12,0.,1.);
    float blur=mix(3.2,14.,film)*defocus;
    vec3 src=texture(scene,uv).rgb;
    vec3 soft=src, bloom=vec3(0.);
    float ao=0., sum=1.;
    vec2 spin=vec2(1.,0.);
    for(int i=0;i<12;i++){
        spin=mat2(-.737,.675,-.675,-.737)*spin;
        vec2 dir=spin*sqrt((float(i)+.5)/12.)*texel;
        vec2 p=uv+dir*clamp(118./z,7.,45.);
        float dz=z-distanceAt(p);
        ao+=smoothstep(.014,.1,dz)*(1.-smoothstep(.11,.46,dz));
        vec3 light=texture(scene,uv+dir*32.).rgb;
        bloom+=clamp(light-1.37,0.,2.);
        if(blur>.5){
            vec2 sampleUV=uv+dir*blur;
            float pass=smoothstep(-.3,.0,distanceAt(sampleUV)-z);
            soft+=texture(scene,sampleUV).rgb*pass;
            sum+=pass;
        }
    }
    vec3 c=mix(src,soft/sum,smoothstep(.4,2.,blur))*(1.-.53*ao/12.)+bloom*.022;
    c*=mix(1.09,1.02,film);
    c*=mix(vec3(1.),mix(vec3(1.032,.957,.89),vec3(.824,.951,1.13),night),film);
    c*=1.-(.61+.29*film)*dot(uv-.5,uv-.5);
    c=c*(1.+.23*c)/(1.+.71*c);
    c=pow(max(c,0.),vec3(.48));
    c=mix(c,clamp((c-.28)*1.116+.255,0.,1.),film);
    c=mix(c,vec3(.018,.021,.041),fade);
    if (film>.5 && abs(uv.y-.5)>.407) c=vec3(.007,.009,.016);
    color=vec4(c,1.);
}
"""
LABEL_V = """
#version 330
in vec2 pos, tex;
in float alpha;
out float opacity;
out vec2 uv;
void main(){
    uv=tex; opacity=alpha;
    gl_Position=vec4(pos.x/960.-1.,1.-pos.y/540.,0.,1.);
}
"""
LABEL_F = """
#version 330
uniform sampler2D labels;
in vec2 uv;
in float opacity;
out vec4 color;
void main(){
    color=texture(labels,uv)*vec4(1.,1.,1.,opacity);
}
"""


class Canvas:
    def __init__(self, width=1920, atlas=None):
        self.width, self.height = width, width*9//16
        ctx = self.ctx = gl.create_standalone_context(require=330)
        self.lit = ctx.program(vertex_shader=VERT, fragment_shader=LIGHT)
        self.simple = ctx.program(vertex_shader=VERT, fragment_shader='#version 330\nvoid main(){}')
        self.post = ctx.program(vertex_shader=QUAD, fragment_shader=POST)
        self.screen = ctx.vertex_array(self.post, [])
        self.groups, self.mesh = {}, {}
        for name, (verts, idx) in geometry():
            data = np.asarray(verts,'f4')
            if data.shape[1]==6:
                data = np.column_stack((data,data[:,:2]))
            vb = ctx.buffer(data)
            ib = ctx.buffer(np.asarray(idx,'i4'))
            ab = ctx.buffer(reserve=1024*80, dynamic=True)
            attrib = (ab, '4f 4f 4f 4f 4f /i', 'r0','r1','r2','paint','anim')
            coords = (vb,'3f 3f 2f','pos','norm','uv')
            self.groups[name] = []
            self.mesh[name] = (ab, ctx.vertex_array(self.lit, [coords, attrib], ib),
                               ctx.vertex_array(self.simple, [coords, attrib], ib, skip_errors=True))
        size = self.width, self.height
        self.tex = ctx.texture(size, 4, dtype='f2')
        self.z = ctx.depth_texture(size)
        self.z.compare_func = ''
        self.tex.repeat_x = self.tex.repeat_y = self.z.repeat_x = self.z.repeat_y = False
        self.light = ctx.depth_texture((1536,1536))
        self.light.repeat_x = self.light.repeat_y = False
        self.shadow = ctx.framebuffer(depth_attachment=self.light)
        self.screen3 = ctx.framebuffer([self.tex], self.z)
        self.final = ctx.framebuffer([ctx.texture(size, 4)])
        self.labels, self.rects = [], {}
        if atlas:
            self.rects = atlas['rects']
            self.pages = atlas['paths']
            self.letters = ctx.texture((2048,atlas['height']),4)
            self.page = -1
            self.overlay = ctx.program(vertex_shader=LABEL_V, fragment_shader=LABEL_F)
            self.vb = ctx.buffer(reserve=32768,dynamic=True)
            self.labelset = ctx.vertex_array(self.overlay, [(self.vb, '2f 2f 1f','pos','tex','alpha')])
            self.overlay['labels'] = 3
        self.post['scene'], self.post['depth'], self.lit['shadows'] = 0, 1, 2
        self.key = unit(V([-.49,.85,.56]))
        self.sun = np.diag([.138,.138,-.051,1.]) @ look(self.key*12+V([0,1,0]), V([0,1,0]))
        self.sun[2,3] -= .6
        self.simple['camera'].write(self.sun.T.astype('f4').tobytes())
        self.lit['sun'].write(self.sun.T.astype('f4').tobytes())
        self.lit['key'].value = tuple(self.key)

    def add(self, mesh, m, size, col, mat=0, anim=(0.,0.,0.,0.)):
        sx, sy, sz = size
        self.groups[mesh].append((m[0,0]*sx,m[0,1]*sy,m[0,2]*sz,m[0,3],
                                 m[1,0]*sx,m[1,1]*sy,m[1,2]*sz,m[1,3],
                                 m[2,0]*sx,m[2,1]*sy,m[2,2]*sz,m[2,3],
                                 *rgb(col),mat,*anim))

    def label(self, name, x, y, opacity=1., scale=1., align=.5):
        if name not in self.rects or opacity < .01:
            return
        u,v,w,h,page = self.rects[name]
        for a,b in [(0,0),(0,1),(1,1),(0,0),(1,1),(1,0)]:
            self.labels.append((x+(a-align)*w*scale,y+(b-.5)*h*scale,
                                (u+w*a)/2048,(v+h*b)/self.letters.height,opacity,page))

    def camera(self, eye, aim, fov, roll=0, focus=None):
        self.vp = perspective(fov,16/9) @ look(eye,aim,roll)
        self.eye = eye
        self.focus = np.linalg.norm(eye-aim) if focus is None else focus

    def xy(self, p):
        a,b,_,w = self.vp @ (*p,1.)
        return (960+960*a/w,540-540*b/w,w) if w>0 else (-1.,-1.,0.)

    def draw(self, t, night, film, pulse, flare, fade=0):
        ctx = self.ctx
        ctx.enable_only(gl.DEPTH_TEST)
        self.shadow.use()
        self.shadow.clear()
        for mesh, batch in self.groups.items():
            if batch:
                buf, _, shadow = self.mesh[mesh]
                data = np.asarray(batch,'f4')
                if data.nbytes > buf.size:
                    buf.orphan(data.nbytes)
                buf.write(data)
                shadow.render(instances=len(batch))
        self.screen3.use()
        self.screen3.clear(.10-.09*night, .27-.24*night, .44-.35*night)
        self.lit['eye'].value = tuple(self.eye)
        self.lit['pulse'].value = tuple(pulse)
        self.lit['flare'].value = tuple(flare)
        self.lit['camera'].write(self.vp.T.astype('f4').tobytes())
        self.lit['night'].value = night
        self.lit['film'].value = float(film)
        self.light.use(2)
        for mesh,batch in self.groups.items():
            if batch:
                self.mesh[mesh][1].render(instances=len(batch))
                batch.clear()
        self.final.use()
        ctx.disable(gl.DEPTH_TEST)
        self.tex.use(0)
        self.z.use(1)
        self.post['film'].value = float(film)
        self.post['night'].value = night
        self.post['focus'].value = self.focus
        self.post['fade'].value = fade
        self.screen.render(vertices=3)
        if self.labels:
            ctx.enable(gl.BLEND)
            ctx.blend_func = gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA
            for page in dict.fromkeys(label[-1] for label in self.labels):
                if self.page != page:
                    with open(self.pages[page],'rb') as f:
                        self.letters.write(f.read())
                    self.page=page
                self.letters.use(3)
                batch = [q[:5] for q in self.labels if q[-1]==page]
                self.vb.write(np.asarray(batch,'f4'))
                self.labelset.render(vertices=len(batch))
            self.labels.clear()
        return self.final.read(components=3,alignment=1)
