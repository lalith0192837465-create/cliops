import { z } from "zod";
export const clientFields = {
 displayName:z.string().trim().min(1).max(200), domain:z.string().trim().max(253).nullable().optional(), logoUrl:z.string().url().nullable().optional(), brandColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(), country:z.string().trim().max(100).nullable().optional(), platforms:z.array(z.string().trim().min(1).max(50)).optional(), slackChannel:z.string().trim().max(200).nullable().optional(), ccEmail:z.string().email().max(320).nullable().optional(), status:z.enum(["active","paused","archived"]).optional(),
 industry:z.enum(["healthcare","ecommerce","b2b","local_service","saas","leadgen","unknown"]).nullable().optional(),
 currency:z.string().trim().regex(/^[A-Z]{3}$/).nullable().optional(), timezone:z.string().trim().min(1).max(100).nullable().optional(),
 reportTitle:z.string().trim().max(200).nullable().optional(), headlineKpi:z.string().trim().max(100).nullable().optional(),
 kpiTargets:z.record(z.string(),z.unknown()).optional(), contextNotes:z.string().max(10000).nullable().optional(),
 tone:z.enum(["formal","warm","direct","blunt"]).nullable().optional(), recipientEmail:z.string().email().max(320).nullable().optional(),
} as const;
export function slugify(value:string):string {return value.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60)||"client";}
export function badJson():Response{return Response.json({error:"Invalid JSON body"},{status:400});}
export function dbError(message:string):Response{return Response.json({error:message},{status:500});}
