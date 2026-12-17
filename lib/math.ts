/**
 * Deterministic reporting math. Ad platforms report their own attributed conversions;
 * GA4 provides the site's measured conversions. We show both and calculate their gap
 * rather than pretending the platforms agree. This module performs no I/O or AI calls.
 */
export type MetricRow = {
  platform: string; date?: string; currency?: string | null;
  spend?: number | null; impressions?: number | null; clicks?: number | null;
  conversions?: number | null; conversion_value?: number | null;
  sessions?: number | null; users?: number | null; revenue?: number | null;
  new_customers?: number | null;
};
export type CampaignRow = {
  name: string; platform?: string; spend: number; conversions: number;
  revenue?: number; clicks?: number; impressions?: number;
  dailyBudget?: number; budgetConsumedPercent?: number; hourOfDay?: number;
};
export type SourceHealth = {
  platform: string; connected: boolean; rowsInPeriod: number;
  hoursSinceSuccessfulSync?: number | null; latestMetricDate?: string | null; lastSyncAt?: string | null;
};
export type MathClient = {
  id: string; headlineKpi?: string | null; industry?: string | null;
  kpiTargets?: Record<string, number | undefined>; currency?: string | null;
  tone?: string | null; targetCpa?: number; zeroConversionSpendFloor?: number;
};
export type ScorecardInput = {
  client: MathClient; period: string; priorPeriod: string; comparisonLabel?: string;
  rows: MetricRow[]; priorRows: MetricRow[]; campaigns?: CampaignRow[];
  priorCampaigns?: CampaignRow[]; sources?: SourceHealth[];
  daysElapsed?: number; daysInPeriod?: number; expectedSpend?: number; periodBudget?: number;
};
type KpiValue = number | null;
type SelectedKpi = { key: string; value: KpiValue; unit: string; target?: number; meetsTarget?: boolean };
export interface Scorecard {
  clientId: string; period: string; currency: string; priorPeriod: string; comparisonLabel?: string;
  kpis: { spend:number; impressions:number; clicks:number; platformConversions:number; platformValue:number;
    ga4Conversions:number; ga4Revenue:number; sessions:number; users:number; ctr:number; cpc:number; cpm:number;
    cpa:number; cpl:number; roas:number; aov:number; newCustomerRate:KpiValue;
    headlineKpi:SelectedKpi; secondaryKpis:Array<SelectedKpi & {label:string}> };
  reconciliation: { bySource:Array<{platform:string;conversions:number;value:number;share:number}>;
    claimedTotal:number; measuredTotal:number|null; gapAbsolute:number|null; gapPercent:number|null;
    overclaimers:Array<{platform:string;conversions:number;overclaim:number;overclaimPercent:number}>;
    underclaimers:Array<{platform:string;conversions:number;underclaim:number;underclaimPercent:number}>;
    confidence:'high'|'medium'|'low'; explanation:string };
  trend:Array<{metric:string;label:string;current:number;prior:number;delta:number;deltaPercent:number|null;comparisonPeriod:string;direction:'up'|'down'|'flat'}>;
  efficiency:{spendChangePercent:number|null;revenueChangePercent:number|null;wastedSpendEstimate:number;
    zeroConversionSpend:number;topPerformers:Array<{name:string;spend:number;conversions:number;roas:number;cpa:number}>;
    bottomPerformers:Array<{name:string;spend:number;conversions:number;roas:number;cpa:number}>};
  alerts:Array<{ruleCode:string;severity:'critical'|'warning'|'info';message:string;metric?:string;value?:number;
    drivers:Array<{name:string;change:number;unit:string}>; investigation:string}>;
  notes:string[]; missingData:string[];
  attributionGap:{absolute:number;percentOfGa4Revenue:number};
  pacing:{daysElapsed:number|null;daysInPeriod:number|null;expectedSpend:number|null;actualSpend:number};
  rolling14Day:Record<string,number|null>;
  trendFlags:string[];
  reportBreakdown?: { channels:Array<{platform:string;spend:number;clicks:number;conversions:number;cpa:number;roas:number;spendChangePercent:number|null}>; campaigns:Array<{name:string;platform:string;spend:number;clicks:number;conversions:number;cpa:number;roas:number;status:'good'|'watch'|'bad'}> };
  dataCoverage?: { latestDate:string|null; sourceDates:Array<{platform:string;latestDate:string|null;daysBehind:number|null}> };
}
/** Divide safely; invalid inputs and zero denominators produce zero, never NaN/Infinity. */
export function safeDiv(a:number,b:number):number {
  if(!Number.isFinite(a)||!Number.isFinite(b)||b===0)return 0;
  const result=a/b; return Number.isFinite(result)?result:(a<0?-Number.MAX_VALUE:Number.MAX_VALUE);
}
const n=(v:number|null|undefined):number=>typeof v==='number'&&Number.isFinite(v)?v:0;
const finiteAdd=(a:number,b:number):number=>{const v=a+b;return Number.isFinite(v)?v:(v<0?-Number.MAX_VALUE:Number.MAX_VALUE);};
const finiteSub=(a:number,b:number):number=>{const v=a-b;return Number.isFinite(v)?v:(v<0?-Number.MAX_VALUE:Number.MAX_VALUE);};
const sum=(items:MetricRow[],field:keyof MetricRow)=>items.reduce((a,r)=>{return finiteAdd(a,n(r[field] as number|null|undefined));},0);
const pct=(current:number,prior:number):number|null=>prior===0?null:safeDiv(finiteSub(current,prior),Math.abs(prior))*100;
const title=(s:string)=>s.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const fmt=(v:number,places=1)=>Number.isFinite(v)?v.toFixed(places):'0.0';
const AD_PLATFORMS=new Set(['google_ads','meta','linkedin','microsoft','tiktok','amazon','other']);

const INDUSTRY_KPIS:Record<string,{headline:string;secondary:string[]}>= {
  ecommerce:{headline:'roas',secondary:['aov','newCustomerRate']},
  b2b:{headline:'cpl',secondary:['leadToOpportunityRate']},
  local_service:{headline:'costPerBookedAppointment',secondary:['cpl','callVolume']},
  healthcare:{headline:'costPerBookedAppointment',secondary:['cpl','newPatients']},
  saas:{headline:'cac',secondary:['ltvCacRatio','netRevenueRetention']},
  leadgen:{headline:'cpl',secondary:['leadToOpportunityRate']},
  unknown:{headline:'cpa',secondary:['ctr','cpc']},
};
function aggregate(rows:MetricRow[], currency:string) {
  const ads=rows.filter(r=>AD_PLATFORMS.has(r.platform.toLowerCase()));
  const ga=rows.filter(r=>r.platform.toLowerCase()==='ga4');
  const moneyRows=(list:MetricRow[])=>list.filter(r=>!r.currency||r.currency.toUpperCase()===currency);
  const spend=sum(moneyRows(ads),'spend'), impressions=sum(ads,'impressions'), clicks=sum(ads,'clicks');
  const platformConversions=sum(ads,'conversions'), platformValue=sum(moneyRows(ads),'conversion_value');
  const ga4Conversions=sum(ga,'conversions'), ga4Revenue=sum(moneyRows(ga),'revenue');
  const sessions=sum(ga,'sessions'), users=sum(ga,'users'), newCustomers=sum(moneyRows(ga),'new_customers');
  return {ads,ga,spend,impressions,clicks,platformConversions,platformValue,ga4Conversions,ga4Revenue,sessions,users,newCustomers,
    ctr:safeDiv(clicks*100,impressions),cpc:safeDiv(spend,clicks),cpm:safeDiv(spend*1000,impressions),
    cpa:safeDiv(spend,platformConversions),cpl:safeDiv(spend,platformConversions),roas:safeDiv(ga4Revenue,spend),
    aov:safeDiv(ga4Revenue,ga4Conversions),newCustomerRate:ga.some(r=>typeof r.new_customers==='number'&&Number.isFinite(r.new_customers))?safeDiv(newCustomers*100,ga4Conversions):null,cac:ga.some(r=>typeof r.new_customers==='number'&&Number.isFinite(r.new_customers))?safeDiv(spend,newCustomers):null,ltvCacRatio:null};
}
function getMetric(a:ReturnType<typeof aggregate>,key:string):KpiValue {
  const map:Record<string,KpiValue>={spend:a.spend,impressions:a.impressions,clicks:a.clicks,
    platformConversions:a.platformConversions,platformValue:a.platformValue,ga4Conversions:a.ga4Conversions,
    ga4Revenue:a.ga4Revenue,sessions:a.sessions,users:a.users,ctr:a.ctr,cpc:a.cpc,cpm:a.cpm,cpa:a.cpa,cpl:a.cpl,
    roas:a.roas,aov:a.aov,newCustomerRate:a.newCustomerRate,cac:a.cac,costPerBookedAppointment:null,
    leadToOpportunityRate:null,callVolume:null,newPatients:null,ltvCacRatio:null,netRevenueRetention:null};
  return Object.prototype.hasOwnProperty.call(map,key)?map[key]:null;
}
function selected(key:string,a:ReturnType<typeof aggregate>,targets:Record<string,number|undefined>,label?:string):SelectedKpi & {label?:string} {
  const value=getMetric(a,key), target=targets[key];
  return {key,label:label??title(key),value,unit:key==='roas'?'x':key==='ctr'||key==='newCustomerRate'?'%':key==='spend'||key==='cpc'||key==='cpa'||key==='cpl'||key==='aov'||key==='cac'||key==='costPerBookedAppointment'?'currency':'count',
    ...(typeof target==='number'?{target,meetsTarget:value===null?undefined:(key==='cpl'||key==='cpa'||key==='cac'||key==='costPerBookedAppointment'?value<=target:value>=target)}:{})};
}
function drivers(campaigns:CampaignRow[],metric:'spend'|'conversions'|'roas',prior:CampaignRow[]=[]):Array<{name:string;change:number;unit:string}> {
  const old=new Map(prior.map(c=>[c.name,c]));
  return campaigns.map(c=>({name:c.name,change:metric==='spend'?finiteSub(n(c.spend),n(old.get(c.name)?.spend)):metric==='conversions'?finiteSub(n(c.conversions),n(old.get(c.name)?.conversions)):finiteSub(safeDiv(n(c.revenue),n(c.spend)),safeDiv(n(old.get(c.name)?.revenue),n(old.get(c.name)?.spend))),unit:metric==='spend'?'currency':metric==='conversions'?'conversions':'x'}))
    .sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)).slice(0,3);
}
function makeAlert(ruleCode:string,severity:'critical'|'warning'|'info',message:string,metric:string,value:number,
  moved:Array<{name:string;change:number;unit:string}>,fallback:string) {
  const investigation=moved.length?`Largest contributing changes: ${moved.map(d=>`${d.name} ${d.change>=0?'+':''}${fmt(d.change)} ${d.unit}`).join(', ')}.`:fallback;
  return {ruleCode,severity,message,metric,value,drivers:moved,investigation};
}

export function computeScorecard(input:ScorecardInput):Scorecard {
  const {client,period,priorPeriod,comparisonLabel,rows,priorRows}=input;
  const currency=(client.currency||'USD').toUpperCase();
  const missingData:string[]=[], notes:string[]=[];
  const currencies=[...new Set([...rows,...priorRows].map(r=>r.currency).filter((x):x is string=>!!x).map(x=>x.toUpperCase()))];
  if(currencies.some(c=>c!==currency)||currencies.length>1)missingData.push(`Mixed currencies detected (${currencies.join(', ')}); totals use client currency ${currency} without conversion.`);
  const cur=aggregate(rows,currency), prior=aggregate(priorRows,currency);
  const configured=INDUSTRY_KPIS[client.industry||'unknown']??INDUSTRY_KPIS.unknown;
  const headlineKey=client.headlineKpi&&client.headlineKpi!=='auto'?client.headlineKpi:configured.headline;
  const targets=client.kpiTargets??{};
  const headline=selected(headlineKey,cur,targets);
  if(headline.value===null)missingData.push(`Missing input required for headline KPI ${headline.key}.`);
  const secondary=configured.secondary.map(key=>({...selected(key,cur,targets),label:title(key)}));
  for(const k of secondary)if(k.value===null)missingData.push(`Missing input required for ${k.key}.`);
  if(cur.newCustomerRate===null&&configured.secondary.includes('newCustomerRate'))missingData.push('Missing input required for newCustomerRate: GA4 new_customers.');
  if(configured.secondary.includes('ltvCacRatio'))missingData.push('Missing input required for ltvCacRatio: customer lifetime value.');
  if(!rows.some(r=>r.platform.toLowerCase()==='ga4'))missingData.push('GA4 not connected; measured conversions and GA4 revenue are unavailable.');
  const connectedPlatforms=new Set(rows.map(r=>r.platform.toLowerCase()));
  for(const p of ['google_ads','meta','ga4','gsc','linkedin','microsoft','tiktok','amazon'])if(!connectedPlatforms.has(p)&&input.sources?.some(s=>s.platform===p&&s.connected))missingData.push(`${title(p)} connected but has no metric rows for this period.`);

  const sourceClaimTotals=new Map<string,number>(); for(const r of cur.ads)sourceClaimTotals.set(r.platform,finiteAdd(sourceClaimTotals.get(r.platform)||0,n(r.conversions)));
  const sourceValueTotals=new Map<string,number>(); for(const r of cur.ads)if(!r.currency||r.currency.toUpperCase()===currency)sourceValueTotals.set(r.platform,finiteAdd(sourceValueTotals.get(r.platform)||0,n(r.conversion_value))); 
  const sourceRows=[...sourceClaimTotals].map(([platform,conversions])=>({platform,conversions,value:sourceValueTotals.get(platform)||0}));
  const claimed=sourceRows.reduce((a,r)=>finiteAdd(a,r.conversions),0);
  const sourceClaimTotal=claimed;
  const hasGa=cur.ga.length>0, hasAds=cur.ads.length>0, measured=hasGa?cur.ga4Conversions:null;
  const gap=measured===null?null:claimed-measured;
  const gapPercent=measured===null?null:safeDiv(claimed-measured,claimed);
  const overclaimers=measured===null?[]:sourceRows.filter(s=>s.conversions>measured).map(s=>({platform:s.platform,conversions:s.conversions,overclaim:finiteSub(s.conversions,measured!),overclaimPercent:safeDiv(finiteSub(s.conversions,measured!),measured!)}));
  const underclaimers=measured===null?[]:sourceRows.filter(s=>s.conversions<measured).map(s=>({platform:s.platform,conversions:s.conversions,underclaim:finiteSub(measured!,s.conversions),underclaimPercent:safeDiv(finiteSub(measured!,s.conversions),measured!)}));
  const conf:Scorecard['reconciliation']['confidence']=hasGa&&hasAds?'high':hasAds?'medium':'low';
  let explanation:string;
  if(!hasAds&&!hasGa)explanation='No advertising-platform or GA4 conversion data is available for this period.';
  else if(measured===null)explanation=`Advertising platforms reported ${fmt(claimed,0)} conversions; GA4 measured conversions are unavailable, so the gap cannot be calculated.`;
  else if(sourceRows.length===1)explanation=`${title(sourceRows[0].platform)} reported ${fmt((sourceClaimTotals.get(sourceRows[0].platform)||0),0)} conversions and GA4 recorded ${fmt(measured,0)} — a gap of ${fmt(gap!,0)} (${fmt(Math.abs(gapPercent!)*100)}% of platform claims). GA4 measures on-site outcomes.`;
  else explanation=`Advertising platforms reported ${fmt(claimed,0)} conversions and GA4 recorded ${fmt(measured,0)} — a gap of ${fmt(gap!,0)} (${fmt(Math.abs(gapPercent!)*100)}% of platform claims). GA4 measures on-site outcomes.`;
  const bySourceOut=sourceRows.map(s=>({ ...s,share:safeDiv(s.conversions,sourceClaimTotal) }));
  const trendKeys=['spend','impressions','clicks','platformConversions','platformValue','ga4Conversions','ga4Revenue','sessions','users','ctr','cpc','cpm','cpa','cpl','roas','aov','newCustomerRate'];
  const trendKeysWithSelected=[...new Set([...trendKeys,headlineKey,...configured.secondary])].filter(key=>getMetric(cur,key)!==null||getMetric(prior,key)!==null);
  const trend=trendKeysWithSelected.map(key=>{const c=n(getMetric(cur,key) as number),p=n(getMetric(prior,key) as number),d=finiteSub(c,p);return {metric:key,label:title(key),current:c,prior:p,delta:d,deltaPercent:pct(c,p),comparisonPeriod:comparisonLabel||priorPeriod,direction:d>0?'up' as const:d<0?'down' as const:'flat' as const};});
  const spendChange=pct(cur.spend,prior.spend), revenueChange=pct(cur.ga4Revenue,prior.ga4Revenue);
  const campaigns=input.campaigns??[], priorCampaigns=input.priorCampaigns??[];
  const perf=campaigns.map(c=>({name:c.name,spend:n(c.spend),conversions:n(c.conversions),roas:safeDiv(n(c.revenue),n(c.spend)),cpa:safeDiv(n(c.spend),n(c.conversions))}));
  const ranked=[...perf].sort((a,b)=>b.roas-a.roas);
  const zeroConversionSpend=campaigns.filter(c=>n(c.conversions)===0).reduce((a,c)=>finiteAdd(a,n(c.spend)),0);
  const wastedSpendEstimate=zeroConversionSpend;
  const alerts:Scorecard['alerts']=[];
  const fallback='the data cannot explain this';
  const alertCampaignDrivers=drivers(campaigns,'spend',priorCampaigns);
  if(spendChange!==null&&revenueChange!==null&&spendChange>0&&revenueChange<0)alerts.push(makeAlert('spend_up_rev_down','critical',`Spend increased ${fmt(spendChange)}% while GA4 revenue decreased ${fmt(Math.abs(revenueChange))}%.`,'spend_vs_revenue',spendChange,alertCampaignDrivers,fallback));
  const targetCpa=client.targetCpa??targets.cpa??targets.cpl; const zeroFloor=client.zeroConversionSpendFloor??(targetCpa?20*targetCpa:100);
  for(const c of campaigns)if(n(c.spend)>zeroFloor&&n(c.conversions)===0)alerts.push(makeAlert('zero_conversions','critical',`${c.name} spent ${currency} ${fmt(n(c.spend),2)} (above the ${currency} ${fmt(zeroFloor,2)} floor) with 0 conversions.`,'conversions',0,[{name:c.name,change:n(c.spend),unit:currency}],`No conversion detail was supplied for ${c.name}.`));
  const currentCvr=safeDiv(cur.platformConversions,cur.clicks),priorCvr=safeDiv(prior.platformConversions,prior.clicks);
  const cvrChange=pct(currentCvr,priorCvr);
  if(cvrChange!==null&&cvrChange< -50)alerts.push(makeAlert('cvr_drop','warning',`Conversion rate fell ${fmt(Math.abs(cvrChange))}% versus ${comparisonLabel||priorPeriod}.`,'conversion_rate',currentCvr,drivers(campaigns,'conversions',priorCampaigns),fallback));
  const cpaChange=pct(cur.cpa,prior.cpa);
  if(cpaChange!==null&&cpaChange>50)alerts.push(makeAlert('cpa_spike','warning',`CPA rose ${fmt(cpaChange)}% to ${currency} ${fmt(cur.cpa,2)} versus ${comparisonLabel||priorPeriod}.`,'cpa',cur.cpa,alertCampaignDrivers,fallback));
  const roasTarget=targets.roas;
  if(typeof roasTarget==='number'&&cur.roas<roasTarget)alerts.push(makeAlert('roas_below_target','warning',`ROAS was ${fmt(cur.roas,2)}x, below the ${fmt(roasTarget,2)}x target.`,'roas',cur.roas,drivers(campaigns,'roas',priorCampaigns),fallback));
  for(const c of campaigns)if(typeof c.dailyBudget==='number'&&n(c.budgetConsumedPercent)>90&&typeof c.hourOfDay==='number'&&c.hourOfDay<16)alerts.push(makeAlert('budget_exhausted','info',`${c.name} consumed ${fmt(n(c.budgetConsumedPercent))}% of its ${currency} ${fmt(c.dailyBudget,2)} daily budget before 4pm.`,'budget_consumed_percent',n(c.budgetConsumedPercent),[{name:c.name,change:n(c.budgetConsumedPercent),unit:'% budget'}],fallback));

  if(gap!==null&&(gapPercent??0)>0.30&&Math.abs(gap)>10) {
    const over=overclaimers.sort((a,b)=>b.overclaim-a.overclaim)[0];
    const driver=over?{name:over.platform,change:over.overclaim,unit:'conversions'}:undefined;
    alerts.push(makeAlert('reconciliation_gap','critical',`${over?.platform??'An advertising platform'} over-reported conversions against GA4 by ${fmt(Math.abs(gap),0)} (${fmt(Math.abs(gapPercent??0)*100)}%).`,'conversion_gap',gap,driver?[driver]:[],hasGa?'The source totals differ; campaign-level attribution detail was unavailable.':fallback));
  }
  for(const s of input.sources??[]) {
    if(s.connected&&typeof s.hoursSinceSuccessfulSync==='number'&&s.hoursSinceSuccessfulSync>48)alerts.push(makeAlert('data_stale','warning',`${s.platform} has had no successful sync for ${fmt(s.hoursSinceSuccessfulSync,0)} hours.`,'hours_since_sync',s.hoursSinceSuccessfulSync,[],`The source reports no successful sync in the supplied health data.`));
    if(s.connected&&s.rowsInPeriod===0)alerts.push(makeAlert('no_data','critical',`${s.platform} is connected but returned 0 rows for ${period}.`,'rows_in_period',0,[],`The connected source returned no rows during ${period}.`));
  }
  if(overclaimers.length&&underclaimers.length)notes.push('Platform conversion totals use each platform’s own attribution; they are not additive unique conversions.');
  const daysElapsed=input.daysElapsed??null,daysInPeriod=input.daysInPeriod??null;
  const pacingExpected=input.expectedSpend??(input.periodBudget!==undefined&&daysElapsed!==null&&daysInPeriod?safeDiv(input.periodBudget*daysElapsed,daysInPeriod):null);
  const attributionGap=finiteSub(cur.platformValue,cur.ga4Revenue);
  if(cur.ga.length&&cur.ads.length===0)missingData.push('Advertising platform conversion value is unavailable; attribution gap cannot be interpreted.');
  const trendFlags:string[]=[];
  const channelNames=[...new Set([...rows,...priorRows].filter(r=>AD_PLATFORMS.has(r.platform.toLowerCase())).map(r=>r.platform.toLowerCase()))].sort();
  const channels=channelNames.map(platform=>{const now=rows.filter(r=>r.platform.toLowerCase()===platform),old=priorRows.filter(r=>r.platform.toLowerCase()===platform);const spend=sum(now,'spend'),clicks=sum(now,'clicks'),conversions=sum(now,'conversions'),rev=sum(now,'conversion_value'),oldSpend=sum(old,'spend');return {platform,spend,clicks,conversions,cpa:safeDiv(spend,conversions),roas:safeDiv(rev,spend),spendChangePercent:pct(spend,oldSpend)};});
  const reportCampaigns=campaigns.map(c=>{const roas=safeDiv(n(c.revenue),n(c.spend));const status:'good'|'watch'|'bad'=n(c.conversions)===0&&n(c.spend)>0?'bad':roas>=Math.max(1,n(targets.roas))?'good':'watch';return {name:c.name,platform:c.platform||'unknown',spend:n(c.spend),clicks:n(c.clicks),conversions:n(c.conversions),cpa:safeDiv(n(c.spend),n(c.conversions)),roas,status};}).sort((a,b)=>b.spend-a.spend).slice(0,10);
  const rowDates=rows.map(r=>r.date).filter((d):d is string=>!!d).sort();
  const sourceDates=(input.sources??[]).map(s=>{const dates=rows.filter(r=>r.platform.toLowerCase()===s.platform.toLowerCase()).map(r=>r.date).filter((d):d is string=>!!d).sort();const latestDate=s.latestMetricDate??dates[dates.length-1]??null;const end=period+'-'+String(new Date(Number(period.slice(0,4)),Number(period.slice(5,7)),0).getDate()).padStart(2,'0');const daysBehind=latestDate?Math.max(0,Math.round((Date.parse(end+'T00:00:00Z')-Date.parse(latestDate+'T00:00:00Z'))/86400000)):null;return {platform:s.platform,latestDate,daysBehind};});
  const cutoff=rowDates[rowDates.length-1]??null;
  if(spendChange!==null&&revenueChange!==null&&spendChange>0&&revenueChange<0)trendFlags.push('spend_up_revenue_down');
  if(spendChange!==null&&revenueChange!==null&&spendChange<0&&revenueChange>0)trendFlags.push('spend_down_revenue_up');
  if(pct(cur.ctr,prior.ctr)!==null&&(pct(cur.ctr,prior.ctr) as number)<-30)trendFlags.push('ctr_drop');
  if(cvrChange!==null&&cvrChange>50)trendFlags.push('cvr_spike');
  const rolling14Day:Record<string,number|null>={};
  for(const key of trendKeys)rolling14Day[key]=getMetric(cur,key)===null?null:0;
  const dailyGroups=new Map<string,MetricRow[]>();
  for(const row of rows)if(row.date){const bucket=dailyGroups.get(row.date)??[];bucket.push(row);dailyGroups.set(row.date,bucket);}
  const recentDates=[...dailyGroups.keys()].sort().slice(-14);
  if(recentDates.length){const dailyScores=recentDates.map(d=>aggregate(dailyGroups.get(d)!,currency));for(const key of trendKeys)rolling14Day[key]=getMetric(cur,key)===null?null:dailyScores.reduce((total,score)=>finiteAdd(total,n(getMetric(score,key) as number)),0)/recentDates.length;}
  for(const key of ['costPerBookedAppointment','leadToOpportunityRate','callVolume','newPatients','netRevenueRetention'])rolling14Day[key]=null;
  rolling14Day.cac=cur.cac; rolling14Day.costPerBookedAppointment=null; rolling14Day.leadToOpportunityRate=null; rolling14Day.callVolume=null; rolling14Day.newPatients=null; rolling14Day.ltvCacRatio=null; rolling14Day.netRevenueRetention=null;
  return {
    clientId:client.id,period,currency,priorPeriod,...(comparisonLabel?{comparisonLabel}:{}),
    kpis:{spend:cur.spend,impressions:cur.impressions,clicks:cur.clicks,platformConversions:cur.platformConversions,platformValue:cur.platformValue,
      ga4Conversions:cur.ga4Conversions,ga4Revenue:cur.ga4Revenue,sessions:cur.sessions,users:cur.users,ctr:cur.ctr,cpc:cur.cpc,cpm:cur.cpm,cpa:cur.cpa,cpl:cur.cpl,roas:cur.roas,aov:cur.aov,newCustomerRate:cur.newCustomerRate,headlineKpi:headline,secondaryKpis:secondary},
    reconciliation:{bySource:bySourceOut,claimedTotal:claimed,measuredTotal:measured,gapAbsolute:gap,gapPercent,
      overclaimers,underclaimers,confidence:conf,explanation},trend,
    efficiency:{spendChangePercent:spendChange,revenueChangePercent:revenueChange,wastedSpendEstimate,zeroConversionSpend,
      topPerformers:ranked.slice(0,3),bottomPerformers:[...ranked].reverse().slice(0,3)},
    alerts,notes,missingData,attributionGap:{absolute:attributionGap,percentOfGa4Revenue:safeDiv(attributionGap*100,cur.ga4Revenue)},
    pacing:{daysElapsed,daysInPeriod,expectedSpend:pacingExpected,actualSpend:cur.spend},rolling14Day,trendFlags,reportBreakdown:{channels,campaigns:reportCampaigns},dataCoverage:{latestDate:cutoff,sourceDates},
  };
}
