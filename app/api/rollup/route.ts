import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { buildAgencyRollup } from "@/lib/rollup";
export async function GET(request:Request):Promise<Response>{const denied=await requireAdmin(request);if(denied)return denied;const url=new URL(request.url),agencyId=url.searchParams.get("agencyId"),period=url.searchParams.get("period");if(!agencyId||!z.string().uuid().safeParse(agencyId).success||!period||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return Response.json({error:"agencyId and YYYY-MM period are required"},{status:400});try{return Response.json(await buildAgencyRollup(agencyId,period),{headers:{"cache-control":"no-store"}});}catch(e){console.error("Rollup failed",e);return Response.json({error:"Could not build roll-up"},{status:500});}}
