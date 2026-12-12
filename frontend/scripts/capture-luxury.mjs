import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const previewBase = process.env.PRICEWISE_PREVIEW_URL || 'http://localhost:4173/beauty/';
const preview = previewBase.endsWith('/') ? previewBase : previewBase + '/';
const output='artifacts/shelf-review';await mkdir(output,{recursive:true});
const browser=await chromium.launch();
const report={screens:[],checks:[],consoleErrors:[],liveOffers:[],limitations:[]};
try {
  for(const [name,width,height] of [['desktop',1440,1000],['mobile',390,844]]) {
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:name==='mobile',hasTouch:name==='mobile'});
    page.on('pageerror',e=>report.consoleErrors.push({viewport:name,message:e.message}));
    await page.goto(preview,{waitUntil:'networkidle'});
    await page.screenshot({path:`${output}/${name}-hero.png`});report.screens.push(`${name}-hero.png`);
    const heroPhotos=await page.locator('.shelf-display img').evaluateAll(nodes=>nodes.filter(n=>n.complete&&n.naturalWidth>0).length);
    report.checks.push({name:`${name} two catalogue hero photos loaded`,passed:heroPhotos===2});
    report.checks.push({name:`${name} home fits viewport`,passed:await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)});
    await page.locator('#about').scrollIntoViewIfNeeded();await page.waitForTimeout(1000);
    await page.screenshot({path:`${output}/${name}-story.png`});report.screens.push(`${name}-story.png`);
    await page.goto(new URL('search?q=sunscreen',preview).href,{waitUntil:'networkidle'});
    const count=await page.locator('.pw-edit-card').count();report.checks.push({name:`${name} sunscreen results >= 8`,passed:count>=8,count});
    await page.screenshot({path:`${output}/${name}-search.png`,fullPage:true});report.screens.push(`${name}-search.png`);
    await page.locator('.pw-edit-card a').first().click();
    await page.locator('.pw-product-page h1').waitFor();
    const url=page.url(),title=await page.locator('.pw-product-page h1').textContent();await page.reload({waitUntil:'networkidle'});
    await page.locator('.pw-product-page h1').waitFor();
    report.checks.push({name:`${name} product refresh`,passed:page.url()===url&&await page.locator('.pw-product-page h1').textContent()===title,url,titleAfter:await page.locator('.pw-product-page h1').textContent(),titleBefore:title});
    await page.locator('#retailer-price-comparison-section').scrollIntoViewIfNeeded();
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:`${output}/${name}-product.png`,fullPage:true});report.screens.push(`${name}-product.png`);
    report.liveOffers.push(...await page.locator('#retailer-price-comparison-section a').filter({hasText:/^Buy/}).evaluateAll(nodes=>nodes.map(n=>({url:n.href,text:n.parentElement.textContent}))));
    report.checks.push({name:`${name} no horizontal overflow`,passed:await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)});
    await page.close();
  }
  report.limitations.push('Retailer checkout prices require manual exact-variant confirmation. Links collected here are not proof of checkout totals.');
  await writeFile(`${output}/acceptance.json`,JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  if(report.consoleErrors.length||report.checks.some(x=>!x.passed))process.exitCode=1;
} finally { await browser.close(); }
