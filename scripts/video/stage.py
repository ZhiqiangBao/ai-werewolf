"""Code-to-video. Render a validated edit as a 3D broadcast or directed short."""
import json
import sys
from math import sin, cos, atan2, pi
from pathlib import Path
import numpy as np
from stage_engine import Canvas, T, Y, Z, X, V, TAU, smooth
from stage_people import actor, link, GOLD, BRASS, PEARL
from stage_world import pavilion, table, focus_prop, glimmer, emblem, BEAM


def mix(a,b,u):
    return a+(b-a)*u


def orbit(seats, radius):
    return {n:Y(-i*TAU/len(seats)) @ T(0,0,-radius) for i,n in enumerate(seats)}


def shot(c, shots, frame, frames):
    j=max(i for i,s in enumerate(shots) if s['at']<=frame)
    s=shots[j]
    end=shots[j+1]['at'] if j+1<len(shots) else frames
    u=(frame-s['at'])/max(1,end-s['at']-1)
    travel=.4*u+.6*smooth(u)
    point=lambda key,to:mix(V(s[key]),V(s.get(to,s[key])),travel)
    eye=point('eye','endEye')
    aim=point('aim','endAim')
    c.camera(eye,aim,s['fov'],s.get('roll',0.)*(1.-u*.68))


def automatic(c, roots, s, dt, progress, transfer, travel, radius):
    n=s.get('seat')
    kind=s['kind']
    target=s.get('target')
    if transfer and dt>=transfer['at']-.36:
        # Pull above the line between any two seats. Follow the actual handoff.
        src=roots[transfer['from']][:3,3]
        dest=roots[transfer['to']][:3,3]
        if -.1 <= travel <= 1.23:
            center=mix(src,dest,.17+.65*smooth(travel))
            dist=np.linalg.norm(dest-src)
            peak=sin(pi*smooth(travel))
            c.camera(V([center[0]*.48+.68,5.69+dist*.54+peak,center[2]*.41+2.77]),
                     center*.552+V([0,1.28,0]),54+peak*4)
            return
        n=transfer['to'] if travel>1 else transfer['from']
    if kind=='seer.result' and target in roots:
        n=target
    if kind=='witch-choice' and progress>.56 and target in roots:
        n=target
    if kind=='dawn' and s['deaths']:
        n=s['deaths'][min(len(s['deaths'])-1,int(progress*len(s['deaths'])))]
    overview=kind=='phase' or n not in roots or (s['start']==0 and dt<1.78)
    if overview:
        angle=(.26-.38*progress) if n not in roots else atan2(-roots[n][0,3],-roots[n][2,3])+.34-.37*dt
        arm=radius*1.74
        c.camera((Y(angle)@T(0,1.98*radius+sin(dt),arm))[:3,3],V([0.,.83,0.]),55.)
        return
    r=roots[n]
    if s.get('seat')==n and kind=='wolf.chat' and .405<progress<.64:
        c.camera((r @ T(1.73-.22*progress,2.31,3.35))[:3,3],(r @ T(0.,1.45,.11))[:3,3],42)
    else:
        side=(1 if n%2==1 else -1)*(.79*sin(2.97*progress+.48)+.04)
        if transfer and dt>=transfer['at']:
            side = .62-.32*smooth(travel-1)
        push=.32*sin(pi*progress)
        if transfer:
            side = -.54+.4*sin(dt*1.1) if travel < 0 else .75-.32*smooth(travel-1)
        c.camera((r @ T(side,1.978+.182*cos(progress*3),3.69-push))[:3,3],
                 (r @ T(0,1.574,.13))[:3,3],45.5-.87*push)


def posture(n, s, t, dt, progress, transfer, travel, film, direction):
    focus=s.get('seat')
    talk=focus==n
    v=s['voice'][min(len(s['voice'])-1,int(dt*30+.1))] if talk else 0.
    kind=s['kind']
    target=s.get('target')
    awake=talk or (s['night'] and (kind=='wolf.chat' and n in direction or kind=='seer.result' and n in direction[:1]))
    sleep=1. if n in s['dead'] or s['night'] and not awake else 0.
    if kind=='phase' and s['night']:
        sleep=smooth(progress*2.3-(n%4)*.12)
    if kind=='dawn':
        sleep=1.-smooth(progress*3)
        if n in s['deaths']:
            sleep=1.
    if talk or transfer and n in (transfer['from'],transfer['to']):
        sleep=0.
    side=1. if not film or len(direction)==1 or n==direction[0] else -1.
    u=sin(t*3.1+n)
    if film:
        yaw=side*(.24+.21*sin(dt*1.74)) if len(direction)>1 else .24*sin(t*1.88)
    else:
        yaw=.11*sin(t*1.41+n)
    if talk:
        emph=(.5+.5*sin(dt*4.3))*(.55+.45*v)
        pose=dict(voice=v,speak=1.,yaw=yaw+sin(dt*1.63)*.19,nod=-.055+.083*sin(dt*3.53),
                  tilt=.069*sin(dt*2.45)+side*.052,lean=.077+.069*cos(dt*2.62),gaze=side*.37,
                  mood=.64 if kind=='wolf.chat' else .31,smirk=.63,lift=.066+emph*.51,
                  right=.063+.53*(.5+.5*cos(dt*2.24)),spread=.27+.21*sin(dt*1.7))
    else:
        pose=dict(voice=0.,sleep=sleep,yaw=yaw+side*.084*u,gaze=side*.62,tilt=.059*sin(t*1.68+n),
                  lean=.022+.061*sin(t*1.37+n),nod=.046*cos(dt*3.22),mood=-.17)
    if kind=='wolf.chat':
        if not talk and n in direction and not sleep:
            pose.update(nod=.046+.105*sin(dt*3.4),mood=.78,right=.28,yaw=side*.44)
        if talk:
            p=smooth((dt-1.)*1.4)-smooth((dt-5.38)*1.4)
            pose.update(lean=.093+.134*p,tilt=-side*(.044+.094*p),right=.15+.55*p+.21*u,
                        lift=.187+.18*sin(dt*2.66)+.17*smooth((progress-.69)*5.))
    if transfer and n in (transfer['from'],transfer['to']):
        giving=n==transfer['from']
        a=transfer['at']
        start=smooth((dt-a+.93)/1.31)
        release=smooth((travel-.51)*1.45)
        receive=smooth((travel-.42)*1.72)
        if giving:
            pose['curl1']=.486-.427*release
            pose['lift']=.1+.526*smooth((dt-2.96)*1.66)*(1.-smooth((dt-5.81)*1.42)) if talk else .092
            pose.update(sleep=0.,gaze=.66,yaw=.06+.339*start+.08*u,tilt=-.079+.159*start,
                        mood=.58-.36*start,nod=.06+.105*sin(3.28*dt),smirk=.584+.32*smooth((dt-.85)*2.),spread=.25,
                        lean=.083+.121*sin(pi*start),right=.16+.28*start-.365*release)
            pose['hand1']=[.48+.054*start,1.02+.166*start-.091*release,.61]
            if film:
                pose['hand1']=[.36+.267*start,1.061+.172*start-.175*release,.527+.087*start]
        else:
            pose.update(sleep=0.,smirk=0.,mood=-.53-.32*receive,lean=.014+.09*start-.186*receive,
                        lift=.07+.29*receive,nod=.04+.275*receive-.32*smooth((travel-1.)*2.5),yaw=-.41+.174*receive,
                        tilt=.076-.12*start,gaze=-.77+.493*receive,right=.065+.25*receive)
            pose['curl-1']=.068+.487*receive
            pose['hand-1']=[-.56,1.004+.168*receive,.586]
            if film:
                pose['hand-1']=[-.409-.202*receive,1.023+.213*receive,.532+.051*receive]
    if kind in ('seer-choice','seer.result','witch-choice'):
        magic=kind!='witch-choice'
        caster=focus or s.get('caster')
        if n==caster:
            force=1. if kind=='seer.result' else smooth(dt/.72)
            pose.update(sleep=0.,mood=.27 if magic else .74,
                        lean=.071+.085*(1.-force),yaw=.151+.17*force,nod=.112*force-.037,
                        right=.16+.24*force,lift=.15+.172*u,spread=.5,gaze=.65)
            pose['curl1']=.474
            pose['hand1']=[.47+.181*force,1.016+.287*force+.043*sin(t*5),.558]
        elif n==target:
            shock=smooth((progress-.45)*3.)
            pose.update(nod=-.054-.12*shock,lean=.06-.171*shock,mood=-.58,
                        tilt=.08-.116*shock,yaw=-.216,lift=.06+.157*shock)
    if kind=='dawn' and n in s['deaths']:
        fall=smooth(progress*2.6)
        pose.update(lean=.134*fall,tilt=side*.271*fall,nod=0.,mood=-.32,smirk=0.)
    return pose


def trail(c, a, b, t, u, color, height):
    def path(k):
        return mix(a,b,k)+V((.11*sin(TAU*k),height*4*k*(1-k),.11*sin(pi*k)))
    last=path(u)
    for j in range(1,25):
        q=max(0,u-.011*j)
        end=path(q)
        if np.linalg.norm(end-last)>.001:
            link(c,T(),last,end,.023*(1.-j/25),color,6.8)
        last=end
    center=path(u)
    glimmer(c,center,t,color,.63,.31)
    return center


def magic_fx(c,s,t,u,cast,film):
    kind=s['kind']
    n=s.get('seat') or next(iter(cast))
    if kind=='seer.result':
        n=s['caster']
    caster=cast[n]
    v=cast[s['target']][0]
    seer=kind!='witch-choice'
    tilt=-smooth((u-.21)*4)*1.93 if not seer else 0.
    hand=caster[1][1]
    focus_prop(c,hand,t,'seer' if seer else 'witch',tilt)
    color='84edff' if seer else '86ff68'
    origin=hand+V([.36*sin(-tilt),.18 if seer else .36*cos(tilt),0])
    if kind=='seer-choice':
        glimmer(c,origin,t,color,u)
        return origin,V([.094,.59,.77])
    q=smooth((u-(.03 if seer else .36))/(.57 if seer else .39))
    aim=v+V([0.,-.51,.39]) if film else v+V([0.,-.12,.044])
    center=trail(c,origin,aim,t,q,color,.38 if film else 1.13)
    if q>.81:
        for j in range(3):
            f=(t*.83+j/3)%1
            m=T(*v) @ T(0,-.8+1.69*f,0) @ Z(.217*sin(4*t))
            c.add('thin',m,(.765+.22*f,.38,.765+.22*f),color,5.6)
        glimmer(c,v,t,color,u,.93)
    return center,V([.047,.74,.89] if seer else [.14,.94,.19])

def hud(c,s,scene_id,dt,cast,film,active,fade):
    opacity=1.-fade
    if film:
        c.label('brand',47,52,.97*opacity,.86,0)
        c.label('view',1870,52,.89*opacity,1.,1)
    else:
        c.label('brand',32,63,opacity,1.,0)
        c.label('view',39,113,.92*opacity,1.,0)
        c.label('day'+str(scene_id),1862,70,opacity,1.,1)
        taken=[]
        for n in sorted(cast,key=lambda n: n!=active):
            x,y,w=c.xy(cast[n][0]+V([0.,1.085,0.]))
            if not 1.1<w<14 or not 152<x<1770 or not 172<y<745:
                continue
            if n!=active and w<5.4:
                continue
            if any(abs(x-a)<195 and abs(y-b)<61 for a,b in taken):
                continue
            taken.append((x,y))
            c.label('seat'+str(n),x,y,opacity*(1. if n==active else .84),.85 if n==active else .74)
        trans=s.get('transfer')
        if dt>(trans['at']+.72 if trans else .8):
            c.label('info'+str(scene_id),1844,158,opacity,.94,1)
    if s.get('seat'):
        c.label('mic'+str(s['seat']),960,52 if film else 865,opacity,.98)
    for j,cue in enumerate(s['captions']):
        if cue['start']<=dt<cue['end']:
            c.label('sub'+str(scene_id)+'_'+str(j),960,1021 if film else 967,opacity)
            break


def render(c,job,index,frame):
    seats,film=job['seats'],job['film']
    s=job['scenes'][index]
    t=(s['start']+frame)/30.
    dt=frame/30.
    u=frame/s['frames']
    active=s.get('seat')
    kind=s['kind']
    night=1. if s['night'] else .13
    if kind=='phase':
        night=.13+.87*smooth(u*1.74) if s['night'] else 1.-.87*smooth(u*1.74)
    if kind=='dawn':
        night=1.-.92*smooth(u*1.74)
    transfer=s.get('transfer')
    travel=(dt-transfer['at']-.15)/1.45 if transfer else 0
    if transfer and kind=='badge.transfer':
        travel=(dt-.54)/1.81
    if film:
        direction=s['direction']['seats']
        if len(direction)==2:
            roots={direction[0]:T(-1.047,0,0) @ Y(.518),direction[1]:T(1.047,0,.086) @ Y(-.578)}
        else:
            roots={direction[0]:T()}
        shot(c,s['direction']['shots'],frame,s['frames'])
    else:
        direction=job.get('wolves',[]) if kind=='wolf.chat' else [active or s.get('caster')]
        radius=max(3.27,len(seats)*.393)
        roots=orbit(seats,radius)
        automatic(c,roots,s,dt,u,transfer,travel,radius)
    pavilion(c,t,film,night)
    if not film:
        dead=set(s['dead'])
        if kind=='dawn' and u>.33:
            dead.update(s['deaths'])
        table(c,roots,active,t,night,radius-.398,dead)
    else:
        c.add('box',T(0,.732,1.184),(4.,.097,.273),BEAM,2)
        for y in (.701,.805):
            c.add('box',T(0,y,1.462),(4.,.012,.014),BRASS,1)
        for j in (-1,1):
            c.add('rod',T(1.647*j,.938,.827),(.106,.06,.106),GOLD,1)
            c.add('rod',T(1.647*j,1.141,.827),(.067,.184,.067),PEARL)
            c.add('bead',T(1.647*j,1.397,.827) @ Z(.12*sin(t*7)),(.048,.118,.048),'ff9626',9)
    cast={}
    for n,r in roots.items():
        # Keep offscreen hands in the same coordinate system as the props.
        pose=posture(n,s,t,dt,u,transfer,travel,film,direction)
        if film and len(direction)==2 and n==direction[1] and kind=='badge.transfer':
            interest=smooth((u-.49)*2.7)
            pose.update(mood=-.41+interest*.96,smirk=interest,yaw=-.37+.17*interest,tilt=-.09*interest)
        cast[n]=actor(c,r,n,t,pose)
    point=V([0.,1.57,1.56 if film else 0.])
    glow=V([.77,.32,.207]) if film else V([.52,.25,.09])
    if transfer:
        a=cast[transfer['from']][1][1]+V([0.,.165,0.])
        b=cast[transfer['to']][1][0]+V([0.,.165,0.])
        r=smooth(travel)
        if 0.<r<1.:
            point=trail(c,a,b,t,r,'ffb545',.293 if film else 1.45)
        else:
            point=mix(a,b,r)
        front=atan2(c.eye[0]-point[0],c.eye[2]-point[2])
        pitch=-atan2(c.eye[1]-point[1],max(.3,np.linalg.norm((c.eye-point)[[0,2]])))
        emblem(c,point,t,.92+.43*sin(pi*r),front+r*TAU,pitch*.9,.13*sin(t*5))
        glow=V([.428,.199,.04])*(1.+1.42*sin(pi*r))
    source=s.get('caster') if kind=='seer.result' else active
    if kind in ('seer-choice','seer.result','witch-choice') and s.get('target') in cast and source in cast:
        point,glow=magic_fx(c,s,t,u,cast,film)
    if kind=='dawn':
        for n in s['deaths']:
            if n in cast:
                p=cast[n][0]
                glimmer(c,p+V([0.,u*.64,0.]),t,'8bf6ff' if n==s.get('caster') else '99fc9e',1.-u,.85)
    fade=0.
    if index+1==len(job['scenes']):
        fade=smooth((frame+1-s['frames']+19)/19)
    hud(c,s,index,dt,cast,film,active,fade)
    return c.draw(t,night,film,point,glow,fade)


def main():
    job=json.loads(Path(sys.argv[1]).read_text('utf-8'))
    test=len(sys.argv)>2
    c=Canvas(int(sys.argv[2]) if test else 1920,job['atlas'])
    if test:
        for tick in sys.argv[3:]:
            frame=int(tick)
            i=max(i for i,s in enumerate(job['scenes']) if s['start']<=frame)
            sys.stdout.buffer.write(render(c,job,i,frame-job['scenes'][i]['start']))
        return
    for i,s in enumerate(job['scenes']):
        for frame in range(s['frames']):
            sys.stdout.buffer.write(render(c,job,i,frame))
        print('Rendered',s['id'],s['frames'],'frames',file=sys.stderr,flush=True)


if __name__=='__main__':
    main()
