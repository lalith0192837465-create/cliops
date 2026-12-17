import type { StoredAlert } from "@/lib/alerts";

export type MonthlyDeliveryItem={clientName:string;period:string;url:string;draft:string;criticalAlerts:string[]};
export type DailyAlertDelivery={clientName:string;reportUrl:string|null;alert:StoredAlert};
export type AgencyDelivery={id:string;name:string;delivery_method:string;delivery_target:string|null;contact_email?:string|null};
const groups=(items:DailyAlertDelivery[])=>["critical","warning","info"].map((severity)=>({severity,items:items.filter((x)=>x.alert.severity===severity)})).filter((g)=>g.items.length);
function alertLine(x:DailyAlertDelivery):string{return `${x.clientName}: ${x.alert.message}${x.alert.investigation?` — ${x.alert.investigation}`:""}${x.reportUrl?` | ${x.reportUrl}`:""}`;}
function emailRecipient(agency:AgencyDelivery):string|null { return agency.delivery_method === "email" ? agency.delivery_target : (agency.contact_email || null); }
function mailto(agency:AgencyDelivery,subject:string,body:string):string {return `mailto:${encodeURIComponent(emailRecipient(agency)??"")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;}
async function sendEmail(agency:AgencyDelivery,subject:string,body:string):Promise<{ok:boolean;error?:string;mailto?:string}> {
 const apiKey=process.env.RESEND_API_KEY,from=process.env.RESEND_FROM_EMAIL;
 if(!apiKey||!from){console.warn(`Email is not configured for agency ${agency.id}; use the pre-filled mailto draft.`);return {ok:false,error:"Resend is not configured; a mailto draft is available but was not sent",mailto:mailto(agency,subject,body)};}
 const recipient=emailRecipient(agency);if(!recipient)return {ok:false,error:"Agency email recipient is missing"};
 try{const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:`Bearer ${apiKey}`,"content-type":"application/json"},body:JSON.stringify({from,to:[recipient],subject,text:body}),signal:AbortSignal.timeout(15000)});if(!response.ok)return {ok:false,error:`Resend returned ${response.status}`};return {ok:true};}catch(e){return {ok:false,error:e instanceof Error?e.message:"Email delivery failed"};}
}
export async function sendDailyAgencyAlerts(agency:AgencyDelivery,items:DailyAlertDelivery[]):Promise<{ok:boolean;channel:"slack"|"email"|"none";error?:string;mailto?:string}> {
 if(!items.length)return {ok:true,channel:"none"};
 const subject=`${agency.name}: ${items.length} new client alert${items.length===1?"":"s"}`;
 const severityGroups=groups(items);const body=severityGroups.map((g)=>`${g.severity.toUpperCase()}\n${g.items.map(alertLine).join("\n")}`).join("\n\n");
 if(agency.delivery_method==="slack"){
  const webhook=agency.delivery_target||process.env.SLACK_WEBHOOK_URL;
  if(webhook){const blocks=[{type:"header",text:{type:"plain_text",text:subject}},{type:"divider"},...severityGroups.flatMap((g)=>[{type:"section",text:{type:"mrkdwn",text:`*${g.severity.toUpperCase()}*`}},{type:"section",text:{type:"mrkdwn",text:g.items.map(alertLine).join("\n")}}])];
   try{const r=await fetch(webhook,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:subject,blocks}),signal:AbortSignal.timeout(15000)});if(r.ok)return {ok:true,channel:"slack"};console.error(`Slack delivery failed for agency ${agency.id}: HTTP ${r.status}`);}catch(e){console.error(`Slack delivery failed for agency ${agency.id}:`,e);}
  }else console.warn(`Slack webhook is not configured for agency ${agency.id}; falling back to email.`);
 }
 const recipient=emailRecipient(agency);
 if(agency.delivery_method==="slack"&&recipient){const fallback=await sendEmail(agency,subject,body);if(fallback.ok)return {...fallback,channel:"email"};return {ok:false,channel:"email",error:fallback.error,mailto:mailto(agency,subject,body)};}
 if(agency.delivery_method==="slack")return {ok:false,channel:"none",error:"Slack delivery failed and no fallback email is configured"};
 const result=await sendEmail(agency,subject,body);return {...result,channel:"email"};
}
export async function sendMonthlyAgencyDelivery(agency:AgencyDelivery,items:MonthlyDeliveryItem[]):Promise<{ok:boolean;error?:string}>{
 if(!items.length)return {ok:true};
 const anomalies=items.flatMap(i=>i.criticalAlerts.map(a=>`- ${i.clientName}: ${a}`));
 const links=items.map(i=>`${i.clientName} — ${i.period}\n${i.url}\nClient email draft:\n${i.draft}`).join("\n\n────────────────\n\n");
 const subject=`${agency.name}: monthly client reports (${items[0].period})`;
 const body=`${anomalies.length?`UNEXPLAINED OR HIGH-SEVERITY ALERTS — REVIEW FIRST\n${anomalies.join("\n")}\n\n`:""}Monthly reports are ready. Share these links with your clients when reviewed.\n\n${links}`;
 if(agency.delivery_method==="slack"&&agency.delivery_target){try{const r=await fetch(agency.delivery_target,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:`*${subject}*\n\n${body}`}),signal:AbortSignal.timeout(15000)});if(r.ok)return {ok:true};}catch(e){console.error("Monthly Slack delivery failed",e);}}
 if(agency.delivery_method==="slack"&&!emailRecipient(agency))return {ok:false,error:"Slack delivery failed and no fallback email is configured"};
 const recipient=emailRecipient(agency);if(recipient){const result=await sendEmail(agency,subject,body);return result.ok?{ok:true}:{ok:false,error:result.error};}
 return {ok:false,error:"No monthly delivery channel is configured"};
}
