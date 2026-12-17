import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { clientFields, dbError, slugify } from "@/lib/client-api";
import { detectClientFromDomain } from "@/lib/detect";
import { createSupabaseClient } from "@/lib/supabase";
const createSchema=z.object({agencyId:z.string().uuid(),...clientFields}).strict();
export async function POST(request:Request):Promise<Response>{
 const denied=await requireAdmin(request);if(denied)return denied;let raw:unknown;try{raw=await request.json();}catch{return Response.json({error:"Invalid JSON body"},{status:400});}
 const parsed=createSchema.safeParse(raw);if(!parsed.success)return Response.json({error:"Invalid request body",details:parsed.error.flatten()},{status:400});
 const input=parsed.data;let detected:Awaited<ReturnType<typeof detectClientFromDomain>>={industry:"unknown",currency:"USD",timezone:"UTC",logoUrl:null,brandColor:"#6366F1",reportTitle:"Performance Review",headlineKpi:"auto"};try{if(input.domain)detected=await detectClientFromDomain(input.domain);}catch{/* retain safe defaults */}
 try{
  const db=createSupabaseClient();const {data:agency,error:agencyError}=await db.from("agencies").select("id").eq("id",input.agencyId).maybeSingle();
  if(agencyError)return dbError("Could not verify agency");if(!agency)return Response.json({error:"Agency not found"},{status:404});
  const base=slugify(input.displayName);let slug=base;let unique=false;
  for(let i=0;i<8;i++){const {data,error}=await db.from("clients").select("id").eq("agency_id",input.agencyId).eq("slug",slug).maybeSingle();if(error)return dbError("Could not check client slug");if(!data){unique=true;break;}slug=`${base}-${crypto.randomUUID().slice(0,6)}`;}
  if(!unique)return dbError("Could not allocate a unique client slug");
  const row={agency_id:input.agencyId,display_name:input.displayName,slug,domain:input.domain??null,logo_url:input.logoUrl??detected.logoUrl,brand_color:input.brandColor??detected.brandColor,country:input.country??null,platforms:input.platforms??[],slack_channel:input.slackChannel??null,cc_email:input.ccEmail??null,status:input.status??"active",industry:input.industry??detected.industry,currency:input.currency??detected.currency,timezone:input.timezone??detected.timezone,report_title:input.reportTitle??detected.reportTitle,headline_kpi:input.headlineKpi??detected.headlineKpi,kpi_targets:input.kpiTargets??{},context_notes:input.contextNotes??null,tone:input.tone??"direct",recipient_email:input.recipientEmail??null};
  const {data,error}=await db.from("clients").insert(row).select("*").single();if(error||!data)return dbError("Could not create client");return Response.json(data,{status:201});
 }catch{return dbError("Could not create client");}
}
export async function GET(request:Request):Promise<Response>{
 const denied=await requireAdmin(request);if(denied)return denied;const agencyId=new URL(request.url).searchParams.get("agencyId");
 if(!agencyId||!z.string().uuid().safeParse(agencyId).success)return Response.json({error:"Valid agencyId is required"},{status:400});
 try{const db=createSupabaseClient();const {data:clients,error}=await db.from("clients").select("*").eq("agency_id",agencyId).order("display_name");if(error)return dbError("Could not load clients");
  const ids=(clients??[]).map((c:{id:string})=>c.id);if(!ids.length)return Response.json([]);
  const [{data:accounts,error:accountError},{data:reports,error:reportError}]=await Promise.all([db.from("client_accounts").select("client_id").eq("agency_id",agencyId).in("client_id",ids),db.from("reports").select("client_id,created_at").eq("agency_id",agencyId).in("client_id",ids).order("created_at",{ascending:false})]);
  if(accountError||reportError)return dbError("Could not load client summary");
  const counts=new Map<string,number>();for(const row of accounts??[]){if(row.client_id)counts.set(row.client_id,(counts.get(row.client_id)??0)+1);}
  const last=new Map<string,string>();for(const row of reports??[]){if(row.client_id&&!last.has(row.client_id))last.set(row.client_id,row.created_at);}
  return Response.json((clients??[]).map((client:{id:string})=>({...client,accountCount:counts.get(client.id)??0,lastReportDate:last.get(client.id)??null})));
 }catch{return dbError("Could not load clients");}
}
