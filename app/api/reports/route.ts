import { requireAdmin } from "@/lib/auth";
import { createSupabaseClient } from "@/lib/supabase";
export async function GET(request:Request):Promise<Response>{
 const denied=requireAdmin(request);if(denied)return denied;
 const agencyId=new URL(request.url).searchParams.get("agencyId");if(!agencyId)return Response.json({error:"agencyId is required"},{status:400});
 try{const db=createSupabaseClient();const rows:any[]=[];for(let offset=0;;offset+=1000){const {data,error}=await db.from("reports").select("id,period,status,public_token,created_at,client:clients!inner(display_name)").eq("agency_id",agencyId).order("created_at",{ascending:false}).range(offset,offset+999);if(error)return Response.json({error:"Could not list reports"},{status:500});const batch=data??[];rows.push(...batch);if(batch.length<1000)break;}
 const host=(process.env.NEXT_PUBLIC_APP_URL||process.env.APP_URL||"").replace(/\/$/,"");return Response.json({reports:rows.map((r:any)=>({id:r.id,clientName:r.client?.display_name??"Unknown client",period:r.period,status:r.status,link:r.public_token?`${host}/r/${r.public_token}`:null,createdAt:r.created_at}))});
 }catch{return Response.json({error:"Could not list reports"},{status:500});}
}
