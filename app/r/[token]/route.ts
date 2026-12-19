import { createSupabaseClient } from "@/lib/supabase";
import { renderReport } from "@/lib/report";
import type { Narrative } from "@/lib/model";
import type { Scorecard } from "@/lib/math";
type Context={params:Promise<{token:string}>};
type Agency = Parameters<typeof renderReport>[0]["agency"];
type Client = Parameters<typeof renderReport>[0]["client"];
function isRecord(value: unknown): value is Record<string, unknown> {
 return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isAgency(value: unknown): value is Agency {
 return isRecord(value) && typeof value.name === "string";
}
function isClient(value: unknown): value is Client {
 return isRecord(value) && typeof value.display_name === "string";
}
const missing=()=>new Response("Report not found",{status:404,headers:{"cache-control":"no-store","content-type":"text/plain; charset=utf-8"}});
export async function GET(_request:Request,context:Context):Promise<Response>{
 const {token}=await context.params;if(!/^[A-Za-z0-9_-]{32,80}$/.test(token))return new Response("Not found",{status:404,headers:{"cache-control":"no-store","content-type":"text/plain; charset=utf-8"}});
 try{const db=createSupabaseClient();const {data,error}=await db.from("reports").select("status,html,summary,client:clients(*),agency:agencies(*)").eq("public_token",token).maybeSingle();
  if(error||!data||!(data.status==="ready"||data.status==="sent"))return missing();let html=typeof data.html==="string"?data.html:"";
  if(!html){const scorecard=data.summary?.scorecard as Scorecard|undefined;const narrative=data.summary?.narrative as Narrative|undefined;if(!scorecard||!narrative||!isClient(data.client)||!isAgency(data.agency))return missing();html=renderReport({agency:data.agency,client:data.client,scorecard,narrative});}
  return new Response(html,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"public, max-age=60, stale-while-revalidate=300","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}});
 }catch{return new Response("Report unavailable",{status:503,headers:{"cache-control":"no-store","content-type":"text/plain; charset=utf-8"}});}
}
