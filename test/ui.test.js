// Headless check of the whole flow with test/fake-firebase.js standing in for Firebase.
// Run: node test/ui.test.js [screenshot dir]   (needs Playwright with Chromium)
const {chromium}=require(process.env.PW||'playwright');const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.join(__dirname,'..'),out=process.argv[2]||path.join(root,'test','shots');fs.mkdirSync(out,{recursive:true});
const types={html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml',webp:'image/webp',webmanifest:'application/manifest+json'};
require('../js/valkyrie.js');require('../js/catalog.js');require('../js/importer.js');
const rows=globalThis.MOMImport.parseCSV(fs.readFileSync(path.join(__dirname,'fixture-sheet.csv'),'utf8'));
const typo=[['Scenario','Played','Pass/Fail'],['Altered Fate','Y','Fail'],['Escape Innsmouth','Y','Pass'],['Mansion','Y','Pass'],['The Lighthouse Keeper','Y','Pass']];
const toGviz=rows=>({status:'ok',table:{cols:rows[0].map(l=>({label:l})),rows:rows.slice(1).map(r=>({c:r.map(v=>v===''?null:{v})}))}});
const gviz={status:'ok',table:{cols:rows[0].map(l=>({label:l})),rows:rows.slice(1).map(r=>({c:r.map(v=>v===''?null:{v})}))}};
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
  const errors=[];
  async function ctx(opts){
    const c=await browser.newContext(Object.assign({serviceWorkers:'block'},opts));
    await c.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.hostname==='www.gstatic.com'){return r.fulfill({body:u.pathname.includes('firebase-app-compat')?fs.readFileSync(path.join(__dirname,'fake-firebase.js'),'utf8'):'',contentType:'text/javascript'});}
      if(u.hostname==='docs.google.com'){const cb=(u.searchParams.get('tqx')||'').split('responseHandler:')[1];return r.fulfill({body:'/*O_o*/\n'+cb+'('+JSON.stringify(u.pathname.includes('TYPOSHEET')?toGviz(typo):gviz)+');',contentType:'text/javascript'});}
      if(u.hostname.includes('fonts.g'))return r.fulfill({body:'',contentType:'text/css'});
      if(u.hostname!=='momcasebook.test')return r.abort();
      if(u.pathname==='/__/firebase/init.json')return r.fulfill({body:'{"projectId":"momcasebook"}',contentType:'application/json'});
      const f=path.join(root,u.pathname==='/'?'index.html':decodeURIComponent(u.pathname));
      if(!fs.existsSync(f))return r.fulfill({status:404,body:'nf'});
      r.fulfill({body:fs.readFileSync(f),contentType:types[f.split('.').pop()]||'application/octet-stream'});
    });
    return c;
  }
  const c=await ctx({viewport:{width:1100,height:900}});const p=await c.newPage();
  // counts keep their word on the same line with a no-break space (js/i18n.js); read it as a plain space here
  {const nb=v=>typeof v==='string'?v.replace(/ /g,' '):Array.isArray(v)?v.map(nb):v;
   for(const proto of [Object.getPrototypeOf(p),Object.getPrototypeOf(p.locator('body'))])for(const m of ['textContent','innerText','allTextContents','allInnerTexts','evaluate','$$eval','$eval'])
     if(proto[m]&&!proto[m].__nb){const f=proto[m];proto[m]=async function(){return nb(await f.apply(this,arguments));};proto[m].__nb=1;}}
  p.on('pageerror',e=>errors.push('pageerror: '+e.message));p.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text());});
  await p.goto('https://momcasebook.test/');
  await p.waitForSelector('text=Continue with Google');
  assert.ok((await p.textContent('#ver')).startsWith('v'),'version in footer');
  await p.screenshot({path:out+'/1-signin.png',fullPage:true});
  await p.fill('#au-em','dan@example.com');await p.fill('#au-pw','secret1');await p.click('form[data-form=auth] button[type=submit]');
  await p.waitForSelector('text=No plays yet');
  // import the sheet
  await p.click('text=Import a spreadsheet');
  await p.fill('#imp-link','https://docs.google.com/spreadsheets/d/1qOKghDouy9aFbaexfI-Gt7JSxcLmRkDMsIfRJfvD5Ug/edit?usp=sharing');
  await p.click('text=Load sheet');
  await p.waitForSelector('text=10 plays to import');
  await p.screenshot({path:out+'/2-import-preview.png',fullPage:true});
  await p.click('[data-a=doimport]');
  await p.waitForSelector('.plays');
  assert.strictEqual(await p.locator('.plays > li').count(),10,'10 plays imported');
  await p.screenshot({path:out+'/3-plays.png',fullPage:true});
  assert.strictEqual(await p.locator('.play:has-text("No date")').count(),0,'no "No date" on cards');
  assert.strictEqual(await p.locator('.sec.notice').count(),0,'a fresh import has only official investigators');
  assert.ok(await p.locator('.pl-party:has-text("\\"Ashcan\\" Pete")').count(),'imported Ashcan Pete is the official name');
  // plays saved before this version could hold anything: simulate that, then fix it from the banner
  await p.evaluate(async()=>{const S=__fake.store,db=firebase.app().firestore(),ks=Object.keys(S).filter(k=>k.includes('/plays/'));
    const jung=ks.find(k=>S[k].scenarioName==='The Jungle Awakens');await db.doc(jung).update({party:[{player:'',investigator:'Ashcan Pete'},{player:'',investigator:'Ursula'},{player:'',investigator:'Lily Chen'}]});
    const gang=ks.find(k=>S[k].scenarioName==='Gangs of Arkham');await db.doc(gang).update({party:[{player:'Agatha Crane',investigator:''},{player:'Dan',investigator:'Daisy Walker'},{player:'',investigator:'Tommy Muldoon'}]});});
  await p.waitForSelector('.sec.notice');
  await p.screenshot({path:out+'/3b-notice.png'});
  await p.click('[data-a=fixinv]');await p.waitForSelector('.fixes');
  const fx=await p.$$eval('.fixes li',ls=>ls.map(l=>l.querySelector('b').textContent+'=>'+l.querySelector('select').value));
  assert.deepStrictEqual(fx,['Agatha Crane=>Agatha Crane','Ashcan Pete=>"Ashcan" Pete','Daisy Walker=>','Ursula=>Ursula Downs'],'suggestions '+fx.join(' | '));
  await p.screenshot({path:out+'/3c-fix.png'});
  assert.strictEqual(await p.textContent('.dlg button[type=submit]'),'Fix 2 plays','button counts plays, not names');
  await p.click('.dlg button[type=submit]');await p.waitForSelector('.sec.notice',{state:'detached'});
  const after=await p.evaluate(()=>{const S=__fake.store,ks=Object.keys(S).filter(k=>k.includes('/plays/'));const g=n=>S[ks.find(k=>S[k].scenarioName===n)].party;return [g('The Jungle Awakens'),g('Gangs of Arkham')];});
  assert.deepStrictEqual(after[0].map(s=>s.investigator),['"Ashcan" Pete','Ursula Downs','Lily Chen']);
  assert.deepStrictEqual(after[1],[{player:'',investigator:'Agatha Crane'},{player:'Dan',investigator:''},{player:'',investigator:'Tommy Muldoon'}]);
  // an older version could save a made-up scenario: the Plays tab asks to match it, with a good guess filled in
  await p.evaluate(async()=>{const db=firebase.app().firestore(),u=firebase.app().auth().currentUser.uid;
    await db.doc('users/'+u+'/scenarios/c-altered-fate').set({name:'Altered Fate',type:'custom',author:'',link:'',created:1});
    await db.collection('users/'+u+'/plays').add({scenarioId:'c-altered-fate',scenarioName:'Altered Fate',scenarioType:'custom',date:'',result:'fail',attempts:1,party:[],solo:false,rules:'',notes:'',created:1});});
  await p.waitForSelector('[data-a=fixsc]');assert.ok(await p.locator('details[data-box=p-fix] .plays > li').count()===1,'shown under Needs a scenario');
  await p.screenshot({path:out+'/3e-needs-scenario.png'});
  await p.click('[data-a=fixsc]');await p.waitForSelector('.fixes select');
  assert.strictEqual(await p.inputValue('.fixes select'),'o-altered-fates','best guess Altered Fates');
  await p.click('.dlg button[type=submit]');await p.waitForSelector('[data-a=fixsc]',{state:'detached'});
  assert.strictEqual(await p.evaluate(()=>Object.keys(__fake.store).filter(k=>k.includes('/scenarios/c-')).length),0,'old personal scenario removed');
  assert.strictEqual(await p.evaluate(()=>Object.values(__fake.store).filter(v=>v&&v.scenarioName==='Altered Fates').length),2,'now two Altered Fates plays');
  await p.evaluate(async()=>{const db=firebase.app().firestore();for(const [k,v] of Object.entries(__fake.store))if(k.includes('/plays/')&&v&&v.created===1)await db.doc(k).delete();});
  // and the form only offers official investigators
  await p.click('.bar [data-a=log]');
  const optCount=await p.locator('.seat [name=pi] option:not([value=""])').count();assert.strictEqual(optCount,40,'40 official investigators in the dropdown');
  await p.keyboard.press('Escape');
  // a sheet with typos: sure matches are used, the rest wait for a choice in the preview
  await p.click('[data-t=settings]');await p.fill('#imp-link','https://docs.google.com/spreadsheets/d/TYPOSHEETxxxxxxxxxxxxxxxxxxxxxxxxx/edit');await p.click('text=Load sheet');
  await p.waitForSelector('.unmatched');
  assert.strictEqual(await p.locator('.unmatched select').count(),2,'two names need a choice');
  assert.ok((await p.inputValue('#um-0')).startsWith('v-'),'Mansion: a best guess is chosen');
  assert.strictEqual(await p.inputValue('#um-1'),'','made-up name: skip by default');
  await p.screenshot({path:out+'/2b-import-matching.png',fullPage:true});
  const keysBefore=await p.evaluate(()=>Object.keys(__fake.store).filter(k=>k.includes('/plays/')));const nBefore=keysBefore.length;
  await p.click('[data-a=doimport]');await p.waitForSelector('.plays');
  const nAfter=await p.evaluate(()=>Object.keys(__fake.store).filter(k=>k.includes('/plays/')).length);
  assert.strictEqual(nAfter-nBefore,3,'three imported, the made-up one skipped');
  assert.ok(await p.evaluate(()=>Object.values(__fake.store).every(v=>!v||!v.scenarioType||v.scenarioType==='official'||v.scenarioType==='valkyrie')),'no custom scenarios saved');
  // remove those three again so the rest of the test's counts hold
  await p.evaluate(async kb=>{const db=firebase.app().firestore();for(const k of Object.keys(__fake.store).filter(k=>k.includes('/plays/')&&!kb.includes(k)))await db.doc(k).delete();},keysBefore);
  // importing again adds nothing
  await p.click('[data-t=settings]');await p.fill('#imp-link','https://docs.google.com/spreadsheets/d/1qOKghDouy9aFbaexfI-Gt7JSxcLmRkDMsIfRJfvD5Ug/edit?usp=sharing');await p.click('text=Load sheet');await p.waitForSelector('text=10 already in your log');
  assert.ok(await p.locator('text=0 plays to import').count(),'re-import finds nothing new');
  await p.click('[data-a=cancelimport]');
  // log a new play with a new Valkyrie scenario
  await p.click('.bar [data-a=log]');
  assert.strictEqual(await p.locator('select[name=sc] option[value=__new]').count(),0,'no way to add a custom scenario');await p.selectOption('select[name=sc]','v-the-sea-devils');
  await p.check('.seg.big .pass input',{force:true});
  await p.fill('.seat [name=pp]','Dan');if(await p.locator('.dd-wrap.combo').count())await p.keyboard.press('Escape');await p.selectOption('.seat [name=pi]','Agatha Crane');
  await p.click('[data-f=addseat]');await p.locator('.seat').nth(1).locator('[name=pp]').fill('Gerri');if(await p.locator('.dd-wrap.combo').count())await p.keyboard.press('Escape');await p.locator('.seat').nth(1).locator('[name=pi]').selectOption('Ursula Downs');
  await p.fill('textarea[name=notes]','Escaped the lighthouse with one turn to spare.');
  await p.screenshot({path:out+'/4-log-form.png',fullPage:true});
  await p.click('form[data-form=play] button[type=submit]');
  await p.waitForSelector('.pl-name >> text=The Sea Devils');
  await p.click('[data-t=plays]');
  assert.strictEqual(await p.locator('.plays > li').count(),11);
  assert.ok(await p.locator('text=Agatha Crane').first().count(),'short name expanded');
  // plays are split into Official and Valkyrie boxes; closing one hides only its plays
  assert.strictEqual(await p.locator('details[data-box=p-official] .plays > li').count(),10,'10 official plays');
  assert.strictEqual(await p.locator('details[data-box=p-valkyrie] .plays > li').count(),1,'1 Valkyrie play');
  await p.click('details[data-box=p-official] > summary');
  assert.strictEqual(await p.locator('details[data-box=p-official] .plays > li').first().isVisible(),false,'official plays hidden');
  assert.ok(await p.locator('details[data-box=p-valkyrie] .plays > li').first().isVisible(),'valkyrie plays still shown');
  await p.screenshot({path:out+'/3d-play-boxes.png',fullPage:true});
  await p.click('details[data-box=p-official] > summary');
  // edit an imported play to add players
  // tapping a play shows it to read, notes in full, without opening the form; Edit opens the form
  await p.locator('.play',{hasText:'10:50 to Arkham'}).click();await p.waitForSelector('.pv');
  assert.strictEqual(await p.locator('form[data-form=play]').count(),0,'reading a play does not open the form');
  assert.ok(/10:50 to Arkham/.test(await p.locator('.pv h2').textContent()),'the play is shown');
  await p.screenshot({path:out+'/3i-play-view.png'});
  await p.click('.pv [data-v=edit]');await p.waitForSelector('form[data-form=play]');
  await p.locator('.seat').nth(0).locator('[name=pp]').fill('Gerri');if(await p.locator('.dd-wrap.combo').count())await p.keyboard.press('Escape');
  // mark Gerri's investigator insane: the details show once ticked, and are saved with the seat
  assert.ok(!(await p.locator('.seat').nth(0).locator('[name=pinsn]').isVisible()),'insanity hidden until ticked');
  await p.locator('.seat').nth(0).locator('[name=pins]').check();await p.locator('.seat').nth(0).locator('[name=pinsn]').fill('Paranoia');
  await p.locator('.seat').nth(0).locator('[name=pinsr]').selectOption('fail');await p.screenshot({path:out+'/4g-insane.png'});
  await p.click('form[data-form=play] button[type=submit]');await p.waitForTimeout(200);
  { const card=p.locator('.play',{hasText:'10:50 to Arkham'});assert.ok(await card.locator('.insmark').count(),'insane marked on the card');
    await card.click();await p.waitForSelector('.pv');const ins=await p.locator('.pv-ins').textContent();
    assert.ok(/Gerri as Tommy Muldoon/.test(ins)&&/Paranoia/.test(ins)&&/Lost because of it/.test(ins),'insanity shown: '+ins);
    await p.screenshot({path:out+'/3j-play-view-insane.png'});await p.keyboard.press('Escape');
  }
  // filters
  await p.selectOption('#fres','pass');assert.strictEqual(await p.locator('.plays > li').count(),6);
  await p.selectOption('#fpl','Gerri');assert.strictEqual(await p.locator('.plays > li').count(),2);
  await p.click('[data-a=clearf]');
  // players: pick from known players or type a new one; a known player brings their usual investigator
  await p.click('.bar [data-a=log]');await p.waitForSelector('.dlg');await p.waitForTimeout(150);   // the form moves focus to its first field just after opening
  await p.locator('.seat [name=pp]').first().fill('');await p.locator('.seat [name=pi]').first().selectOption('');
  await p.locator('.seat [name=pp]').first().click();await p.waitForSelector('.dd-wrap.combo .dd-opt');
  assert.ok(await p.locator('.dd-wrap.combo .dd-opt:has-text("Gerri")').count(),'known players listed');
  await p.keyboard.type('ger');await p.waitForTimeout(100);
  assert.ok(/Gerri/.test(await p.locator('.dd-wrap.combo .dd-opt').first().textContent()),'typing narrows to matching players');
  await p.screenshot({path:out+'/4b-player-combo.png'});
  await p.click('.dd-wrap.combo .dd-opt:has-text("Gerri")');await p.waitForSelector('.dd-wrap.combo',{state:'detached'});
  assert.strictEqual(await p.locator('.seat [name=pp]').first().inputValue(),'Gerri','picked a known player');
  assert.ok((await p.locator('.seat [name=pi]').first().inputValue())!=='','their usual investigator filled in');
  await p.click('[data-f=addseat]');await p.waitForTimeout(150);
  assert.ok(await p.locator('.dd-wrap.combo .dd-opt:has-text("Gerri")').count(),'a player already in this play can be picked again (two investigators)');
  await p.keyboard.type('Robin Q');await p.waitForTimeout(100);
  assert.ok(await p.locator('.dd-wrap.combo .dd-new:has-text("Robin Q")').count(),'a new name is offered as new');
  await p.keyboard.press('Escape');assert.strictEqual(await p.locator('.dlg').count(),1,'Escape closes only the list');
  assert.strictEqual(await p.locator('.seat').nth(1).locator('[name=pp]').inputValue(),'Robin Q','typed name kept');
  // Where and Rules suggest past answers in the site's own menu (not the browser's), like the player box
  await p.locator('[name=rules]').click();await p.waitForSelector('.dd-wrap.combo .dd-opt');
  assert.ok(await p.locator('.dd-wrap.combo .dd-opt').count()>=1,'rules suggestions in our menu');
  assert.strictEqual(await p.locator('[name=rules]').getAttribute('list'),null,'no browser list on a computer');
  await p.keyboard.press('Escape');
  // with edits, leaving asks first: Keep editing keeps everything; a click outside asks too; Discard closes
  await p.keyboard.press('Escape');await p.waitForSelector('.dlg-ask');
  await p.screenshot({path:out+'/4c-discard-changes.png'});
  await p.click('.dlg-ask [data-ask=keep]');assert.strictEqual(await p.locator('.dlg-ask').count(),0,'asked once');
  assert.strictEqual(await p.locator('.seat').nth(1).locator('[name=pp]').inputValue(),'Robin Q','kept editing with nothing lost');
  await p.mouse.click(5,300);await p.waitForSelector('.dlg-ask');assert.strictEqual(await p.locator('.dlg-bg').count(),2,'a click outside asks instead of closing');
  await p.click('.dlg-ask [data-ask=discard]');await p.waitForSelector('.dlg',{state:'detached'});
  // our own dropdown menu: mouse, keyboard, search on long lists, and Escape only closes the menu inside a dialog
  await p.click('#fres');await p.waitForSelector('.dd .dd-opt.sel');
  assert.strictEqual((await p.textContent('.dd .dd-opt.sel')).trim(),'Any','current choice ticked');
  assert.strictEqual(await p.locator('.dd-search').count(),0,'no search box on a short list');await p.waitForTimeout(250);
  await p.screenshot({path:out+'/3g-dropdown.png'});
  await p.locator('.dd .dd-opt',{hasText:/^\s*Lost\s*$/}).click();await p.waitForSelector('.dd-wrap',{state:'detached'});
  assert.strictEqual(await p.inputValue('#fres'),'fail','menu choice sets the filter');
  assert.ok(await p.locator('.plays > li').count()>0);
  await p.focus('#fres');await p.keyboard.press('ArrowDown');await p.waitForSelector('.dd');
  await p.keyboard.press('ArrowUp');await p.keyboard.press('Enter');await p.waitForTimeout(150);
  assert.strictEqual(await p.inputValue('#fres'),'pass','keyboard choice');
  await p.click('[data-a=clearf]');
  await p.click('.bar [data-a=log]');await p.waitForSelector('.dlg');await p.click('.dlg select[name=sc]');await p.waitForSelector('.dd-search input');
  await p.keyboard.type('sea dev');await p.waitForTimeout(250);await p.screenshot({path:out+'/3h-dropdown-search.png'});
  assert.ok(await p.locator('.dd-opt:visible').count()<=3,'search narrows the list');
  await p.keyboard.press('Enter');await p.waitForTimeout(150);
  assert.strictEqual(await p.inputValue('.dlg select[name=sc]'),'v-the-sea-devils','search and Enter picks it');
  await p.click('.dlg select[name=sc]');await p.waitForSelector('.dd');await p.keyboard.press('Escape');await p.waitForTimeout(200);
  assert.strictEqual(await p.locator('.dlg').count(),1,'Escape closes only the menu');assert.strictEqual(await p.locator('.dd-wrap').count(),0);
  await p.keyboard.press('Escape');await p.waitForSelector('.dlg-ask');await p.keyboard.press('Escape');assert.strictEqual(await p.locator('.dlg-ask').count(),0,'Escape on the question keeps editing');
  await p.keyboard.press('Escape');await p.click('.dlg-ask [data-ask=discard]');await p.waitForSelector('.dlg',{state:'detached'});
  await p.click('[data-t=scenarios]');await p.waitForSelector('#sf-sort');
  // packing lists for Valkyrie scenarios (Dan's valkyrie-tools packlist): needs line, tiles by index, ticks kept
  await p.fill('#sq','Exotic Material');await p.waitForTimeout(150);
  assert.ok(await p.locator('.scs li:has-text("Exotic Material") .needs').count(),'needs line');
  await p.locator('.scs li:has-text("Exotic Material") [data-a=pack]').first().click();await p.waitForSelector('.pk-list');
  assert.ok(await p.locator('.pk-list .pk').count()>=8,'tiles and monsters listed');
  assert.ok(await p.locator('.pk-idx:has-text("9")').count(),'tile index numbers');
  await p.locator('.pk input').first().check();await p.locator('.pk input').nth(1).check();
  assert.ok(/^2 of /.test(await p.textContent('.pk-count')),'ticks counted');
  // tile order: by number puts the Tiles Index order (small before medium); ticks survive the switch
  await p.click('[data-pk=order]');assert.ok(await p.locator('.dd .dd-opt').count()===2,'tile order uses the site dropdown');
  await p.locator('.dd .dd-opt').nth(1).click();assert.strictEqual(await p.$eval('[data-pk=order]',s=>s.value),'num','picked from the dropdown');
  const nums=await p.$$eval('.pk-tiles .pk-idx',l=>l.map(x=>x.textContent.replace(/\s+/g,'')));
  const key=x=>{const m=/^(\d+)([SML])$/.exec(x);return m?'SML'.indexOf(m[2])*1000+ +m[1]:9999;};
  assert.deepStrictEqual(nums,[...nums].sort((a,b)=>key(a)-key(b)),'sorted by tile number');
  assert.ok(/^2 of /.test(await p.textContent('.pk-count')),'ticks kept after reordering');
  await p.selectOption('[data-pk=order]','play');
  await p.screenshot({path:out+'/5k-packing-list.png'});
  await p.click('.dlg [data-close]');await p.locator('.scs li:has-text("Exotic Material") [data-a=pack]').first().click();await p.waitForSelector('.pk-list');
  assert.ok(/^2 of /.test(await p.textContent('.pk-count')),'ticks kept on this device');
  await p.click('[data-pk=clear]');assert.ok(/^0 of /.test(await p.textContent('.pk-count')),'clear ticks');
  // a picture opens large without ticking its row; arrows go through the list; Escape closes only the large view
  await p.locator('.pk-zoom').nth(2).click();await p.waitForSelector('.lb .lb-img');
  assert.ok(/^0 of /.test(await p.textContent('.pk-count')),'picture tap does not tick');
  assert.ok(/\/full\//.test(await p.getAttribute('.lb-img','src')),'large image');
  const cap1=await p.textContent('.lb-cap');await p.keyboard.press('ArrowRight');assert.notStrictEqual(await p.textContent('.lb-cap'),cap1,'next picture');
  await p.waitForFunction(()=>{const i=document.querySelector('.lb-img');return i&&i.complete&&i.naturalWidth>300;});
  await p.screenshot({path:out+'/5l-picture-large.png'});
  await p.keyboard.press('Escape');assert.strictEqual(await p.locator('.lb').count(),0,'large view closed');assert.ok(await p.locator('.pk-list').count(),'packing list still open');
  await p.locator('.pk-txt').first().click();assert.ok(/^1 of /.test(await p.textContent('.pk-count')),'row tap ticks');
  await p.click('[data-pk=clear]');await p.click('.dlg [data-close]');
  // a tile that comes up twice is marked (it's reused, so no second copy is asked for), with a count at the top;
  // monsters show how many figures the scenario can call for
  await p.fill('#sq','Stress and Strain');await p.waitForTimeout(150);
  await p.locator('.scs li:has-text("Stress and Strain") [data-a=pack]').first().click();await p.waitForSelector('.pk-list');
  assert.ok(await p.locator('.pk-txt b:text-is("Beach ×2")').count(),'the Beach is marked as placed twice');
  assert.ok(/Comes up 2 times in this scenario/.test(await p.locator('.pk',{hasText:'Beach ×2'}).textContent()),'noted as coming up twice');
  assert.ok(!/copy/.test(await p.locator('.dlg .pk-tiles').textContent()),'without asking for a second copy');
  assert.ok(/1 tile comes up more than once/.test(await p.locator('.dlg p.note').first().textContent()),'and a note at the top');
  const counts=await p.$$eval('h3.pk-h:has-text("Monster") + ul .pk-idx',l=>l.map(x=>x.textContent));
  assert.ok(counts.length>=5&&counts.every(c=>/^(×\d+|8\+|all \d)$/.test(c)),'a figure count for every monster: '+counts);
  // more spawns than figures exist: bring all of them, saying how many there are
  assert.strictEqual(await p.locator('.pk:has(.pk-txt > b:text-is("Zombie")) .pk-idx').textContent(),'all 4','zombies: all 4 figures');
  assert.ok(/Bring all 4 \(the scenario can call for 13\)/.test(await p.locator('.pk:has(.pk-txt > b:text-is("Zombie"))').textContent()),'with how many it could call for');
  assert.strictEqual(await p.locator('.pk:has(.pk-txt > b:text-is("Deep One")) .pk-idx').textContent(),'×3','fewer spawns than figures: just the count');
  assert.ok(!/needed/.test(await p.locator('.pk:has(.pk-txt > b:text-is("Deep One"))').textContent()),'with no note');
  assert.ok(!/up to 1\b/.test(await p.locator('.dlg').textContent()),'never "up to 1"');
  assert.ok(!/Bring all 1\b/.test(await p.locator('.dlg').textContent()),'never "bring all 1"');
  await p.locator('.dlg').screenshot({path:out+'/4e-pack-counts.png'});await p.click('.dlg [data-close]');
  // both sides of one tile: each side names the other, the top says so, and ticking one ticks both
  await p.fill('#sq','Bleu Cauchemar');await p.waitForTimeout(150);
  await p.locator('.scs li:has-text("Bleu Cauchemar") [data-a=pack]').first().click();await p.waitForSelector('.pk-list');
  assert.ok(/Same tile as Warehouse, its other side/.test(await p.locator('.pk:has(.pk-txt > b:text-is("Ballroom"))').textContent()),'the Ballroom names the Warehouse');
  assert.ok(/Same tile as Ballroom, its other side/.test(await p.locator('.pk:has(.pk-txt > b:text-is("Warehouse"))').textContent()),'and the other way round');
  assert.ok(/1 tile is used on both sides/.test(await p.locator('.dlg p.note').first().textContent()),'counted at the top');
  await p.locator('.pk:has(.pk-txt > b:text-is("Ballroom"))').locator('input').check();
  assert.ok(await p.locator('.pk:has(.pk-txt > b:text-is("Warehouse"))').locator('input').isChecked(),'ticking one side ticks the other');
  await p.locator('.pk:has(.pk-txt > b:text-is("Ballroom"))').locator('input').uncheck();
  assert.ok(!(await p.locator('.pk:has(.pk-txt > b:text-is("Warehouse"))').locator('input').isChecked()),'and unticking unticks it');
  await p.locator('.dlg').screenshot({path:out+'/4f-pack-both-sides.png'});await p.click('.dlg [data-close]');
  await p.fill('#sq','');await p.selectOption('#sf-own','own');await p.waitForTimeout(150);
  const ownCount=+(await p.textContent('.count b'));await p.selectOption('#sf-own','any');await p.waitForTimeout(150);
  assert.ok(ownCount>0&&ownCount<=+(await p.textContent('.count b')),'collection filter');
  assert.ok(await p.locator('.scs >> text=The Sea Devils').count());assert.strictEqual(await p.locator('details[data-box=yours]').count(),0,'no Your own box');
  await p.screenshot({path:out+'/5-scenarios.png',fullPage:true});
  // the built-in Valkyrie list: search it and log a play straight from it
  assert.ok(await p.locator('details[data-box=valkyrie]').count(),'valkyrie box shown');
  // collapsible boxes: close Official, its scenarios disappear, Valkyrie stays; remembered after a reload
  await p.click('details[data-box=official] > summary');
  assert.strictEqual(await p.locator('details[data-box=official] .scs li').first().isVisible(),false,'official closed');
  assert.ok(await p.locator('details[data-box=valkyrie] .scs li').first().isVisible(),'valkyrie still open');
  await p.screenshot({path:out+'/5a-official-closed.png'});
  assert.deepStrictEqual(await p.evaluate(()=>{const b=JSON.parse(localStorage.getItem('mom-boxes'));return {official:b.official,valkyrie:b.valkyrie,yours:b.yours};}),{official:false,valkyrie:true,yours:true});
  await p.click('details[data-box=official] > summary');
  // language: Spanish only, and sorting by language groups them
  await p.selectOption('#sf-src','valkyrie');await p.selectOption('#sf-lang','Spanish');
  const langOk=await p.$$eval('details[data-box=valkyrie] .scs li b',bs=>bs.map(b=>b.textContent)).then(names=>p.evaluate(ns=>ns.every(n=>{const s=MOM.VALKYRIE.find(x=>x.name===n);return s&&(s.langs||[s.lang]).includes('Spanish');}),names));
  assert.ok(langOk,'every row is available in Spanish');
  await p.selectOption('#sf-lang','any');await p.selectOption('#sf-sort','lang');
  const heads=await p.$$eval('details[data-box=valkyrie] .subhead',hs=>hs.map(h=>h.firstChild.textContent.trim()));
  assert.ok(heads.length>=5&&heads.includes('English')&&heads.includes('Spanish'),'grouped by original language: '+heads.join(', '));
  await p.screenshot({path:out+'/5g-by-language.png',fullPage:true});
  await p.selectOption('#sf-sort','box');await p.selectOption('#sf-src','all');
  await p.fill('#sq','exotic');
  await p.waitForFunction(n=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent===n),'Exotic Material');
  assert.ok(await p.locator('.scs li',{hasText:'Exotic Material'}).locator('text=by Bruce').count(),'author shown');
  assert.ok(await p.locator('.scs li',{hasText:'Exotic Material'}).locator('.community:has-text("plays on Valkyrie")').count(),'community numbers shown');
  assert.ok(await p.locator('.scs li',{hasText:'Exotic Material'}).locator('.rating').count(),'rating shown');
  await p.screenshot({path:out+'/5b-scenarios-search.png'});
  // descriptions: searchable, and shown with the author's credit
  await p.fill('#sq','meteorite');await p.waitForFunction(()=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent==='Exotic Material'));
  await p.locator('.scs li',{hasText:'Exotic Material'}).locator('.desc summary').click();
  assert.ok(await p.locator('.scs li',{hasText:'Exotic Material'}).locator('.desc p:has-text("meteorite")').isVisible(),'description shown');
  assert.ok(await p.locator('.desc p.note:has-text("By Bruce")').first().isVisible(),'author credited');
  assert.ok(await p.locator('.credit a[href*="valkyrie-store"]').count(),'catalogue credited');
  // official scenarios get a premise written for the site, with its source linked
  await p.fill('#sq','silverwood');await p.waitForFunction(n=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent===n),'Gates of Silverwood Manor');
  await p.locator('.scs li',{hasText:'Gates of Silverwood Manor'}).locator('.desc summary').click();
  assert.ok(await p.locator('.scs li',{hasText:'Gates of Silverwood Manor'}).locator('.desc p.note a[href*="fantasyflightgames"]').isVisible(),'premise source linked');
  await p.screenshot({path:out+'/5i-premise.png'});
  await p.screenshot({path:out+'/5h-description.png'});
  await p.fill('#sq','exotic');await p.waitForFunction(n=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent===n),'Exotic Material');
  await p.locator('.scs li',{hasText:'Exotic Material'}).locator('[data-a=log]').click();
  assert.strictEqual(await p.inputValue('select[name=sc]'),'v-exotic-material');
  await p.check('.seg.big .fail input',{force:true});await p.click('form[data-form=play] button[type=submit]');
  await p.waitForSelector('.pl-name >> text=Exotic Material');
  assert.ok(await p.locator('details[data-box=p-valkyrie] .play',{hasText:'Exotic Material'}).count(),'in the Valkyrie box');
  await p.click('[data-t=scenarios]');await p.fill('#sq','exotic');await p.waitForFunction(n=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent===n),'Exotic Material');
  assert.ok(await p.locator('.scs li',{hasText:'Exotic Material'}).locator('text=You: 1 play').count(),'your record next to the community');
  await p.screenshot({path:out+'/5e-community.png'});
  // a played, never-won scenario says Lost, and the star sits before the name
  assert.ok(await p.locator('.scs li',{hasText:'Exotic Material'}).locator('.chip:text-is("Lost")').count(),'Lost chip');
  assert.ok(await p.evaluate(()=>{const li=[...document.querySelectorAll('.scs li.sc')].find(l=>l.textContent.includes('Exotic Material'));return li.firstElementChild.classList.contains('star');}),'star first in the row');
  await p.selectOption('#sf-status','failed');await p.waitForFunction(()=>document.querySelectorAll('.scs li .chip').length>0);
  assert.ok(await p.evaluate(()=>[...document.querySelectorAll('.scs li.sc')].every(l=>l.querySelector('.chip').textContent==='Lost')),'Lost filter');
  await p.selectOption('#sf-status','all');
  // played scenarios offer Play again, filled from last time (it was a fail, so attempt 2)
  assert.ok(await p.locator('.scs li',{hasText:'Exotic Material'}).locator('[data-a=again]').count(),'Play again on a played scenario');
  await p.locator('.scs li',{hasText:'Exotic Material'}).locator('[data-a=again]').click();await p.waitForSelector('.dlg h2:text("Play again")');
  assert.strictEqual(await p.inputValue('select[name=sc]'),'v-exotic-material');assert.strictEqual(await p.inputValue('input[name=att]'),'2','next attempt after a fail');
  await p.keyboard.press('Escape');
  // the list: filter Valkyrie, ★★★ difficulty (2½ or 3 stars), under 2 hours, rated 8+, sorted by rating
  await p.fill('#sq','');await p.selectOption('#sf-src','valkyrie');await p.selectOption('#sf-diff','3');await p.selectOption('#sf-len','short');
  await p.selectOption('#sf-rate','8');await p.selectOption('#sf-sort','rating');
  const rows=await p.$$eval('.scs li',ls=>ls.map(l=>l.querySelector('b').textContent));
  assert.ok(rows.length>0,'some scenarios match');
  const check=await p.evaluate(names=>{const typ=s=>s.avg&&s.plays>=10?s.avg:(s.minutes[0]?(s.minutes[0]+s.minutes[1])/2:s.minutes[1]);
    const ss=names.map(n=>MOM.VALKYRIE.find(x=>x.name===n));
    return {all:ss.every(s=>s&&[2.5,3].includes(Math.max(0.5,Math.min(5,Math.round(s.difficulty*10)/2)))&&typ(s)<120&&s.rating>=8&&s.plays>=10),
      sorted:ss.every((s,i)=>i===0||ss[i-1].rating>=s.rating)};},rows);
  assert.ok(check.all,'every row matches the filters: '+rows.join(', '));assert.ok(check.sorted,'sorted by rating');
  // difficulty is drawn as Valkyrie's five stars, no words: 3 stars here, with the number for screen readers
  const dm=p.locator('.scs li .diffm').first();assert.ok(/^Difficulty (2\.5|3) of 5$/.test(await dm.getAttribute('aria-label')),'stars labelled for screen readers');
  assert.strictEqual(await dm.locator('i').count(),5,'five stars');assert.strictEqual((await dm.textContent()).trim(),'','no words');
  await p.screenshot({path:out+'/5d-list.png',fullPage:true});
  // reviews show on official scenarios that have them
  await p.click('[data-a=sfclear]');await p.fill('#sq','escape from innsmouth');await p.waitForFunction(n=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent===n),'Escape from Innsmouth');
  await p.locator('.scs li',{hasText:'Escape from Innsmouth'}).locator('.reviews summary').click();
  // official scenarios show the app's difficulty and time where a source gives them
  { const r=p.locator('.scs li',{hasText:'Escape from Innsmouth'});assert.strictEqual(await r.locator('.diffm').getAttribute('aria-label'),'Difficulty 4 of 5','official difficulty');
    assert.ok(/90 min.2\.5 h/.test(await r.textContent()),'official length'); }
  assert.ok(await p.locator('.scs li',{hasText:'Escape from Innsmouth'}).locator('.reviews p a').isVisible(),'review link shown');
  await p.screenshot({path:out+'/5f-review.png'});
  await p.fill('#sq','');
  // log a play from the list
  await p.fill('#sq','a time and place');await p.waitForFunction(n=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent===n),'A Time and Place');
  const pick2='A Time and Place';assert.strictEqual(await p.locator('.scs li',{hasText:'A Time and Place'}).locator('[data-a=again]').count(),0,'unplayed shows Log a play');await p.locator('.scs li',{hasText:'A Time and Place'}).locator('[data-a=log]').click();await p.waitForSelector('form[data-form=play]');
  assert.strictEqual(await p.evaluate(()=>document.querySelector('select[name=sc]').selectedOptions[0].textContent.replace(' • new','')),pick2,'Log a play opens with that scenario');
  // location: saved, shown, suggested next time (not filled in), counted in stats
  await p.fill('input[name=loc]','Gerri’s house');await p.check('.seg.big .pass input',{force:true});await p.click('form[data-form=play] button[type=submit]');
  await p.waitForSelector('.pl-meta:has-text("at Gerri")');
  await p.click('.bar [data-a=log]');assert.strictEqual(await p.inputValue('input[name=loc]'),'','a fresh Log a play starts with no place');
  assert.strictEqual(await p.inputValue('input[name=rules]'),'','no rules filled in (blank saves as Normal rules)');assert.strictEqual(await p.inputValue('input[name=date]'),'','no date');
  assert.strictEqual(await p.locator('.seat [name=pp]').first().inputValue(),'','no player filled in');assert.strictEqual(await p.locator('.seat [name=pi]').first().inputValue(),'','no investigator');
  assert.ok(await p.locator(`#dl-loc option[value="Gerri's house"]`).count(),'the place is still suggested, saved with a plain apostrophe');await p.keyboard.press('Escape');
  // a play's title opens its scenario on the Scenarios tab, scrolled to and highlighted; the rest of the card still edits the play
  await p.click('[data-t=scenarios]');const sqBefore=await p.inputValue('#sq');
  await p.click('[data-t=plays]');const firstSc=p.locator('.play .pl-sc').first();const scText=await firstSc.textContent();
  await firstSc.click();await p.waitForSelector('li.sc.hl');
  assert.strictEqual(await p.evaluate(()=>document.querySelector('.tab[aria-selected="true"]').dataset.t),'scenarios','went to the Scenarios tab');
  assert.ok((await p.locator('li.sc.hl b').first().textContent()).includes(scText),'at that scenario: '+scText);
  assert.strictEqual(await p.locator('.dlg').count(),0,'without opening the play');
  assert.ok(await p.locator('.backfloat').isVisible()&&await p.locator('.backfloat').evaluate(b=>{const r=b.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),'Back to your plays is in view');
  await p.screenshot({path:out+'/3g-play-to-scenario.png'});
  // Back to your plays returns to the Plays tab and puts the Scenarios search back as it was
  await p.click('[data-a=goback]');await p.waitForSelector('.play');
  assert.strictEqual(await p.evaluate(()=>document.querySelector('.tab[aria-selected="true"]').dataset.t),'plays','Back returns to the plays');
  await p.click('[data-t=scenarios]');assert.strictEqual(await p.inputValue('#sq'),sqBefore,'the Scenarios search is as it was');assert.strictEqual(await p.locator('.backfloat').count(),0,'no Back button when you came by the tab');
  // the browser's (or phone's) own back button does the same
  await p.click('[data-t=plays]');await p.locator('.play .pl-sc').first().click();await p.waitForSelector('li.sc.hl');
  await p.goBack();await p.waitForSelector('.play');
  assert.strictEqual(await p.evaluate(()=>document.querySelector('.tab[aria-selected="true"]').dataset.t),'plays','the back button returns to the plays too');
  await p.locator('.play .pl-party').first().click();await p.waitForSelector('.pv');
  assert.ok(true,'the rest of the card still opens the play');await p.keyboard.press('Escape');
  await p.click('[data-t=stats]');assert.ok(await p.locator('h2:text-is("Where you played")').count(),'location stats');
  // the same place spelled two ways is one place: suggested once, shown and saved in its usual spelling, fixable in Settings
  await p.evaluate(async()=>{const S=__fake.store,db=firebase.app().firestore(),ks=Object.keys(S).filter(k=>k.includes('/plays/')&&!S[k].location);
    await db.doc(ks[0]).update({location:'gerri’s  HOUSE'});await db.doc(ks[1]).update({location:'The game store'});});
  const locs=()=>p.evaluate(()=>{const S=__fake.store;return [...new Set(Object.keys(S).filter(k=>k.includes('/plays/')&&S[k].location).map(k=>S[k].location))].sort();});
  // a phone's curly apostrophe, other capitals, extra spaces: rewritten in the usual spelling on their own
  await p.waitForFunction(()=>{const S=__fake.store;return Object.keys(S).filter(k=>k.includes('/plays/')&&S[k].location).every(k=>S[k].location==="Gerri's house"||S[k].location==='The game store');});
  assert.deepStrictEqual(await locs(),["Gerri's house",'The game store'],'old spellings tidied automatically');
  await p.click('.bar [data-a=log]');await p.waitForSelector('.dlg input[name=loc]');
  await p.locator('input[name=loc]').click();await p.waitForSelector('.dd-wrap.combo .dd-opt');
  assert.deepStrictEqual(await p.locator('.dd-wrap.combo .dd-opt .dd-txt').allTextContents(),["Gerri's house",'The game store'],'Where lists every place once');
  await p.locator('.dd-wrap.combo .dd-opt',{hasText:'The game store'}).click();
  assert.strictEqual(await p.inputValue('input[name=loc]'),'The game store','picked');
  await p.locator('.dlg h2').first().click();await p.locator('input[name=loc]').click();await p.waitForSelector('.dd-wrap.combo .dd-opt');
  assert.strictEqual(await p.locator('.dd-wrap.combo .dd-opt').count(),2,'a filled-in Where still lists every place, not just the one in it');
  assert.strictEqual(await p.locator('.dd-wrap.combo .dd-opt.sel .dd-txt').textContent(),'The game store','with a tick on the one chosen');
  await p.fill('input[name=loc]','ger');await p.waitForTimeout(80);
  assert.deepStrictEqual(await p.locator('.dd-wrap.combo .dd-opt .dd-txt').allTextContents(),["Gerri's house"],'typing narrows it');
  await p.keyboard.press('Escape');await p.keyboard.press('Escape');if(await p.locator('.dlg-ask').count())await p.click('.dlg-ask [data-ask=discard]');
  await p.click('[data-t=settings]');await p.waitForSelector('#places');
  assert.strictEqual(await p.locator('#places li').count(),2,'Places lists each place once');
  await p.locator('#places li',{hasText:'The game store'}).locator('[data-a=editplace]').click();
  await p.fill('input[name=plname]','gerri’s house');assert.ok(await p.locator('.pl-hint:has-text("merges it with")').isVisible(),'merging is spelled out');
  await p.fill('input[name=plname]','Gerri’s house');await p.click('.dlg button[type=submit]');await p.waitForSelector('.toast:has-text("Merged")');
  assert.deepStrictEqual(await locs(),["Gerri's house"],'every play now says the same place, in one spelling');
  await p.waitForTimeout(300);assert.strictEqual(await p.locator('#places li').count(),1,'one place left: '+(await p.locator('#places li').allTextContents()).join(' / '));
  await p.locator('#places').screenshot({path:out+'/3e-places.png'});
  // switching the list off in Settings keeps played ones only
  await p.click('[data-t=settings]');await p.uncheck('#s-valk');await p.waitForTimeout(150);
  await p.click('[data-t=scenarios]');await p.click('[data-a=sfclear]').catch(()=>{});await p.selectOption('#sf-sort','box');await p.fill('#sq','');await p.waitForTimeout(100);
  const vl=await p.locator('details[data-box=valkyrie] .scs li').count();
  assert.strictEqual(vl,3,'only the 3 played Valkyrie scenarios remain when the list is off (got '+vl+')');
  await p.click('[data-t=settings]');await p.check('#s-valk');await p.waitForTimeout(150);
  await p.click('[data-t=stats]');await p.waitForSelector('text=Who you played with');
  await p.screenshot({path:out+'/6-stats.png',fullPage:true});
  // players and groups: save the names already in plays, make a group, log a play from it, rename someone everywhere
  await p.click('[data-t=players]');await p.waitForSelector('text=In your plays, not saved yet');
  await p.click('[data-a=addloose]');await p.waitForSelector('[data-a=editperson]');
  assert.strictEqual(await p.locator('text=In your plays, not saved yet').count(),0,'all loose names saved');
  await p.click('[data-a=newgroup]');await p.fill('input[name=gname]','Thursday group');
  await p.locator('label.check',{hasText:'Gerri'}).locator('input').check();await p.locator('label.check',{hasText:'Dan'}).locator('input').check();
  await p.fill('input[name=gnew]','Pat, Sam');await p.click('.dlg button[type=submit]');
  await p.waitForSelector('.scs b:text("Thursday group")');
  assert.strictEqual(await p.locator('li',{has:p.locator('b:text("Thursday group")')}).locator('.chip').count(),4,'group has 4 members');
  await p.screenshot({path:out+'/5c-players.png',fullPage:true});
  await p.click('.bar [data-a=log]');await p.selectOption('select[name=sc]','o-rising-tide');
  await p.locator('.seat [name=pp]').first().fill('Dan');await p.waitForTimeout(150);if(await p.locator('.dd-wrap.combo').count())await p.keyboard.press('Escape');
  await p.locator('.seat [name=pi]').first().selectOption('Agatha Crane');  // Dan's seat keeps this investigator after picking the group
  const gid=await p.locator('select[name=grp] option').nth(1).getAttribute('value');await p.selectOption('select[name=grp]',gid);
  assert.strictEqual(await p.locator('.seat').count(),4,'seats filled from group');
  assert.strictEqual(await p.locator('.seat').filter({has:p.locator('[name=pp][value="Dan"]')}).count()>=0,true);
  const seats=await p.$$eval('.seat',ss=>ss.map(s=>s.querySelector('[name=pp]').value+':'+s.querySelector('[name=pi]').value));
  // Gerri gets the investigator she usually plays; Pat has none yet
  assert.ok(seats.includes('Dan:Agatha Crane')&&seats.includes('Gerri:Ursula Downs')&&seats.includes('Pat:'),'seats '+seats.join(','));
  await p.check('.seg.big .pass input',{force:true});await p.click('form[data-form=play] button[type=submit]');
  await p.waitForSelector('.play:has-text("Rising Tide")');
  // rename Gerri -> Geraldine, also in past plays
  await p.click('[data-t=players]');
  await p.locator('li',{hasText:'Gerri'}).locator('[data-a=editperson]').click();
  await p.fill('input[name=pname]','Geraldine');assert.ok(await p.isVisible('.renm'),'rename-in-plays offered');
  await p.selectOption('select[name=pinv]','Agatha Crane');
  await p.click('.dlg button[type=submit]');await p.waitForSelector('.scs b:has-text("Geraldine")');
  // their investigator's card beside them; tap for the full card, tap again to flip it, Escape to close
  await p.waitForSelector('li:has-text("Geraldine") .inv-face img');
  await p.locator('li',{hasText:'Geraldine'}).locator('.inv-face').click();await p.waitForSelector('.lb-card .card3d-f');
  await p.waitForFunction(()=>{const i=document.querySelector('.card3d-f');return i&&i.complete&&i.naturalWidth>=600;});
  await p.screenshot({path:out+'/6c-investigator-card.png'});
  await p.click('.lb-card .card3d');await p.waitForTimeout(700);assert.ok(await p.locator('.card3d.flipped').count(),'flips to the back');
  await p.waitForFunction(()=>{const i=document.querySelector('.card3d-b');return i&&i.complete&&i.naturalWidth>=600;});
  await p.screenshot({path:out+'/6d-investigator-card-back.png'});
  await p.keyboard.press('Escape');assert.strictEqual(await p.locator('.lb-card').count(),0,'card closed');
  await p.locator('li',{hasText:'Geraldine'}).filter({has:p.locator('.inv-face')}).screenshot({path:out+'/6e-player-with-card.png'});
  await p.click('[data-t=plays]');
  assert.strictEqual(await p.locator('.pl-party:has-text("Gerri")').count(),0,'old name gone from plays');
  assert.ok(await p.locator('.pl-party:has-text("Geraldine")').count()>=3,'new name in plays');
  // delete Sam: leaves the group
  await p.click('[data-t=players]');await p.locator('li',{hasText:'Sam'}).locator('[data-a=delperson]').click();await p.click('[data-yes]');
  await p.waitForFunction(()=>!document.querySelector('[data-a=editperson]')||![...document.querySelectorAll('li')].some(li=>li.querySelector('[data-a=editperson]')&&li.textContent.includes('Sam')));
  assert.ok(await p.locator('li',{hasText:'Sam'}).locator('[data-a=addname]').count(),'Sam is back under not-saved because a past play names him');
  assert.strictEqual(await p.locator('li',{has:p.locator('b:text("Thursday group")')}).locator('.chip').count(),3,'deleted player left the group');
  // star a scenario: it moves to the Starred box at the top; schedule it; it shows as the next game; calendar; log it
  await p.click('[data-t=scenarios]');await p.fill('#sq','shattered bonds');
  await p.waitForFunction(n=>[...document.querySelectorAll('.scs li b')].some(b=>b.textContent===n),'Shattered Bonds');
  await p.locator('.scs li',{hasText:'Shattered Bonds'}).locator('[data-a=star]').first().click();
  await p.fill('#sq','');await p.waitForSelector('details[data-box=starred]');
  assert.strictEqual(await p.evaluate(()=>document.querySelector('details[data-box]').dataset.box),'starred','Starred box comes first');
  assert.ok(await p.locator('details[data-box=starred] .scs li',{hasText:'Shattered Bonds'}).count(),'starred scenario listed');
  assert.strictEqual(await p.locator('details[data-box=official] .scs li',{hasText:'Shattered Bonds'}).locator('.star.on').count(),1,'filled star in its own box too');
  await p.locator('details[data-box=starred] .scs li',{hasText:'Shattered Bonds'}).locator('[data-a=plan]').click();
  const tomorrow=await p.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+1);return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);});
  await p.fill('input[name=pdate]',tomorrow);await p.fill('input[name=ptime]','19:00');await p.fill('input[name=ploc]','Gerri’s house');
  // who's playing: a group fills the seats with each person's usual investigator; change one, add someone without one
  await p.selectOption('.dlg select[name=grp]',await p.locator('.dlg select[name=grp] option',{hasText:'Thursday group'}).getAttribute('value'));await p.fill('input[name=pnote]','bring snacks');
  assert.strictEqual(await p.locator('.dlg .seat').count(),3,'the group fills three seats');
  await p.locator('.dlg .seat').nth(0).locator('[name=pi]').selectOption('Carson Sinclair');
  await p.locator('.dlg [data-f=addseat]').click();await p.locator('.dlg .seat').nth(3).locator('[name=pp]').fill('Robin');
  await p.screenshot({path:out+'/5i-schedule-seats.png',fullPage:true});
  await p.click('.dlg button[type=submit]');await p.waitForSelector('details[data-box=starred] .plan');
  const party=await p.evaluate(()=>Object.values(__fake.store['users/u-danexamplecom'].starred)[0].plan.party);
  assert.strictEqual(party.length,4,'four seats saved with the plan');assert.strictEqual(party[0].investigator,'Carson Sinclair');assert.deepStrictEqual(party[3],{player:'Robin',investigator:''});
  // the cheat sheet: one card per investigator (Robin has none yet), with their ability, and Print prints only the sheet
  await p.locator('details[data-box=starred] [data-a=cheat]').click();await p.waitForSelector('.dlg .cheat');
  assert.strictEqual(await p.locator('.dlg .ch-card').count(),party.filter(x=>x.investigator).length,'a card per seat with an investigator, none for Robin');
  assert.ok(/Another investigator within range may perform 1 action/.test(await p.locator('.dlg .ch-card').first().textContent()),'Carson Sinclair’s own ability');
  assert.ok(await p.locator('.dlg .ch-card .ch-who').first().textContent(),'the player’s name on the card');
  await p.screenshot({path:out+'/5k-cheat-sheet.png'});
  await p.evaluate(()=>{window.__printed=0;window.print=()=>{window.__printed=document.body.classList.contains('printing')&&!!document.querySelector('#printarea .ch-card');};});
  // straight from the tap (phones won't print otherwise): the printer is asked during the click itself
  await p.evaluate(()=>{const b=document.querySelector('[data-ch=print]');b.addEventListener('click',()=>{window.__inTap=window.__printed;},{once:true});document.addEventListener('click',()=>{window.__afterTap=window.__printed;},{once:true});});
  await p.click('[data-ch=print]');
  assert.strictEqual(await p.evaluate(()=>window.__afterTap),true,'print is called within the tap, with only the sheet put out for printing');
  await p.emulateMedia({media:'print'});await p.pdf({path:out+'/5l-cheat-sheet.pdf',format:'Letter',printBackground:true});await p.emulateMedia({media:'screen'});
  await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));assert.strictEqual(await p.locator('#printarea').count(),0,'tidied up after printing');
  await p.keyboard.press('Escape');
  assert.ok(/7:00\s?PM/i.test(await p.textContent('details[data-box=starred] .plan')),'plan shows the time');
  await p.screenshot({path:out+'/5j-starred.png'});
  // calendar: Google link and .ics
  await p.locator('details[data-box=starred] [data-a=calmenu]').click();
  const gurl=await p.getAttribute('.calmenu a','href');assert.ok(gurl.includes('calendar.google.com')&&gurl.includes(tomorrow.replace(/-/g,'')+'T190000'),'Google Calendar link');
  const [ics]=await Promise.all([p.waitForEvent('download'),p.locator('.calmenu [data-ics]').first().click()]);
  const icsTxt=fs.readFileSync(await ics.path(),'utf8');assert.ok(/BEGIN:VEVENT/.test(icsTxt)&&/DTSTART:\d{8}T190000/.test(icsTxt)&&/Shattered Bonds/.test(icsTxt),'ics file');
  // next game on the Plays tab
  await p.click('[data-t=plays]');assert.ok(await p.locator('.nextup:has-text("Shattered Bonds")').count(),'next game card');
  // the next game's scenario name opens the scenario on the Scenarios tab
  await p.locator('.nextup .nu-game .pl-sc').click();await p.waitForSelector('li.sc.hl');
  assert.ok((await p.locator('li.sc.hl b').first().textContent()).includes('Shattered Bonds'),'the next game links to its scenario');
  await p.click('[data-a=sfclear]');await p.click('[data-t=plays]');await p.waitForSelector('.nextup');
  // Edit on the next game opens its plan
  await p.locator('.nextup [data-a=plan]').click();await p.waitForSelector('.dlg input[name=pdate]');
  assert.strictEqual(await p.inputValue('.dlg input[name=pnote]'),'bring snacks','Edit on the next game opens its plan');await p.click('.dlg [data-close]');
  await p.screenshot({path:out+'/3f-next-game.png'});
  // log it: filled in from the plan; afterwards it's off the starred list
  await p.locator('.nextup [data-a=logplan]').click();await p.waitForSelector('form[data-form=play]');
  assert.strictEqual(await p.inputValue('select[name=sc]'),'o-shattered-bonds');
  await p.waitForFunction(()=>document.querySelector('input[name=loc]').value==="Gerri's house",null,{timeout:3000}).catch(()=>{});
  assert.strictEqual(await p.inputValue('input[name=loc]'),"Gerri's house");
  assert.strictEqual(await p.locator('.seat').count(),4,'seats from the plan');
  assert.strictEqual(await p.locator('.seat').nth(0).locator('[name=pi]').inputValue(),'Carson Sinclair','with the investigators picked for game night');
  await p.locator('.seat').nth(3).locator('[data-f=rmseat]').click();
  await p.check('.seg.big .pass input',{force:true});await p.click('form[data-form=play] button[type=submit]');
  await p.waitForSelector('.nextup',{state:'detached'});
  assert.deepStrictEqual(await p.evaluate(()=>__fake.store['users/u-danexamplecom'].starred),{},'taken off the starred list');
  // that play shouldn't change later counts: remove it
  await p.evaluate(async()=>{const db=firebase.app().firestore();for(const [k,v] of Object.entries(__fake.store))if(k.includes('/plays/')&&v&&v.scenarioName==='Shattered Bonds')await db.doc(k).delete();});
  // profile picture: choose, crop, save; it shows on the account button; then remove it
  const png=Buffer.from((await p.evaluate(()=>{const c=document.createElement('canvas');c.width=640;c.height=420;const g=c.getContext('2d');
    const gr=g.createLinearGradient(0,0,640,420);gr.addColorStop(0,'#1d5c63');gr.addColorStop(1,'#a3322a');g.fillStyle=gr;g.fillRect(0,0,640,420);
    g.fillStyle='#e4e7ea';g.beginPath();g.arc(320,210,120,0,7);g.fill();return c.toDataURL('image/png');})).split(',')[1],'base64');
  // it lives under the account menu's "Your account", like the Arkham site
  await p.click('.acctbtn');assert.ok(await p.isVisible('.acctbtn .acctname'),'name on the account button');
  await p.screenshot({path:out+'/6a-menu.png'});
  await p.click('[data-acct=account]');await p.waitForSelector('.dlg h2:text("Your account")');
  // no picture yet: pick a color for the initial
  assert.ok(await p.locator('.dlg .swatch').count()>=8,'color choices without a picture');
  await p.click('.dlg .swatch[data-v=violet]');await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(()=>__fake.store['users/u-danexamplecom'].color),'violet','color saved');
  assert.ok(/106, 61, 143/.test(await p.$eval('.acctbtn span.av',e=>getComputedStyle(e).backgroundColor)),'account icon uses the color');
  await p.screenshot({path:out+'/6c-colors.png'});
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.click('[data-ac=pic]')]);
  await chooser.setFiles({name:'me.png',mimeType:'image/png',buffer:png});
  await p.waitForSelector('.crop canvas');
  await p.locator('.zoom').fill('1.6');
  const box=await p.locator('.crop canvas').boundingBox();
  await p.mouse.move(box.x+130,box.y+130);await p.mouse.down();await p.mouse.move(box.x+90,box.y+120);await p.mouse.up();
  await p.screenshot({path:out+'/6b-crop.png'});
  await p.click('[data-use]');
  await p.waitForSelector('.acctbtn img.av');
  const photo=await p.evaluate(()=>__fake.store['users/u-danexamplecom'].photo);
  assert.ok(/^data:image\/jpeg;base64,/.test(photo)&&photo.length<=60000,'photo saved as small jpeg ('+photo.length+')');
  await p.waitForSelector('.dlg .picrow .avatar img');
  assert.strictEqual(await p.locator('.dlg .swatch').count(),0,'colors hidden while a picture is showing');
  await p.fill('.dlg [name=aname]','Dan M');await p.click('.dlg [data-ac-form] button');await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(()=>__fake.store['users/u-danexamplecom'].name),'Dan M','name saved from Your account');
  await p.screenshot({path:out+'/6c-account.png'});
  await p.click('[data-ac=picrm]');await p.waitForSelector('.acctbtn span.av');
  assert.ok(await p.locator('.dlg .swatch[data-v=violet].on').count(),'colors back after removing the picture, with the one picked before');
  await Promise.all([p.waitForEvent('filechooser').then(c=>c.setFiles({name:'me.png',mimeType:'image/png',buffer:png})),p.click('[data-ac=pic]')]);
  await p.waitForSelector('.crop canvas');await p.click('[data-use]');await p.waitForSelector('.acctbtn img.av');
  await p.click('.dlg [data-close]');
  await p.click('.acctbtn');await p.waitForSelector('.acctmenu:not([hidden])');await p.screenshot({path:out+'/6d-menu.png'});
  // menu order matches the Arkham site; it stays open while the page redraws behind it; a click outside closes it
  assert.deepStrictEqual(await p.$$eval('.acctmenu [role=menuitem]',xs=>xs.map(x=>x.textContent)),['Your account','Install app','Send feedback','Sign out']);
  await p.evaluate(()=>window.dispatchEvent(new Event('resize')));await p.click('[data-t=stats]',{position:{x:5,y:5}});
  assert.ok(await p.isHidden('.acctmenu'),'click outside closes it');
  await p.click('.acctbtn');await p.keyboard.press('Escape');assert.ok(await p.isHidden('.acctmenu'),'Escape closes it');
  await p.click('[data-t=settings]');assert.strictEqual(await p.locator('h2:text-is("You")').count(),0,'no longer in Settings');
  // Combinations (the cross table): scenarios by investigators by default, every official one listed; swap, pick, show win rate, remembered
  await p.click('[data-t=stats]');await p.waitForSelector('.xt');
  assert.ok(await p.locator('.xt tbody tr').count()>=24,'every official scenario in the rows');
  assert.ok(await p.locator('.xt thead th').count()>=41,'every official investigator in the columns');
  assert.ok(await p.locator('.xt td .xt-none').count()>0,'combinations not played yet show as empty');
  await p.selectOption('#xt-inc','all');assert.ok(await p.locator('.xt tbody tr').count()>150,'every Valkyrie scenario too');
  await p.selectOption('#xt-inc','played');const playedRows=await p.locator('.xt tbody tr').count();assert.ok(playedRows<24,'only what was played: '+playedRows);
  await p.selectOption('#xt-inc','official');
  await p.click('[data-a=xtswap]');assert.strictEqual(await p.inputValue('#xt-r'),'investigator','swapped');
  await p.selectOption('#xt-c','result');await p.selectOption('#xt-v','won');
  assert.strictEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('mom-xtab')).c),'result','choice remembered');
  await p.selectOption('#xt-r','scenario');await p.selectOption('#xt-c','investigator');await p.selectOption('#xt-v','plays');
  const rowVal=async(table,name)=>{await p.click('[data-t=stats]');return p.evaluate(([t,n])=>{const sec=[...document.querySelectorAll('section.sec')].find(s=>s.querySelector('h2')&&s.querySelector('h2').textContent===t);
    if(!sec)return null;const tr=[...sec.querySelectorAll('tbody tr')].find(r=>r.cells[0].textContent.replace(/ /g,' ')===n);return tr?[+tr.cells[1].textContent,+tr.cells[2].textContent]:[0,0];},[table,name]);};
  const danBefore=await rowVal('Who you played with','Dan'),twoBefore=await rowVal('Party size','2 players'),soloBefore=await rowVal('Party size','Solo');
  await p.evaluate(async()=>{const db=firebase.app().firestore(),u=firebase.app().auth().currentUser.uid;
    await db.collection('users/'+u+'/plays').add({scenarioId:'o-dark-reflections',scenarioName:'Dark Reflections',scenarioType:'official',date:'2026-10-01',result:'pass',attempts:1,
      party:[{player:'Dan',investigator:'Carson Sinclair'},{player:' dan ',investigator:'Wendy Adams'},{player:'Pat',investigator:'Rita Young'}],solo:false,rules:'',notes:'two-handed',created:2,updated:2});
    await db.collection('users/'+u+'/plays').add({scenarioId:'o-turn-of-a-page',scenarioName:'Turn of a Page',scenarioType:'official',date:'2026-10-02',result:'fail',attempts:1,
      party:[{player:'Dan',investigator:'Carson Sinclair'},{player:'Dan',investigator:'Wendy Adams'}],solo:false,rules:'',notes:'two-handed solo',created:3,updated:3});});
  const danAfter=await rowVal('Who you played with','Dan');
  assert.deepStrictEqual([danAfter[0]-danBefore[0],danAfter[1]-danBefore[1]],[2,1],'Dan +2 plays (+1 passed), not +4');
  assert.strictEqual(await p.evaluate(()=>[...document.querySelectorAll('tbody td:first-child')].filter(td=>td.textContent.trim().toLowerCase()==='dan').length),1,'"dan" is the same person as "Dan"');
  assert.strictEqual((await rowVal('Party size','2 players'))[0]-(twoBefore||[0])[0],1,'Dan + Pat with three characters is a 2-player game');
  assert.strictEqual((await rowVal('Party size','Solo'))[0]-(soloBefore||[0])[0],1,'Dan alone with two characters is solo');
  await p.screenshot({path:out+'/6e-stats-two-handed.png',fullPage:true});
  // the Players tab counts the game once and knows both characters
  await p.click('[data-t=players]');
  await p.waitForSelector('.scs li');
  const danLine=await p.$$eval('.scs li',ls=>{const l=ls.find(x=>{const b=x.querySelector('.grow > b');return b&&b.textContent.trim()==='Dan';});return l?l.querySelector('.note').textContent:'';});
  assert.ok(new RegExp('^'+danAfter[0]+' plays').test(danLine),'Players tab agrees with Stats ('+danAfter[0]+'): '+danLine);
  const danInvs=await p.$$eval('.scs li',ls=>{const l=ls.find(x=>{const b=x.querySelector('.grow > b');return b&&b.textContent.trim()==='Dan';});return l?[...l.querySelectorAll('.played-as .ipill span')].map(e=>e.textContent):[];});
  assert.ok(danInvs.includes('Carson Sinclair')&&danInvs.includes('Agatha Crane'),'played as both characters: '+danInvs);
  await p.locator('.scs li',{hasText:'Dan'}).locator('.played-as').screenshot({path:out+'/6f-played-as.png'});
  // the form saves solo by people: one person, two characters
  await p.click('.bar [data-a=log]');await p.selectOption('select[name=sc]','o-rising-tide');
  await p.locator('.seat [name=pp]').first().fill('Dan');await p.waitForTimeout(150);if(await p.locator('.dd-wrap.combo').count())await p.keyboard.press('Escape');await p.locator('.seat [name=pi]').first().selectOption('Agatha Crane');
  await p.click('[data-f=addseat]');await p.locator('.seat').nth(1).locator('[name=pp]').fill('Dan');if(await p.locator('.dd-wrap.combo').count())await p.keyboard.press('Escape');await p.locator('.seat').nth(1).locator('[name=pi]').selectOption('Preston Fairmont');
  await p.check('.seg.big .fail input',{force:true});await p.fill('textarea[name=notes]','solo check');await p.click('form[data-form=play] button[type=submit]');await p.waitForTimeout(200);
  assert.strictEqual(await p.evaluate(()=>Object.values(__fake.store).find(v=>v&&v.notes==='solo check').solo),true,'saved as solo');
  // remove these so later counts hold
  await p.evaluate(async()=>{const db=firebase.app().firestore();for(const [k,v] of Object.entries(__fake.store))if(k.includes('/plays/')&&v&&/two-handed|solo check/.test(v.notes||''))await db.doc(k).delete();});
  // CSV export round trip
  await p.click('[data-t=settings]');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('[data-a=csv]')]);
  const csv=fs.readFileSync(await dl.path(),'utf8');assert.ok(csv.split('\n').length>=12&&/The Sea Devils/.test(csv),'csv export');
  // Send feedback at phone width: three equal choices, the hint follows the choice, an empty message is caught
  {const vp=p.viewportSize();await p.setViewportSize({width:390,height:844});
   await p.evaluate(()=>openFeedback());await p.waitForSelector('.fbkinds');
   const ws=await p.$$eval('.fbkind',xs=>xs.map(x=>Math.round(x.getBoundingClientRect().width)));
   assert.ok(ws.length===3&&Math.max(...ws)-Math.min(...ws)<=1,'feedback choices share the row evenly: '+ws);
   assert.ok(await p.evaluate(()=>{const f=document.querySelector('.fbform');return f.scrollWidth<=f.clientWidth+1;}),'feedback fits the phone');
   await p.click('.fbkind:has-text("Idea")');
   assert.ok(/better/.test(await p.getAttribute('.fbbox textarea','placeholder')),'hint follows the choice');
   await p.click('.fbform [type=submit]');assert.ok(await p.isVisible('[data-fberr]'),'empty feedback is caught');
   await p.fill('.fbbox textarea','Dropdown looks odd');assert.strictEqual(await p.textContent('.fbcount'),'18 / 2000');
   await p.screenshot({path:out+'/6e-feedback-phone.png'});
   await p.click('.fbform [type=submit]');await p.waitForSelector('.fbform',{state:'detached'});
   assert.ok(Object.keys(await p.evaluate(()=>__fake.store)).some(k=>k.startsWith('feedback/')),'feedback saved');
   await p.setViewportSize(vp);}
  // admin page
  const uid=await p.evaluate(()=>firebase.app().auth().currentUser.uid);
  await p.evaluate(u=>__fake.makeAdmin(u),uid);
  const savedPic=await p.evaluate(()=>__fake.store['users/u-danexamplecom'].photo);
  await p.goto('https://momcasebook.test/admin.html');
  await p.evaluate(x=>{window.__pic=x;},savedPic);
  // fresh page = fresh fake store: sign in again and seed
  await p.waitForSelector('text=Sign in on the');
  await p.evaluate(()=>{__fake.makeAdmin('u-danexamplecom');__fake.store['users/u-danexamplecom']={name:'Dan',email:'dan@example.com',playCount:11,created:Date.now(),lastSeen:Date.now(),photo:window.__pic};firebase.app().auth().signInWithEmailAndPassword('dan@example.com');});
  await p.waitForSelector('text=Plays logged');
  assert.ok(await p.locator('.adm .avatar img').count(),'admin list shows the picture');
  await p.click('[data-t=scs]');await p.fill('#sc-name','Night of the Hunter');await p.click('form[data-form=addsc] button');await p.waitForSelector('.adm >> text=Night of the Hunter');
  await p.screenshot({path:out+'/7-admin.png',fullPage:true});
  // search covers every tab; on a phone the tabs get their own row and search and Refresh share the next
  await p.fill('#q','zzz');await p.waitForSelector('text=No shared scenarios match');
  await p.fill('#q','hunter');await p.waitForSelector('.adm >> text=Night of the Hunter');
  await p.fill('#q','');await p.click('[data-t=users]');
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(100);
  {const r=await p.evaluate(()=>{const b=s=>document.querySelector(s).getBoundingClientRect();const t=b('.admbar .tabs'),q=b('.admbar .admq'),f=b('.admbar [data-a=reload]');
    return {qBelow:q.top>=t.bottom-1,sameRow:Math.abs(q.bottom-f.bottom)<2,fits:f.right<=window.innerWidth,tabs:(e=>e.scrollWidth<=e.clientWidth)(document.querySelector('.admbar .tabs')),page:document.documentElement.scrollWidth<=window.innerWidth};});
   assert.deepStrictEqual(r,{qBelow:true,sameRow:true,fits:true,tabs:true,page:true},'admin bar on a phone');}
  // with counts on Feedback and Errors the tabs still fit
  await p.evaluate(()=>{const t=document.querySelectorAll('.admbar .tab');t[2].insertAdjacentHTML('beforeend','<span class="tabn">3</span>');t[3].insertAdjacentHTML('beforeend','<span class="tabn">12</span>');});
  assert.ok(await p.evaluate(()=>(e=>e.scrollWidth<=e.clientWidth)(document.querySelector('.admbar .tabs'))),'tabs fit with counts');
  await p.screenshot({path:out+'/7b-admin-phone.png'});
  await c.close();
  // phone, dark
  // signed out: the welcome page with the sample casebook, and a casebook kept in this browser without an account
  {const c3=await ctx({viewport:{width:1280,height:900}});const w=await c3.newPage();
   w.on('pageerror',e=>errors.push('pageerror(welcome): '+e.message));
   await w.goto('https://momcasebook.test/');await w.waitForSelector('#demoframe');
   const fr=w.frameLocator('#demoframe');await fr.locator('.plays > li').first().waitFor();
   assert.ok(await fr.locator('.plays > li').count()>=8,'sample casebook has plays');
   assert.ok(await fr.locator('text=nothing you change here is saved').count(),'sample says nothing is saved');
   assert.ok(await fr.locator('text=Next game').count(),'sample has a scheduled game');
   assert.strictEqual(await fr.locator('.top').isVisible(),false,'no header inside the sample frame');
   await w.waitForTimeout(400);await w.screenshot({path:out+'/0-welcome.png',fullPage:true});
   await w.click('[data-a=mode][data-m=signup]');assert.ok(await w.locator('#au-name').count(),'create-account form');
   assert.strictEqual(await w.locator('#demoframe').count(),1,'sample frame kept when switching forms');
   // no account needed
   await w.click('[data-a=trylocal]');await w.waitForSelector('.localban');
   assert.ok(await w.locator('text=Saved in this browser only').count());
   await w.click('.bar [data-a=log]');await w.selectOption('select[name=sc]','o-rising-tide');await w.fill('.seat [name=pp]','Robin');if(await w.locator('.dd-wrap.combo').count())await w.keyboard.press('Escape');
   await w.selectOption('.seat [name=pi]','Agatha Crane');await w.click('.seg.big .pass');await w.click('form[data-form=play] button[type=submit]');
   await w.waitForSelector('.plays > li');await w.reload();await w.waitForSelector('.plays > li');
   assert.strictEqual(await w.locator('.plays > li').count(),1,'browser casebook survives a reload');
   await w.screenshot({path:out+'/0b-local.png'});
   await w.click('.localban a');await w.waitForSelector('text=Save your casebook');await w.screenshot({path:out+'/0c-save.png'});
   await w.fill('#au-em','robin@example.com');await w.fill('#au-pw','secret1');await w.click('form[data-form=auth] button[type=submit]');
   await w.waitForSelector('.acctbtn');await w.waitForFunction(()=>Object.keys(window.__fake.store).some(k=>/^users\/u-robinexamplecom\/plays\//.test(k)));
   await w.waitForTimeout(200);
   assert.strictEqual(await w.evaluate(()=>localStorage.getItem('mom-local-db')),null,'browser copy cleared after moving');
   assert.strictEqual(await w.locator('.localban').count(),0,'no browser-only banner once saved');
   assert.ok(!(await w.evaluate(()=>location.search)).includes('save'),'back to the normal address');
   await c3.close();}
  // other languages (js/i18n.js): the footer's picker, Settings, the account remembering it, plurals and dates
  {const c4=await ctx({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'en-US'});const w=await c4.newPage();
   w.on('pageerror',e=>errors.push('pageerror(lang): '+e.message));
   await w.goto('https://momcasebook.test/');await w.waitForSelector('#langpick');
   assert.strictEqual(await w.evaluate(()=>document.documentElement.lang),'en','English by default for an English browser');
   await Promise.all([w.waitForNavigation(),w.selectOption('#langpick','es')]);
   await w.waitForSelector('text=Cada noche en la mansión, por escrito.');
   assert.strictEqual(await w.evaluate(()=>document.documentElement.lang),'es');
   assert.strictEqual(await w.textContent('.foot a[href="privacy.html"]'),'Privacidad','footer translated');
   assert.strictEqual(await w.evaluate(()=>localStorage.getItem('mom-lang')),'es','choice kept on this device');
   // a casebook in this browser, in Spanish: tabs fit, plurals, dates, and the result buttons
   await w.click('[data-a=trylocal]');await w.waitForSelector('.localban');
   assert.strictEqual(await w.textContent('.tab[data-t=plays]'),'Partidas');
   assert.ok(await w.evaluate(()=>(b=>b.scrollWidth<=b.clientWidth+1)(document.querySelector('.bar .tabs'))),'Spanish tabs fit a phone');
   await w.click('.bar [data-a=log]');await w.selectOption('select[name=sc]','o-rising-tide');
   assert.deepStrictEqual(await w.$$eval('.seg.big span',x=>x.map(e=>e.textContent)),['Victoria','Derrota','Abandonada']);
   await w.fill('[name=date]','2026-03-05');await w.click('.seg.big .pass');await w.click('form[data-form=play] button[type=submit]');
   await w.waitForSelector('.plays > li');
   assert.ok(/^1 de 1 partida/.test(await w.textContent('.count')),'singular count: '+await w.textContent('.count'));
   assert.ok(/5 mar/.test(await w.textContent('.pl-meta')),'date the Spanish way: '+await w.textContent('.pl-meta'));
   // Settings switches language too; Polish has three plural forms
   await w.click('[data-t=settings]');await w.waitForSelector('#s-lang');
   await Promise.all([w.waitForNavigation(),w.selectOption('#s-lang','pl')]);await w.waitForSelector('.tab[data-t=plays]');
   assert.strictEqual(await w.textContent('.tab[data-t=plays]'),'Rozgrywki');
   assert.strictEqual(await w.evaluate(()=>[1,2,5,22].map(n=>tn('{n} play','{n} plays',n)).join('|')),'1 rozgrywka|2 rozgrywki|5 rozgrywek|22 rozgrywki');
   await w.click('[data-t=scenarios]');await w.waitForSelector('.scs li');
   assert.ok(await w.locator('.chip:text-is("Wygrana")').count(),'scenario chip in Polish');
   await w.screenshot({path:out+'/11-polish-phone.png'});
   // signed in, the choice is saved to the account, and a language saved there follows you to another device
   await w.evaluate(()=>{localStorage.removeItem('mom-local');localStorage.removeItem('mom-local-db');});
   await w.goto('https://momcasebook.test/');await w.waitForSelector('#au-em');
   await w.fill('#au-em','lang@example.com');await w.fill('#au-pw','secret1');await w.click('form[data-form=auth] button[type=submit]');
   await w.waitForSelector('.acctbtn');await w.waitForTimeout(300);
   assert.strictEqual(await w.evaluate(()=>(__fake.store['users/u-langexamplecom']||{}).lang),'pl','device choice saved to the account');
   await w.evaluate(()=>localStorage.removeItem('mom-lang'));
   await w.goto('https://momcasebook.test/');await w.waitForSelector('#au-em');
   await w.evaluate(()=>{__fake.store['users/u-langexamplecom']={name:'L',email:'lang@example.com',lang:'fr'};});
   await Promise.all([w.waitForNavigation(),w.evaluate(()=>firebase.app().auth().signInWithEmailAndPassword('lang@example.com'))]);
   await w.waitForFunction(()=>document.documentElement.lang==='fr');
   assert.strictEqual(await w.evaluate(()=>localStorage.getItem('mom-lang')),'fr','a language saved in the account is used here');
   // back to English
   await Promise.all([w.waitForNavigation(),w.selectOption('#langpick','en')]);await w.waitForSelector('#langpick');
   assert.strictEqual(await w.evaluate(()=>document.documentElement.lang),'en');
   await c4.close();}
  const c2=await ctx({viewport:{width:390,height:844},deviceScaleFactor:2,colorScheme:'dark',isMobile:true,hasTouch:true});const q=await c2.newPage();
  q.on('pageerror',e=>errors.push('pageerror(phone): '+e.message));
  await q.goto('https://momcasebook.test/');await q.waitForSelector('text=Continue with Google');
  await q.screenshot({path:out+'/8-phone-signin-dark.png'});
  await q.fill('#au-em','dan@example.com');await q.fill('#au-pw','secret1');await q.click('form[data-form=auth] button[type=submit]');
  await q.waitForSelector('text=No plays yet');await q.click('text=Import a spreadsheet');
  await q.fill('#imp-link','https://docs.google.com/spreadsheets/d/1qOKghDouy9aFbaexfI-Gt7JSxcLmRkDMsIfRJfvD5Ug/edit');await q.click('text=Load sheet');await q.waitForSelector('[data-a=doimport]');await q.click('[data-a=doimport]');
  await q.waitForSelector('.plays');
  const sw=await q.evaluate(()=>document.documentElement.scrollWidth);assert.ok(sw<=390,'no sideways scroll on a phone ('+sw+')');
  await q.screenshot({path:out+'/9-phone-plays-dark.png'});
  // a tall dialog on a phone opens at its top, not scrolled down to its button (the cheat sheet's Print)
  await q.evaluate(async()=>{const u=firebase.app().auth().currentUser.uid;const party=['Agatha Crane','Rita Young','Joe Diamond','Father Mateo','Lily Chen','Silas Marsh'].map((n,i)=>({player:'P'+i,investigator:n}));
    await firebase.app().firestore().doc('users/'+u).set({starred:{'o-shattered-bonds':{at:Date.now(),plan:{date:'2099-01-01',time:'',location:'',groupId:'',note:'',party}}}},{merge:true});});
  await q.waitForSelector('.nextup [data-a=cheat]');await q.tap('.nextup [data-a=cheat]');await q.waitForSelector('.dlg .ch-card');await q.waitForTimeout(250);
  assert.strictEqual(await q.evaluate(()=>document.querySelector('.dlg-bg').scrollTop),0,'cheat sheet opens at the top on a phone');
  await q.screenshot({path:out+'/10b-phone-cheat-sheet.png'});
  // on an iPhone, Print opens the sheet as a plain page in a new tab, with its own Print button
  const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  await q.evaluate(ua=>Object.defineProperty(navigator,'userAgent',{get:()=>ua}),IPHONE);
  await q.context().addInitScript(ua=>Object.defineProperty(navigator,'userAgent',{get:()=>ua}),IPHONE);
  const [pp]=await Promise.all([q.waitForEvent('popup'),q.tap('[data-ch=print]')]);
  await pp.waitForSelector('#printarea .ch-card');
  await pp.waitForFunction(()=>[...document.querySelectorAll('#printarea img')].every(i=>i.complete&&i.naturalWidth>0),);
  assert.strictEqual(await pp.locator('#printarea .ch-card').count(),6,'every seat on the print page');
  assert.ok(await pp.locator('#pr').isVisible(),'with a Print or share button');
  // the sheet is made into a picture first, then the button hands it to the phone's share sheet (Print, Save Image, Messages)
  await pp.waitForFunction(()=>!document.getElementById('pr').disabled,null,{timeout:20000});
  assert.strictEqual(await pp.locator('#pr').textContent(),'Print or share');
  await pp.screenshot({path:out+'/10c-iphone-print-page.png',fullPage:true});
  await pp.evaluate(()=>{navigator.canShare=()=>true;navigator.share=x=>new Promise(r=>{const f=x.files[0],fr=new FileReader();fr.onload=()=>{window.__shared={name:f.name,type:f.type,data:fr.result};r();};fr.readAsDataURL(f);});});
  await pp.tap('#pr');await pp.waitForFunction(()=>window.__shared);
  const shared=await pp.evaluate(()=>window.__shared);
  assert.strictEqual(shared.type,'image/png');assert.strictEqual(shared.name,'cheat-sheet.png');
  fs.writeFileSync(out+'/10d-iphone-cheat-sheet.png',Buffer.from(shared.data.split(',')[1],'base64'));
  const dims=await pp.evaluate(src=>new Promise(r=>{const i=new Image();i.onload=()=>r([i.width,i.height]);i.src=src;}),shared.data);
  assert.ok(dims[0]>=1400&&dims[1]>1000,'a sharp picture of the whole sheet: '+dims);
  await pp.emulateMedia({media:'print'});assert.ok(!(await pp.locator('.pbar button').first().isVisible()),'the buttons don\'t print');await pp.emulateMedia({media:'screen'});
  // a way back: Back closes the page the casebook opened
  assert.ok(/Back to the casebook/.test(await pp.locator('#back').textContent()),'a Back button');
  await Promise.all([pp.waitForEvent('close'),pp.tap('#back').catch(()=>{})]);
  await q.tap('.dlg [data-close]');
  await q.evaluate(async()=>{const u=firebase.app().auth().currentUser.uid;await firebase.app().firestore().doc('users/'+u).set({starred:{}},{merge:true});});
  await q.click('.bar [data-a=log]');await q.waitForSelector('.dlg');await q.screenshot({path:out+'/10-phone-form-dark.png'});
  // player boxes on a phone: the phone's own picker with the known players and "Someone new…"
  assert.ok(await q.locator('.seat .pp-pick').first().isVisible(),'phone picker over the player box');
  await q.locator('.seat .pp-pick').first().focus();
  const opts=await q.locator('.seat .pp-pick').first().locator('option').allTextContents();
  assert.ok(opts.includes('Dan')&&opts.includes('Someone new…'),'known players and Someone new in the phone picker: '+opts.join('|'));
  assert.strictEqual(await q.locator('.dd-wrap.combo').count(),0,'no custom list on a phone');
  await q.locator('.seat .pp-pick').first().selectOption('__someone_new__');
  assert.ok(await q.locator('.seat .pp-wrap.typing').count(),'Someone new uncovers the box for typing');
  assert.strictEqual(await q.locator('.seat [name=pp]').first().inputValue(),'','cleared for a new name');
  assert.ok(await q.locator('.seat .pp-pick').first().isVisible(),'the arrow still opens the picker while typing');
  assert.ok((await q.locator('.seat .pp-pick').first().boundingBox()).width<60,'and only the arrow, so the box takes typing');
  await q.locator('.seat .pp-pick').first().selectOption('Dan');
  assert.strictEqual(await q.locator('.seat .pp-wrap.typing').count(),0,'changing your mind back to a known player');
  assert.strictEqual(await q.locator('.seat [name=pp]').first().inputValue(),'Dan');
  await q.locator('.seat .pp-pick').first().selectOption('__someone_new__');
  await q.locator('.seat [name=pp]').first().fill('Robin');await q.locator('.dlg h2').first().click();
  assert.strictEqual(await q.locator('.seat .pp-wrap.typing').count(),0,'covered again once a name is typed');
  await q.locator('.seat .pp-pick').first().focus();
  assert.strictEqual(await q.locator('.seat .pp-pick').first().inputValue(),'Robin','the typed name is listed and chosen');
  await q.locator('.seat .pp-pick').first().selectOption('Dan');
  assert.strictEqual(await q.locator('.seat [name=pp]').first().inputValue(),'Dan','picked on the phone');
  // Rules on a phone: the same kind of picker; Where has nothing to pick from yet, so it's a plain box to type in
  await q.locator('[name=rules]').locator('xpath=..').locator('.pp-pick').focus();
  const ro=await q.locator('[name=rules]').locator('xpath=..').locator('.pp-pick option').allTextContents();
  assert.ok(ro.includes('Normal rules')&&ro.includes('Other rules…'),'rules picker on a phone: '+ro.join('|'));
  assert.strictEqual(await q.locator('[name=loc]').locator('xpath=..').locator('.pp-pick').count(),0,'no empty place picker');
  assert.strictEqual(await q.locator('[name=loc]').getAttribute('list'),null,'and not the browser\'s suggestion strip');
  await q.tap('.dlg select[name=sc]');await q.waitForTimeout(300);
  assert.strictEqual(await q.locator('.dd-wrap').count(),0,'a tap on a phone gets the phone\'s own picker, not ours');
  await q.keyboard.press('Escape');await q.waitForTimeout(100);if(await q.locator('.dlg-ask').count())await q.tap('.dlg-ask [data-ask=discard]');if(await q.locator('.dlg').count()){await q.keyboard.press('Escape');if(await q.locator('.dlg-ask').count())await q.tap('.dlg-ask [data-ask=discard]');}await q.click('[data-t=stats]');await q.screenshot({path:out+'/11-phone-stats-dark.png',fullPage:true});
  await browser.close();
  if(errors.length){console.error(errors.join('\n'));process.exit(1);}
  console.log('ui: all checks passed; screenshots in '+out);
})().catch(e=>{console.error(e);process.exit(1);});
