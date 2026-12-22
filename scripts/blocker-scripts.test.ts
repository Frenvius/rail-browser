import {afterAll, beforeAll, expect, test} from 'bun:test';
import {readFileSync, rmSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const live = process.env.RAIL_LIVE === '1';
const chrome = process.env.RAIL_BINARY ??
    Bun.fileURLToPath(new URL('../build/src/out/Dev/chrome.exe', import.meta.url));
const rules = new URL(
    '../src/chrome/browser/rail_content_blocker/rules/', import.meta.url);
const port = Number(process.env.RAIL_CDP_PORT ?? 9361);

let profile = '';
let origin = '';
let browser: Bun.Subprocess;
let server: ReturnType<typeof Bun.serve>;
let socket: WebSocket;
let nextId = 0;
const pages = new Map<string, string>();
const pending = new Map<number, (message: any) => void>();

const source = (name: string) => readFileSync(new URL(name, rules), 'utf8');

function send(method: string, params: object = {}, sessionId?: string) {
  const id = ++nextId;
  const reply = new Promise<any>(resolve => pending.set(id, resolve));
  socket.send(JSON.stringify({id, method, params, sessionId}));
  return reply;
}

async function run(calls: string, body: string, read: string) {
  const names = [...calls.matchAll(/(?:^|;)(\w+)\(/g)].map(([, name]) => name);
  const files = [...new Set(names)].map(
      name => source(`${name.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)}.js`));
  const attempts = calls.split(';').map(call => `try { ${call} } catch {}`);
  const script = `(() => {${[source('shared.js'), ...files, ...attempts].join('\n')}})();`;
  const path = `/page-${++nextId}`;
  pages.set(path, `<!doctype html><body>${body}`);
  const {result: {targetId}} =
      await send('Target.createTarget', {url: 'about:blank'});
  const {result: {sessionId}} =
      await send('Target.attachToTarget', {targetId, flatten: true});
  await send('Page.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', {source: script}, sessionId);
  await send('Page.navigate', {url: origin + path}, sessionId);
  const evaluate = () => send('Runtime.evaluate', {
    expression: `(async () => {
      while (document.readyState !== 'complete' || location.href === 'about:blank') {
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      await new Promise(resolve => setTimeout(resolve, 200));
      ${read}
    })()`,
    awaitPromise: true,
    returnByValue: true,
  }, sessionId);
  let reply = await evaluate();
  for (let tries = 0; reply.error && tries < 5; tries++) {
    reply = await evaluate();
  }
  await send('Target.closeTarget', {targetId});
  const {result, error} = reply;
  if (error) {
    return error.message;
  }
  return result.exceptionDetails ? result.exceptionDetails.exception.description :
                                   result.result.value;
}

beforeAll(async () => {
  if (!live) {
    return;
  }
  server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      const {pathname} = new URL(request.url);
      const page = pages.get(pathname);
      if (page) {
        return new Response(page, {headers: {'content-type': 'text/html'}});
      }
      if (pathname.startsWith('/replacements/')) {
        return new Response(Bun.file(new URL(`.${pathname}`, rules)));
      }
      return new Response({
        '/data.json': '{"ads":[1],"items":[{"ad":{"id":1}},{"ok":1}],"keep":1}',
        '/list.m3u8': '#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:5,\nad/1.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:5,\nshow/1.ts\n#EXT-X-ENDLIST',
        '/list.mpd': '<MPD a="1"><Period id="ad"/><Period id="show"/></MPD>',
      }[pathname] ?? 'real');
    },
  });
  origin = `http://127.0.0.1:${server.port}`;
  profile = mkdtempSync(join(tmpdir(), 'rail-blocker-'));
  browser = Bun.spawn([
    chrome, '--headless=new', `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`, '--no-first-run',
    '--disable-background-timer-throttling',
    '--disable-features=RailContentBlocker',
  ], {stdout: 'ignore', stderr: 'ignore'});
  let address = '';
  for (let tries = 0; !address && tries < 100; tries++) {
    await Bun.sleep(200);
    address = await fetch(`http://127.0.0.1:${port}/json/version`)
        .then(response => response.json())
        .then(version => version.webSocketDebuggerUrl, () => '');
  }
  socket = new WebSocket(address);
  socket.onmessage = ({data}) => {
    const message = JSON.parse(String(data));
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  await new Promise(resolve => socket.onopen = resolve);
}, 30000);

afterAll(async () => {
  if (!live) {
    return;
  }
  send('Browser.close');
  await browser.exited;
  server.stop(true);
  rmSync(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
}, 15000);

const tag = (code: string) => `<script>${code}</script>`;
const replacement = (name: string) => `<script src=/replacements/${name}></script>`;
const cases: Array<[string, string, string, string, unknown]> = [
  ['set-constant beats an assignment, a declaration and a nested path',
    `setConstant('a.b.c','true');setConstant('can','false');setConstant('check','trueFunc')`,
    tag('var a={b:{c:false}};window.can=true;function check(){return false}') + tag('window.late=check()'),
    'return [a.b.c, can, check(), late]', [true, false, true, true]],
  ['set-constant yields to a value of another type',
    `setConstant('config','true')`, tag('window.config={x:1}'), 'return config.x', 1],
  ['set-constant accepts two paths under one object',
    `setConstant('o.x','1');setConstant('o.y','2')`, tag('window.o={x:5,y:6,z:7}'), 'return [o.x,o.y,o.z]', [1, 2, 7]],
  ['set-constant refuses arbitrary text',
    `setConstant('word','alert(1)')`, '', 'return typeof word', 'undefined'],
  ['abort-current-script stops only the script that matches',
    `abortCurrentScript('document.createElement','popunder')`,
    tag('document.createElement("p");/*popunder*/window.bad=1') + tag('document.createElement("p");window.good=1'),
    'return [window.bad, window.good]', [null, 1].map(v => v ?? undefined)],
  ['abort-on-property-read and write',
    `abortOnPropertyRead('detector');abortOnPropertyWrite('popup')`,
    tag('detector;window.a1=1') + tag('window.popup=1;window.a2=1') + tag('window.a3=1'),
    'return [typeof a1, typeof a2, a3]', ['undefined', 'undefined', 1]],
  ['abort errors stay hidden from the page',
    `abortOnPropertyRead('detector')`, tag('window.n=0;onerror=()=>{n++}') + tag('detector'), 'return n', 0],
  ['abort-on-stack-trace',
    `abortOnStackTrace('document.title','showAd')`,
    tag('function showAd(){document.title;window.s1=1}showAd()') + tag('document.title;window.s2=1'),
    'return [typeof s1, s2]', ['undefined', 1]],
  ['window.open is blocked and looks open',
    `preventWindowOpen()`, '', 'const w=open("/x");return [!!w, w.closed, typeof w.focus]', [true, false, 'function']],
  ['window.open keeps an exempt address',
    `preventWindowOpen('!good')`, '', 'return [open("/bad") !== null, open("/good")]', [true, null]],
  ['timers are prevented by source and delay',
    `preventSetTimeout('adblock');preventSetInterval('','50');preventRequestAnimationFrame('spin')`,
    tag('window.t=[];setTimeout(()=>t.push("adblock"),1);setTimeout(()=>t.push("ok"),1);setInterval(()=>t.push("i"),50);requestAnimationFrame(function spin(){t.push("r")})'),
    'return t', ['ok']],
  ['timers are sped up',
    `adjustSetTimeout('wait','*','0.001');adjustSetInterval('tick','1000','0.02')`,
    tag('window.t=new Set();setTimeout(function wait(){t.add("wait")},60000);setInterval(function tick(){t.add("tick")},1000);setTimeout(()=>t.add("no"),60000)'),
    'return [...t].sort()', ['tick', 'wait']],
  ['prevent-fetch answers without the network',
    `preventFetch('ads.test');preventFetch('method:HEAD','emptyObj')`, '',
    'const a=await fetch("https://ads.test/x.js");const b=await fetch("/x",{method:"HEAD"});const c=await fetch("/real");return [a.ok,a.url,a.type,await a.text(),await b.json(),await c.text()]',
    [true, 'https://ads.test/x.js', 'basic', '', {}, 'real']],
  ['prevent-xhr answers without the network',
    `preventXhr('ads.test','length:20')`, '',
    'const get=u=>new Promise(r=>{const x=new XMLHttpRequest();x.open("GET",u);x.onload=()=>r([x.status,x.readyState,x.responseText.length]);x.onerror=()=>r("error");x.send()});return [await get("https://ads.test/"),await get("/real")]',
    [[200, 4, 20], [200, 4, 4]]],
  ['listeners are dropped by type, source and element',
    `preventAddEventListener('click','popurl');preventAddEventListener('load','','elements','#only')`,
    tag('window.t=[];document.addEventListener("click",()=>t.push("popurl"));document.addEventListener("click",()=>t.push("ok"));document.addEventListener("dblclick",()=>t.push("dbl"));document.dispatchEvent(new Event("click"));document.dispatchEvent(new Event("dblclick"))') +
        '<b id=only></b><b id=other></b>' + tag('for(const e of [only,other]){e.addEventListener("load",()=>t.push(e.id));e.dispatchEvent(new Event("load"))}'),
    'return t', ['ok', 'dbl', 'other']],
  ['json-prune',
    `jsonPrune('ads.* items.[-].ad.id');jsonPrune('keep','missing')`, '',
    'return [JSON.parse(await(await fetch("/data.json")).text()),await(await fetch("/data.json")).json()]',
    [{ads: [], items: [{ok: 1}], keep: 1}, {ads: [], items: [{ok: 1}], keep: 1}]],
  ['json responses are pruned by address',
    `jsonPruneFetchResponse('ads','','propsToMatch','data.json');jsonPruneXhrResponse('items','','propsToMatch','data')`, '',
    'const x=new XMLHttpRequest();x.open("GET","/data.json");await new Promise(r=>{x.onload=r;x.send()});return [Object.keys(JSON.parse(await(await fetch("/data.json")).text())),Object.keys(JSON.parse(x.responseText))]',
    [['items', 'keep'], ['ads', 'keep']]],
  ['m3u-prune and xml-prune',
    `m3uPrune('ad/','.m3u8');xmlPrune('Period[id=ad]','','.mpd');xmlPrune('xpath(//MPD/@a)','','.mpd')`, '',
    'const g=async u=>(await fetch(u)).text();return [await g("/list.m3u8"),await g("/list.mpd")]',
    ['#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-DISCONTINUITY\n#EXTINF:5,\nshow/1.ts\n#EXT-X-ENDLIST', '<MPD><Period id="show"/></MPD>']],
  ['attributes and classes are removed and set, also later',
    `removeAttr('onclick|data-x','.link');removeClass('blocked');setAttr('.link','data-ok','1');setAttr('.link','onclick','1')`,
    '<a class="link blocked" onclick="1" data-x=1>x</a>' + tag('setTimeout(()=>document.body.insertAdjacentHTML("beforeend","<a class=link onclick=1>y</a>"),50)'),
    'return [...document.querySelectorAll("a")].map(a=>a.outerHTML)',
    ['<a class="link" data-ok="1">x</a>', '<a class="link" data-ok="1">y</a>']],
  ['remove-node-text stops inline scripts and clears text',
    `removeNodeText('script','__AB_DET');removeNodeText('#text','Sponsored','p')`,
    tag('window.d=1;/*__AB_DET*/') + tag('window.e=1') + '<p>Sponsored</p><b>Sponsored</b>',
    'return [typeof d, e, document.querySelector("p").textContent, document.querySelector("b").textContent]',
    ['undefined', 1, '', 'Sponsored']],
  ['prevent-innerHTML', `preventInnerHtml('#x','ad')`, '<i id=x>keep</i>',
    'x.innerHTML="ad";const a=x.innerHTML;x.innerHTML="new";return [a,x.innerHTML]', ['keep', 'new']],
  ['cookies are set only to harmless values and removed',
    `setCookie('seen','1');setCookie('evil','payload');removeCookie('/^track/')`,
    tag('document.cookie="track=1;path=/"'), 'return ["seen=1", "evil", "track"].map(text => document.cookie.includes(text))', [true, false, false]],
  ['set-cookie-reload reloads once', `setCookieReload('once','true')`,
    tag('sessionStorage.n=Number(sessionStorage.n||0)+1'), 'return [document.cookie.includes("once=true"), Number(sessionStorage.n)<=2]', [true, true]],
  ['storage', `setLocalStorageItem('a','true');setLocalStorageItem('b','alert(1)');setSessionStorageItem('c','emptyObj');setLocalStorageItem('/^a/','$remove$')`,
    '', 'return [localStorage.a??null,localStorage.b??null,sessionStorage.c]', [null, null, '{}']],
  ['prevent-eval-if', `preventEvalIf('adblock')`, '', 'return [eval("1;\'adblock\'")??null,eval("2")]', [null, 2]],
  ['href-sanitizer reads parameters and refuses other schemes',
    `hrefSanitizer('.a','?url');hrefSanitizer('.b','[data-u]')`,
    '<a class=a href="https://t.test/?url=https%3A%2F%2Fgood.test%2F">x</a><a class=b href="https://t.test/" data-u="javascript:alert(1)">y</a>',
    'return [...document.links].map(a=>a.href)', ['https://good.test/', 'https://t.test/']],
  ['spoof-css', `spoofCss('.ad','display','block')`, '<style>.ad,.x{display:none}</style><i class=ad></i><i class=x></i>',
    'const s=getComputedStyle(document.querySelector(".ad"));return [s.display,s.getPropertyValue("display"),getComputedStyle(document.querySelector(".x")).display]',
    ['block', 'block', 'none']],
  ['prevent-refresh', `preventRefresh()`, '<meta http-equiv=refresh content="1;url=/gone">',
    'await new Promise(r=>setTimeout(r,1200));return location.pathname.startsWith("/page")', true],
  ['disable-newtab-links', `disableNewtabLinks()`, '<a target=_blank href=/x>x</a>',
    'const e=new MouseEvent("click",{bubbles:true,cancelable:true});document.links[0].dispatchEvent(e);return e.defaultPrevented', true],
  ['nofab', '', replacement('nofab.js') + tag('window.t=[];new FuckAdBlock().onDetected(()=>t.push("yes")).onNotDetected(()=>t.push("no"))'), 'return t', ['no']],
  ['google-ima ends the ad break at once', '',
    replacement('google-ima.js') + '<div id=box></div>' + tag(`
      window.t = [];
      const {ima} = google;
      new ima.AdDisplayContainer(box).initialize();
      const loader = new ima.AdsLoader();
      loader.getSettings().setLocale('en');
      loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, () => t.push('error'));
      loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, event => {
        const manager = event.getAdsManager(document.createElement('video'), new ima.AdsRenderingSettings());
        manager.addEventListener([ima.AdEvent.Type.CONTENT_RESUME_REQUESTED, ima.AdEvent.Type.ALL_ADS_COMPLETED], e => t.push(e.type));
        manager.init(1, 1, ima.ViewMode.NORMAL);
        manager.start();
      });
      loader.requestAds(new ima.AdsRequest());`),
    'return t', ['CONTENT_RESUME_REQUESTED', 'ALL_ADS_COMPLETED']],
  ['googletag reports empty slots', '',
    tag('window.t=[];window.googletag={cmd:[()=>t.push("queued")]}') + replacement('googletagservices_gpt.js') +
        tag('googletag.cmd.push(()=>{const s=googletag.defineSlot("/1",[1,1],"a").setTargeting("k","v").addService(googletag.pubads());googletag.pubads().enableSingleRequest();googletag.pubads().addEventListener("slotRenderEnded",e=>t.push(e.isEmpty,e.slot===s));googletag.enableServices();googletag.display("a")})'),
    'return t', ['queued', true, true]],
  ['adsbygoogle looks loaded', '',
    '<ins class=adsbygoogle></ins>' + tag('(window.adsbygoogle=window.adsbygoogle||[]).push({})') + replacement('googlesyndication_adsbygoogle.js'),
    'return [adsbygoogle.loaded, document.querySelector("ins").dataset.adsbygoogleStatus]', [true, 'done']],
  ['apstag and analytics call back', '',
    replacement('amazon_apstag.js') + replacement('google-analytics_analytics.js') + replacement('googletagmanager_gtm.js') + replacement('fingerprint2.js') +
        tag('window.t=[];apstag.fetchBids({},b=>t.push(b.length));ga("send","event",{hitCallback:()=>t.push("ga")});dataLayer.push({event:"x",eventCallback:()=>t.push("gtm")});new Fingerprint2().get(id=>t.push(id.length))'),
    'return t', [0, 'ga', 'gtm', 32]],
  ['empty media plays', '', '<video muted></video>',
    'const v=document.querySelector("video");v.src="/replacements/noop-1s.mp4";await v.play();const a=new Audio("/replacements/noop-0.1s.mp3");await new Promise((r,f)=>{a.onloadedmetadata=r;a.onerror=f});return [v.videoWidth, a.duration<1]', [16, true]],
  ['helpers do not reach the page', `setConstant('q','1')`, '', 'return [typeof setConstant, typeof toPattern]', ['undefined', 'undefined']],
];

test.skipIf(!live)('blocker scripts', async () => {
  const failures: string[] = [];
  for (let start = 0; start < cases.length; start += 6) {
    await Promise.all(cases.slice(start, start + 6).map(
        async ([name, calls, body, read, expected]) => {
          const actual = await run(calls, body, read);
          const normalize = (value: unknown) => JSON.stringify(value);
          if (normalize(actual) !== normalize(expected)) {
            failures.push(`${name}\n  got      ${normalize(actual)}\n  expected ${normalize(expected)}`);
          }
        }));
  }
  expect(failures.join('\n')).toBe('');
}, 60000);
