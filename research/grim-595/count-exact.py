import sys,re,glob,os,collections,itertools
root=sys.argv[1]
def load(kind):
    out={}
    for d in sorted(glob.glob(root+'/skills/*/')):
        s=os.path.basename(d.rstrip('/\\'))
        fs=[]
        for f in glob.glob(d+'**/*.md',recursive=True):
            r=os.path.relpath(f,d).replace('\\','/')
            b=os.path.basename(r)
            if kind=='SKILL' and r!='SKILL.md': continue
            if kind=='LOADED' and (b.lower() in('readme.md','contract.md','contract.changelog.md') or r.startswith(('assets/','examples/'))): continue
            if kind=='CONTRACT' and b!='CONTRACT.md': continue
            fs.append((r,open(f,encoding='utf-8').read()))
        if fs: out[s]=fs
    return out
def words(t):
    t=re.sub(r'<!--.*?-->',' ',t,flags=re.S)
    return re.findall(r"[a-z0-9]+(?:['’][a-z]+)?",t.lower())
for kind in('SKILL','LOADED','CONTRACT'):
    c=load(kind); print('\n###',kind,{s:len(fs) for s,fs in c.items()})
    W={s:[words(t) for _,t in fs] for s,fs in c.items()}
    tot=sum(len(w) for ws in W.values() for w in ws); print('words',tot,{s:sum(map(len,ws)) for s,ws in W.items()})
    for n in(6,8,12):
        idx=collections.defaultdict(set)
        for s,ws in W.items():
            for w in ws:
                for i in range(len(w)-n+1): idx[tuple(w[i:i+n])].add(s)
        cov={};extra=0;runs=collections.Counter()
        for s,ws in W.items():
            k=0
            for w in ws:
                m=[False]*len(w)
                for i in range(len(w)-n+1):
                    if len(idx[tuple(w[i:i+n])])>1:
                        for j in range(i,i+n): m[j]=True
                k+=sum(m)
                i=0
                while i<len(w):
                    if m[i]:
                        j=i
                        while j<len(w) and m[j]: j+=1
                        who=set.intersection(*[idx[tuple(w[x:x+n])] for x in range(i,j-n+1) if len(idx[tuple(w[x:x+n])])>1]) or {'*'}
                        runs[(' '.join(w[i:j]),s)]=j-i; i=j
                    else: i+=1
            cov[s]=k
        print(f'n={n}: covered {sum(cov.values())} = {100*sum(cov.values())/tot:.2f}%',{s:f"{v} ({100*v/max(1,sum(map(len,W[s]))):.1f}%)" for s,v in cov.items()})
        if n==8 and kind!='CONTRACT':
            for (t,s),l in runs.most_common(45): print('   ',l,s,'|',t[:230])
