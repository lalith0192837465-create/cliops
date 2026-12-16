import { requireAdmin } from "@/lib/auth";
import { generateMonthlyReports } from "@/lib/monthly-report";
export const maxDuration=300;
function authorize(request:Request):Response|null{
 const cronSecret=process.env.CRON_SECRET;
 if(cronSecret&&request.headers.get("authorization")===`Bearer ${cronSecret}`)return null;
 return requireAdmin(request);
}
export async function POST(request:Request):Promise<Response>{const denied=authorize(request);if(denied)return denied;try{return Response.json(await generateMonthlyReports(new Date()));}catch(error){console.error("Monthly report run failed",error);return Response.json({error:"Monthly report generation failed"},{status:500});}}
export const GET=POST;
