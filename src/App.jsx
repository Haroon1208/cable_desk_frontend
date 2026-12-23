import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {todayISO,addDays,daysLeft,laneLabel,dueRecords} from './domain.js';
import {parseUnpaidAmount,moneyLabel} from './money.js';
import {API,fetchCustomers,readSynced,writeSynced,writeCache,diff,pushChanges} from './api.js';

const initials=name=>String(name||'').split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();
const dateLabel=d=>d?new Date(`${d}T12:00:00`).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}):'Not confirmed';
const areaSort=(a,b)=>{
  const rank=s=>/^G\/\d+$/i.test(s)?0:/^L\/\d+$/i.test(s)?1:2;
  return rank(a)-rank(b)||a.localeCompare(b,undefined,{numeric:true});
};
const historyEntry=(action)=>({at:new Date().toISOString(),action});
const withHistory=(record,action)=>({...record,history:[...(record.history||[]),historyEntry(action)]});
const phoneDigits=phone=>String(phone||'').replace(/\D/g,'');

function StatusBadge({record}){
  if(!record.end)return <span className="date-note muted">Date review needed</span>;
  const n=daysLeft(record.end);
  const cls=n<0?'red':n<=1?'orange':'green';
  const text=n<0?`${-n}d overdue`:n===0?'Expires today':n===1?'Expires tomorrow':`${n} days left`;
  return <span className={`date-note ${cls}`}>{text}</span>;
}

function AmountDialog({name,initial,onConfirm,onCancel}){
  const [value,setValue]=useState(initial?String(initial):'');
  const [error,setError]=useState('');
  const submit=e=>{
    e.preventDefault();
    try{const amount=parseUnpaidAmount(value);onConfirm(amount);}
    catch(err){setError(err.message);}
  };
  return <div className="overlay" role="dialog" aria-modal="true">
    <div className="modal small">
      <div className="modal-head"><span className="eyebrow">PAYMENT PENDING</span><button className="close" onClick={onCancel} aria-label="Close">×</button></div>
      <h2>Unpaid amount</h2>
      <p className="muted-text">Enter the outstanding balance for <strong>{name}</strong>.</p>
      <form onSubmit={submit}>
        <label className="field">Amount (₹)<input autoFocus inputMode="decimal" value={value} onChange={e=>{setValue(e.target.value);setError('');}} placeholder="e.g. 350"/></label>
        {error&&<p className="form-error">{error}</p>}
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onCancel}>Cancel</button><button className="btn primary" type="submit">Save amount</button></div>
      </form>
    </div>
  </div>;
}

function CustomerDialog({record,existing,onSave,onClose}){
  const editing=Boolean(record);
  const [form,setForm]=useState({
    name:record?.name||'',mobile:record?.mobile||'',box:record?.box||'',address:record?.address||'',
    oldBox:record?.oldBox||'',format:record?.format||'SD',payment:record?.payment||'Not set',
    status:record?.status||'Not set',start:record?.start||'',end:record?.end||'',unpaidAmount:record?.unpaidAmount??'',
  });
  const [error,setError]=useState('');
  const [askingAmount,setAskingAmount]=useState(false);
  const set=(key,value)=>setForm(f=>({...f,[key]:value}));
  const submit=e=>{
    e.preventDefault();
    if(!form.name.trim()||!form.box.trim()||!form.address.trim())return setError('Name, box number and address are required.');
    if(existing.some(r=>r.id!==record?.id&&r.box.replace(/\s/g,'').toLowerCase()===form.box.replace(/\s/g,'').toLowerCase()))
      return setError('This box number already exists.');
    onSave({...record,
      id:record?.id||`web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`,
      serial:record?.serial||'',sourceRow:record?.sourceRow||null,
      name:form.name.trim(),mobile:form.mobile.trim(),box:form.box.trim(),address:form.address.trim(),
      oldBox:form.oldBox.trim(),format:form.format,payment:form.payment,status:form.status,
      start:form.start,end:form.end,
      unpaidAmount:form.payment==='Unpaid'?Number(form.unpaidAmount)||0:0,
      history:[...(record?.history||[]),historyEntry(editing?'Edited customer':'Added customer')],
    });
  };
  return <div className="overlay" role="dialog" aria-modal="true">
    <div className="modal">
      <div className="modal-head"><span className="eyebrow">{editing?'CUSTOMER DETAILS':'NEW CONNECTION'}</span><button className="close" onClick={onClose} aria-label="Close">×</button></div>
      <h2>{editing?record.name:'Add customer'}</h2>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="field">Customer name<input value={form.name} onChange={e=>set('name',e.target.value)} required maxLength={160}/></label>
          <label className="field">Mobile number<input type="tel" value={form.mobile} onChange={e=>set('mobile',e.target.value)} maxLength={40}/></label>
          <label className="field">Set-top box number<input value={form.box} onChange={e=>set('box',e.target.value)} required maxLength={60}/></label>
          <label className="field">Lane / address (e.g. G/1)<input value={form.address} onChange={e=>set('address',e.target.value)} required maxLength={120}/></label>
          <label className="field">Old box number<input value={form.oldBox} onChange={e=>set('oldBox',e.target.value)} maxLength={60}/></label>
          <label className="field">Format<select value={form.format} onChange={e=>set('format',e.target.value)}><option>SD</option><option>HD</option></select></label>
          <label className="field">Start date<input type="date" value={form.start} onChange={e=>set('start',e.target.value)}/></label>
          <label className="field">End date<input type="date" value={form.end} onChange={e=>set('end',e.target.value)}/></label>
          <label className="field">Payment<select value={form.payment} onChange={e=>{
            if(e.target.value==='Unpaid')setAskingAmount(true);
            else setForm(f=>({...f,payment:e.target.value,unpaidAmount:''}));
          }}><option>Not set</option><option>Paid</option><option>Unpaid</option></select></label>
          <label className="field">Connection<select value={form.status} onChange={e=>set('status',e.target.value)}><option>Not set</option><option>Active</option><option>Deactive</option></select></label>
        </div>
        {form.payment==='Unpaid'&&<button type="button" className="editor-amount" onClick={()=>setAskingAmount(true)}>
          Outstanding balance: {Number(form.unpaidAmount)>0?moneyLabel(Number(form.unpaidAmount)):'Set amount'} ✎
        </button>}
        {error&&<p className="form-error">{error}</p>}
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" type="submit">{editing?'Save changes':'Add customer'}</button></div>
      </form>
      {askingAmount&&<AmountDialog name={form.name||'this customer'} initial={form.unpaidAmount}
        onConfirm={amount=>{setForm(f=>({...f,payment:'Unpaid',unpaidAmount:amount}));setAskingAmount(false);}}
        onCancel={()=>setAskingAmount(false)}/>}
    </div>
  </div>;
}

function RenewDialog({record,onSave,onClose}){
  const [start,setStart]=useState(record.start||todayISO());
  const [duration,setDuration]=useState('30');
  const [end,setEnd]=useState(record.end||'');
  const [payment,setPayment]=useState('Not set');
  const [status,setStatus]=useState('Not set');
  const [unpaidAmount,setUnpaidAmount]=useState('');
  const [asking,setAsking]=useState(false);
  const [error,setError]=useState('');
  const changeStart=value=>{
    setStart(value);
    if(duration!=='custom')setEnd(addDays(value,Number(duration)));
  };
  const changeDuration=value=>{
    setDuration(value);
    if(value!=='custom'&&start)setEnd(addDays(start,Number(value)));
  };
  const submit=e=>{
    e.preventDefault();
    if(!start||!end)return setError('Choose both start and end dates.');
    if(end<start)return setError('End date cannot be before start date.');
    onSave(withHistory({...record,start,end,payment,status,unpaidAmount:payment==='Unpaid'?Number(unpaidAmount)||0:0},
      `Renewed ${start} to ${end} · Payment: ${payment} · Connection: ${status}`));
  };
  return <div className="overlay" role="dialog" aria-modal="true">
    <div className="modal">
      <div className="modal-head"><span className="eyebrow">RENEWAL</span><button className="close" onClick={onClose} aria-label="Close">×</button></div>
      <h2>Renew {record.name}</h2>
      <p className="muted-text">{record.box} · {laneLabel(record.address)}</p>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="field">Start date — choose your date<input type="date" value={start} onChange={e=>changeStart(e.target.value)} required/></label>
          <label className="field">Duration<select value={duration} onChange={e=>changeDuration(e.target.value)}>
            <option value="30">30 days</option><option value="28">28 days</option><option value="90">90 days</option>
            <option value="365">365 days</option><option value="custom">Custom dates</option>
          </select></label>
          <label className="field">End date — editable<input type="date" value={end} onChange={e=>setEnd(e.target.value)} required/></label>
          <label className="field">Payment<select value={payment} onChange={e=>{
            if(e.target.value==='Unpaid')setAsking(true);
            else setPayment(e.target.value);
          }}><option>Not set</option><option>Paid</option><option>Unpaid</option></select></label>
          <label className="field">Connection status<select value={status} onChange={e=>setStatus(e.target.value)}><option>Not set</option><option>Active</option><option>Deactive</option></select></label>
        </div>
        {payment==='Unpaid'&&<button type="button" className="editor-amount" onClick={()=>setAsking(true)}>
          Unpaid amount: {Number(unpaidAmount)>0?moneyLabel(Number(unpaidAmount)):'Set amount'} ✎
        </button>}
        {error&&<p className="form-error">{error}</p>}
        <div className="modal-actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" type="submit">Save renewal</button></div>
      </form>
      {asking&&<AmountDialog name={record.name} initial={unpaidAmount}
        onConfirm={amount=>{setUnpaidAmount(amount);setPayment('Unpaid');setAsking(false);}}
        onCancel={()=>setAsking(false)}/>}
    </div>
  </div>;
}

export default function App(){
  const [records,setRecords]=useState([]);
  const [source,setSource]=useState(null);
  const [online,setOnline]=useState(true);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const [toast,setToast]=useState('');
  const [query,setQuery]=useState('');
  const [lane,setLane]=useState('all');
  const [payment,setPayment]=useState('all');
  const [status,setStatus]=useState('all');
  const [modal,setModal]=useState(null);
  const [amountRequest,setAmountRequest]=useState(null);

  const recordsRef=useRef([]);
  const syncedRef=useRef([]);
  const sourceRef=useRef(null);
  const queueRef=useRef(Promise.resolve(true));
  const toastTimer=useRef(null);

  const showToast=useCallback(message=>{
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current=setTimeout(()=>setToast(''),4200);
  },[]);

  const load=useCallback(async()=>{
    setLoading(true);setLoadError('');
    try{
      const {data,online:isOnline,error}=await fetchCustomers();
      recordsRef.current=data.records;
      syncedRef.current=readSynced()||structuredClone(data.records);
      sourceRef.current=data;
      setRecords(data.records);
      setSource(data);
      setOnline(isOnline);
      if(!isOnline)showToast(`Offline — showing saved copy (${error}).`);
    }catch(error){
      setLoadError(error.message);
    }finally{setLoading(false);}
  },[showToast]);

  useEffect(()=>{load();},[load]);

  const commit=useCallback(next=>{
    const changes=diff(syncedRef.current,next);
    recordsRef.current=next;
    setRecords(next);
    writeCache({...sourceRef.current,records:next});
    if(!changes.added.length&&!changes.updated.length&&!changes.deleted.length){
      setOnline(true);
      return Promise.resolve(true);
    }
    queueRef.current=queueRef.current.then(async()=>{
      try{
        await pushChanges(changes,sourceRef.current?.sha256);
        syncedRef.current=structuredClone(next);
        writeSynced(syncedRef.current);
        setOnline(true);
        return true;
      }catch(error){
        setOnline(false);
        showToast(`Saved on this device, but sync failed (${error.message}). Will retry on the next change.`);
        return false;
      }
    });
    return queueRef.current;
  },[showToast]);

  const askAmount=(name,current)=>new Promise(resolve=>{
    setAmountRequest({name,current,resolve});
  });

  const resolveAmount=value=>{
    const request=amountRequest;
    setAmountRequest(null);
    request?.resolve(value);
  };

  const changeField=async(id,field,value)=>{
    const current=recordsRef.current.find(r=>r.id===id);
    if(!current)return;
    let nextValue=value;
    if(field==='payment'&&value==='Unpaid'){
      const amount=await askAmount(current.name,current.unpaidAmount);
      if(amount===null)return;
      nextValue='Unpaid';
      const next=recordsRef.current.map(r=>r.id===id?withHistory(
        {...r,payment:nextValue,unpaidAmount:amount},`Payment set to Unpaid (${moneyLabel(amount)})`):r);
      commit(next);return;
    }
    const extra=field==='payment'&&value==='Paid'?{unpaidAmount:0}:{};
    const next=recordsRef.current.map(r=>r.id===id?withHistory(
      {...r,[field]:nextValue,...extra},`${field==='payment'?'Payment':'Connection'} set to ${nextValue}`):r);
    commit(next);
  };

  const editAmount=async(id)=>{
    const current=recordsRef.current.find(r=>r.id===id);
    if(!current)return;
    const amount=await askAmount(current.name,current.unpaidAmount);
    if(amount===null)return;
    commit(recordsRef.current.map(r=>r.id===id?withHistory(
      {...r,payment:'Unpaid',unpaidAmount:amount},`Outstanding balance updated to ${moneyLabel(amount)}`):r));
  };

  const saveCustomer=record=>{
    const exists=recordsRef.current.some(r=>r.id===record.id);
    commit(exists?recordsRef.current.map(r=>r.id===record.id?record:r):[...recordsRef.current,record]);
    setModal(null);
    showToast(exists?'Customer updated.':'Customer added.');
  };

  const exportJSON=()=>{
    const payload={...sourceRef.current,records:recordsRef.current,exportedAt:new Date().toISOString()};
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download='iqbal-cable-network-backup.json';a.click();
    URL.revokeObjectURL(url);
  };

  const areas=useMemo(()=>[...new Set(records.map(r=>r.address||''))].sort(areaSort),[records]);
  const filtered=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return records.filter(r=>{
      if(q&&![r.name,r.box,r.oldBox,r.mobile,r.address,laneLabel(r.address)].join(' ').toLowerCase().includes(q))return false;
      if(lane!=='all'&&r.address!==lane)return false;
      if(payment!=='all'&&r.payment!==payment)return false;
      if(status!=='all'&&r.status!==status)return false;
      return true;
    });
  },[records,query,lane,payment,status]);

  const groups=useMemo(()=>{
    const map=new Map();
    for(const r of filtered){
      const key=r.address||'Other';
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(r);
    }
    return [...map.entries()].sort((a,b)=>areaSort(a[0],b[0])).map(([code,rows])=>({code,label:laneLabel(code),rows}));
  },[filtered]);

  const stats=useMemo(()=>({
    total:records.length,
    active:records.filter(r=>r.status==='Active').length,
    paid:records.filter(r=>r.payment==='Paid').length,
    unpaid:records.filter(r=>r.payment==='Unpaid').length,
    due:dueRecords(records).length,
  }),[records]);
  const due=useMemo(()=>dueRecords(records).slice(0,4),[records]);

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><img src="./logo.png" alt="ICN"/><div><strong>Iqbal Cable Network</strong><small>Customers, connections aur renewals.</small></div></div>
      <div className="top-actions">
        <span className={`pill ${online?'online':'offline'}`}>{online?'● Cloud synced':'● Offline copy'}</span>
        <button className="btn ghost" onClick={load}>Refresh</button>
        <button className="btn ghost" onClick={exportJSON}>Export JSON</button>
        <button className="btn primary" onClick={()=>setModal({type:'add'})}>+ Add customer</button>
      </div>
    </header>

    <main className="main">
      <section className="stats">
        <div className="stat"><span>Total connections</span><strong>{stats.total}</strong></div>
        <div className="stat"><span>Active boxes</span><strong>{stats.active}</strong></div>
        <div className="stat"><span>Paid</span><strong>{stats.paid}</strong></div>
        <div className="stat"><span>Unpaid</span><strong>{stats.unpaid}</strong></div>
        <div className="stat"><span>Due soon</span><strong>{stats.due}</strong></div>
      </section>

      {due.length>0&&<section className="reminders">
        <h3>Renewal reminders</h3>
        <div className="reminder-list">
          {due.map(r=><button key={r.id} onClick={()=>setModal({type:'renew',record:r})}>
            <span><strong>{r.name}</strong><small>{laneLabel(r.address)} · {r.box}</small></span>
            <b>{daysLeft(r.end)<0?'Overdue':daysLeft(r.end)===0?'Today':'Tomorrow'} ↗</b>
          </button>)}
        </div>
      </section>}

      <section className="filters">
        <input className="search" placeholder="Search name, mobile, box or lane…" value={query} onChange={e=>setQuery(e.target.value)}/>
        <select value={lane} onChange={e=>setLane(e.target.value)}><option value="all">All lanes</option>{areas.map(a=><option key={a} value={a}>{laneLabel(a)}</option>)}</select>
        <select value={payment} onChange={e=>setPayment(e.target.value)}><option value="all">All payments</option><option>Not set</option><option>Paid</option><option>Unpaid</option></select>
        <select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All connections</option><option>Not set</option><option>Active</option><option>Deactive</option></select>
        <span className="result-count">{filtered.length} of {records.length} connections</span>
      </section>

      {loading?<div className="empty">Loading customer data…</div>:
       loadError?<div className="empty"><h3>Could not load customer data</h3><p>{loadError}</p><button className="btn primary" onClick={load}>Try again</button></div>:
       groups.length===0?<div className="empty"><h3>No matching customers</h3><p>Try clearing a filter.</p></div>:
       groups.map(g=><section className="lane-group" key={g.code}>
         <div className="lane-heading"><h3>{g.label}</h3><span>{g.rows.length} connections</span></div>
         <div className="table-head"><span>Customer</span><span>Mobile</span><span>Set-top box</span><span>Expiry date</span><span>Payment</span><span>Connection</span><span></span></div>
         {g.rows.map((r,index)=>{
           const digits=phoneDigits(r.mobile);
           return <article className="customer-row" key={r.id}>
             <div className="identity"><div className={`avatar tone-${index%4}`}>{initials(r.name)}</div>
               <div><button className="name" onClick={()=>setModal({type:'edit',record:r})}>{r.name}</button>
                 <div className="meta">{r.format||'—'} <span className="only-mobile">· {laneLabel(r.address)}</span></div></div></div>
             <div className="phone-cell"><span className="mobile-label">Mobile</span>{digits.length>=10?<a href={`tel:${digits}`}>{r.mobile}</a>:<span className="muted">{r.mobile||'No mobile'}</span>}</div>
             <div className="box-cell"><span className="mobile-label">Box no.</span><strong>{r.box||r.oldBox||'Not provided'}</strong><small>{r.address}{r.serial?` · #${r.serial}`:''}</small></div>
             <div className="dates-cell"><span className="mobile-label">Subscription</span><span>{r.end?dateLabel(r.end):'Needs date review'}</span><StatusBadge record={r}/></div>
             <div className="status-cell"><span className="mobile-label">Payment</span>
               <select className={`select ${String(r.payment).toLowerCase().replace(' ','-')}`} value={r.payment} onChange={e=>changeField(r.id,'payment',e.target.value)}>
                 <option>Not set</option><option>Paid</option><option>Unpaid</option>
               </select>
               {r.payment==='Unpaid'&&<button className="amount-chip" onClick={()=>editAmount(r.id)}>{Number(r.unpaidAmount)>0?moneyLabel(Number(r.unpaidAmount)):'+ Add amount'} ✎</button>}
             </div>
             <div className="status-cell"><span className="mobile-label">Connection</span>
               <select className={`select ${String(r.status).toLowerCase().replace(' ','-')}`} value={r.status} onChange={e=>changeField(r.id,'status',e.target.value)}>
                 <option>Not set</option><option>Active</option><option>Deactive</option>
               </select>
             </div>
             <div className="row-actions"><button title="Renew" onClick={()=>setModal({type:'renew',record:r})}>↻</button><button title="Edit" onClick={()=>setModal({type:'edit',record:r})}>✎</button></div>
           </article>;
         })}
       </section>)}

      <footer>Iqbal Cable Network · Data stored in Supabase via {API} · <a href={`${API}/api/health`} target="_blank" rel="noreferrer">Health check</a></footer>
    </main>

    {modal?.type==='add'&&<CustomerDialog existing={recordsRef.current} onSave={saveCustomer} onClose={()=>setModal(null)}/>}
    {modal?.type==='edit'&&<CustomerDialog record={modal.record} existing={recordsRef.current} onSave={saveCustomer} onClose={()=>setModal(null)}/>}
    {modal?.type==='renew'&&<RenewDialog record={modal.record}
      onSave={record=>{commit(recordsRef.current.map(r=>r.id===record.id?record:r));setModal(null);showToast('Renewal saved.');}}
      onClose={()=>setModal(null)}/>}
    {amountRequest&&<AmountDialog name={amountRequest.name} initial={amountRequest.current}
      onConfirm={amount=>resolveAmount(amount)} onCancel={()=>resolveAmount(null)}/>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}
