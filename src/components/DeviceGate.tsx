import {useState,useEffect,useCallback,type ReactNode} from 'react'
import {Button,Card,Input,Modal,Popconfirm,Spin} from 'antd'

const base='https://n1-longbridge.johnnywwy.com/api/devices'
const storage='futu-device-v2'
type Device={id:string;name:string;created:string;current:boolean}
type Pair={code:string;token:string;expires:number}
const post=(path:string,data:object)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
const label=()=>/iPhone|iPad|Android|Macintosh|Windows/.exec(navigator.userAgent)?.[0]||'浏览器'

export default function DeviceGate({children}:{children:ReactNode}){
 const [devices,setDevices]=useState<Device[]|null>()
 const [name,setName]=useState(label)
 const [pair,setPair]=useState<Pair>()
 const [code,setCode]=useState('')
 const [review,setReview]=useState('')
 const [manage,setManage]=useState(false)
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const refresh=useCallback(async()=>{
   try{
     const r=await fetch(base)
     if(r.status===401){setDevices(null);setManage(false);return}
     if(!r.ok)throw Error()
     setDevices((await r.json()).devices)
     setError('')
   }catch{setError('设备服务连接失败，请重试。')}
 },[])
 useEffect(()=>{
   void refresh()
   const reset=()=>{setDevices(null);setManage(false);setReview('');setCode('')}
   const visible=()=>{if(!document.hidden)void refresh()}
   const timer=setInterval(visible,30000)
   window.addEventListener('watch-revoked',reset)
   document.addEventListener('visibilitychange',visible)
   return ()=>{clearInterval(timer);window.removeEventListener('watch-revoked',reset);document.removeEventListener('visibilitychange',visible)}
 },[refresh])
 useEffect(()=>{
   if(!devices)return
   const token=localStorage.getItem(storage)
   if(!token||!('serviceWorker' in navigator))return
   void navigator.serviceWorker.getRegistration().then(reg=>reg?.pushManager?.getSubscription()).then(sub=>{
     if(sub&&token===localStorage.getItem(storage))return post('/link',{endpoint:sub.endpoint})
   }).catch(()=>{})
 },[!!devices])
 useEffect(()=>{
   if(!pair)return
   let done=false
   const timer=setInterval(async()=>{
     if(Date.now()>=pair.expires){setPair(undefined);setError('配对码已过期，请重新生成。');return}
     try{
       const r=await fetch(base,{headers:{'x-api-key':pair.token}})
       if(!done&&r.ok){
         const result=await r.json()
         if(done)return
         localStorage.setItem(storage,pair.token)
         localStorage.removeItem('futu-access-v1')
         setPair(undefined);setDevices(result.devices);setError('')
       }
     }catch{ /* retry during pairing */ }
   },3000)
   return ()=>{done=true;clearInterval(timer)}
 },[pair])
 async function run(fn:()=>Promise<void>){
   setBusy(true);setError('')
   try{await fn()}catch{setError('操作未完成，请检查网络后重试。')}finally{setBusy(false)}
 }
 const notice=error&&<p role="alert" className="my-2 text-sm text-amber-600">{error}</p>
 if(!devices)return <main className="mx-auto max-w-md px-4 pt-12">
   <Card title="富途自选 · 设备授权">
    {devices===undefined ? (error?<Button onClick={()=>void refresh()}>重新连接</Button>:<Spin/>) : pair?
      <div className="space-y-3">
       <p>在已授权设备上打开「自选 → 设备管理」，输入下方配对码并确认。</p>
       <div className="rounded-lg bg-blue-500/10 py-5 text-center font-mono text-2xl font-bold tracking-wider">{pair.code.match(/.{4}/g)?.join(' ')}</div>
       <p>5 分钟内有效。批准后会自动打开，请保持此页面开启。</p>
       <p className="text-xs text-muted">首台设备可用 ARM 管理员配对工具批准。</p>
       <Button onClick={()=>setPair(undefined)}>返回</Button>
      </div>:
      <div className="space-y-4">
       <p>此设备还未授权。为它起个名字，方便以后识别和移除。</p>
       <Input aria-label="设备名称" maxLength={48} value={name} onChange={e=>setName(e.target.value)}/>
       <Button block type="primary" loading={busy} disabled={!name.trim()} onClick={()=>run(async()=>{
         const r=await post('/pair',{name})
         if(!r.ok)throw Error()
         setPair({...await r.json(),expires:Date.now()+300000})
       })}>生成配对码</Button>
      </div>}
    {notice}
   </Card>
 </main>
 return <>
   <div className="mx-auto flex max-w-4xl justify-end px-3 pt-2"><Button type="link" size="small" onClick={()=>{setManage(true);void refresh()}}>设备管理</Button></div>
   {children}
   <Modal open={manage} title="设备管理" footer={null} onCancel={()=>{setManage(false);setCode('');setReview('')}}>
    <p className="mb-2">输入新设备显示的 12 位配对码。只批准你自己的设备。</p>
    <div className="flex gap-2">
      <Input aria-label="配对码" inputMode="numeric" placeholder="0000 0000 0000" value={code} onChange={e=>{setCode(e.target.value.replace(/\D/g,'').slice(0,12));setReview('')}}/>
      <Button type="primary" loading={busy} disabled={code.length!==12} onClick={()=>run(async()=>{
        const r=await post('/approve',{code,confirm:!!review})
        if(!r.ok){setReview('');setError('配对码无效或已过期。');return}
        if(!review){setReview((await r.json()).name);return}
        setCode('');setReview('');await refresh()
      })}>{review?'确认批准':'核对设备'}</Button>
    </div>
    {review&&<p className="my-3">批准「{review}」后，它可以查看自选、管理提醒、批准和移除其他设备。</p>}
    {notice}
    <h3 className="mt-6 mb-2 font-semibold">已授权设备 · {devices.length}</h3>
    {devices.map(d=><div key={d.id} className="flex items-center justify-between gap-2 border-t border-separator py-3">
      <div className="min-w-0 break-all">{d.name}<div className="text-xs text-muted">{new Date(d.created).toLocaleString('zh-CN')}</div></div>
      {d.current?<span className="shrink-0 text-blue-500">本机</span>:<Popconfirm title="移除此设备并停止关联的网页推送？" okText="移除" cancelText="取消" onConfirm={()=>run(async()=>{
        const r=await fetch(base+'/'+d.id,{method:'DELETE'})
        if(!r.ok)throw Error()
        await refresh()
      })}><Button danger size="small">移除</Button></Popconfirm>}
    </div>)}
   </Modal>
 </>
}
