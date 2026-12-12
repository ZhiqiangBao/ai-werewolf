"""Geometry shared by the round table and the outdoor moon pavilion."""
from math import sin, cos, pi
import numpy as np
from stage_engine import I, T, X, Y, Z, V, TAU
from stage_people import link, GOLD, PEARL, BRASS, PALETTES, flower

WOOD = '632634'
BEAM = '401828'
TEAL = '144347'
FIRE = 'ff9835'


def lantern(c, m, t, size=1.):
    a=c.add
    s=size
    m=m @ Z(.074*sin(t*1.94+m[0,3])) @ T(0,-.43*s,0)
    a('ball',m,(.259*s,.389*s,.259*s),'fa6b21',5.8+.43*sin(t*4))
    for j in (-1,1):
        a('rod',m @ T(0,.353*j*s,0),(.154*s,.05*s,.154*s),BEAM)
        a('ring',m @ T(0,.321*j*s,0),(.167*s,.24*s,.167*s),GOLD,1)
        a('thin',m @ T(0,.191*j*s,0),(.23*s,.35*s,.23*s),'d43414')
    a('bead',m @ T(0,-.441*s,0),(.064*s,)*3,GOLD,1)
    a('cuff',m @ T(0,-.64*s,0),(.06*s,.181*s,.06*s),'da2a1f',3)


def pavilion(c,t,film,night):
    a=c.add
    a('disc',T(0,-.17,0),(9.7,.17,9.7),BEAM,2)
    for r in (3.8,5.37,5.54,7.2):
        a('thin',T(0,.003,0),(r,.22,r),BRASS,1)
    # Layered courtyard. The moon and distant peaks stay in world space as the camera turns.
    moon = T(-1.5,4.8,-20)
    a('face',moon,(2.11,)*3,'ffe6bd' if night<.5 else 'bdfaff',6.1)
    a('thin',moon @ X(pi/2),(2.39,.55,2.39),'ffe5bf',4.3)
    for j in range(36):
        m=Y(TAU*j/36) @ T(0,-.85,-16.7+1.1*sin(2*j))
        a('spire',m @ Z(.19*sin(j)),(3.63,2.4+1.74*sin(j*1.85),2.53),'183952' if j%2==0 else '255167')
        if j%2==0:
            p=m @ T(0,1.23,3.6)
            a('box',p,(.94,.94,.93),TEAL)
            a('spire',p @ T(0,1.22,0) @ Y(.218),(1.68,.64,1.68),'123046')
            for k in (-1,0,1):
                a('box',p @ T(.52*k,.217,1.),(.109,.228,.034),FIRE,5.)
    count = 12 if film else 16
    for j in range(count):
        m=Y((j+.5)*TAU/count) @ T(0,0,-7.36)
        width=7.36*sin(pi/count)*1.04
        a('pillar',m @ T(0,2.7,0),(.198,2.73,.198),WOOD,2)
        for y in (.3,.41,3.97,4.16):
            a('rod',m @ T(0,y,0),(.217,.045,.217),BRASS,1)
        a('box',m @ T(0,4.09,0),(.676,.18,.298),WOOD)
        a('box',m @ T(0,4.27,.104),(.82,.063,.224),GOLD,1)
        lantern(c,m @ T(.33,3.96+j%3*.143,.43),t,.92 if film else 1.23)
        wall=Y((j+1)*TAU/count) @ T(0,0,-7.36*cos(pi/count))
        for y in (.34,.78,4.61):
            a('box',wall @ T(0,y,0),(width,.074,.09),WOOD,2)
        for k in (-1,0,1):
            a('box',wall @ T(width*k*.57,.421,0),(.056,.42,.054),BEAM)
        if not film:
            for k in (-1,1):
                a('box',wall @ T(k*width*.808,2.44,.125),(width*.162,1.61,.052),TEAL)
                a('box',wall @ T(k*width*.635,2.44,.16),(.023,1.62,.023),BRASS,1)
            a('box',wall @ T(0,3.92,0),(width,.133,.112),BEAM)
            for k in (-1,1):
                a('box',wall @ T(k*.76,3.56,.166) @ Z(k*.66),(.047,.421,.06),BRASS,1)
        elif j%3==1:
            tree = wall @ T(0,0,1.17)
            for k in range(4):
                b=(sin(j+2*k)*1.3,2.39+.55*cos(k*4),.26*cos(k))
                link(c,tree,(0,0,0),b,.113,BEAM,2,'cuff')
                for l in range(6):
                    a('bead',tree @ T(b[0]+.32*sin(l*2.4),b[1]+.23*cos(l*2.5),b[2]+sin(l)*.31),
                      (.349,.218,.354),('ec6893','c33961','951c44')[l%3])
    if film:
        for j in range(12):
            x = ((j*3.57%9)-4.5)
            y = 2.36+(.77*j%2.4)+.13*sin(t*.8+j)
            lantern(c,T(x,y,-4.75-.91*sin(j*3)),t,.55+.21*sin(j))
    for i in range(86 if film else 47):
        w=t*(.26+.11*sin(i))
        x=6.1*sin(i*4.9+.095*t)
        y=(i*4.352-w)%4.88
        z=5.31*cos(i*9.238+w*.22)
        # Keep petals and embers clear of the lens and faces at every camera angle.
        if c.xy(V([x,y,z]))[2] < 1.95:
            continue
        if film and i%2:
            a('bead',T(x,y,z) @ Y(t*3.17+i) @ Z(t+i),(.038,.067,.011),'ff95ac',4.3)
        else:
            q=.012+.009*sin(t*3.19+i)
            a('bead',T(x,y,z),(q,)*3,'ffbb47',6.8)


def table(c,roots,active,t,night,radius,dead):
    a=c.add
    r=radius
    a('disc',T(0,.691,0),(r,.192,r),BEAM,2)
    a('disc',T(0,.867,0),(r-.054,.044,r-.054),WOOD,2)
    a('disc',T(0,.912,0),(r-.163,.009,r-.163),'175051',3)
    for y in (.56,.813,.873):
        a('thin',T(0,y,0),(r,.82,r),BRASS,1)
    for q in (.234,.93,1.05,r-.259,r-.4):
        a('thin',T(0,.924,0),(q,.44,q),GOLD,1)
    for j in range(16):
        ring=Y(j*TAU/16)
        a('thin',ring @ T(0,.927,.558),(.121,.53,.36),BRASS,1)
        a('box',ring @ T(0,.926,1.13) @ Y(pi/4),(.051,.008,.051),GOLD,1)
    for n,root in roots.items():
        a('box',root @ T(0,.84,-.503),(.524,.681,.09),WOOD,2)
        a('box',root @ T(0,1.467,-.486),(.678,.069,.092),BRASS,1)
        m=root @ T(0,.933,1.151)
        # A pool of light follows the live microphone.
        if n==active:
            a('ring',m,(.385+.045*sin(8*t),.291,.224),GOLD,6.)
        a('disc',m,(.271,.022,.204),BEAM,2)
        a('ring',m @ T(0,.023,0),(.26,.214,.194),BRASS,1)
        p=root @ T(.619,.98,.921)
        a('cuff',p,(.083,.069,.083),PEARL)
        if n not in dead:
            a('bead',p @ T(.011*sin(t*8+n),.121,0) @ Z(.18*sin(t*6+n)),(.026,.073,.031),FIRE,8)
    a('disc',T(0,.979,0),(.34,.052,.34),BRASS,1)
    for i in range(9):
        a('ball',Y(i*TAU/9) @ T(0,1.057,.148) @ X(.97),(.101,.214,.052),'ffd87e',1)
    a('ball',T(0,1.202+.045*sin(3*t),0),(.13,)*3,'79e4ff' if night>.55 else 'ffbf59',6)


def emblem(c, center, t, size, yaw=0., tilt=0., roll=0.):
    a=c.add
    m=T(*center) @ Y(yaw) @ X(tilt) @ Z(roll) @ np.diag([size,size,size,1.])
    a('disc',m @ X(pi/2),(.201,.035,.201),BRASS,1)
    for side in (-1,1):
        f=m @ Y(pi if side==-1 else 0)
        a('disc',f @ T(0,0,.034) @ X(pi/2),(.168,.006,.168),'832b27',1)
        a('ring',f @ T(0,0,.041) @ X(pi/2),(.177,.295,.177),GOLD,1)
        for i in range(8):
            a('box',f @ Z(i*TAU/8) @ T(0,.102,.052) @ Z(pi/4),(.027,.027,.01),GOLD,1)
        a('ring',f @ T(0,0,.062) @ X(pi/2),(.076,.09,.076),PEARL,1)
        a('face',f @ T(0,0,.06),(.069,.069,.035),'16ac95',1)
        a('bead',f @ T(-.027,.022,.091),(.013,.016,.007),PEARL,5.)
        for j in range(16):
            a('bead',f @ Z(j*TAU/16) @ T(0,.148,.056),(.007,.009,.004),PEARL,1)
    a('hoop',m @ T(0,.218,0) @ X(pi/2),(.056,.083,.056),GOLD,1)
    cord=m @ T(0,-.187,0) @ Z(.37*sin(t*6)-roll*.7)
    a('bead',cord @ T(0,-.066,0),(.035,.064,.035),GOLD,1)
    a('cuff',cord @ T(0,-.193,0),(.055,.121,.055),'ea1d35',3)


def focus_prop(c,pos,t,magic,angle):
    m=T(*pos) @ Z(angle)
    a=c.add
    if magic=='seer':
        a('ball',m @ T(0,.156,0),(.169,)*3,'70faff',5.3+.45*sin(t*4))
        for i in (-1,1):
            a('ring',m @ T(0,.155,0) @ Y(i*t*2.5) @ Z(.91*i),(.213,.188,.213),GOLD,1)
    else:
        a('ball',m @ T(0,.131,0),(.121,.143,.121),'4adc62',5.)
        a('rod',m @ T(0,.276,0),(.055,.097,.055),'69d290',1)
        a('ring',m @ T(0,.346,0),(.074,.254,.074),GOLD,1)
        a('ball',m @ T(0,.071,.102),(.029,.036,.027),PEARL,4.7)


def glimmer(c,center,t,color,span,radius=.41):
    for i in range(31):
        pitch=TAU*i/31+3.81*t
        a=(t*2.26+17.39*i)%1
        r=radius*(.32+a)*(.45+span*.55)
        p=center+V([r*cos(pitch),r*sin(pitch)+a*.21,r*.31*cos(3.*pitch)])
        v=(.022+.028*span)*(1.-a)
        c.add('bead',T(*p) @ Z(pitch), (v,v*.47,v*.54),color,7.3)
