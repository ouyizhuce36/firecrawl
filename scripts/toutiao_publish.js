/**
 * 头条文章自动发布 v8 - InputEvent + 剪贴板
 */

const http = require('http');
const PLAYWRIGHT_HOST = '192.168.1.100';
const PLAYWRIGHT_PORT = 3000;

const COOKIES = [
  "tt_webid=7658450727383598644", "ttcid=aea851770268466c80037a05a828c62478",
  "csrftoken=d48a8183dc94edd90210de8904872a63",
  "passport_csrf_token=27f00426f6def9a182dedcac8c8e12c6",
  "sessionid=e949fc5a7286b6bd017a2d8e41a0968d",
  "sessionid_ss=e949fc5a7286b6bd017a2d8e41a0968d",
  "sid_tt=e949fc5a7286b6bd017a2d8e41a0968d",
  "uid_tt=a1e7c990b38f44e1c991aa496e0fe1ee",
  "uid_tt_ss=a1e7c990b38f44e1c991aa496e0fe1ee",
  "odin_tt=e10ef6bbe5362ffae700f905bf014fe119d645059c2911d961ff38cf6abb6dcb84a44adbb13af8c75fdb80ca09ee3f39",
  "ttwid=1%7CTohodz9eOv6_pToRG4Z_T5sYp_nqHlm7MenvZAIpDes%7C1783537404%7C82546a41464781c259f82f7d73c4284d35f3a68ed081971500d21b520bd8a88c",
  "tt_anti_token=soqnLX7u-ce7f7cbd001b1ba7cf139509a99cfe17739b325c7e15fd0e2e11faa4bb8c0024",
];

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const opts = {
      hostname: PLAYWRIGHT_HOST, port: PLAYWRIGHT_PORT, path, method,
      headers: { 'Content-Type': 'application/json' },
      timeout: 30000,
    };
    if (data) opts.headers['Content-Length'] = Buffer.byteLength(data);
    const req = http.request(opts, res => {
      let chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
        catch (e) { resolve({ error: e.message, raw: Buffer.concat(chunks).toString().substring(0, 500) }); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    if (data) req.write(data);
    req.end();
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function createSession(url) {
  const res = await request('POST', '/browsers', { url });
  if (!res.sessionId) throw new Error('创建会话失败: ' + JSON.stringify(res));
  console.log('✅ 会话:', res.sessionId);
  return res.sessionId;
}

async function execCode(sid, code, waitMs = 0) {
  return await request('POST', `/browsers/${sid}/exec`, { code, waitMs });
}

async function destroySession(sid) {
  return await request('DELETE', `/browsers/${sid}`);
}

async function setCookies(sid) {
  for (const c of COOKIES) {
    await execCode(sid, `document.cookie = '${c}; path=/; domain=.toutiao.com';`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'cleanup') {
    if (args[1]) await destroySession(args[1]);
    console.log('✅ 已清理');
    return;
  }

  const title = args.find((_, i) => args[i-1] === '--title') || '测试文章';
  const content = args.find((_, i) => args[i-1] === '--content') || '测试内容';

  console.log('=== 头条文章自动发布 ===');
  console.log('标题:', title);

  // Step 1: Login
  console.log('1. 登录...');
  const sid = await createSession('https://mp.toutiao.com');
  await sleep(5000);

  let info = await execCode(sid, `JSON.stringify({url: window.location.href})`);
  let state = JSON.parse(info.result || '{}');
  if (!state.url || state.url === 'about:blank') {
    await execCode(sid, `window.location.href = 'https://mp.toutiao.com'`);
    await sleep(8000);
  }

  await setCookies(sid);
  await execCode(sid, `window.location.reload()`);
  await sleep(5000);

  // Step 2: Go to publish page
  console.log('2. 跳转发布页...');
  await execCode(sid, `window.location.href = 'https://mp.toutiao.com/profile_v4/graphic/publish'`);
  await sleep(8000);

  // Step 3: Fill title - use clipboard paste + InputEvent
  console.log('3. 填入标题...');
  const titleEscaped = title.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');
  const titleResult = await execCode(sid, `
    (async () => {
      let el = document.querySelector('.editor-title');
      if (!el || el.offsetParent === null) {
        for (const e of document.querySelectorAll('[contenteditable]')) {
          const t = (e.innerText || '').trim();
          if (t.length < 5 && !t.includes('请输入正文') && e.offsetParent) { el = e; break; }
        }
      }
      if (!el) return '未找到标题编辑器';
      
      el.focus(); el.click();
      
      // Try clipboard paste first (triggers React onChange)
      try {
        await navigator.clipboard.writeText('${titleEscaped}');
        document.execCommand('paste');
      } catch(e) {
        // Fallback: innerText + InputEvent
        el.innerText = '${titleEscaped}';
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '${titleEscaped}' }));
      }
      
      return '标题已设置: ' + el.innerText.substring(0, 20);
    })()
  `);
  console.log('   ', titleResult.stdout || titleResult.result);

  await sleep(2000);

  // Step 4: Fill content
  console.log('4. 填入内容...');
  const contentEscaped = content.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');
  const contentResult = await execCode(sid, `
    (async () => {
      let el = document.querySelector('.syl-editor');
      if (!el || el.offsetParent === null) el = document.querySelector('[contenteditable="true"]');
      if (!el || el.offsetParent === null) {
        for (const e of document.querySelectorAll('[contenteditable]')) {
          const t = (e.innerText || '').trim();
          if (t.includes('请输入正文') && e.offsetParent) { el = e; break; }
        }
      }
      if (!el) return '未找到内容编辑器';
      
      el.focus(); el.click();
      
      try {
        await navigator.clipboard.writeText('${contentEscaped}');
        document.execCommand('paste');
      } catch(e) {
        el.innerHTML = '${contentEscaped.replace(/\n/g, '<div><br></div>')}';
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertHTML', data: '${contentEscaped}' }));
      }
      
      return '内容已设置: ' + el.innerText.substring(0, 50);
    })()
  `);
  console.log('   ', contentResult.stdout || contentResult.result);

  await sleep(3000);

  // Check title validation text
  const check = await execCode(sid, `JSON.stringify({
    titleText: (document.querySelector('.editor-title') || {}).innerText?.substring(0, 30),
    validationText: (document.querySelector('.publish-editor-title-wrapper') || {}).innerText?.substring(0, 30),
    editorText: (document.querySelector('.syl-editor') || document.querySelector('[contenteditable]') || {}).innerText?.substring(0, 100)
  })`);
  console.log('   检查:', check.stdout || check.result);

  // Step 5: Click publish
  console.log('5. 点击发布...');
  const clickResult = await execCode(sid, `
    (() => {
      const btns = document.querySelectorAll('button');
      for (const b of btns) {
        const t = (b.textContent || '').trim();
        if ((t === '发布' || t === '发表') && b.offsetParent !== null) { b.click(); return '已点击: ' + t; }
      }
      for (const b of btns) {
        const t = (b.textContent || '').trim();
        if (t.includes('预览并发布') && b.offsetParent !== null) { b.click(); return '已点击: 预览并发布'; }
      }
      return '未找到发布按钮';
    })()
  `);
  console.log('   ', clickResult.stdout || clickResult.result);

  await sleep(3000);

  // Step 6: Check modal
  console.log('6. 检查弹窗...');
  const modalResult = await execCode(sid, `
    (() => {
      for (const m of document.querySelectorAll('[class*="modal"],[class*="dialog"],[class*="popup"],[role="dialog"]')) {
        if (m.offsetParent !== null) {
          for (const b of m.querySelectorAll('button')) {
            const t = (b.textContent || '').trim();
            if ((t.includes('发布') || t.includes('确认') || t.includes('确定')) && b.offsetParent !== null) {
              b.click(); return '已点击弹窗确认: ' + t;
            }
          }
          return '弹窗内容: ' + (m.innerText || '').substring(0, 100);
        }
      }
      return '未发现弹窗';
    })()
  `);
  console.log('   ', modalResult.stdout || modalResult.result);

  await sleep(5000);

  // Step 7: Final result
  info = await execCode(sid, `JSON.stringify({url: window.location.href, body: (document.body?.innerText || '').substring(0, 500)})`);
  state = JSON.parse(info.result || '{}');
  console.log('   结果:', state.body?.substring(0, 300));

  console.log('\n✅ 完成');
  console.log('   清理: node toutiao_publish.js cleanup ' + sid);
}

main().catch(err => console.error('❌ 出错:', err.message));
