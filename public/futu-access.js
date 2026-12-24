(()=>{
 const request=window.fetch.bind(window)
 const base='https://n1-longbridge.johnnywwy.com'
 const old='futu-access-v1', current='futu-device-v2'
 const oldKey=localStorage.getItem(old)
 const migration=oldKey&&!localStorage.getItem(current)
   ? request(base+'/api/devices/enroll',{method:'POST',headers:{'x-api-key':oldKey,'Content-Type':'application/json'},
     body:JSON.stringify({name:navigator.platform+' · 原设备'}),redirect:'error'}).then(async r=>{
       if(!r.ok)return
       const {token}=await r.json()
       if(token){localStorage.setItem(current,token);localStorage.removeItem(old)}
     }).catch(()=>{}) : Promise.resolve()
 window.fetch=async(input,opts={})=>{
   const u=new URL(input.url||input,location.href)
   if(u.origin!==base||!/^\/api\/(stocks$|intraday-signals\/|push\/|devices(?:\/|$))/.test(u.pathname))return request(input,opts)
   await migration
   const headers=new Headers(opts.headers)
   const token=localStorage.getItem(current)
   if(token&&!headers.has('x-api-key'))headers.set('x-api-key',token)
   const response=await request(input,{...opts,headers,redirect:'error',cache:'no-store'})
   if(response.status===401&&token&&headers.get('x-api-key')===token&&localStorage.getItem(current)===token){
     localStorage.removeItem(current)
     window.dispatchEvent(new Event('watch-revoked'))
   }
   if(response.ok&&u.pathname==='/api/push/subscriptions'&&opts.method==='POST'&&token){
     const endpoint=JSON.parse(opts.body).subscription?.endpoint
     if(endpoint)await request(base+'/api/devices/link',{method:'POST',headers:{'x-api-key':token,'Content-Type':'application/json'},body:JSON.stringify({endpoint}),redirect:'error'})
   }
   return response
 }
})()
