// Disabled after the fictional smoke passed. No Plaid calls or client data.
const cors={"Access-Control-Allow-Origin":"https://money-reboot-demo.onrender.com","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Cache-Control":"no-store","Vary":"Origin"};
Deno.serve(req=>req.method==="OPTIONS"?new Response(null,{status:204,headers:cors}):new Response(JSON.stringify({error:"qa_disabled"}),{status:403,headers:{"Content-Type":"application/json",...cors}}));
