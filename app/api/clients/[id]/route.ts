import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { clientFields, dbError } from "@/lib/client-api";
import { createSupabaseClient } from "@/lib/supabase";
const schema=z.object(clientFields).partial().strict();
const columns:Record<string,string>={displayName:"display_name",domain:"domain",logoUrl:"logo_url",brandColor:"brand_color",country:"country",platforms:"platforms",slackChannel:"slack_channel",ccEmail:"cc_email",status:"status",industry:"industry",currency:"currency",timezone:"timezone",reportTitle:"report_title",headlineKpi:"headline_kpi",kpiTargets:"kpi_targets",contextNotes:"context_notes",tone:"tone",recipientEmail:"recipient_email"};
type Context={params:Promise<{id:string}>};
export async function PATCH(request:Request,context:Context):Promise<Response>{
 const denied=await requireAdmin(request);if(denied)return denied;const {id}=await context.params;
 if(!z.string().uuid().safeParse(id).success)return Response.json({error:"Invalid client id"},{status:400});
 let raw:unknown;try{raw=await request.json();}catch{return Response.json({error:"Invalid JSON body"},{status:400});}
 const parsed=schema.safeParse(raw);if(!parsed.success||Object.keys(parsed.data??{}).length===0)return Response.json({error:"Invalid request body",details:parsed.success?undefined:parsed.error.flatten()},{status:400});
 const update:Record<string,unknown>={};for(const [key,value] of Object.entries(parsed.data))update[columns[key]]=value;
 try{const db=createSupabaseClient();const {data:existing,error:lookupError}=await db.from("clients").select("id,agency_id").eq("id",id).maybeSingle();if(lookupError)return dbError("Could not find client");if(!existing)return Response.json({error:"Client not found"},{status:404});const {data,error}=await db.from("clients").update(update).eq("id",id).eq("agency_id",existing.agency_id).select("*").maybeSingle();if(error)return dbError("Could not update client");if(!data)return Response.json({error:"Client not found"},{status:404});return Response.json(data);}catch{return dbError("Could not update client");}
}
