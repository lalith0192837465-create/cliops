import { requireAdmin } from "@/lib/auth";
import { createSupabaseClient } from "@/lib/supabase";
export async function GET(request: Request): Promise<Response> {
 const denied=await requireAdmin(request); if(denied)return denied;
 try { const db=createSupabaseClient(); const {data,error}=await db.from("agencies").select("id,name,slug").order("name"); if(error)throw error; return Response.json(data??[],{headers:{"cache-control":"no-store"}}); }
 catch(error){console.error("Agency list failed",error);return Response.json({error:"Could not load agencies"},{status:500});}
}
