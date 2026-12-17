"use client";
import { useEffect, useState } from "react";
type Agency={id:string;name:string;slug:string};
export default function AdminHome(){const [agencies,setAgencies]=useState<Agency[]>([]),[agencyId,setAgencyId]=useState(""),[error,setError]=useState("");
useEffect(()=>{fetch("/api/admin/agencies").then(r=>r.ok?r.json():Promise.reject(new Error("Please log in to continue"))).then((rows:Agency[])=>{setAgencies(rows);const saved=localStorage.getItem("agencyId")||"";setAgencyId(rows.some(x=>x.id===saved)?saved:rows[0]?.id||"");}).catch(e=>setError(e.message));},[]);
function choose(id:string){setAgencyId(id);localStorage.setItem("agencyId",id);}
async function logout(){await fetch("/api/admin/logout",{method:"POST"});location.href="/admin/login";}
return <main style={{maxWidth:850,margin:"10vh auto",padding:24,fontFamily:"system-ui"}}><h1>Agency admin</h1>{error&&<p role="alert">{error} · <a href="/admin/login">Log in</a></p>}<label>Agency <select value={agencyId} onChange={e=>choose(e.target.value)}>{agencies.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><section style={{display:"grid",gap:12,marginTop:28}}><a href="/admin/rollup">Monthly portfolio roll-up</a><a href="/admin/alerts">Open alerts</a><a href="/admin/settings">Agency settings</a></section><button style={{marginTop:28}} onClick={logout}>Log out</button></main>;}
