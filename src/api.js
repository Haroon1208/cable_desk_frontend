// Talks to the Render backend API. Auth is off on the backend, so no credentials
// are needed here. The browser keeps an offline cache only; the API is the source of truth.

export const API=(import.meta.env.VITE_API_URL||'https://iqbal-cable-network.onrender.com').replace(/\/+$/,'');
const CACHE='icn-react-cache-v1';
const SYNC='icn-react-synced-v1';

const parse=value=>{try{return JSON.parse(value||'null');}catch{return null;}};

export async function fetchCustomers(){
  try{
    const response=await fetch(`${API}/api/customers`,{headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error(`Server replied ${response.status}`);
    const data=await response.json();
    if(!Array.isArray(data.records))throw new Error('Unexpected server response');
    try{
      localStorage.setItem(CACHE,JSON.stringify(data));
      localStorage.setItem(SYNC,JSON.stringify(data.records));
    }catch{}
    return {data,online:true};
  }catch(error){
    const cached=parse(localStorage.getItem(CACHE));
    if(cached&&Array.isArray(cached.records))return {data:cached,online:false,error:error.message};
    throw error;
  }
}

export function readSynced(){
  const value=parse(localStorage.getItem(SYNC));
  return Array.isArray(value)?value:null;
}

export function writeSynced(records){
  try{localStorage.setItem(SYNC,JSON.stringify(records));}catch{}
}

export function writeCache(data){
  try{localStorage.setItem(CACHE,JSON.stringify(data));}catch{}
}

export function diff(before,after){
  if(!Array.isArray(before))return {added:[...after],updated:[],deleted:[]};
  const prev=new Map(before.map(r=>[r.id,r]));
  const next=new Map(after.map(r=>[r.id,r]));
  const added=[],updated=[];
  for(const [id,record] of next){
    const old=prev.get(id);
    if(!old)added.push(record);
    else if(JSON.stringify(old)!==JSON.stringify(record))updated.push(record);
  }
  return {added,updated,deleted:[...prev.keys()].filter(id=>!next.has(id))};
}

export async function pushChanges(changes,sha256){
  const response=await fetch(`${API}/api/customers`,{
    method:'PUT',
    headers:{'Content-Type':'application/json',Accept:'application/json'},
    body:JSON.stringify({...changes,sha256:sha256??null}),
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||`Server replied ${response.status}`);
  return data;
}

export async function checkHealth(){
  try{
    const response=await fetch(`${API}/api/health`,{headers:{Accept:'application/json'}});
    return response.ok;
  }catch{return false;}
}
