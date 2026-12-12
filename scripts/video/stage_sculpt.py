"""Profiled facial surfaces, swept locks and fabric for the council cast."""
import numpy as np


def unit(v):
    return v / np.maximum(1.e-8, np.linalg.norm(v, axis=-1, keepdims=True))


def grid(xyz, uv):
    rows, cols = xyz.shape[:2]
    normal = unit(np.cross(np.roll(xyz,-1,axis=1)-np.roll(xyz,1,axis=1),np.gradient(xyz,axis=0)))
    a = np.arange((rows-1)*cols).reshape(rows-1,cols)
    b = np.roll(a,-1,axis=1)
    return np.concatenate([xyz,normal,uv],axis=2).reshape(-1,8), np.stack((a,b,a+cols,b,b+cols,a+cols),axis=2).ravel()


def profile(y, keys):
    return np.interp(y, *zip(*keys))


def angles(m,n):
    return np.linspace(0,1,m)[:,None], (np.arange(n)*np.pi*2/n)[None,:]


def face(feminine):
    # Chin, jaw angle, cheeks, temples and crown have different cross sections.
    t,a = angles(84,112)
    y = t*2.18-.999
    r = profile(y,[(-1,.018),(-.967,.151),(-.902,.286),(-.8,.428),(-.67,.58),
                   (-.53,.717),(-.36,.818),(-.23,.868),(.022,.891),(.32,.919),
                   (.66,.874),(.898,.718),(1.098,.41),(1.181,.016)])
    if not feminine:
        r += .067*np.exp(-((y+.718)/.227)**2)
    zfront = profile(y,[(-1,.717),(-.92,.775),(-.84,.8),(-.71,.82),(-.6,.862),
                        (-.49,.87),(-.31,.907),(-.18,.909),(-.04,.914),(.098,.964),
                        (.35,.969),(.63,.898),(.88,.715),(1.08,.435),(1.181,.003)])
    zback = profile(y,[(-1,.681),(-.88,.127),(-.73,-.16),(-.48,-.685),(-.17,-1.008),
                       (.25,-1.102),(.61,-1.028),(.893,-.817),(1.11,-.381),(1.181,-.023)])
    z0, rz = (zfront+zback)*.5,(zfront-zback)*.5
    c = np.cos(a)
    x = np.sin(a)*r
    z = z0+rz*c*(1+.29*(1-c*c)*np.maximum(c,0))
    def bump(x0,y0,w,h):
        return np.exp(-((abs(x)-x0)/w)**2-((y-y0)/h)**2)
    # The bridge and tip remain visible in silhouette. Contour the lips and the infraorbital area.
    z += (c>0)*(.138*bump(0,-.318,.108,.11)+.094*bump(0,-.185,.101,.28)
                +.022*bump(.087,-.342,.049,.042)-.055*bump(.374,-.058,.265,.137)
                +.036*bump(.427,-.271,.19,.133)+.023*bump(.038,-.564,.16,.077)
                -.014*bump(0,-.654,.133,.04))
    return grid(np.stack([x,y+0*a,z],2),np.stack([x,y+0*a],2))


def cap():
    t,a = angles(32,72)
    edge = .46+.045*abs(np.sin(4*a+.19))-.84*np.clip((1-np.cos(a))*.93,0,1)
    f = np.arcsin((edge-.165)/1.14)
    v = f+t*(1.569-f)
    r = 1.043+.026*np.sin(13*a+.8*v)+.013*np.sin(29*a+2.3*v)
    x = r*np.cos(v)*np.sin(a)
    z = (r+.151)*np.cos(v)*np.cos(a)-.099
    y = .165+1.14*np.sin(v)
    return grid(np.stack([x,y,z],2),np.stack([a*4+.22*np.sin(v),t+0*a],2))


def sweep(paths):
    # Cubic centerline plus a second curve for the variable breadth of each strand.
    t,theta = angles(24,12)
    sections, faces, offset = [], [], 0
    for points,normal,depth in paths:
        ctrl = np.array(points)
        line = np.hstack(((1-t)**3,3*t*(1-t)**2,3*t**2*(1-t),t**3)) @ ctrl
        center, r = line[:,:3], line[:,3,None,None]
        tangent = unit(np.gradient(center,axis=0))
        wide = unit(np.cross(tangent,normal))
        out = np.cross(wide,tangent)
        r[-1] = .00024
        xyz = center[:,None,:] + r*(wide[:,None,:]*np.sin(theta)[:,:,None] +
                                    out[:,None,:]*np.cos(theta)[:,:,None]*depth)
        uv = np.stack([np.sin(theta)+0*t,t+theta*0],2)
        v,i = grid(xyz,uv)
        sections.append(v)
        faces.append(i+offset)
        offset += len(v)
    return np.concatenate(sections), np.concatenate(faces)


def locks(style):
    paths = []
    def lock(points,normal=(0,0,1),depth=.42):
        paths.append((points,normal,depth))
    lady = style in (1,3,5,7)
    part = [.22,.08,.144,.014,.347,-.201,-.07,-.21,.065][style]
    for s in (-1,1):
        high = 1 if s*part < 0 else 0
        # Temple sweep, thinning flyaways and locks running behind the ear.
        for j in range(7):
            dx = s*j*.107
            lock([(part*.51,.987,.214,.093),
                  (part+s*(.119+.087*j),.762+.082*j+.178*high,1.428-.107*j,.222),
                  (s*(.729+.11*j),.24+.081*j,1.007-.23*j,.238),
                  (s*(1.127-.058*j),-.129+.038*j,-.273-.109*j,.002)],(s*.536,.39,1),.322)
            lock([(part,.536,.761,.031),
                  (part+dx,.262+.027*j+.156*high,1.324-.043*j,.062),
                  (s*(.827+.053*j),.604+.09*j,.81-.064*j,.101),
                  (s*(1.13-.037*j),-.263+.073*j,-.423-.037*j,.001)],(s*.471,.412,1),.473)
        for k in range(3):
            tail = (-1.21 if lady else -.497)-k*.279
            lock([(s*(.49+k*.035),.766,.49,.015),
                  (s*(1.12-k*.07),.15,.832-k*.093,.13),
                  (s*(.687+k*.169),-.297,.421-k*.11,.061),
                  (s*(.831+.078*k),tail,.513-k*.17,.002)],(s*.676,0,1),.53)
        for j in range(4):
            dx = s*(.868-.037*j)
            lock([(s*.47,.829,.189,.18),(s*1.4,.437,-.143,.312),
                  (s*(.73+j*.043),-.126,-.8,.266),(dx,-1.8-.151*j,-.893-.044*j,.003)],(s,0,.34),.74)
        # Loose strands tracing the cheek and the part.
        for j in (0,1):
            lock([(part,.675,.77,.031),(s*.31,.381+j*.27,1.379,.019),
                  (s*1.181,.367,.807+j*.19,.018),(s*(.955+j*.179),-.504+j*.189,.423,.001)])
            lock([(s*.593,.651,.579,.014),(s*.655,.189,.807,.023),
                  (s*(.951-.066*j),-.173,.714,.012),(s*(.778-.091*j),-.872+.276*j,.512,.001)])
    if style in (0,2,4,5,7):
        s = -1 if part>0 else 1
        for k in range(4):
            lock([(s*.29,.877,.45,.012),(part-s*.334,.854,1.072,.11/(k+1)),
                  (part+s*.466,.434+.074*k,1.173,.037/(k+1)),
                  (s*(.787+.098*k),-.293+.091*k,.713-.047*k,.001)])
        for k, width in enumerate((.078,.033,.013)):
            lock([(part,.691,.723,.017),(part+s*.053,.414,1.171,width*1.48),
                  (s*(.464-k*.126),.414,1.092,width),
                  (s*(.671-k*.177),-.067+k*.09,.793+k*.127,.001)])
    if style in (0,2,3,4,7):
        d = -1 if part>0 else 1
        for j in range(3):
            lock([(part-d*.13,.782,.58,.032),(part+d*.178,.412,1.428,.086/(j+1)),
                  (part+d*(.43-.104*j),.435-.11*j,1.117,.044/(j+1)),
                  (d*(.637-.242*j),.136-.061*j,.886+.088*j,.001)])
    if style==3:
        for k in range(-4,5):
            lock([(k*.064,.89,.589,.044),(k*.071,.696,1.117,.116),
                  (k*.132+.061,.291,1.163,.073),(k*.138+.129,.242+.046*np.cos(4*k),.997-.012*k*k,.002)])
    if style in (6,8):
        for s in (-1,1):
            for k in range(4):
                lock([(s*.012,-.461,.932,.02),(s*.154,-.447,.978,.037),
                      (s*.26,-.555,.922,.026),(s*(.308+.019*k),-.674+.027*k,.779-.008*k,.001)])
                lock([(s*k*.083,-.741,.767-.021*k,.045),
                      (s*(.077+.073*k),-.916,.793-.054*k,.133),
                      (s*.053,-1.011,.704,.121),(s*k*.036,-1.214-.6*(style==8)+.063*k,.677,.003)])
    return sweep(paths)


def fall():
    # Back hair moves around its own pivot, independently from the head.
    paths = []
    for j in range(-7,8):
        x = j/7
        paths.append(([(.73*x,.718,-.626,.184),(1.128*x,-.144,.271*x*x-1.45,.394),
                       (.861*x,-1.87,-.997+.31*x*x,.227),
                       (x+.169*np.cos(19*x),-3.73+.447*x*x+.19*np.cos(22*x),-.827-.147*np.cos(j),.008)],
                      (x*.67,0,-1),.674))
    return sweep(paths)


def robe():
    t,a = angles(53,92)
    y = t*1.438
    width = profile(y,[(0,.591),(.667,.339),(.78,.347),(1.01,.393),(1.197,.47),
                       (1.25,.478),(1.292,.382),(1.383,.201),(1.434,.13)])
    depth = profile(y,[(0,.39),(.712,.229),(.816,.237),(1.087,.269),(1.231,.237),(1.437,.135)])
    f = .009*np.cos(17*a+2.*t)*(.7+.35*np.sin(11.*y))
    x,z = (width+f)*np.sin(a),(depth+f)*np.cos(a)
    return grid(np.stack([x,y+a*0,z],2),np.stack([x,y+a*0],2))


def palm():
    t,a = angles(20,24)
    f = profile(t,[(0,.269),(.116,.704),(.283,.813),(.631,1.),(.823,.986),(1.,.127)])
    x = np.sin(a)*f*.086
    y = -np.cos(a)*f*.041+.019*np.sin(a)**2*t
    z = t*.202-.048+0*a
    return grid(np.stack([x,y,z],2),np.stack([x,z],2))


def digits():
    paths = []
    for j in range(4):
        x = (j-1.5)*.038
        r = [.021,.022,.02,.017][j]
        z = [.251,.261,.248,.221][j]
        paths.append(([(x,.002,.087,r*.67),(x*.978,.005,.151,r*1.16),
                       (x*1.165,.003,z+.037,r*1.12),(x*1.36,.035,z,.012)],(0,1,0),.991))
    paths.append(([(-.036,.005,.012,.022),(-.115,.026,.076,.049),
                   (-.12,.051,.183,.026),(-.128,.062,.176,.009)],(0,0,1),.91))
    return sweep(paths)


def meshes():
    yield 'palm',palm()
    yield 'fingers',digits()
    yield 'youth',face(False)
    yield 'maiden',face(True)
    yield 'coif',cap()
    yield 'mantle',fall()
    yield 'hanfu',robe()
    for j in range(9):
        yield 'hair'+str(j),locks(j)
