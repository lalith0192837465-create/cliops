export type MonthlyDeliveryItem={clientName:string;period:string;url:string;draft:string;criticalAlerts:string[]};
export async function sendMonthlyAgencyDelivery(agency:{name:string;delivery_method:string;delivery_target:string},items:MonthlyDeliveryItem[]):Promise<{ok:boolean;error?:string}>{
 if(!items.length)return {ok:true};
 const anomalies=items.flatMap(i=>i.criticalAlerts.map(a=>`- ${i.clientName}: ${a}`));
 const links=items.map(i=>`${i.clientName} — ${i.period}\n${i.url}\nClient email draft:\n${i.draft}`).join("\n\n────────────────\n\n");
 const subject=`${agency.name}: monthly client reports (${items[0].period})`;
 const body=`${anomalies.length?`UNEXPLAINED OR HIGH-SEVERITY ALERTS — REVIEW FIRST\n${anomalies.join("\n")}\n\n`:""}Monthly reports are ready. Share these links with your clients when reviewed.\n\n${links}`;
 try{
  if(agency.delivery_method==="slack"){
   const target=agency.delivery_target||process.env.SLACK_WEBHOOK_URL;if(!target)return {ok:false,error:"Slack delivery target is not configured"};
   const response=await fetch(target,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:`*${subject}*\n\n${body}`}),signal:AbortSignal.timeout(15000)});
   if(!response.ok)return {ok:false,error:`Slack delivery returned ${response.status}`};return {ok:true};
  }
  if(agency.delivery_method==="email"){
   const apiKey=process.env.RESEND_API_KEY,from=process.env.RESEND_FROM_EMAIL;
   if(!apiKey||!from)return {ok:false,error:"Resend API key or verified sender (RESEND_FROM_EMAIL) is not configured"};
   const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:`Bearer ${apiKey}`,"content-type":"application/json"},body:JSON.stringify({from,to:[agency.delivery_target],subject,text:body}),signal:AbortSignal.timeout(15000)});
   if(!response.ok)return {ok:false,error:`Resend delivery returned ${response.status}`};return {ok:true};
  }
  return {ok:false,error:`Unsupported agency delivery method: ${agency.delivery_method}`};
 }catch(error){return {ok:false,error:error instanceof Error?error.message:"Agency delivery failed"};}
}
