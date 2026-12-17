import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { clientsWithRosterAliases, matchAccount, type MappingAccount, type MappingClient } from "@/lib/mapping";
import { createSupabaseClient } from "@/lib/supabase";
const schema=z.object({agencyId:z.string().uuid()});
export async function POST(request:Request):Promise<Response>{
 const denied=await requireAdmin(request);if(denied)return denied;let raw:unknown;try{raw=await request.json();}catch{return Response.json({error:"Invalid JSON body"},{status:400});}
 const parsed=schema.safeParse(raw);if(!parsed.success)return Response.json({error:"Invalid request body",details:parsed.error.flatten()},{status:400});const {agencyId}=parsed.data;
 try{const db=createSupabaseClient();const [a,c,r]=await Promise.all([db.from("client_accounts").select("*").eq("agency_id",agencyId).eq("confirmed",false),db.from("clients").select("id,display_name,domain").eq("agency_id",agencyId),db.from("settings").select("value").eq("key",`roster:${agencyId}`).maybeSingle()]);
  if(a.error||c.error||r.error)return Response.json({error:"Could not load mapping data"},{status:500});
  const accounts=(a.data??[]) as MappingAccount[];const clients=(c.data??[]) as MappingClient[];
  const roster=(()=>{try{const v=JSON.parse(r.data?.value??"[]") as unknown;return Array.isArray(v)?v.filter((n):n is string=>typeof n==="string"):[];}catch{return [];}})();
  const available:MappingClient[]=clientsWithRosterAliases(clients,roster);
  const proposals=accounts.map(account=>matchAccount(account,available,accounts));
  for(const proposal of proposals){const {error}=await db.from("client_accounts").update({client_id:proposal.clientId,client_name:proposal.clientName,match_confidence:proposal.confidence,match_reason:proposal.reason}).eq("id",proposal.accountId).eq("agency_id",agencyId).eq("confirmed",false);if(error)return Response.json({error:"Could not save mapping proposals"},{status:500});}
  return Response.json({mappings:proposals,unmatched:proposals.filter(p=>!p.clientId).length});
 }catch{return Response.json({error:"Could not run account matching"},{status:500});}
}
