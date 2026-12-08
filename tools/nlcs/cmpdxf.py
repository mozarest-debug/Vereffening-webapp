import sys, collections
def ents(p):
    L=open(p,encoding='utf-8',errors='replace').read().split('\n'); pairs=[(L[i].strip(),L[i+1].rstrip('\r')) for i in range(0,len(L)-1,2)]
    # alleen ENTITIES-sectie
    s=next(i for i,(c,v) in enumerate(pairs) if c=='2' and v=='ENTITIES'); e=next(i for i in range(s,len(pairs)) if pairs[i]==('0','ENDSEC'))
    out=[]; cur=None
    for c,v in pairs[s+1:e]:
        if c=='0': cur=[v,[]]; out.append(cur)
        else: cur[1].append((c,v))
    return out
a,b=ents(sys.argv[1]),ents(sys.argv[2])
print('entiteiten', len(a), len(b), collections.Counter(x[0] for x in a)-collections.Counter(x[0] for x in b), collections.Counter(x[0] for x in b)-collections.Counter(x[0] for x in a))
if len(a)==len(b):
    diffs=collections.Counter(); other=0
    for (ta,ga),(tb,gb) in zip(a,b):
        if ta!=tb or len(ga)!=len(gb): other+=1; continue
        for (ca,va),(cb,vb) in zip(ga,gb):
            if ca!=cb: other+=1; continue
            if va==vb: continue
            if ca in('5',): continue  # handle
            try: d=round(float(vb)-float(va),4); diffs[(ca,d)]+=1
            except: other+=1
    print('verschillen (groepscode, Δ):', sorted(diffs.items(), key=lambda x:-x[1])[:14], 'overig', other)
