export type MappingClient = { id: string; display_name: string; domain?: string | null; roster_names?: string[] };
export type MappingAccount = {
 id:string; agency_id?:string; client_id?:string|null; platform:string; external_id:string; account_name:string;
 client_name?:string|null; match_confidence?:number|null; match_reason?:string|null; confirmed?:boolean|null;
 property_name?:string|null; property_domain?:string|null; domain?:string|null; source_label?:string|null; parent_name?:string|null; campaign_names?:string[]|null;
};
export type MappingProposal = {accountId:string;accountName:string;clientId:string|null;clientName:string|null;confidence:number;reason:string;ambiguous:boolean};
type Candidate = {client:MappingClient;confidence:number;similarity:number;reason:string};
const NOISE=new Set(["google","ads","ga4","analytics","search","brand","non","client","account","cc","pvt","ltd","inc"]);
export function normalizeMatchText(value:string):string{return value.toLowerCase().replace(/non[\s-]*brand/g," ").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().split(/\s+/).filter(t=>t&&!NOISE.has(t)).join(" ").replace(/\s+/g," ");}
export function levenshteinRatio(left:string,right:string):number {
 const a=normalizeMatchText(left),b=normalizeMatchText(right);if(!a&&!b)return 1;if(!a||!b)return 0;
 let previous=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){const row=[i];for(let j=1;j<=b.length;j++)row[j]=Math.min(row[j-1]+1,previous[j]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));previous=row;}
 return 1-previous[b.length]/Math.max(a.length,b.length);
}
function similarity(left:string,right:string):number {
 const a=normalizeMatchText(left),b=normalizeMatchText(right);if(!a||!b)return 0;if(a===b||a.includes(b)||b.includes(a))return 1;
 const at=new Set(a.split(" ")),bt=new Set(b.split(" "));const overlap=2*[...at].filter(t=>bt.has(t)).length/(at.size+bt.size);
 return .55*overlap+.45*levenshteinRatio(a,b);
}
function host(value:string):string {try{return new URL(/^https?:\/\//i.test(value)?value:`https://${value}`).hostname.toLowerCase().replace(/^www\./,"");}catch{return value.toLowerCase().replace(/^www\./,"").split(/[/:?#]/)[0]??"";}}
function candidatesFor(account:MappingAccount,clients:MappingClient[],peers:MappingAccount[]):Candidate[]{
 const rows:Candidate[]=[];
 const names=(client:MappingClient)=>[client.display_name,...(client.roster_names??[])];
 const add=(client:MappingClient,sim:number,confidence:number,reason:string)=>{if(sim>=.72)rows.push({client,similarity:sim,confidence,reason});};
 const isGa4=account.platform.toLowerCase().includes("ga4");
 const domain=account.property_domain??(isGa4?account.domain:null);
 if(isGa4&&domain)for(const client of clients)if(client.domain&&host(domain)===host(client.domain))rows.push({client,similarity:1,confidence:.95,reason:"matched on GA4 domain"});
 for(const client of clients)for(const name of names(client))add(client,similarity(account.account_name,name),.90,"matched on account name");
 if(isGa4&&account.property_name){for(const client of clients)for(const name of names(client))add(client,similarity(account.property_name,name),.85,"matched GA4 to Ads by name");}
 if(isGa4){const gaName=account.property_name??account.account_name;for(const peer of peers){if(peer.id===account.id||!/google.?ads|adwords/i.test(peer.platform))continue;for(const client of clients)for(const name of names(client)){const peerToClient=similarity(peer.account_name,name);const gaToAds=similarity(gaName,peer.account_name);if(peerToClient>=.72&&gaToAds>=.72)add(client,Math.min(peerToClient,gaToAds),.85,"matched GA4 to Ads by name");}}}
 if(account.source_label)for(const client of clients)for(const name of names(client))add(client,similarity(account.source_label,name),.70,"matched on export filename");
 if(account.parent_name)for(const client of clients)for(const name of names(client))add(client,similarity(account.parent_name,name),.65,"matched on MCC structure");
 for(const campaign of account.campaign_names??[])for(const client of clients)for(const name of names(client))add(client,similarity(campaign,name),.55,"matched on campaign name");
 return rows;
}
/** Attach each roster alias only to a clearly corresponding existing client; aliases never become IDs. */
export function clientsWithRosterAliases(clients:MappingClient[],roster:string[]):MappingClient[]{
 return clients.map(client=>{const aliases=roster.map(name=>({name,score:similarity(name,client.display_name)})).filter(x=>x.score>=.72).filter(x=>{const other=Math.max(0,...clients.filter(c=>c.id!==client.id).map(c=>similarity(x.name,c.display_name)));return x.score-other>=.05;}).map(x=>x.name);return {...client,roster_names:[...new Set([...(client.roster_names??[]),...aliases])]};});
}
export function matchAccount(account:MappingAccount,clients:MappingClient[],peers:MappingAccount[]=[]):MappingProposal {
 const byClient=new Map<string,Candidate>();
 for(const candidate of candidatesFor(account,clients,peers)){const previous=byClient.get(candidate.client.id);if(!previous||candidate.confidence>previous.confidence||(candidate.confidence===previous.confidence&&candidate.similarity>previous.similarity))byClient.set(candidate.client.id,candidate);}
 const ranked=[...byClient.values()].sort((a,b)=>b.confidence-a.confidence||b.similarity-a.similarity);const best=ranked[0],runner=ranked[1];
 if(!best)return{accountId:account.id,accountName:account.account_name,clientId:null,clientName:null,confidence:0,reason:"no match",ambiguous:false};
 if(runner&&best.confidence-runner.confidence<=.05)return{accountId:account.id,accountName:account.account_name,clientId:null,clientName:null,confidence:0,reason:`ambiguous match: ${best.client.display_name} or ${runner.client.display_name}`,ambiguous:true};
 return{accountId:account.id,accountName:account.account_name,clientId:best.client.id,clientName:best.client.display_name,confidence:best.confidence,reason:best.reason,ambiguous:false};
}
