import { randomBytes } from "node:crypto";
import { computeScorecard, type CampaignRow, type MetricRow, type Scorecard, type SourceHealth } from "@/lib/math";
import { generateNarrative, type Narrative } from "@/lib/model";
import { renderReport } from "@/lib/report";
import { sendMonthlyAgencyDelivery, type MonthlyDeliveryItem } from "@/lib/delivery";

export type MonthWindow = { period:string; priorPeriod:string; comparisonLabel:string; start:string; end:string; priorStart:string; priorEnd:string };
const pad=(n:number)=>String(n).padStart(2,"0");
function monthWindow(year:number,month:number):{start:string;end:string}{const start=`${year}-${pad(month)}-01`;const last=new Date(Date.UTC(year,month,0)).getUTCDate();return {start,end:`${year}-${pad(month)}-${pad(last)}`};}
export function reportingWindow(now=new Date(), config?:Record<string,unknown>):MonthWindow {
 const y=now.getUTCFullYear(),m=now.getUTCMonth()+1;const base=new Date(Date.UTC(y,m-2,1));const period=`${base.getUTCFullYear()}-${pad(base.getUTCMonth()+1)}`;
 const basis=config?.compareBasis;let prior=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()-1,1));
 if(basis==="prior_year")prior=new Date(Date.UTC(base.getUTCFullYear()-1,base.getUTCMonth(),1));
 if(basis==="custom"&&typeof config?.customPeriod==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(config.customPeriod)){const [cy,cm]=config.customPeriod.split("-").map(Number);prior=new Date(Date.UTC(cy,cm-1,1));}
 const priorPeriod=`${prior.getUTCFullYear()}-${pad(prior.getUTCMonth()+1)}`;const cur=monthWindow(base.getUTCFullYear(),base.getUTCMonth()+1);const old=monthWindow(prior.getUTCFullYear(),prior.getUTCMonth()+1);
 const comparisonLabel=`vs ${new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric",timeZone:"UTC"}).format(prior)}`;
 return {period,priorPeriod,comparisonLabel,...cur,priorStart:old.start,priorEnd:old.end};
}
async function fetchAll(query:any):Promise<{data:any[];error:any}> { const all:any[]=[];for(let offset=0;;offset+=1000){const result=await query.range(offset,offset+999);if(result.error)return {data:[],error:result.error};const batch=result.data??[];all.push(...batch);if(batch.length<1000)return {data:all,error:null};} }
const toMetric=(r:any):MetricRow=>({platform:r.platform,date:r.metric_date,currency:r.currency,spend:Number(r.spend)||0,clicks:Number(r.clicks)||0,impressions:Number(r.impressions)||0,conversions:Number(r.conversions)||0,conversion_value:Number(r.conversion_value)||0,sessions:Number(r.sessions)||0,users:Number(r.users)||0,revenue:Number(r.revenue)||0});

export async function generateMonthlyReports(now=new Date()):Promise<{period:string;generated:number;failures:Array<{clientId:string;error:string}>}>{
 const db=await import("@/lib/supabase").then(m=>m.createSupabaseClient());
 const {data:agencies,error:agencyError}=await db.from("agencies").select("*").eq("status","active");if(agencyError)throw new Error("Could not load active agencies");
 let generated=0;const failures:Array<{clientId:string;error:string}>=[];let runPeriod="";
 for(const agency of agencies??[]){const window=reportingWindow(now);runPeriod=window.period;
  const {data:clients,error:clientError}=await db.from("clients").select("*").eq("agency_id",agency.id).eq("status","active");if(clientError){failures.push({clientId:agency.id,error:"Could not load clients"});continue;}
  const deliveryItems:MonthlyDeliveryItem[]=[];
  for(const client of clients??[]){try{
   const clientConfig=(client.report_config&&typeof client.report_config==="object"?client.report_config:{}) as Record<string,unknown>;
   const clientWindow=reportingWindow(now,clientConfig);
   const {data:accounts,error:accountError}=await db.from("client_accounts").select("id,platform").eq("agency_id",agency.id).eq("client_id",client.id).eq("confirmed",true);if(accountError)throw accountError;
    const accountIds=(accounts??[]).map((a:any)=>a.id);
   const loadMetricsFor=async(start:string,end:string)=>accountIds.length?fetchAll(db.from("daily_metrics").select("platform,metric_date,spend,clicks,impressions,conversions,conversion_value,sessions,users,revenue,currency").eq("agency_id",agency.id).eq("client_id",client.id).in("client_account_id",accountIds).gte("metric_date",start).lte("metric_date",end).order("metric_date")):({data:[],error:null});
   const [current,prior,sourceResult]=await Promise.all([loadMetricsFor(clientWindow.start,clientWindow.end),loadMetricsFor(clientWindow.priorStart,clientWindow.priorEnd),db.from("sources").select("platform,status,last_sync_at").eq("agency_id",agency.id)]);
   if(current.error||prior.error||sourceResult.error)throw current.error||prior.error||sourceResult.error;
   const currentRows=(current.data??[]).map(toMetric),priorRows=(prior.data??[]).map(toMetric);
   const loadCampaigns=async(start:string,end:string)=>accountIds.length?fetchAll(db.from("campaigns").select("name,external_id,metric_date,spend,clicks,impressions,conversions,conversion_value,client_account_id").eq("agency_id",agency.id).in("client_account_id",accountIds).gte("metric_date",start).lte("metric_date",end).order("metric_date")):({data:[],error:null});
   const [campaignCurrent,campaignPrior]=await Promise.all([loadCampaigns(clientWindow.start,clientWindow.end),loadCampaigns(clientWindow.priorStart,clientWindow.priorEnd)]);if(campaignCurrent.error||campaignPrior.error)throw campaignCurrent.error||campaignPrior.error;
   const groupCampaigns=(items:any[])=>{const grouped=new Map<string,CampaignRow>();for(const c of items){const platform=(accounts??[]).find((a:any)=>a.id===c.client_account_id)?.platform||"unknown";const key=`${platform}:${c.external_id}`;const row=grouped.get(key)||{name:c.name||c.external_id,platform,spend:0,clicks:0,impressions:0,conversions:0,revenue:0};row.spend+=Number(c.spend)||0;row.clicks=(row.clicks||0)+(Number(c.clicks)||0);row.impressions=(row.impressions||0)+(Number(c.impressions)||0);row.conversions+=Number(c.conversions)||0;row.revenue=(row.revenue||0)+(Number(c.conversion_value)||0);grouped.set(key,row);}return [...grouped.values()];};
   const campaigns=groupCampaigns(campaignCurrent.data??[]),priorCampaigns=groupCampaigns(campaignPrior.data??[]);
   const sourceHealth:SourceHealth[]=(sourceResult.data??[]).filter((s:any)=>(accounts??[]).some((a:any)=>a.platform===s.platform)&&(s.status==="connected"||s.status==="active"||s.status==="ok")).map((s:any)=>{const latest=currentRows.filter(r=>r.platform===s.platform&&r.date).map(r=>r.date!).sort().at(-1)||null;const hours=s.last_sync_at?Math.max(0,(now.getTime()-Date.parse(s.last_sync_at))/3600000):null;return {platform:s.platform,connected:true,rowsInPeriod:currentRows.filter(r=>r.platform===s.platform).length,hoursSinceSuccessfulSync:hours,latestMetricDate:latest,lastSyncAt:s.last_sync_at};});
   const [year,month]=clientWindow.period.split("-").map(Number);const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();const cutoff=currentRows.map(r=>r.date).filter(Boolean).sort().at(-1)||null;
   const scorecard:Scorecard=computeScorecard({client:{id:client.id,headlineKpi:client.headline_kpi,industry:client.industry,currency:client.currency,kpiTargets:client.kpi_targets,tone:client.tone},period:clientWindow.period,priorPeriod:clientWindow.priorPeriod,comparisonLabel:clientWindow.comparisonLabel,rows:currentRows,priorRows,campaigns,priorCampaigns,sources:sourceHealth,daysElapsed:lastDay,daysInPeriod:lastDay});
   const host=(process.env.NEXT_PUBLIC_APP_URL||process.env.APP_URL||"http://localhost:3000").replace(/\/$/,"");const token=randomBytes(32).toString("base64url");const reportUrl=`${host}/r/${token}`;
   const reviewed=scorecard.alerts.filter(a=>a.severity==="critical"||a.severity==="warning").map(a=>{const explained=!!a.drivers?.length&&!!a.investigation?.trim()&&!/cannot explain|cannot be explained/i.test(a.investigation);return {...a,investigation:explained?`${a.message} ${a.investigation}`:`${a.message} The available data cannot explain this anomaly; a human review is needed.`,explained};});
   scorecard.alerts=scorecard.alerts.map(a=>reviewed.find(r=>r.ruleCode===a.ruleCode&&r.message===a.message)??a);
   const finalNarrative=await generateNarrative(scorecard,{clientName:client.display_name,tone:client.tone,contextNotes:client.context_notes});
   const finalHtml=renderReport({agency,client:{...client,report_config:clientConfig},scorecard,narrative:finalNarrative,reportUrl});
   const {error:saveError}=await db.from("reports").upsert({agency_id:agency.id,client_id:client.id,period:clientWindow.period,status:"ready",summary:{scorecard,narrative:finalNarrative,cutoff,priorPeriod:clientWindow.priorPeriod,comparisonLabel:clientWindow.comparisonLabel},html:finalHtml,public_token:token},{onConflict:"client_id,period"});if(saveError)throw saveError;
   deliveryItems.push({clientName:client.display_name,period:clientWindow.period,url:reportUrl,draft:finalNarrative.client_email_draft,criticalAlerts:reviewed.filter(a=>!a.explained).map(a=>a.investigation)});
   generated++;
  }catch(error){failures.push({clientId:client.id,error:error instanceof Error?error.message:"Report generation failed"});await db.from("reports").upsert({agency_id:agency.id,client_id:client.id,period:reportingWindow(now,client.report_config||{}).period,status:"failed",summary:{error:"Report generation failed"}},{onConflict:"client_id,period"});}}
  const delivery=await sendMonthlyAgencyDelivery(agency,deliveryItems);if(!delivery.ok)failures.push({clientId:agency.id,error:`Agency delivery failed: ${delivery.error}`});
 }
 return {period:runPeriod||reportingWindow(now).period,generated,failures};
}
