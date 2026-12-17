import { isAdminSecret, requireAdmin } from "@/lib/auth";
import { runDailyAgencyAlerts } from "@/lib/daily-alerts";
export const maxDuration=300;
async function authorize(request:Request):Promise<Response|null>{const cronSecret=process.env.CRON_SECRET;if(cronSecret&&isAdminSecret(request.headers.get("authorization")?.startsWith("Bearer ")?request.headers.get("authorization")!.slice(7):null,cronSecret))return null;return await requireAdmin(request);}
export async function POST(request:Request):Promise<Response>{
 const denied=await authorize(request);if(denied)return denied;
 try{return Response.json(await runDailyAgencyAlerts(new Date()));}
 catch(error){console.error("Daily alert run failed",error);return Response.json({error:"Daily alert run failed"},{status:500});}
}

export const GET=POST;
