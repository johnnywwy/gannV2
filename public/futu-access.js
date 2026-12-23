(()=>{
 const request=window.fetch.bind(window)
 const name='futu-access-v1'
 let asked=false
 window.fetch=async(input,opts={})=>{
   const u=new URL(input.url||input,location.href)
   if(u.origin!=='https://n1-longbridge.johnnywwy.com'||(u.pathname!=='/api/stocks'&&!u.pathname.startsWith('/api/intraday-signals/')))return request(input,opts)
   let key=localStorage.getItem(name)
   if(!key&&!asked){
     asked=true
     key=prompt('输入富途自选访问密钥。仅在自己的设备上使用，验证成功后此浏览器将保存密钥。')?.trim()
   }
   if(!key)return new Response('{}',{status:401})
   const headers=new Headers(opts.headers)
   headers.set('x-api-key',key)
   const response=await request(input,{...opts,headers,redirect:'error'})
   if(response.ok)localStorage.setItem(name,key)
   else if(response.status===401){localStorage.removeItem(name);asked=false}
   return response
 }
})()
