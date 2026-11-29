// Standalone backend for the Winter 2027 Confident Young Voices program.
const SPREADSHEET_ID = '19L0xqKrID-kqNvpYilajRE7Q3ue4msjJi1jsPxrTdJQ';
const PROGRAM_CODE = 'winter_2027_confident_young_voices';
const SCRIPT_VERSION = '2026-11-28-voices-3';
const PRODUCT_HEADERS = ['programCode','itemCode','itemName','startDate','endDate','startTime','endTime','priceCents','taxRatePercent','active','capacity'];
const ATTEMPT_HEADERS = ['createdAt','updatedAt','programCode','orderId','stripeSessionId','stripeMode','status','selectedItemCodes','selectedItemNames','subtotalCents','taxCents','expectedAmountCents','studentName','studentGrade','parentName','parentEmail','phone','lastError'];
const REGISTRATION_HEADERS = ATTEMPT_HEADERS.concat(['paidAt','stripePaymentIntentId','stripePaymentStatus','registrationStatus']);
const EARLY_END = '2026-12-30';

function json_(value) { return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON); }
function mode_() { const mode = PropertiesService.getScriptProperties().getProperty('STRIPE_MODE'); if (mode !== 'test' && mode !== 'live') throw new Error('Set STRIPE_MODE to test or live.'); return mode; }
function health_() { return {success:true,version:SCRIPT_VERSION,programCode:PROGRAM_CODE,stripeMode:mode_()}; }
function doGet() { try { return json_(health_()); } catch (e) { return json_({success:false,version:SCRIPT_VERSION,programCode:PROGRAM_CODE}); } }
function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents;
    if (!body || body.length > 30000) throw new Error('Invalid request.');
    const data = JSON.parse(body);
    if (!data || data.programCode !== PROGRAM_CODE) throw new Error('Invalid program.');
    if (data.action === 'ping') return json_(health_());
    if (data.action === 'createCheckoutSession') return json_(createCheckoutSession_(data));
    if (data.action === 'verifyCheckoutSession') return json_(verifyCheckoutSession_(data.stripeSessionId));
    throw new Error('Invalid request.');
  } catch (err) { console.error('Request failed: ' + String(err.message || err).slice(0, 160)); return json_({success:false,error:err.publicMessage || 'The registration request could not be completed.'}); }
}
function fail_(message) { const e = new Error(message); e.publicMessage = message; throw e; }
function workbook_() { return SpreadsheetApp.openById(SPREADSHEET_ID); }
function sheet_(name) { const s = workbook_().getSheetByName(name); if (!s) throw new Error('Missing sheet: ' + name); return s; }
function setupPeriodWorkbook() {
  const book = workbook_();
  [['Products',PRODUCT_HEADERS],['Checkout Attempts',ATTEMPT_HEADERS],['Registrations',REGISTRATION_HEADERS]].forEach(function(pair) {
    const s = book.getSheetByName(pair[0]) || book.insertSheet(pair[0]);
    if (s.getLastRow() === 0) s.getRange(1,1,1,pair[1].length).setValues([pair[1]]);
    else if (JSON.stringify(s.getRange(1,1,1,pair[1].length).getValues()[0]) !== JSON.stringify(pair[1])) throw new Error('Check the headers in ' + pair[0] + '; existing data was preserved.');
    s.setFrozenRows(1);
  });
  const products = book.getSheetByName('Products');
  if (products.getLastRow() === 1) products.getRange(2,1,2,PRODUCT_HEADERS.length).setValues([
    [PROGRAM_CODE,'VOICES_MONDAY','Confident Young Voices — Monday','2027-01-25','2027-04-12','16:00','17:30',39500,13,true,20],
    [PROGRAM_CODE,'VOICES_WEDNESDAY','Confident Young Voices — Wednesday','2027-01-27','2027-04-07','16:00','17:30',39500,13,true,20]
  ]);
  return 'Workbook ready. Existing products and registrations were preserved.';
}
function stripeConfig_() {
  const mode = mode_(); const key = PropertiesService.getScriptProperties().getProperty(mode === 'test' ? 'STRIPE_SECRET_KEY_TEST' : 'STRIPE_SECRET_KEY_LIVE') || '';
  if (key.indexOf('sk_' + mode + '_') !== 0) throw new Error('Check the private Stripe property for the selected mode.');
  return {mode:mode,key:key};
}
function stripe_(method,path,payload) {
  const config = stripeConfig_();
  const options = {method:method,headers:{Authorization:'Bearer ' + config.key},muteHttpExceptions:true};
  if (payload) options.payload = payload;
  const response = UrlFetchApp.fetch('https://api.stripe.com/v1' + path,options);
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) throw new Error('Stripe request failed: HTTP ' + response.getResponseCode());
  return JSON.parse(response.getContentText());
}
function authorizeRequiredServices() { sheet_('Products').getRange(1,1).getValue(); stripe_('get','/checkout/sessions?limit=1'); return 'Spreadsheet and Stripe access confirmed for ' + mode_() + ' mode.'; }
function diagnoseStripeSettings() {
  const properties = PropertiesService.getScriptProperties();
  const mode = properties.getProperty('STRIPE_MODE');
  const key = properties.getProperty('STRIPE_SECRET_KEY_LIVE') || '';
  console.log(JSON.stringify({modeIsLive:mode==='live',livePropertyExists:key.length>0,liveKeyHasExpectedPrefix:key.indexOf('sk_live_')===0,hasExtraWhitespace:key!==key.trim(),livePrefixPosition:key.indexOf('sk_live_'),looksLikeTestKey:key.indexOf('sk_test_')===0,looksLikePublishableKey:key.indexOf('pk_live_')===0,looksLikeRestrictedKey:key.indexOf('rk_live_')===0,containsPropertyName:key.indexOf('STRIPE_SECRET_KEY_LIVE')!==-1}));
}
// Reports only non-sensitive formatting facts about this program's latest session.
function diagnoseLatestCheckout() {
  const sessions = stripe_('get','/checkout/sessions?limit=20').data || [];
  const session = sessions.find(function(s) { return s.metadata && s.metadata.programCode === PROGRAM_CODE; });
  if (!session) { console.log('No matching checkout session found.'); return; }
  const id = String(session.id || ''), url = String(session.url || ''), mode = mode_();
  console.log(JSON.stringify({mode:mode,idHasExpectedPrefix:id.indexOf('cs_'+mode+'_')===0,idMatchesFormat:/^cs_(test|live)_[A-Za-z0-9]+$/.test(id),urlHost:(url.match(/^https:\/\/([^/]+)/)||[])[1] || '(missing)',status:session.status,paymentStatus:session.payment_status,amount:session.amount_total,currency:session.currency}));
}
function text_(value,label,max) { const s = String(value || '').trim(); if (!s || s.length > max || /[\r\n]/.test(s)) fail_('Please check ' + label + '.'); return s; }
function safe_(value) { const s = String(value == null ? '' : value); return /^[\s]*[=+\-@]/.test(s) ? "'" + s : s; }
function record_(row,headers) { const o = {}; headers.forEach(function(h,i){o[h]=row[i];}); return o; }
function rows_(sheet,headers) { if (sheet.getLastRow() < 2) return []; return sheet.getRange(2,1,sheet.getLastRow()-1,headers.length).getValues().map(function(row,i){const r=record_(row,headers);r._row=i+2;return r;}); }
function write_(sheet,headers,row,number) { const values = headers.map(function(h){return safe_(row[h]);}); if (number) sheet.getRange(number,1,1,headers.length).setValues([values]); else sheet.appendRow(values); }
function withLock_(fn) { const lock=LockService.getScriptLock(); lock.waitLock(30000); try { return fn(); } finally { lock.releaseLock(); } }
function allowedUrl_(url) { const s=String(url || ''); if (!/^https:\/\/(sparkpreneurs\.ca|www\.sparkpreneurs\.ca)\/programs\/confident-young-voices\/(?:\?[^#\s]*)?$/.test(s) && !(mode_()==='test' && /^http:\/\/localhost:8765\/programs\/confident-young-voices\/(?:\?[^#\s]*)?$/.test(s))) fail_('Invalid return address.'); return s; }
function createCheckoutSession_(data) {
  return withLock_(function() {
    const codes=data.selectedItemCodes;
    if (!Array.isArray(codes) || codes.length !== 1 || !/^(VOICES_MONDAY|VOICES_WEDNESDAY)$/.test(codes[0])) fail_('Choose either Monday or Wednesday.');
    const student=text_(data.studentName,'child’s name',100), grade=text_(data.studentGrade,'grade',1), parent=text_(data.parentName,'parent name',100), email=text_(data.parentEmail,'email',120), phone=text_(data.phone,'phone',40);
    if (!/^[45]$/.test(grade) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_('Please check the grade and email address.');
    const items=rows_(sheet_('Products'),PRODUCT_HEADERS).filter(function(p){return p.programCode===PROGRAM_CODE && p.itemCode===codes[0] && (p.active===true || String(p.active).toLowerCase()==='true');});
    if (items.length!==1) fail_('This class is not available.');
    const item=items[0], price=Number(item.priceCents), tax=Number(item.taxRatePercent), capacity=Number(item.capacity);
    if (!Number.isInteger(price) || price!==39500 || tax!==13 || !Number.isInteger(capacity) || capacity<0) throw new Error('Check trusted product configuration.');
    const attempts=sheet_('Checkout Attempts'), existing=rows_(attempts,ATTEMPT_HEADERS);
    // Unresolved checkout holds are conservative: release only after confirming expiry with Stripe.
    let held=0;
    existing.forEach(function(a){
      if (a.selectedItemCodes!==codes[0] || a.status==='EXPIRED' || a.status==='CHECKOUT_FAILED') return;
      if (a.status==='CHECKOUT_CREATED' && a.stripeSessionId && Date.now()-new Date(a.createdAt).getTime()>1800000) {
        const session=stripe_('get','/checkout/sessions/'+encodeURIComponent(a.stripeSessionId));
        if (session.status==='expired' && session.payment_status!=='paid') { a.status='EXPIRED';a.updatedAt=new Date().toISOString();write_(attempts,ATTEMPT_HEADERS,a,a._row);return; }
      }
      held++;
    });
    if (held>=capacity) fail_('This class is full. Please contact the studio.');
    const today=Utilities.formatDate(new Date(),'America/Toronto','yyyy-MM-dd');
    const subtotal=today<=EARLY_END ? 36500 : price;
    const taxCents=Math.round(subtotal * tax / 100);
    const total=subtotal+taxCents;
    if (!Number.isInteger(data.displayedAmountCents) || data.displayedAmountCents!==total) fail_('The displayed price has changed. Please refresh and try again.');
    const success=allowedUrl_(data.successUrl), cancel=allowedUrl_(data.cancelUrl), now=new Date().toISOString(), order=Utilities.getUuid(), config=stripeConfig_();
    const attempt={createdAt:now,updatedAt:now,programCode:PROGRAM_CODE,orderId:order,stripeSessionId:'',stripeMode:config.mode,status:'CHECKOUT_PENDING',selectedItemCodes:codes[0],selectedItemNames:item.itemName,subtotalCents:subtotal,taxCents:taxCents,expectedAmountCents:total,studentName:student,studentGrade:grade,parentName:parent,parentEmail:email,phone:phone,lastError:''};
    write_(attempts,ATTEMPT_HEADERS,attempt); const row=attempts.getLastRow();
    try {
      const session=stripe_('post','/checkout/sessions',{mode:'payment',expires_at:String(Math.floor(Date.now()/1000)+1800),success_url:success+(success.indexOf('?')<0?'?':'&')+'session_id={CHECKOUT_SESSION_ID}',cancel_url:cancel,customer_email:email,'line_items[0][price_data][currency]':'cad','line_items[0][price_data][product_data][name]':String(item.itemName),'line_items[0][price_data][unit_amount]':String(total),'line_items[0][quantity]':'1','metadata[programCode]':PROGRAM_CODE,'metadata[orderId]':order});
      if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(session.id || '') || (session.id.indexOf('cs_'+config.mode+'_')!==0) || !/^https:\/\/checkout\.stripe\.com\//.test(session.url || '')) throw new Error('Invalid Stripe response.');
      attempt.stripeSessionId=session.id;attempt.status='CHECKOUT_CREATED';attempt.updatedAt=new Date().toISOString();write_(attempts,ATTEMPT_HEADERS,attempt,row);
      return {success:true,checkoutUrl:session.url,stripeSessionId:session.id};
    } catch (err) { attempt.status='CHECKOUT_UNKNOWN';attempt.lastError='Checkout could not be confirmed; contact the studio.';attempt.updatedAt=new Date().toISOString();write_(attempts,ATTEMPT_HEADERS,attempt,row);throw err; }
  });
}
function verifyCheckoutSession_(id) {
  const mode=mode_(); if (!new RegExp('^cs_'+mode+'_[A-Za-z0-9]+$').test(String(id || ''))) fail_('Invalid session.');
  const session=stripe_('get','/checkout/sessions/'+encodeURIComponent(id));
  if (session.payment_status!=='paid') return {success:false,paymentStatus:'unpaid',error:'Payment is not complete.'};
  return withLock_(function(){
    const attempts=sheet_('Checkout Attempts'), registrations=sheet_('Registrations');
    const attempt=rows_(attempts,ATTEMPT_HEADERS).find(function(a){return a.stripeSessionId===id;});
    if (!attempt || session.currency!=='cad' || Number(session.amount_total)!==Number(attempt.expectedAmountCents) || !session.metadata || session.metadata.programCode!==PROGRAM_CODE || session.metadata.orderId!==attempt.orderId || attempt.stripeMode!==mode) throw new Error('Payment verification failed.');
    const existing=rows_(registrations,REGISTRATION_HEADERS).find(function(r){return r.stripeSessionId===id;});
    if (!existing) {
      const paidAt=new Date().toISOString(); const paid=Object.assign({},attempt,{updatedAt:paidAt,status:'PAID_VERIFIED',paidAt:paidAt,stripePaymentIntentId:session.payment_intent || '',stripePaymentStatus:'paid',registrationStatus:'PAID_VERIFIED'});
      write_(registrations,REGISTRATION_HEADERS,paid);
      try { sendEnrollmentNotification_(paid); } catch (e) { console.error('Notification failed.'); }
    }
    attempt.status='PAID_VERIFIED';attempt.updatedAt=new Date().toISOString();write_(attempts,ATTEMPT_HEADERS,attempt,attempt._row);
    return {success:true,paymentStatus:'paid',alreadyRecorded:!!existing};
  });
}
function sendEnrollmentNotification_(paid) {
  const recipients=PropertiesService.getScriptProperties().getProperty('ENROLLMENT_NOTIFICATION_EMAILS') || 'sparkpreneurs.ca@gmail.com';
  MailApp.sendEmail(recipients,'Confident Young Voices registration received','A paid registration was received for '+paid.selectedItemNames+'. Check the private Registrations sheet for details.');
}
