import { isAdminSecret, requireAdmin } from "@/lib/auth";
import { generateMonthlyReports } from "@/lib/monthly-report";
export const maxDuration=300;
async function authorize(request:Request):Promise<Response|null>{
 const cronSecret=process.env.CRON_SECRET;
 if(cronSecret&&isAdminSecret(request.headers.get("authorization")?.startsWith("Bearer ")?request.headers.get("authorization")!.slice(7):null,cronSecret))return null;
 return requireAdmin(request);
}
export async function POST(request:Request):Promise<Response>{const denied=await authorize(request);if(denied)return denied;try{return Response.json(await generateMonthlyReports(new Date()));}catch(error){console.error("Monthly report run failed",error);return Response.json({error:"Monthly report generation failed"},{status:500});}}
export const GET=POST;
