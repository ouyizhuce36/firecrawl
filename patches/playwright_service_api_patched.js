"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const playwright_1 = require("playwright");
const dotenv_1 = __importDefault(require("dotenv"));
const user_agents_1 = __importDefault(require("user-agents"));
const get_error_1 = require("./helpers/get_error");
const promises_1 = require("dns/promises");
const ipaddr_js_1 = __importDefault(require("ipaddr.js"));
const proxy_chain_1 = require("proxy-chain");
const crypto_1 = __importDefault(require("crypto"));
dotenv_1.default.config();
const app = (0, express_1.default)();
const port = process.env.PORT || 3003;
app.use(express_1.default.json({ limit: '1mb' }));
const BLOCK_MEDIA = (process.env.BLOCK_MEDIA || 'False').toUpperCase() === 'TRUE';
const MAX_CONCURRENT_PAGES = Math.max(1, Number.parseInt(process.env.MAX_CONCURRENT_PAGES ?? '10', 10) || 10);
const ALLOW_LOCAL_WEBHOOKS = (process.env.ALLOW_LOCAL_WEBHOOKS || 'False').toUpperCase() === 'TRUE';
const PROXY_SERVER = process.env.PROXY_SERVER || null;
const PROXY_USERNAME = process.env.PROXY_USERNAME || null;
const PROXY_PASSWORD = process.env.PROXY_PASSWORD || null;
const sessions = new Map();
function generateSessionId() {
    return crypto_1.default.randomUUID();
}
// ---------------------------------------------------------------------------
// Insecure connection error
// ---------------------------------------------------------------------------
class InsecureConnectionError extends Error {
    constructor(blockedUrl, reason) {
        super(`Blocked insecure target URL "${blockedUrl}": ${reason}`);
        this.blockedUrl = blockedUrl;
        this.name = 'InsecureConnectionError';
    }
}
const isInternalHost = async (hostname) => {
    const host = hostname.toLowerCase().replace(/\.$/, '');
    if (!host)
        return true;
    let addresses;
    if (ipaddr_js_1.default.isValid(host)) {
        addresses = [host];
    }
    else {
        try {
            addresses = (await (0, promises_1.lookup)(host, { all: true })).map((a) => a.address);
        }
        catch {
            return true;
        }
    }
    return (addresses.length === 0 ||
        addresses.some((a) => ipaddr_js_1.default.parse(a).range() !== 'unicast'));
};
const assertSafeTargetUrl = async (urlString) => {
    let parsedUrl;
    try {
        parsedUrl = new URL(urlString);
    }
    catch {
        throw new InsecureConnectionError(urlString, 'URL is invalid');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new InsecureConnectionError(urlString, `unsupported protocol "${parsedUrl.protocol}"`);
    }
    if (!ALLOW_LOCAL_WEBHOOKS && (await isInternalHost(parsedUrl.hostname))) {
        throw new InsecureConnectionError(urlString, 'resolves to a private/internal address');
    }
};
const buildUpstreamProxyUrl = () => {
    if (!PROXY_SERVER)
        return undefined;
    const server = PROXY_SERVER.includes('://')
        ? PROXY_SERVER
        : `http://${PROXY_SERVER}`;
    const url = new URL(server);
    if (PROXY_USERNAME)
        url.username = PROXY_USERNAME;
    if (PROXY_PASSWORD)
        url.password = PROXY_PASSWORD;
    return url.toString();
};
const startSSRFProxy = async () => {
    const server = new proxy_chain_1.Server({
        port: 0,
        host: '127.0.0.1',
        prepareRequestFunction: async ({ hostname }) => {
            if (!ALLOW_LOCAL_WEBHOOKS && (await isInternalHost(hostname))) {
                throw new proxy_chain_1.RequestError('Blocked: target resolves to a private/internal address', 403);
            }
            return { upstreamProxyUrl: buildUpstreamProxyUrl() };
        },
    });
    await server.listen();
    return server.port;
};
let ssrfProxyPort;
class Semaphore {
    constructor(permits) {
        this.queue = [];
        this.permits = permits;
    }
    async acquire() {
        if (this.permits > 0) {
            this.permits--;
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            this.queue.push(resolve);
        });
    }
    release() {
        this.permits++;
        if (this.queue.length > 0) {
            const nextResolve = this.queue.shift();
            if (nextResolve) {
                this.permits--;
                nextResolve();
            }
        }
    }
    getAvailablePermits() {
        return this.permits;
    }
    getQueueLength() {
        return this.queue.length;
    }
}
const pageSemaphore = new Semaphore(MAX_CONCURRENT_PAGES);
const AD_SERVING_DOMAINS = [
    'doubleclick.net',
    'adservice.google.com',
    'googlesyndication.com',
    'googletagservices.com',
    'googletagmanager.com',
    'google-analytics.com',
    'adsystem.com',
    'adservice.com',
    'adnxs.com',
    'ads-twitter.com',
    'facebook.net',
    'fbcdn.net',
    'amazon-adsystem.com',
];
let browser;
let wsEndpoint = null;
const initializeBrowser = async () => {
    browser = await playwright_1.chromium.launch({
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--disable-gpu',
            '--remote-debugging-port=0',
        ],
    });
    wsEndpoint = null;
};
const createContext = async (skipTlsVerification = false, userAgentOverride) => {
    const userAgent = userAgentOverride || new user_agents_1.default().toString();
    const viewport = { width: 1280, height: 800 };
    const securityState = {
        blockedNavigationRequestUrl: null,
    };
    const contextOptions = {
        userAgent,
        viewport,
        ignoreHTTPSErrors: skipTlsVerification,
        serviceWorkers: 'block',
    };
    contextOptions.proxy = {
        server: `http://127.0.0.1:${ssrfProxyPort}`,
    };
    const newContext = await browser.newContext(contextOptions);
    if (BLOCK_MEDIA) {
        await newContext.route('**/*.{png,jpg,jpeg,gif,svg,mp3,mp4,avi,flac,ogg,wav,webm}', async (route, request) => {
            await route.abort();
        });
    }
    // Intercept all requests to avoid loading ads
    await newContext.route('**/*', async (route, request) => {
        const requestUrlString = request.url();
        try {
            await assertSafeTargetUrl(requestUrlString);
        }
        catch (error) {
            if (error instanceof InsecureConnectionError) {
                if (request.isNavigationRequest()) {
                    securityState.blockedNavigationRequestUrl = requestUrlString;
                }
                console.warn(`Blocked request: ${requestUrlString}`);
                return route.abort('blockedbyclient');
            }
            throw error;
        }
        const hostname = new URL(requestUrlString).hostname.toLowerCase();
        if (AD_SERVING_DOMAINS.some((domain) => hostname.includes(domain))) {
            console.log(hostname);
            return route.abort();
        }
        return route.continue();
    });
    return { context: newContext, securityState };
};
const shutdownBrowser = async () => {
    if (browser) {
        await browser.close();
    }
};
const isValidUrl = (urlString) => {
    try {
        new URL(urlString);
        return true;
    }
    catch (_) {
        return false;
    }
};
const scrapePage = async (page, url, waitUntil, waitAfterLoad, timeout, checkSelector, securityState) => {
    console.log(`Navigating to ${url} with waitUntil: ${waitUntil} and timeout: ${timeout}ms`);
    let response;
    try {
        response = await page.goto(url, { waitUntil, timeout });
    }
    catch (error) {
        if (securityState.blockedNavigationRequestUrl) {
            throw new InsecureConnectionError(securityState.blockedNavigationRequestUrl, 'navigation to private/internal resource is not allowed');
        }
        throw error;
    }
    if (waitAfterLoad > 0) {
        await page.waitForTimeout(waitAfterLoad);
    }
    if (checkSelector) {
        try {
            await page.waitForSelector(checkSelector, { timeout });
        }
        catch (error) {
            throw new Error('Required selector not found');
        }
    }
    let headers = null, content = await page.content();
    let ct = undefined;
    if (response) {
        headers = await response.allHeaders();
        ct = Object.entries(headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1];
        if (ct &&
            (ct.toLowerCase().includes('application/json') ||
                ct.toLowerCase().includes('text/plain'))) {
            content = (await response.body()).toString('utf8');
        }
    }
    return {
        content,
        status: response ? response.status() : null,
        headers,
        contentType: ct,
    };
};
// ---------------------------------------------------------------------------
// Health endpoint
// ---------------------------------------------------------------------------
app.get('/health', async (req, res) => {
    try {
        if (!browser) {
            await initializeBrowser();
        }
        const { context: testContext } = await createContext();
        const testPage = await testContext.newPage();
        await testPage.close();
        await testContext.close();
        res.status(200).json({
            status: 'healthy',
            maxConcurrentPages: MAX_CONCURRENT_PAGES,
            activePages: MAX_CONCURRENT_PAGES - pageSemaphore.getAvailablePermits(),
        });
    }
    catch (error) {
        console.error('Health check failed:', error);
        res.status(503).json({
            status: 'unhealthy',
            error: error instanceof Error ? error.message : 'Unknown error occurred',
        });
    }
});
// ---------------------------------------------------------------------------
// Scrape endpoint (original)
// ---------------------------------------------------------------------------
app.post('/scrape', async (req, res) => {
    const { url, wait_after_load = 0, timeout = 15000, headers, check_selector, skip_tls_verification = false, } = req.body;
    console.log(`================= Scrape Request =================`);
    console.log(`URL: ${url}`);
    console.log(`Wait After Load: ${wait_after_load}`);
    console.log(`Timeout: ${timeout}`);
    console.log(`Headers: ${headers ? JSON.stringify(headers) : 'None'}`);
    console.log(`Check Selector: ${check_selector ? check_selector : 'None'}`);
    console.log(`Skip TLS Verification: ${skip_tls_verification}`);
    console.log(`==================================================`);
    if (!url) {
        return res.status(400).json({ error: 'URL is required' });
    }
    if (!isValidUrl(url)) {
        return res.status(400).json({ error: 'Invalid URL' });
    }
    try {
        await assertSafeTargetUrl(url);
    }
    catch (error) {
        if (error instanceof InsecureConnectionError) {
            return res.json({
                content: '',
                pageStatusCode: 403,
                pageError: error.message,
            });
        }
        throw error;
    }
    if (!PROXY_SERVER) {
        console.warn('⚠️ WARNING: No proxy server provided. Your IP address may be blocked.');
    }
    if (!browser) {
        await initializeBrowser();
    }
    await pageSemaphore.acquire();
    let requestContext = null;
    let securityState = null;
    let page = null;
    try {
        const userAgentOverride = headers
            ? Object.entries(headers).find(([k]) => k.toLowerCase() === 'user-agent')?.[1]
            : undefined;
        const contextBundle = await createContext(skip_tls_verification, userAgentOverride);
        requestContext = contextBundle.context;
        securityState = contextBundle.securityState;
        page = await requestContext.newPage();
        if (headers) {
            const cookieHeader = Object.entries(headers).find(([k]) => k.toLowerCase() === 'cookie')?.[1];
            if (cookieHeader) {
                let cookieDomain;
                try {
                    const host = new URL(url).hostname;
                    const labels = host.split('.');
                    cookieDomain = labels.length > 2 ? labels.slice(-2).join('.') : host;
                }
                catch {
                    cookieDomain = undefined;
                }
                const cookies = cookieHeader
                    .split(';')
                    .map((pair) => pair.trim())
                    .filter(Boolean)
                    .map((pair) => {
                    const eq = pair.indexOf('=');
                    if (eq === -1)
                        return null;
                    const name = pair.slice(0, eq).trim();
                    const value = pair.slice(eq + 1).trim();
                    return cookieDomain
                        ? { name, value, domain: `.${cookieDomain}`, path: '/' }
                        : { name, value, url };
                })
                    .filter((c) => c !== null);
                if (cookies.length > 0) {
                    try {
                        await requestContext.addCookies(cookies);
                    }
                    catch (error) {
                        console.warn('Failed to seed cookies from Cookie header:', error);
                    }
                }
            }
            const filteredHeaders = Object.fromEntries(Object.entries(headers).filter(([k]) => {
                const lower = k.toLowerCase();
                return lower !== 'user-agent' && lower !== 'cookie';
            }));
            if (Object.keys(filteredHeaders).length > 0) {
                await page.setExtraHTTPHeaders(filteredHeaders);
            }
        }
        // Navigate to the page first
        const result = await scrapePage(page, url, 'load', wait_after_load, timeout, check_selector, securityState);
        // Process actions if present (for Firecrawl action support)
        const actions = req.body.actions;
        if (actions && Array.isArray(actions) && actions.length > 0) {
            console.log(`📋 Processing ${actions.length} action(s)...`);
            for (let i = 0; i < actions.length; i++) {
                const action = actions[i];
                console.log(`  Action ${i + 1}: ${action.type}`);
                try {
                    switch (action.type) {
                        case 'wait':
                            if (action.selector) {
                                await page.waitForSelector(action.selector, {
                                    timeout: action.timeout || 10000,
                                });
                            }
                            else if (action.milliseconds) {
                                await page.waitForTimeout(action.milliseconds);
                            }
                            else {
                                await page.waitForTimeout(1000);
                            }
                            break;
                        case 'click':
                            if (action.selector) {
                                await page.click(action.selector, {
                                    timeout: action.timeout || 10000,
                                });
                            }
                            else if (action.text) {
                                await page.getByText(action.text).click({
                                    timeout: action.timeout || 10000,
                                });
                            }
                            break;
                        case 'write':
                        case 'type':
                            if (action.selector) {
                                await page.fill(action.selector, '');
                                await page.type(action.selector, action.text || action.value || '', { delay: action.delay || 0 });
                            }
                            break;
                        case 'fill':
                            if (action.selector) {
                                await page.fill(action.selector, action.text || action.value || '');
                            }
                            break;
                        case 'press':
                            if (action.key) {
                                await page.keyboard.press(action.key);
                            }
                            break;
                        case 'scroll':
                            if (action.selector) {
                                const el = await page.$(action.selector);
                                if (el)
                                    await el.scrollIntoViewIfNeeded();
                            }
                            else {
                                const direction = action.direction || 'down';
                                const amount = action.amount || 300;
                                if (direction === 'down') {
                                    await page.evaluate((y) => window.scrollBy(0, y), amount);
                                }
                                else if (direction === 'up') {
                                    await page.evaluate((y) => window.scrollBy(0, -y), amount);
                                }
                                else if (direction === 'top') {
                                    await page.evaluate(() => window.scrollTo(0, 0));
                                }
                                else if (direction === 'bottom') {
                                    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
                                }
                            }
                            break;
                        case 'executeJavascript':
                        case 'evaluate':
                            try {
                                await page.evaluate(action.script || action.code || '');
                            }
                            catch (jsError) {
                                console.warn(`  ⚠️ executeJavascript error: ${jsError.message}`);
                            }
                            break;
                        case 'screenshot':
                            // screenshot is handled at the end if needed
                            break;
                        default:
                            console.warn(`  ⚠️ Unknown action type: ${action.type}`);
                    }
                }
                catch (actionError) {
                    console.error(`  ❌ Action ${i + 1} (${action.type}) failed:`, actionError.message);
                    if (action.required !== false) {
                        throw new Error(`Action ${i + 1} (${action.type}) failed: ${actionError.message}`);
                    }
                }
            }
            console.log(`✅ All actions processed`);
        }
        // Extract content after actions
        let finalContent = result.content;
        let finalStatusCode = result.status;
        let finalContentType = result.contentType;
        const responseData = {};
        if (actions && Array.isArray(actions) && actions.length > 0) {
            // Check for screenshot action
            const hasScreenshot = actions.some((a) => a.type === 'screenshot');
            // Always get the final page content after actions
            const pageContent = await page.content();
            if (hasScreenshot) {
                const buf = await page.screenshot({ fullPage: true, type: 'png' });
                responseData.screenshot = buf.toString('base64');
            }
            // Return in Firecrawl-compatible format
            responseData.success = true;
            responseData.data = {
                markdown: pageContent,
                html: pageContent,
                title: await page.title(),
                url: page.url(),
                ...(hasScreenshot ? { screenshot: responseData.screenshot } : {}),
            };
            res.json(responseData);
        }
        else {
            // Original format for non-action requests
            const pageError = result.status !== 200 ? (0, get_error_1.getError)(result.status) : undefined;
            if (!pageError) {
                console.log(`✅ Scrape successful!`);
            }
            else {
                console.log(`🚨 Scrape failed with status code: ${result.status} ${pageError}`);
            }
            res.json({
                content: finalContent,
                pageStatusCode: finalStatusCode,
                contentType: finalContentType,
                ...(pageError && { pageError }),
            });
        }
    }
    catch (error) {
        if (error instanceof InsecureConnectionError) {
            return res.json({
                content: '',
                pageStatusCode: 403,
                pageError: error.message,
            });
        }
        console.error('Scrape error:', error);
        res
            .status(500)
            .json({ error: 'An error occurred while fetching the page.' });
    }
    finally {
        if (page)
            await page.close();
        if (requestContext)
            await requestContext.close();
        pageSemaphore.release();
    }
});
// ---------------------------------------------------------------------------
// Browser session endpoints (for Interact API)
// ---------------------------------------------------------------------------
/**
 * POST /browsers - Create a new browser session
 */
app.post('/browsers', async (req, res) => {
    try {
        if (!browser) {
            await initializeBrowser();
        }
        const sessionId = generateSessionId();
        const { context, securityState } = await createContext();
        const page = await context.newPage();
        const session = {
            context,
            page,
            createdAt: Date.now(),
            lastActivity: Date.now(),
            browserId: sessionId,
        };
        sessions.set(sessionId, session);
        // Default TTL of 10 minutes
        const ttl = req.body.ttl || 600;
        const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
        console.log(`✅ Browser session created: ${sessionId}`);
        res.status(200).json({
            sessionId,
            cdpUrl: wsEndpoint,
            viewUrl: '',
            iframeUrl: '',
            interactiveIframeUrl: '',
            expiresAt,
        });
    }
    catch (error) {
        console.error('Failed to create browser session:', error);
        res.status(500).json({
            error: 'Failed to create browser session.',
        });
    }
});
/**
 * POST /browsers/:sessionId/exec - Execute code in a browser session
 */
app.post('/browsers/:sessionId/exec', async (req, res) => {
    const sessionId = req.params.sessionId;
    const { code, language, timeout = 30 } = req.body;
    const session = sessions.get(sessionId);
    if (!session) {
        return res.status(404).json({
            success: false,
            error: 'Browser session not found.',
        });
    }
    session.lastActivity = Date.now();
    try {
        let result;
        let stdout = '';
        let stderr = '';
        if (language === 'node' || language === 'javascript') {
            try {
                result = await session.page.evaluate(code, timeout * 1000);
                if (result !== undefined) {
                    stdout = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
                }
            }
            catch (evalError) {
                stderr = evalError.message || 'Execution error';
                return res.status(200).json({
                    success: true,
                    stdout: '',
                    result: '',
                    stderr,
                    exitCode: 1,
                    killed: false,
                });
            }
        }
        else {
            stderr = `Unsupported language: ${language}`;
            return res.status(200).json({
                success: true,
                stdout: '',
                result: '',
                stderr,
                exitCode: 1,
                killed: false,
            });
        }
        res.status(200).json({
            success: true,
            stdout,
            result: stdout,
            stderr,
            exitCode: 0,
            killed: false,
        });
    }
    catch (error) {
        console.error('Failed to execute code:', error);
        res.status(200).json({
            success: true,
            stdout: '',
            result: '',
            stderr: error.message || 'Execution failed',
            exitCode: 1,
            killed: false,
        });
    }
});
/**
 * DELETE /browsers/:sessionId - Destroy a browser session
 */
app.delete('/browsers/:sessionId', async (req, res) => {
    const sessionId = req.params.sessionId;
    const session = sessions.get(sessionId);
    if (!session) {
        return res.status(404).json({
            ok: false,
            error: 'Browser session not found.',
        });
    }
    try {
        await session.page.close();
        await session.context.close();
    }
    catch (error) {
        console.error('Error closing browser session:', error);
    }
    const durationMs = Date.now() - session.createdAt;
    sessions.delete(sessionId);
    console.log(`✅ Browser session destroyed: ${sessionId} (${durationMs}ms)`);
    res.status(200).json({
        ok: true,
        sessionDurationMs: durationMs,
    });
});
// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
const start = async () => {
    ssrfProxyPort = await startSSRFProxy();
    await initializeBrowser();
    app.listen(port, () => {
        console.log(`Server is running on port ${port}`);
    });
};
start().catch((error) => {
    console.error('Failed to start server:', error);
    process.exit(1);
});
if (require.main === module) {
    process.on('SIGINT', () => {
        // Clean up all sessions
        for (const [id, session] of sessions) {
            session.page.close().catch(() => { });
            session.context.close().catch(() => { });
        }
        sessions.clear();
        shutdownBrowser().then(() => {
            console.log('Browser closed');
            process.exit(0);
        });
    });
}
