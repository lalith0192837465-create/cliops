import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
export type DetectedIndustry = "ecommerce" | "b2b" | "healthcare" | "local_service" | "saas" | "leadgen" | "unknown";
export type ClientDetection = { industry: DetectedIndustry; currency: string; timezone: string; logoUrl: string | null; brandColor: string; reportTitle: string; headlineKpi: string };
type Profile = { title: string; kpi: string; color: string };
const PROFILES: Record<DetectedIndustry, Profile> = {
 ecommerce:{title:"Growth Report",kpi:"roas",color:"#7C3AED"}, b2b:{title:"Pipeline Report",kpi:"cost_per_qualified_lead",color:"#2563EB"},
 local_service:{title:"Performance Review",kpi:"cost_per_appointment",color:"#0F766E"}, healthcare:{title:"Performance Review",kpi:"cost_per_appointment",color:"#0891B2"},
 saas:{title:"Performance Review",kpi:"cac",color:"#4F46E5"}, leadgen:{title:"Performance Review",kpi:"cost_per_lead",color:"#EA580C"}, unknown:{title:"Performance Review",kpi:"auto",color:"#6366F1"}
};
const SIGNALS: Record<"ecommerce"|"b2b"|"healthcare"|"local_service"|"saas",string[]> = {
 ecommerce:["cart","shop","add to cart","checkout","product","shipping"], b2b:["request a demo","contact sales","enterprise","case study","pricing"],
 healthcare:["appointment","clinic","patient","dentist","doctor","schedule"], local_service:["call us","book now","our services","locations","get a quote"],
 saas:["sign up","log in","dashboard","free trial","subscription"]
};
const UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
function defaults(industry:DetectedIndustry="unknown",logoUrl:string|null=null):ClientDetection { const p=PROFILES[industry]; return {industry,currency:"USD",timezone:"UTC",logoUrl,brandColor:p.color,reportTitle:p.title,headlineKpi:p.kpi}; }
function publicIp(ip:string):boolean {
 if(isIP(ip)===4){const [a,b]=ip.split(".").map(Number);return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===198&&(b===18||b===19)));}
 const v=ip.toLowerCase();return isIP(ip)===6&&v!=="::"&&v!=="::1"&&!/^fe[89ab]|^(fc|fd)|^::ffff:127\./.test(v);
}
async function publicHost(host:string):Promise<boolean>{
 const h=host.toLowerCase().replace(/^\[|\]$/g,"");if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local"))return false;
 if(isIP(h))return publicIp(h);
 try{const rows=await Promise.race([lookup(h,{all:true,verbatim:true}),new Promise<never>((_,reject)=>setTimeout(()=>reject(Error("DNS timeout")),2000))]);return rows.length>0&&rows.every(r=>publicIp(r.address));}catch{return false;}
}
function attr(tag:string,name:string):string|null {const re=new RegExp("(?:^|\\s)"+name+"\\s*=\\s*([\"'])(.*?)\\1","i");return tag.match(re)?.[2]??null;}
function meta(html:string,key:string):string|null {for(const tag of html.match(/<meta\b[^>]*>/gi)??[]){const name=attr(tag,"name")??attr(tag,"property");if(name?.toLowerCase()===key.toLowerCase())return attr(tag,"content");}return null;}
function visible(html:string):string{return html.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/\s+/g," ");}
function industry(text:string):DetectedIndustry {const ranked=Object.entries(SIGNALS).map(([name,words])=>({name:name as keyof typeof SIGNALS,score:words.reduce((n,w)=>n+(text.includes(w)?1:0),0)})).sort((a,b)=>b.score-a.score);return ranked[0]?.score?ranked[0].name:"unknown";}
function currency(html:string,text:string):string {
 for(const block of html.match(/<script[^>]*type=[\"']application\/ld\+json[\"'][^>]*>[\s\S]*?<\/script>/gi)??[]){const code=block.match(/[\"']priceCurrency[\"']\s*:\s*[\"']([A-Z]{3})[\"']/)?.[1];if(code)return code;}
 const declared=meta(html,"og:price:currency");if(declared&&/^[A-Z]{3}$/.test(declared))return declared;
 for(const [symbol,code] of [["C$","CAD"],["A$","AUD"],["₹","INR"],["£","GBP"],["€","EUR"],["¥","JPY"]])if(text.includes(symbol))return code;
 return "USD";
}
function timezone(html:string):string {return html.match(/(?:[\"'](?:timeZone|timezone)[\"']|timeZone)\s*:\s*[\"']([A-Za-z_+-]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)[\"']/i)?.[1]??html.match(/\b(?:time zone|timezone)\s*[:=]\s*([A-Za-z_+-]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)/i)?.[1]??"UTC";}
function logo(html:string,base:URL):string {for(const tag of html.match(/<link\b[^>]*>/gi)??[]){const rel=attr(tag,"rel")?.toLowerCase()??"";if(rel.includes("icon")||rel.includes("apple-touch-icon")){const href=attr(tag,"href");if(href){try{return new URL(href,base).toString();}catch{/* try next */}}}}return new URL("/favicon.ico",base).toString();}
function color(html:string,ind:DetectedIndustry):string {const section=html.match(/<(?:header|nav)\b[^>]*>[\s\S]{0,20000}?<\/(?:header|nav)>/i)?.[0]??html.slice(0,25000);const hits=[...section.matchAll(/(?:background(?:-color)?|color|fill)\s*:\s*(#[0-9a-f]{6})|fill=[\"'](#[0-9a-f]{6})[\"']/gi)].map(m=>(m[1]??m[2]).toUpperCase());const counts=new Map<string,number>();for(const c of hits)counts.set(c,(counts.get(c)??0)+1);return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]??PROFILES[ind].color;}
/** Fetch only public homepage addresses; bounded failures return safe defaults. */
export async function detectClientFromDomain(domain?:string|null):Promise<ClientDetection>{
 let url:URL;try{const raw=domain?.trim()??"";url=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw}`);if(!url.hostname.includes(".")||!["http:","https:"].includes(url.protocol)||url.username||url.password)return defaults();}catch{return defaults();}
 const fallback=defaults("unknown",new URL("/favicon.ico",url).toString());const total=new AbortController();const totalTimer=setTimeout(()=>total.abort(),10000);
 try{let response:Response|null=null;for(let n=0;n<=4;n++){if(total.signal.aborted||!(await publicHost(url.hostname)))return fallback;const connection=new AbortController();const connectTimer=setTimeout(()=>connection.abort(),5000);const abort=()=>connection.abort();total.signal.addEventListener("abort",abort,{once:true});try{response=await fetch(url,{redirect:"manual",signal:connection.signal,headers:{"user-agent":UA,accept:"text/html,application/xhtml+xml"}});}finally{clearTimeout(connectTimer);total.signal.removeEventListener("abort",abort);}
 if([301,302,303,307,308].includes(response.status)){const location=response.headers.get("location");if(!location||n===4)return fallback;try{url=new URL(location,url);}catch{return fallback;}if(!["http:","https:"].includes(url.protocol))return fallback;continue;}break;}
 if(!response?.ok||!(response.headers.get("content-type")??"").toLowerCase().includes("text/html"))return fallback;
 const bodyRead=response.text();const bodyTimeout=new Promise<never>((_,reject)=>{if(total.signal.aborted)reject(Error("Total timeout"));else total.signal.addEventListener("abort",()=>reject(Error("Total timeout")),{once:true});});const html=(await Promise.race([bodyRead,bodyTimeout])).slice(0,1500000);const title=html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]??"";const text=`${title} ${meta(html,"description")??""} ${visible(html)}`.toLowerCase();const kind=industry(text);const base=new URL(url.toString());
 return {industry:kind,currency:currency(html,text),timezone:timezone(html),logoUrl:logo(html,base),brandColor:color(html,kind),reportTitle:PROFILES[kind].title,headlineKpi:PROFILES[kind].kpi};
 }catch{return fallback;}finally{clearTimeout(totalTimer);}
}
