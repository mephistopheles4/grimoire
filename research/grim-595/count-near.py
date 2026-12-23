import sys,re,glob,os,math,collections
root=sys.argv[1]
def files(s,which):
    d=f'{root}/skills/{s}/'
    for f in glob.glob(d+'**/*.md',recursive=True):
        r=os.path.relpath(f,d).replace('\\','/');b=os.path.basename(r).lower()
        c=b=='contract.md'
        if which=='contract': ok=c
        else: ok=not(c or b in('readme.md','contract.changelog.md') or r.startswith(('assets/','examples/')))
        if ok: yield r,open(f,encoding='utf-8').read()
W=lambda t:re.findall(r"[a-z0-9]+(?:['’][a-z]+)?",t.lower())
def units(t):
    t=re.sub(r'<!--.*?-->',' ',t,flags=re.S)
    out=[];buf=[]
    for l in t.split('\n')+['']:
        if not l.strip() or re.match(r'\s*([-*|#]|\d+\.)',l):
            if buf: out.append(' '.join(buf)); buf=[]
            if l.strip(): buf=[l]
        else: buf.append(l)
    r=[]
    for p in out: r+=re.split(r'(?<=[.!?])["”*)]*\s+(?=[A-Z*`"])',p)
    return [u.strip() for u in r if len(W(u))>=6]
sk=['contract','eagle-eye','groundtrack','head-chef','incantation','oracle']
U=[(s,r,u,W(u)) for s in sk for r,t in files(s,'loaded') for u in units(t)]
df=collections.Counter(w for *_,w in U for w in set(w)); N=len(U)
idf={k:math.log(N/v)+.1 for k,v in df.items()}
def vec(w):
    c=collections.Counter(w); v={k:n*idf[k] for k,n in c.items()}; z=math.sqrt(sum(x*x for x in v.values())); return {k:x/z for k,x in v.items()}
V=[vec(x[3]) for x in U]
inv=collections.defaultdict(list)
for i,v in enumerate(V):
    for k in v: inv[k].append(i)
best={};pairs=[]
for i,v in enumerate(V):
    sc=collections.defaultdict(float)
    for k,x in v.items():
        for j in inv[k]:
            if U[j][0]!=U[i][0]: sc[j]+=x*V[j][k]
    if sc:
        j=max(sc,key=sc.get); best[i]=sc[j]
        if i<j or best.get(j,0)<sc[j]: pairs.append((sc[j],i,j))
tot=sum(len(x[3]) for x in U); print('sentences',N,'words',tot)
for th in(.9,.8,.7,.6,.5,.45):
    c=[i for i in best if best[i]>=th]; print(th,len(c),'sentences',f'{100*sum(len(U[i][3]) for i in c)/tot:.2f}% words')
seen=set()
for s,i,j in sorted(pairs,reverse=True):
    if (j,i) in seen or s<.42: continue
    seen.add((i,j)); print(f'{s:.2f} {U[i][0]}/{U[i][1]} | {U[i][2][:170]}\n      {U[j][0]}/{U[j][1]} | {U[j][2][:170]}')
print('\n## own contract vs own loaded text, 8-word runs, share of loaded text also in its contract')
for s in sk:
    g=set()
    for _,t in files(s,'contract'):
        w=W(re.sub(r'<!--.*?-->',' ',t,flags=re.S)); g|={tuple(w[i:i+8]) for i in range(len(w)-7)}
    a=b=0
    for r,t in files(s,'loaded'):
        w=W(re.sub(r'<!--.*?-->',' ',t,flags=re.S)); m=[0]*len(w)
        for i in range(len(w)-7):
            if tuple(w[i:i+8]) in g: m[i:i+8]=[1]*8
        a+=sum(m);b+=len(w)
    print(s,f'{a}/{b} = {100*a/b:.0f}%')
