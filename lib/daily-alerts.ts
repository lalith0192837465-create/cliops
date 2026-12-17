import { computeScorecard, type CampaignRow, type MetricRow, type Scorecard, type SourceHealth } from "@/lib/math";
import { persistScorecardAlertsWithStatus, type StoredAlert } from "@/lib/alerts";
import { sendDailyAgencyAlerts, type AgencyDelivery, type DailyAlertDelivery } from "@/lib/delivery";
import { createSupabaseClient } from "@/lib/supabase";

type Row = Record<string, unknown>;
type PageResult = { data: Row[] | null; error: { message: string } | null };
type RangedQuery = { range: (from: number, to: number) => PromiseLike<PageResult> };
function record(value: unknown): Row | null { return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Row : null; }
function text(value: unknown, fallback = ""): string { return typeof value === "string" ? value : fallback; }
function num(value: unknown): number { const n = typeof value === "number" ? value : Number(value); return Number.isFinite(n) ? n : 0; }
async function fetchAll(query: RangedQuery): Promise<Row[]> { const out: Row[]=[]; for(let offset=0;;offset+=1000){ const page=await query.range(offset,offset+999); if(page.error) throw new Error(page.error.message); const batch=page.data??[]; out.push(...batch); if(batch.length<1000)return out; } }
function monthBounds(now: Date): { period:string; prior:string; start:string; end:string; priorStart:string; priorEnd:string } {
 const y=now.getUTCFullYear(),m=now.getUTCMonth()+1,pad=(n:number)=>String(n).padStart(2,"0");
 const start=`${y}-${pad(m)}-01`,end=now.toISOString().slice(0,10),priorDate=new Date(Date.UTC(y,m-2,1)), prior=`${priorDate.getUTCFullYear()}-${pad(priorDate.getUTCMonth()+1)}`;
 const priorStart=`${prior}-01`,maxDay=new Date(Date.UTC(priorDate.getUTCFullYear(),priorDate.getUTCMonth()+1,0)).getUTCDate();
 const priorEnd=`${prior}-${pad(Math.min(now.getUTCDate(),maxDay))}`;
 return {period:`${y}-${pad(m)}`,prior,start,end,priorStart,priorEnd};
}
function metric(r:Row):MetricRow { return {platform:text(r.platform),date:text(r.metric_date),currency:text(r.currency)||null,spend:num(r.spend),clicks:num(r.clicks),impressions:num(r.impressions),conversions:num(r.conversions),conversion_value:num(r.conversion_value),sessions:num(r.sessions),users:num(r.users),revenue:num(r.revenue)}; }
function campaignRows(rows:Row[], accounts:Row[]):CampaignRow[] {
 const acc=new Map(accounts.map((a)=>[text(a.id),text(a.platform,"unknown")]));const grouped=new Map<string,CampaignRow>();
 for(const r of rows){const ext=text(r.external_id,text(r.name,"unknown")),platform=acc.get(text(r.client_account_id))??"unknown",key=`${platform}:${ext}`;const c=grouped.get(key)??{name:text(r.name,ext),platform,spend:0,clicks:0,impressions:0,conversions:0,revenue:0};c.spend+=num(r.spend);c.clicks=(c.clicks??0)+num(r.clicks);c.impressions=(c.impressions??0)+num(r.impressions);c.conversions+=num(r.conversions);c.revenue=(c.revenue??0)+num(r.conversion_value);grouped.set(key,c);}
 return [...grouped.values()];
}
export async function runDailyAgencyAlerts(now=new Date()):Promise<{agencies:number;newAlerts:number;delivered:number;failures:Array<{agencyId:string;error:string}>}> {
 const db=createSupabaseClient(),bounds=monthBounds(now);const agencyRows=await fetchAll(db.from("agencies").select("*").eq("status","active").order("id") as unknown as RangedQuery);
 let newAlerts=0,delivered=0;const failures:Array<{agencyId:string;error:string}>=[];
 for(const agency of agencyRows){const agencyId=text(agency.id);if(!agencyId)continue;
  const deliveryAgency:AgencyDelivery={id:agencyId,name:text(agency.name,"Agency"),delivery_method:text(agency.delivery_method,"email"),delivery_target:typeof agency.delivery_target==="string"?agency.delivery_target:null,contact_email:typeof agency.contact_email==="string"?agency.contact_email:null};
  const clientRows:Row[]=[];
  try{clientRows.push(...await fetchAll(db.from("clients").select("*").eq("agency_id",agencyId).eq("status","active").order("id") as unknown as RangedQuery));}catch{failures.push({agencyId,error:"Could not load clients"});continue;}
  if(failures.some(x=>x.agencyId===agencyId))continue;
  const pending:DailyAlertDelivery[]=[];
  for(const client of clientRows){const clientId=text(client.id);if(!clientId)continue;
   try{
    const accounts=await fetchAll(db.from("client_accounts").select("id,platform").eq("agency_id",agencyId).eq("client_id",clientId).eq("confirmed",true).order("id") as unknown as RangedQuery);
    const ids=accounts.map((a)=>text(a.id)).filter(Boolean);
    const load=async(start:string,end:string,table:"daily_metrics"|"campaigns",columns:string):Promise<Row[]>=>{
      if(!ids.length)return [];
      const base=db.from(table).select(columns).eq("agency_id",agencyId).gte("metric_date",start).lte("metric_date",end).in("client_account_id",ids).order("metric_date");
      const query=table==="daily_metrics"?base.eq("client_id",clientId):base;
      return fetchAll(query as unknown as RangedQuery);
    };
    const [curRaw,priorRaw,campRaw,priorCampRaw,sourceResult]=await Promise.all([
      load(bounds.start,bounds.end,"daily_metrics","platform,metric_date,spend,clicks,impressions,conversions,conversion_value,sessions,users,revenue,currency"),
      load(bounds.priorStart,bounds.priorEnd,"daily_metrics","platform,metric_date,spend,clicks,impressions,conversions,conversion_value,sessions,users,revenue,currency"),
      load(bounds.start,bounds.end,"campaigns","name,external_id,metric_date,spend,clicks,impressions,conversions,conversion_value,client_account_id"),
      load(bounds.priorStart,bounds.priorEnd,"campaigns","name,external_id,metric_date,spend,clicks,impressions,conversions,conversion_value,client_account_id"),
      fetchAll(db.from("sources").select("platform,status,last_sync_at").eq("agency_id",agencyId).order("id") as unknown as RangedQuery),
    ]);
    const current=curRaw.map(metric),prior=priorRaw.map(metric),campaigns=campaignRows(campRaw,accounts),priorCampaigns=campaignRows(priorCampRaw,accounts);
    const sources:SourceHealth[]=sourceResult.filter((s)=>accounts.some((a)=>a.platform===s.platform)).map((s)=>{
      const platform=text(s.platform),latest=current.filter((r)=>r.platform===platform&&r.date).map((r)=>r.date!).sort().at(-1)??null,lastSync=text(s.last_sync_at)||null;
      return {platform,connected:["connected","active","ok"].includes(text(s.status)),rowsInPeriod:current.filter((r)=>r.platform===platform).length,hoursSinceSuccessfulSync:lastSync?Math.max(0,(now.getTime()-Date.parse(lastSync))/3600000):null,latestMetricDate:latest,lastSyncAt:lastSync};
    });
    const scorecard:Scorecard=computeScorecard({client:{id:clientId,headlineKpi:text(client.headline_kpi)||null,industry:text(client.industry)||null,currency:text(client.currency)||null,kpiTargets:(record(client.kpi_targets) as Record<string,number>|null)??undefined,tone:text(client.tone)||null},period:bounds.period,priorPeriod:bounds.prior,rows:current,priorRows:prior,campaigns,priorCampaigns,sources});
    const persisted=await persistScorecardAlertsWithStatus({agencyId,clientId,clientAccountId:ids[0]??null,period:bounds.period,scorecard});
    const pendingClient=persisted.rows;
    newAlerts+=persisted.inserted;
    const {data:report}=await db.from("reports").select("public_token").eq("agency_id",agencyId).eq("client_id",clientId).eq("period",bounds.period).maybeSingle();
    const host=(process.env.NEXT_PUBLIC_APP_URL||process.env.APP_URL||"").replace(/\/$/,"");const reportUrl=report?.public_token&&host?`${host}/r/${report.public_token}`:null;
    for(const alert of pendingClient)pending.push({clientName:text(client.display_name,"Client"),reportUrl,alert});
   }catch(e){const message=e instanceof Error?e.message:"Daily alert calculation failed";console.error(`Daily alerts failed for agency ${agencyId}, client ${clientId}: ${message}`);failures.push({agencyId,error:`${clientId}: ${message}`});}
  }
  if(!pending.length)continue;
  const result=await sendDailyAgencyAlerts(deliveryAgency,pending);
  if(result.ok){const idsToMark=[...new Set(pending.map((x)=>x.alert.id))];const {error}=await db.from("alerts").update({sent_at:now.toISOString()}).eq("agency_id",agencyId).in("id",idsToMark).is("sent_at",null);if(error)failures.push({agencyId,error:`Delivered but could not mark alerts sent: ${error.message}`});else delivered++;}
  else{const message=result.error??"Delivery failed";console.error(`Alert delivery failed for agency ${agencyId}; pending alerts will retry next run: ${message}`);failures.push({agencyId,error:message});}
 }
 return {agencies:agencyRows.length,newAlerts,delivered,failures};
}
