# 동시 통화 N개를 실제 속도로 흉내 내 WiseN AI 엔진(→ BMT LLM·임베딩 서버)에 부하를 준다.
# 통화 1건(3분): 고객 발화 약 13초마다 TA → 지식 추천 → 추천 답변, 종료 시 요약 + AI QA. 통화가 끝나면 새 통화가 바로 시작(동시 N 유지).
import asyncio, json, random, sys, time, os, httpx
# 사용: ENGINE_API_KEY=... BASE=http://127.0.0.1:8000 python load.py 5,10,20,30 150   (동시 통화 단계, 단계당 초)
# 결과: 단계마다 엔드포인트별 p50/p95/max(ms)·오류 수. 앞 20초는 워밍으로 제외.
EK=os.environ.get('ENGINE_API_KEY',''); H={'X-API-Key':EK,'Content-Type':'application/json'}
L=[json.loads(x) for x in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'requests.jsonl'), encoding='utf-8')]
qa_tpl=[x['body'] for x in L if x['p']=='qa/score']; kms=[n for x in L if x['p']=='assist/answer' for n in x['body']['kms_nos']]
hist=[x['body']['history'] for x in L if x['p']=='summary/consult']
CALL_S=float(os.environ.get('CALL_S',180)); GAP=float(os.environ.get('GAP',13))
def transcript():
    h=[]; 
    while len(h)<30: h+=random.choice(hist)
    return h[:30]
R=[]  # (kind, start, ms, status, n)
async def post(c, kind, body, n):
    t=time.time()
    try:
        r=await c.post('/'+kind, json=body, timeout=60); st=r.status_code
        if st==200:
            j=r.json(); st=200 if j.get('status','ok') in ('ok','partial') else 'S:'+str(j.get('status'))  # partial = 고른 지식에 답이 없음(정상 응답)
    except Exception as e: st=type(e).__name__
    R.append((kind,t,(time.time()-t)*1000,st,n))
async def call(c, n, stop, phase):
    first=True
    while time.time()<stop:
        tr=transcript(); cid=f'LT{n}-{random.randrange(10**6)}'; k=0
        t_end=time.time()+CALL_S*(1-phase if first else 1); first=False
        while time.time()<t_end and time.time()<stop:
            await asyncio.sleep(random.uniform(GAP*0.6,GAP*1.4)); k=min(len(tr),k+2)
            h=tr[:k]; last=next((list(x.values())[0] for x in reversed(h) if 'customer' in x),'문의드립니다')
            await post(c,'ta/analyze',{'conversation_id':cid,'history':h},n)
            await asyncio.gather(post(c,'assist/recommend',{'conversation_id':cid,'cntnt':last,'history':h[-5:],'top_k':3},n),
                                 post(c,'assist/answer',{'conversation_id':cid,'cntnt':last,'history':h[-5:],'kms_nos':random.sample(kms,3)},n))
        if time.time()>=stop: break
        await post(c,'summary/consult',{'conversation_id':cid,'history':tr,'kms_refs':random.sample(kms,3)},n)
        q=dict(random.choice(qa_tpl)); q['history']=tr; q['conversation_id']=cid
        asyncio.create_task(post(c,'qa/score',q,n))
async def step(N, dur):
    async with httpx.AsyncClient(base_url=os.environ.get('BASE','http://127.0.0.1:8000'), headers=H, limits=httpx.Limits(max_connections=1000)) as c:
        stop=time.time()+dur; await asyncio.gather(*[call(c,N,stop,random.random()) for _ in range(N)]); await asyncio.sleep(5)
def pct(a,p): a=sorted(a); return a[min(len(a)-1,int(len(a)*p))] if a else 0
async def main():
    steps=[int(x) for x in sys.argv[1].split(',')]; dur=float(sys.argv[2]) if len(sys.argv)>2 else 150
    for N in steps:
        t0=time.time(); await step(N,dur)
        rs=[r for r in R if r[4]==N and r[1]>t0+20]  # 앞 20초(워밍) 제외
        line={'N':N}
        for k in ['ta/analyze','assist/recommend','assist/answer','summary/consult','qa/score']:
            m=[r[2] for r in rs if r[0]==k and r[3]==200]; bad=sum(1 for r in rs if r[0]==k and r[3]!=200)
            line[k]={'n':len(m),'p50':round(pct(m,.5)),'p95':round(pct(m,.95)),'max':round(max(m) if m else 0),'err':bad}
        print(json.dumps(line,ensure_ascii=False),flush=True)
    json.dump(R,open(os.environ.get('RAW','loadtest-raw.json'),'w'))
asyncio.run(main())
