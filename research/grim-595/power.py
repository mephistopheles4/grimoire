import random,math,itertools
random.seed(595)
sig=lambda x:1/(1+math.exp(-x))
def trial(K,A,C,R,d,sa,base=1.4,sc=1.0,si=.5):
    # K skills, A authorings per arm, C cases, R runs; checks as one pass/fail per run
    diffs=[]
    for k in range(K):
        cases=[random.gauss(base,sc) for _ in range(C)]
        inter=[random.gauss(0,si) for _ in range(C)]
        for a in range(A):
            r=[]
            for arm in(0,1):
                q=random.gauss(0,sa); n=0
                for c in range(C):
                    p=sig(cases[c]+q+(d+inter[c] if arm else 0)); n+=sum(random.random()<p for _ in range(R))
                r.append(n/(C*R))
            diffs.append(r[1]-r[0])
    return diffs
def ptest(ds):
    n=len(ds);o=abs(sum(ds))-1e-12
    if n<=8: s=[abs(sum(x*y for x,y in zip(ds,z))) for z in itertools.product((1,-1),repeat=n)]
    else: s=[abs(sum(x if random.random()<.5 else -x for x in ds)) for _ in range(400)]
    return sum(x>=o for x in s)/len(s)
for (K,A,C,R) in((4,1,6,6),(4,2,6,3),(4,3,6,2),(4,4,6,2),(6,3,6,2)):
    for sa in(.3,.6):
        out=[]
        for d in(0,.5,.8,1.2):
            T=500; ts=[trial(K,A,C,R,d,sa) for _ in range(T)]
            pt=sum(sum(t)/len(t) for t in ts)/T
            out.append(f"{100*pt:+.0f}pts:{sum(ptest(t)<=.05 for t in ts)/T:.2f}")
        print(f"skills{K} authorings{A} cases{C} runs{R} -> {K*A*C*R*2} runs, authoring sd {sa}:",' '.join(out))
