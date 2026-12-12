"""Articulated players in embroidered robes. Local forward is +Z."""
from math import sin, pi, sqrt
import numpy as np
from stage_engine import T, Y, Z, X, V, TAU, unit, between, smooth

GOLD, BRASS = 'ffca62', 'b6742b'
PEARL = 'ffedc5'
# Robe, lining, hair, skin, accent and hair arrangement by seat. Independent of hidden role.
PALETTES = [
    ('225478','8ddde5','211e37','ffdac3','59d8df',0),
    ('38857e','d0efd1','402235','ffdfcd','f8da84',1),
    ('942333','ff7b43','341825','ffd5bc','fe4b3c',2),
    ('dc5b4d','ffd997','512435','ffdcc6','a9f592',3),
    ('324067','a7cada','c4d5ed','ffd6bd','71a8ff',4),
    ('7045a9','ebbdff','352556','ffe3da','e6a6ff',5),
    ('164849','42b5a3','251c2b','dc9365','ff843e',6),
    ('c12349','ff8290','301a34','ffdfd3','ff4961',7),
    ('5e746e','d3daac','d5e5df','dda577','ead58a',8),
    ('654568','bd74cf','482c3b','f8b58d','c98ef8',0),
    ('447499','abcddd','342840','fcc49b','f7c9a1',1),
    ('935238','e8a063','411e24','eda183','ffd298',4),
]


def link(c, root, a, b, r, color, mat=0, mesh='rod', depth=None):
    c.add(mesh,root @ between(V(a),V(b)),(r,1.,r if depth is None else depth),color,mat)


def flower(c, m, size, color):
    for j in range(5):
        c.add('bead',m @ Z(j*TAU/5) @ T(0,size*.61,0),(.42*size,.61*size,.29*size),color)
    c.add('bead',m @ T(0,0,.23*size),(size*.41,)*3,GOLD,1)


def face(c, head, style, skin, hair, gesture, blink, mouth, gaze, mood):
    lady = style in (1,3,5,7)
    size = (.409 if lady else .432,.469,.403)
    c.add('maiden' if lady else 'youth',head,size,skin,-10-style-.25*gesture,(mouth,blink,gaze,mood))
    for s in (-1,1):
        ear = head @ T(.378*s,-.075,0) @ Z(-s*.235)
        c.add('ball',ear,(.071,.108,.061),skin,-2)
        c.add('ball',ear @ T(.013*s,.003,.042),(.041,.061,.019),'de8d71')
        c.add('bead',ear @ T(-.008*s,-.012,.057),(.029,.031,.014),skin,-2)


def hairdo(c,head,style,hair,robe,accent,swing):
    add = c.add
    lady = style in (1,3,5,7)
    scale = (.409 if lady else .432,.469,.403)
    add('coif',head,scale,hair,-3)
    add('hair'+str(style),head,scale,hair,-3)
    back = head @ T(0,.214,-.29) @ X(.125+.21*swing) @ Z(swing*.33) @ T(0,-.214,.29)
    add('mantle',back,(scale[0],.429 if style!=6 else .258,.39),hair,-3)
    if lady:
        for s in (-1,1):
            ear=head @ T(.394*s,-.148,.065) @ Z(swing*.56-.071*s)
            add('bead',ear,(.029,)*3,GOLD,1)
            link(c,ear,(0,0,0),(0,-.135,0),.006,GOLD,1)
            add('bead',ear @ T(0,-.11,0),(.022,)*3,PEARL,1)
            add('spire',ear @ T(0,-.181,0),(.025,.06,.025),accent,1)
        for side in ((-1,1) if style==3 else (-1,)):
            if style==3:
                bun=head @ T(.391*side,.397,-.14) @ Z(-.24*side)
                add('face',bun,(.205,.207,.218),hair,-1)
                add('ring',bun @ X(.957),(.2,.327,.218),GOLD,1)
            else:
                bun=head @ T(-.095,.56,-.177) @ Z(.24)
                add('face',bun,(.267,.197,.247),hair,-1)
                add('ring',bun @ X(.281),(.269,.301,.248),GOLD,1)
                link(c,bun,(-.42,.04,.027),(.504,.021,.087),.014,GOLD,1)
            ornaments=head @ T(side*.387,.391,.212) @ Y(.47*side)
            flower(c,ornaments,.111,accent)
            flower(c,ornaments @ T(-side*.106,.085,.017) @ Z(.71),.064,PEARL)
            flower(c,ornaments @ T(side*.069,-.107,-.014) @ Z(-1.2),.064,PEARL)
            for j in range(3):
                base=ornaments @ T(side*(.064+j*.047),.058*j,-.071) @ Z(.574*swing-side*(.067+.053*j))
                a=.217+.04*j
                link(c,base,(0,0,0),(0,-a,0),.0053,GOLD,1)
                for i in (1,2,3):
                    add('bead',base @ T(0,-i*a/3,0),(.014,.022,.014),PEARL if i<3 else GOLD,1)
                add('spire',base @ T(0,-a-.082,0),(.02,.087,.019),robe,3)
        if style==5:
            add('ring',head @ T(0,.59,-.211) @ X(pi*.5),(.347,.362,.347),GOLD,1)
            for j in range(-5,6):
                add('bead',head @ T(j*.056,.174+.032*abs(j),.404-.004*j*j),(.014,)*3,GOLD,1)
            braid=head @ T(-.411,-.312,.045) @ Z(.08+swing*.32)
            for k in range(12):
                add('ball',braid @ T(.043*(-1)**k,-.075*k,.064+.021*k) @ Z(.784*(-1)**k),(.071,.113,.068),hair,-1)
        if style==7:
            bow=head @ T(-.38,.406,-.19)
            for side in (-1,1):
                add('ball',bow @ Z(.59+side*.66) @ T(0,.126,0),(.059,.195,.045),robe,3)
                link(c,bow,(0,0,0),(-.369+.125*side,-.639+.239*swing,-.81),.072,robe,3,'cuff',.024)
    else:
        bun=head @ T(0,.64,-.128) @ X(-.106)
        add('face',bun,(.177,.219,.186),hair,-1)
        add('disc',bun @ T(0,-.016,0),(.184,.072,.199),robe,3)
        for j in (-1,1):
            add('ring',bun @ T(0,-.019+j*.061,0),(.185,.24,.199),GOLD,1)
        for j in range(-3,4):
            m=bun @ Y(j*.357) @ T(0,.024,.198)
            add('box',m @ Z(pi/4),(.053,.053,.017),GOLD,1)
            add('bead',m @ T(0,0,.012),(.029,.04,.018),accent,1)
        link(c,bun,(-.414,.059,0),(.419,.157,0),.014,GOLD,1)
        add('spire',bun @ T(.422,.155,0) @ Z(-1.47),(.037,.108,.037),GOLD,1)
        if style==2:
            for j in (-2,-1,0,1,2):
                add('spire',bun @ Z(j*.363) @ T(0,.203,0),(.053,.12-.024*abs(j),.035),GOLD,1)
            for j in (-1,1):
                link(c,bun,(j*.11,-.056,-.12),(j*.51,-1.465+j*.413*swing,-1.22),.066,robe,3,'cuff',.022)


def arm(c, root, side, hand, reach, twist, robecolor, trim, skin, pose):
    # Solve the elbow on a bent two-link chain, then dress it with a hanging sleeve.
    shoulder = V([side*.403,1.161,.0])
    vec = hand-shoulder
    pole = V([side*.83,-1.,-.18])
    dist = min(.93,np.linalg.norm(vec))
    axis = unit(vec)
    palm = shoulder+dist*axis
    bend = unit(pole-np.dot(axis,pole)*axis)
    elbow = shoulder+axis*(dist*.5-.035)+bend*sqrt(max(0.,.216-(dist*.5)**2))
    upper, lower = root @ between(elbow,shoulder), root @ between(elbow,palm)
    add = c.add
    add('ball',upper,(.183,1.56,.189),robecolor,3)
    add('ball',root @ T(*elbow),(.181,.211,.179),robecolor,3)
    add('cuff',lower,(.21,1.,.201),robecolor,3)
    sleeve = root @ T(*(.59*elbow+.41*palm)) @ Z(-side*.12)
    add('ball',sleeve @ T(0,-.142,0),(.157,.317,.143),robecolor,3)
    for pct,col,r,w in [(.72,trim,.143,.159),(.52,GOLD,.154,.041),(.936,GOLD,.126,.037)]:
        add('rod',lower @ T(0,pct,0),(r,w,r),col,1 if col==GOLD else 0)
    # The palm faces upwards when receiving a prop. Fingers flex from the knuckles.
    curled = pose.get('curl'+str(side))
    presenting = 1. if curled is not None else smooth(reach*2.32)
    flex = curled if curled is not None else .298-.15*reach
    glove = root @ T(*palm) @ Y(-side*(.452+twist)) @ X(.044-.343*reach) @ Z(-side*(.319+2.61*(1.-presenting)))
    add('palm',glove,(side,1.,1.),skin,-2)
    add('fingers',glove,(side,1.,1.),skin,-5,(flex,0,0,0))
    return (glove @ T(0,.061,.115))[:3,3]


def actor(c, root, seat, t, pose):
    robe, lining, hair, skin, accent, style = PALETTES[(seat-1)%len(PALETTES)]
    add = c.add
    breath = sin(3.14*t+seat*3.8)
    voice = pose.get('voice',0.)
    talk = pose.get('speak',0.)
    lean = pose.get('lean',0.)+.029*sin(t*5.35+seat)*talk
    tilt = pose.get('tilt',0.)+.029*sin(t*2.3+seat*4.2)
    yaw = pose.get('yaw',0.)+.061*sin(t*1.6+seat)*(.35+talk)
    hurry = sin(t*6.6+seat)*talk
    sway = .021*sin(t*1.56+.84*seat)
    nod = pose.get('nod',0.)+hurry*.047+.028*breath
    doze = pose.get('sleep',0.)
    blink = max(doze, max(0,1.-abs((t+.553*seat)%(2.95+.091*seat)-.15)/.108))
    body = root @ T(0,.59+.017*breath,0) @ X(lean+.17*doze) @ Z(sway) @ Y(.32*yaw) @ T(0,-.59,0)
    add('hanfu',body,(1,1,1),robe,-4)
    add('rod',body @ T(0,1.476,0),(.103,.171,.113),skin,-2)
    for sign in (-1,1):
        for j in range(3):
            m=body @ T(sign*(.307+.033*j),1.254-.034*j,.185) @ Y(.42*sign) @ Z(-.31*sign)
            add('bead',m @ Z(pi/4),(.012,.023,.006),GOLD,1)
    add('disc',body @ T(0,.749,0),(.36,.085,.247),lining,3)
    for h in (.673,.829):
        add('ring',body @ T(0,h,0),(.361,.191,.252),GOLD,1)
    add('box',body @ T(0,.752,.259) @ Z(pi/4),(.072,.072,.022),GOLD,1)
    add('bead',body @ T(0,.752,.29),(.043,.056,.023),accent,1)
    head=body @ T(0,1.534,0) @ Y(.68*yaw) @ X(nod+.344*doze) @ Z(tilt) @ T(0,.336,.012)
    shape = (.764,.824) if style in (0,2,4) else (.778,.856) if style in (6,8) else (.776,.791)
    head=head @ np.diag([shape[0],shape[1],.79,1.])
    face(c,head,style,skin,hair,pose.get('smirk',.2),blink,voice,pose.get('gaze',0.),pose.get('mood',.08))
    hairdo(c,head,style,hair,robe,accent,sway+.19*hurry+tilt)
    palms = []
    for s in (-1,1):
        reach=pose.get('lift' if s==-1 else 'right',0.)
        spread=pose.get('spread',0.)
        hand=V([s*(.326+.134*spread+.037*reach),1.016+.441*reach+.024*breath,.677+.055*reach])
        if 'hand'+str(s) in pose:
            hand=V(pose['hand'+str(s)])
        palms.append(arm(c,body,s,hand,reach,.14,robe,lining,skin,pose))
    return head[:3,3],palms
