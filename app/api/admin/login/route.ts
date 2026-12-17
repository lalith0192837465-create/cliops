import { isAdminSecret } from "@/lib/auth";
import { createHash, randomBytes } from "node:crypto";
import { createSupabaseClient } from "@/lib/supabase";
export async function POST(request:Request):Promise<Response>{
 let body:unknown;try{body=await request.json();}catch{return Response.json({error:"Invalid request"},{status:400});}
 const secret=typeof body==="object"&&body!==null&&"password" in body&&typeof body.password==="string"?body.password:null;
 if(!isAdminSecret(secret))return Response.json({error:"Incorrect password"},{status:401,headers:{"cache-control":"no-store"}});
 const secure=new URL(request.url).protocol==="https:"?"; Secure":"";
 const session=randomBytes(32).toString("base64url");const hash=createHash("sha256").update(session).digest("hex");const expiresAt=new Date(Date.now()+12*60*60*1000).toISOString();
 try{const db=createSupabaseClient();const {error}=await db.from("admin_sessions").insert({token_hash:hash,expires_at:expiresAt});if(error)throw error;}catch(error){console.error("Admin session creation failed",error);return Response.json({error:"Could not create admin session"},{status:500,headers:{"cache-control":"no-store"}});}
 return Response.json({ok:true},{headers:{"cache-control":"no-store","set-cookie":`admin_session=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200${secure}`}});
}
