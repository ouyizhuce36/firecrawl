"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scrapeURLWithPlaywright = scrapeURLWithPlaywright;
exports.playwrightMaxReasonableTime = playwrightMaxReasonableTime;
const zod_1 = require("zod");
const config_1 = require("../../../../config");
const fetch_1 = require("../../lib/fetch");
const firecrawl_rs_1 = require("@mendable/firecrawl-rs");
async function scrapeURLWithPlaywright(meta) {
    const body = {
        url: meta.rewrittenUrl ?? meta.url,
        wait_after_load: meta.options.waitFor,
        timeout: meta.abort.scrapeTimeout(),
        headers: meta.options.headers,
        skip_tls_verification: meta.options.skipTlsVerification,
    };
    if (meta.options.actions && meta.options.actions.length > 0) {
        body.actions = meta.options.actions;
    }
    const response = await (0, fetch_1.robustFetch)({
        url: config_1.config.PLAYWRIGHT_MICROSERVICE_URL,
        headers: {
            "Content-Type": "application/json",
        },
        body,
        method: "POST",
        logger: meta.logger.child("scrapeURLWithPlaywright/robustFetch"),
        schema: zod_1.z.union([
            zod_1.z.object({
                content: zod_1.z.string(),
                pageStatusCode: zod_1.z.number(),
                pageError: zod_1.z.string().optional(),
                contentType: zod_1.z.string().optional(),
            }),
            zod_1.z.object({
                success: zod_1.z.boolean(),
                data: zod_1.z.object({
                    markdown: zod_1.z.string().optional(),
                    html: zod_1.z.string().optional(),
                    title: zod_1.z.string().optional(),
                    url: zod_1.z.string().optional(),
                    screenshot: zod_1.z.string().optional(),
                }).optional(),
                error: zod_1.z.string().optional(),
            }),
        ]),
        mock: meta.mock,
        abort: meta.abort.asSignal(),
    });
    if ("success" in response && response.success && response.data) {
        return {
            url: response.data.url ?? (meta.rewrittenUrl ?? meta.url),
            html: response.data.html || response.data.markdown || "",
            statusCode: 200,
            error: undefined,
            proxyUsed: "basic",
        };
    }
    if ("success" in response && !response.success) {
        throw new Error(response.error || "Action execution failed");
    }
    if ("content" in response) {
        if (response.contentType?.includes("application/json")) {
            response.content = await (0, firecrawl_rs_1.getInnerJson)(response.content);
        }
        return {
            url: meta.rewrittenUrl ?? meta.url,
            html: response.content,
            statusCode: response.pageStatusCode,
            error: response.pageError,
            contentType: response.contentType,
            proxyUsed: "basic",
        };
    }
    throw new Error("Unexpected response format from playwright-service");
}
function playwrightMaxReasonableTime(meta) {
    return (meta.options.waitFor ?? 0) + 30000;
}
//# sourceMappingURL=index.js.map
