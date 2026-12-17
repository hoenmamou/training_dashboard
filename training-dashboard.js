const SUPABASE_URL='https://hubvxtzwmgigmvhyygae.supabase.co';
const SUPABASE_ANON_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh1YnZ4dHp3bWdpZ212aHl5Z2FlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc4NDk5MjQsImV4cCI6MjEwMzQyNTkyNH0.UJSW_ibGs3G5OK-9iI80lDMLD7IXD9c9-lk5L_Wpc6M';
const sb=supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);let allRows=[];let eoyReviewRevision=0;const $=id=>document.getElementById(id);
MedDash.setup(sb);
const fmtDate=iso=>iso?new Date(iso).toLocaleString([],{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
const fmtDateOnly=iso=>iso?new Date(iso).toLocaleDateString([],{year:'numeric',month:'2-digit',day:'2-digit'}):'';
function getTrainingHours(name) {
  const title = (name || '').trim().toLowerCase();
  if (title === MedDash.title.toLowerCase()) return 16;
  if (title === 'protecting people and documenting care') return 6;
  if (title.includes('progress note')) return 1;
  if (title.includes('infection control')) return 2;
  return 0;
}
async function showSession(){const{data:{session}}=await sb.auth.getSession();$('loginView').classList.toggle('hidden',!!session);$('dashView').classList.toggle('hidden',!session);if(session)await loadData()}showSession();
$('loginBtn').addEventListener('click',async()=>{$('loginStatus').textContent='Signing in...';const{error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error){$('loginStatus').textContent=error.message;return}$('loginStatus').textContent='';await showSession()});
$('logoutBtn').addEventListener('click',async()=>{clearEoyOfficeQueue();await sb.auth.signOut();MedDash.reset();allRows=[];render();await showSession()});
async function loadData(){
 $('dataStatus').textContent='Loading completions…';
 const [legacy,med]=await Promise.allSettled([sb.from('training_completions').select('id,employee_name,training_name,score,passed,attempts,completed_at,certificate_number,eoy_verified_active_seconds,eoy_credit_hours').order('completed_at',{ascending:false}),MedDash.records(),loadEoyOfficeQueue()]);
 if($('dashView').classList.contains('hidden'))return;
 const errors=[];let normal=[],medication=[];
 if(legacy.status==='fulfilled'&&!legacy.value.error) normal=(legacy.value.data||[]).filter(r=>(r.training_name||'').trim().toLowerCase()!==MedDash.title.toLowerCase());
 else errors.push('Other training records could not load.');
 if(med.status==='fulfilled')medication=med.value||[];else errors.push('Medication exam records could not load. '+(med.reason?.message||''));
 allRows=[...normal,...medication].sort((a,b)=>new Date(b.completed_at)-new Date(a.completed_at));populateTrainingFilter();render();
 $('dataStatus').textContent=[`Loaded ${allRows.length} training records.`,...errors].join(' ');
}
function populateTrainingFilter(){const current=$('trainingFilter').value;const names=[...new Set(allRows.map(r=>r.training_name).filter(Boolean))].sort();$('trainingFilter').innerHTML='<option value="">All trainings</option>'+names.map(n=>`<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');if(names.includes(current))$('trainingFilter').value=current}
function filteredRows(){const q=$('search').value.trim().toLowerCase(),t=$('trainingFilter').value,p=$('passFilter').value;return allRows.filter(r=>(!q||(r.employee_name||'').toLowerCase().includes(q))&&(!t||r.training_name===t)&&(!p||String(!!r.passed)===p))}
function render(){const rows=filteredRows();$('tbody').innerHTML=rows.map(r=>`<tr><td><b>${escapeHtml(r.employee_name||'')}</b></td><td>${escapeHtml(r.training_name||'')}</td><td>${Number(r.score)||0}%</td><td><span class="pill ${r.passed?'pass':'fail'}">${r.kind==='medication'&&r.passed&&!r.certificate_number?r.evaluation_status==='needs_review'?'Passed · Further training needed':'Passed · RN verification pending':r.passed?'Passed':'Failed'}</span></td><td>${r.attempts??''}</td><td>${escapeHtml(fmtDate(r.completed_at))}</td><td>${escapeHtml(r.certificate_number||'')}</td><td>${r.kind==='medication'?MedDash.recordActions(r):`<button class="smallbtn print-cert-btn" data-id="${r.id}">Print Certificate</button>`}</td></tr>`).join('');$('empty').classList.toggle('hidden',rows.length!==0);$('statTotal').textContent=allRows.filter(r=>r.kind!=='medication'||r.certificate_number).length;$('statEmployees').textContent=new Set(allRows.map(r=>(r.employee_name||'').trim().toLowerCase()).filter(Boolean)).size;$('statTrainings').textContent=new Set(allRows.map(r=>r.training_name).filter(Boolean)).size}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
$('search').addEventListener('input',render);$('trainingFilter').addEventListener('change',render);$('passFilter').addEventListener('change',render);$('clearBtn').addEventListener('click',()=>{$('search').value='';$('trainingFilter').value='';$('passFilter').value='';render()});$('refreshBtn').addEventListener('click',loadData);
$('tbody').addEventListener('click',async e=>{
 const evaluation=e.target.closest('[data-med-evaluation]');if(evaluation){evaluation.disabled=true;try{await MedDash.evaluation(evaluation.dataset.medEvaluation)}catch(err){$('dataStatus').textContent='Could not load the RN evaluation. '+err.message}finally{evaluation.disabled=false}return}
 const exam=e.target.closest('[data-med-exam]');if(exam){exam.disabled=true;try{await MedDash.exam(exam.dataset.medExam)}catch(err){$('dataStatus').textContent='Could not load graded exam. '+err.message}finally{exam.disabled=false}return}
 const btn=e.target.closest('.print-cert-btn,[data-med-cert]');if(!btn)return;
 const record=allRows.find(r=>String(r.id)===String(btn.dataset.medCert||btn.dataset.id));if(!record){alert('Refresh the dashboard and select the record again.');return}
 if(record.kind==='medication')MedDash.certificate(record);else printCertificate(record);
});
$('printLogBtn').addEventListener('click',()=>{const q=$('search').value.trim().toLowerCase();if(!q){alert('Enter an employee name in the Employee name search box first.');return}const matches=[...new Set(allRows.filter(r=>(r.employee_name||'').toLowerCase().includes(q)).map(r=>(r.employee_name||'').trim()).filter(Boolean))];if(matches.length===0){alert('No employee was found with that name.');return}if(matches.length>1){alert('More than one employee matches that search. Enter more of the employee’s name so only one employee remains.');return}printTrainingLog(matches[0])});
function getPrintFrame(){let frame=document.getElementById('certificatePrintFrame');if(!frame){frame=document.createElement('iframe');frame.id='certificatePrintFrame';frame.style.position='fixed';frame.style.right='0';frame.style.bottom='0';frame.style.width='1px';frame.style.height='1px';frame.style.border='0';frame.style.opacity='0';document.body.appendChild(frame)}return frame}
function printCertificate(r){const completed=r.completed_at?new Date(r.completed_at).toLocaleDateString([],{year:'numeric',month:'long',day:'numeric'}):'';const courseTime=certificateTime(r);const frame=getPrintFrame(),doc=frame.contentWindow.document;doc.open();doc.write(`<!doctype html><html><head><title>Certificate - ${escapeHtml(r.employee_name)}</title><style>@page{size:landscape;margin:.4in}body{font-family:Georgia,serif;margin:0;background:white;color:#18302c}.cert{border:8px double #0f6f6c;padding:55px 60px;text-align:center;min-height:620px;display:flex;flex-direction:column;justify-content:center}.ey{font:700 14px Arial,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#0f6f6c}h1{font-size:44px;margin:18px 0 8px}.name{font-size:50px;font-weight:700;margin:28px 0 10px}.line{width:55%;height:1px;background:#8aa5a2;margin:0 auto 22px}.body{font:18px Arial,sans-serif;line-height:1.6;max-width:760px;margin:0 auto}.meta{display:flex;justify-content:center;gap:45px;margin-top:38px;font:15px Arial,sans-serif}.meta b{display:block;margin-top:5px}.footer{margin-top:34px;font:700 15px Arial,sans-serif}</style></head><body><div class="cert"><div class="ey">Certificate of Completion</div><h1>${escapeHtml(r.training_name||'Training')}</h1><div class="name">${escapeHtml(r.employee_name||'')}</div><div class="line"></div><div class="body">has successfully completed the required training and competency assessment for Heaven-On-Earth Network of Mamou, LLC.</div><div class="meta"><div>Completion Date<b>${escapeHtml(completed)}</b></div><div>Final Score<b>${Number(r.score)||0}%</b></div><div>Training Hours<b>${escapeHtml(courseTime)}</b></div><div>Certificate Number<b>${escapeHtml(r.certificate_number||'')}</b></div></div><div class="footer">Heaven-On-Earth Network of Mamou, LLC</div></div></body></html>`);doc.close();setTimeout(()=>{frame.contentWindow.focus();frame.contentWindow.print()},250)}
function certificateTime(row){
 if(row.eoy_credit_hours!=null) return logTime(logMinutes(row));
 const hours=getTrainingHours(row.training_name);
 return `${hours} ${hours===1?'hour':'hours'}`;
}
function logMinutes(row){
 if(row.eoy_credit_hours!=null) return Math.round(Number(row.eoy_credit_hours)*60);
 if(row.kind==='medication'&&row.course_type&&row.course_type!=='initial')return row.training_minutes==null?null:Number(row.training_minutes);
 return Math.round(getTrainingHours(row.training_name)*60);
}
function logTime(minutes){
 if(minutes===null)return '—';
 if(minutes > 0 && minutes < 60)return minutes+' min';
 return minutes%60===0?(minutes/60).toFixed(1):Math.floor(minutes/60)+' h '+minutes%60+' min';
}
function printTrainingLog(employeeName){const key=employeeName.trim().toLowerCase();const rows=allRows.filter(r=>(r.employee_name||'').trim().toLowerCase()===key&&r.passed&&(r.kind!=='medication'||!!r.certificate_number)).sort((a,b)=>new Date(a.completed_at)-new Date(b.completed_at));if(!rows.length){alert('No passed training completions were found for this employee.');return}const totalMinutes=rows.reduce((sum,r)=>sum+(logMinutes(r)||0),0);const courseRows=rows.map(r=>`<tr><td>${escapeHtml(r.training_name||'')}</td><td>${escapeHtml(fmtDateOnly(r.completed_at))}</td><td><span class="signature">Adrian Allen</span></td><td class="num">${logTime(logMinutes(r))}</td><td class="num">${Number(r.score)||0}%</td><td>${escapeHtml(r.certificate_number||'')}</td></tr>`).join('');const frame=getPrintFrame(),doc=frame.contentWindow.document;doc.open();doc.write(`<!doctype html><html><head><title>Training Log - ${escapeHtml(employeeName)}</title><style>@page{size:portrait;margin:.55in}body{font-family:Arial,Helvetica,sans-serif;color:#1d2529;margin:0}.head{text-align:center;border-bottom:3px solid #0f6f6c;padding-bottom:14px;margin-bottom:24px}.head h1{font-size:24px;margin:0 0 5px;color:#0a4b49}.head h2{font-size:18px;margin:0}.employee{font-size:17px;margin:18px 0}.employee b{font-size:19px}table{width:100%;border-collapse:collapse;font-size:13px}th{background:#eef4f4;color:#0a4b49;text-align:left;padding:9px;border:1px solid #bfc9c8}td{padding:9px;border:1px solid #cfd5d7;vertical-align:top}.num{text-align:center;white-space:nowrap}.total{margin-top:18px;text-align:right;font-size:17px}.total b{display:inline-block;border-bottom:2px solid #0f6f6c;padding:4px 12px}.note{font-size:11px;color:#66727a;margin-top:10px}.signature{font-family:"Segoe Script","Lucida Handwriting","Apple Chancery","Brush Script MT",cursive;font-style:italic;font-size:16px;white-space:nowrap}.footer{text-align:center;margin-top:40px;font-size:11px;color:#66727a}</style></head><body><div class="head"><h1>Heaven-On-Earth Network of Mamou, LLC</h1><h2>Employee Training Record</h2></div><div class="employee">Employee: <b>${escapeHtml(employeeName)}</b></div><table><thead><tr><th>Training Course</th><th>Date Completed</th><th>Supervisor/Administrator Signature</th><th>Hours</th><th>Score</th><th>Certificate Number</th></tr></thead><tbody>${courseRows}</tbody></table><div class="total">Total Training Hours Earned: <b>${logTime(totalMinutes)}</b></div><div class="note">An em dash indicates that no hours were recorded. This record reflects passed training completions recorded in the agency training system as of ${escapeHtml(new Date().toLocaleDateString())}.</div><div class="footer">Maintain this record with supporting certificates in the employee personnel/training file.</div></body></html>`);doc.close();setTimeout(()=>{frame.contentWindow.focus();frame.contentWindow.print()},250)}


function clearEoyOfficeQueue() {
  eoyReviewRevision += 1;
  if (!$('eoyReviewRows')) return;
  $('eoyReviewRows').replaceChildren();
  $('eoyReviewTable').hidden = true;
  $('eoyReviewStatus').textContent = '';
}

async function loadEoyOfficeQueue() {
  const status = $('eoyReviewStatus');
  if (!status) return;
  const revision = ++eoyReviewRevision;
  status.textContent = 'Loading year-end submissions…';
  let result;
  try {
    result = await sb.rpc('eoy_intake_office_queue');
  } catch {
    result = { error: true };
  }
  if (revision !== eoyReviewRevision || $('dashView').classList.contains('hidden')) return;

  const rows = $('eoyReviewRows');
  rows.replaceChildren();
  const submissions = result.error || !Array.isArray(result.data) ? [] : result.data;
  $('eoyReviewTable').hidden = submissions.length === 0;
  if (result.error) {
    status.textContent = 'The year-end review list could not load. Select Refresh to try again.';
    return;
  }

  for (const submission of submissions) {
    const row = rows.insertRow();
    row.insertCell().textContent = submission.employee_name;
    row.insertCell().textContent = fmtDate(submission.completed_at);
    row.insertCell().textContent = Number(submission.score) + '%';
    row.insertCell().textContent = logTime(Math.round(Number(submission.active_seconds) / 60));
    const action = row.insertCell();
    if (submission.possible_duplicate) {
      const note = document.createElement('p');
      note.textContent = 'A certificate already exists for this name. Check the employee record before confirming.';
      action.append(note);
    }

    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'smallbtn';
    confirm.textContent = 'Confirm name';
    confirm.setAttribute('aria-label', 'Confirm name for ' + submission.employee_name);
    confirm.addEventListener('click', async () => {
      if (!window.confirm('Confirm that this submission belongs to ' + submission.employee_name + '? This will make the certificate available in Training Completions.')) return;
      confirm.disabled = true;
      status.textContent = 'Confirming submission…';
      try {
        const { data, error } = await sb.rpc('eoy_intake_office_confirm', { submission_id: submission.id });
        if (error || typeof data !== 'string' || !data) throw new Error('Confirmation failed');
        if ($('dashView').classList.contains('hidden')) return;
        await loadData();
        if (!$('dashView').classList.contains('hidden')) {
          status.textContent = 'Confirmed ' + submission.employee_name + '. The certificate is available in Training Completions.';
        }
      } catch {
        if (revision === eoyReviewRevision) {
          status.textContent = 'This submission could not be confirmed. Refresh and check the employee record before retrying.';
        }
      } finally {
        confirm.disabled = false;
      }
    });
    action.append(confirm);
  }
  status.textContent = submissions.length
    ? submissions.length + (submissions.length === 1 ? ' submission needs review.' : ' submissions need review.')
    : 'No year-end submissions need review.';
}
