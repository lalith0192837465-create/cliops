import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { slugify } from "@/lib/client-api";
import { detectClientFromDomain } from "@/lib/detect";
import { clientsWithRosterAliases, matchAccount, type MappingAccount, type MappingClient } from "@/lib/mapping";
import { createSupabaseClient } from "@/lib/supabase";
const schema=z.union([z.string().max(100000),z.array(z.string().trim().min(1).max(300)).max(5000)]);
type Context={params:Promise<{id:string}>};
function parseRoster(value:string|string[]):string[]{const rows=Array.isArray(value)?value:value.split(/[\r\n,\t]+/);return [...new Set(rows.map(s=>s.trim().replace(/^\s*["']|["']\s*$/g,"")).filter(Boolean))];}
export async function POST(request:Request,context:Context):Promise<Response>{
 const denied=await requireAdmin(request);if(denied)return denied;const {id:agencyId}=await context.params;if(!z.string().uuid().safeParse(agencyId).success)return Response.json({error:"Invalid agency id"},{status:400});
 let body:unknown;try{body=await request.json();}catch{return Response.json({error:"Invalid JSON body"},{status:400});}
 const value=typeof body==="object"&&body!==null&&"roster" in body?(body as {roster:unknown}).roster:body;const parsed=schema.safeParse(value);if(!parsed.success)return Response.json({error:"Expected roster text or an array of client names"},{status:400});const names=parseRoster(parsed.data);
 try{const db=createSupabaseClient();const [{data:agency,error:agencyError},{data:existing,error:existingError}]=await Promise.all([db.from("agencies").select("id").eq("id",agencyId).maybeSingle(),db.from("clients").select("id,slug,display_name").eq("agency_id",agencyId)]);
  if(agencyError||existingError)return Response.json({error:"Could not load agency roster"},{status:500});if(!agency)return Response.json({error:"Agency not found"},{status:404});const known=new Set((existing??[]).map(c=>c.display_name.toLowerCase()));const slugs=new Set((existing??[]).map(c=>c.slug));
  for(const name of names){if(known.has(name.toLowerCase()))continue;const base=slugify(name);let slug=base;for(let n=2;slugs.has(slug);n++)slug=`${base.slice(0,55)}-${n}`;const detected=await detectClientFromDomain(null);const {error}=await db.from("clients").insert({agency_id:agencyId,display_name:name,slug,industry:detected.industry,currency:detected.currency,timezone:detected.timezone,logo_url:detected.logoUrl,brand_color:detected.brandColor,report_title:detected.reportTitle,headline_kpi:detected.headlineKpi,kpi_targets:{},tone:"direct"});if(error)return Response.json({error:"Could not create roster client"},{status:500});known.add(name.toLowerCase());slugs.add(slug);}
  const key=`roster:${agencyId}`;const {error:saveRoster}=await db.from("settings").upsert({key,value:JSON.stringify(names)},{onConflict:"key"});if(saveRoster)return Response.json({error:"Could not store roster"},{status:500});
  const [{data:accounts,error:accountError},{data:clients,error:clientError}]=await Promise.all([db.from("client_accounts").select("*").eq("agency_id",agencyId).eq("confirmed",false),db.from("clients").select("id,display_name,domain").eq("agency_id",agencyId)]);if(accountError||clientError)return Response.json({error:"Could not match roster"},{status:500});
  const eligible=clientsWithRosterAliases((clients??[]) as MappingClient[],names);const rows=(accounts??[]) as MappingAccount[];const proposals=rows.map(a=>matchAccount(a,eligible,rows));
  for(const proposal of proposals){const {error}=await db.from("client_accounts").update({client_id:proposal.clientId,client_name:proposal.clientName,match_confidence:proposal.confidence,match_reason:proposal.reason}).eq("id",proposal.accountId).eq("agency_id",agencyId).eq("confirmed",false);if(error)return Response.json({error:"Could not save roster match proposals"},{status:500});}
  return Response.json({matched:proposals.filter(p=>p.clientId!==null).length,unmatched:proposals.filter(p=>p.clientId===null).length});
 }catch{return Response.json({error:"Could not store roster"},{status:500});}
}
