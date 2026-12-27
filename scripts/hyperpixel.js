(async () => {
  await globalThis.SonuviControllerAuth?.ready;
  const image=document.getElementById('frame');
  let tag='', current='', lastSuccess=Date.now();
  async function refresh() {
    try {
      const response=await fetch('/display/hyperpixel.png',{headers:tag?{'If-None-Match':tag}:{},signal:AbortSignal.timeout(9000)});
      if(response.status!==304) {
        if(!response.ok) throw Error('Frame unavailable');
        const next=URL.createObjectURL(await response.blob());
        image.src=next;
        image.hidden=false;
        if(current) URL.revokeObjectURL(current);
        current=next;
        tag=response.headers.get('ETag')||'';
      }
      lastSuccess=Date.now();
    } catch {
      if(Date.now()-lastSuccess>45000) { image.hidden=true; tag=''; }
    } finally { setTimeout(refresh,3000); }
  }
  refresh();
})();
